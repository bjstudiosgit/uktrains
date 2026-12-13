import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import dotenv from 'dotenv';
import { buildOldhamTransitBundle } from './src/lib/transitImporter.ts';
import {
  buildGreaterManchesterRailBundle,
  type RailNetworkDataset,
} from './src/lib/railImporter.ts';
import {
  readGmAccessNetworkGzip,
  type GmAccessNetworkArchive,
} from './src/lib/gmAccessNetworkBuilder.ts';
import {
  buildGmAccessGraph,
  buildGmAccessNetworkIndex,
  buildTransitAccessGraph,
  computeAccessHeatmap,
  computeCellJourneyBreakdown,
  expandGmAccessDailyTrips,
  type GmAccessNetworkIndex,
  type TransitAccessGraph,
} from './src/lib/transitAccessRouter.ts';
import {
  DEFAULT_ACCESS_PLACE,
  type AccessDirection,
  type AccessPlaceOption,
} from './src/lib/transitAccessTypes.ts';
import {
  NATIONAL_RAIL_GTFS_URL,
  TFGM_GTFS_URL,
  TFGM_TXC_URL,
  type DailySimulationScheduleResponse,
  type DailySimulationTrip,
  type OldhamTransitDataset,
  type OldhamTransitScheduleArchive,
} from './src/lib/transitTypes.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const ALLOW_ADMIN_IMPORT =
  process.env.NODE_ENV === 'development' && process.env.ENABLE_ADMIN_IMPORT === 'true';

function rejectPublicAdminRequest(_req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!ALLOW_ADMIN_IMPORT) {
    res.status(403).json({
      ok: false,
      error: 'Administrative data import endpoints are disabled in public mode.',
    });
    return;
  }
  next();
}

const PORT = process.env.NGINX_PORT
  ? Number(process.env.DEFAULT_APP_PORT) || 3000
  : Number(process.env.PORT) || 3000;

const SCRIPT_DIR =
  typeof process.argv[1] === 'string' && process.argv[1]
    ? path.dirname(path.resolve(process.argv[1]))
    : process.cwd();

function resolveDistDir(): string {
  const candidates = [
    path.join(process.cwd(), 'dist'),
    SCRIPT_DIR,
    path.join(SCRIPT_DIR, 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return path.join(process.cwd(), 'dist');
}

function resolveBundledDataPath(fileName: string): string | null {
  const candidates = [
    path.join(process.cwd(), 'public', 'data', fileName),
    path.join(process.cwd(), 'dist', 'data', fileName),
    path.join(SCRIPT_DIR, 'data', fileName),
    path.join(SCRIPT_DIR, '..', 'public', 'data', fileName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const RUNTIME_DIR = '/tmp/oldham-transit-cache';
const RUNTIME_TRANSIT_PATH = path.join(RUNTIME_DIR, 'oldham-transit-runtime.json.gz');
const RUNTIME_SCHEDULE_PATH = path.join(RUNTIME_DIR, 'oldham-transit-schedule-runtime.json.gz');
const RUNTIME_RAIL_PATH = path.join(RUNTIME_DIR, 'gm-rail-runtime.json');
const RUNTIME_RAIL_SCHEDULE_PATH = path.join(RUNTIME_DIR, 'gm-rail-schedule-runtime.json');
const UPLOAD_DIR = path.join(RUNTIME_DIR, 'uploads');

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readJsonMaybeGzip<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath);
  const isGz = filePath.endsWith('.gz') || (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b);
  const text = isGz ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return JSON.parse(text) as T;
}

function getActiveTransitFilePath(): string | null {
  if (fs.existsSync(RUNTIME_TRANSIT_PATH)) return RUNTIME_TRANSIT_PATH;
  return (
    resolveBundledDataPath('oldham-transit.json.gz') ??
    resolveBundledDataPath('oldham-transit.json')
  );
}

function getActiveScheduleFilePath(): string | null {
  if (fs.existsSync(RUNTIME_SCHEDULE_PATH)) return RUNTIME_SCHEDULE_PATH;
  return (
    resolveBundledDataPath('oldham-transit-schedule.json.gz') ??
    resolveBundledDataPath('oldham-transit-schedule.json')
  );
}

function getActiveRailFilePath(): string | null {
  if (fs.existsSync(RUNTIME_RAIL_PATH)) return RUNTIME_RAIL_PATH;
  return resolveBundledDataPath('gm-rail.json');
}

function getActiveRailScheduleFilePath(): string | null {
  if (fs.existsSync(RUNTIME_RAIL_SCHEDULE_PATH)) return RUNTIME_RAIL_SCHEDULE_PATH;
  return resolveBundledDataPath('gm-rail-schedule.json');
}

function getActiveGmAccessNetworkPath(): string | null {
  return resolveBundledDataPath('gm-access-network.json.gz');
}

let cachedMergedTransitJson: {
  transitPath: string;
  transitMtimeMs: number;
  railPath: string | null;
  railMtimeMs: number;
  json: string;
  gzipped: Buffer;
} | null = null;

function getMergedTransitDatasetPayload(): { json: string; gzipped: Buffer } | null {
  const transitPath = getActiveTransitFilePath();
  if (!transitPath) return null;
  const transitStat = fs.statSync(transitPath);
  const railPath = getActiveRailFilePath();
  const railStat = railPath ? fs.statSync(railPath) : null;
  const railMtimeMs = railStat ? railStat.mtimeMs : 0;

  if (
    cachedMergedTransitJson &&
    cachedMergedTransitJson.transitPath === transitPath &&
    cachedMergedTransitJson.transitMtimeMs === transitStat.mtimeMs &&
    cachedMergedTransitJson.railPath === railPath &&
    cachedMergedTransitJson.railMtimeMs === railMtimeMs
  ) {
    return { json: cachedMergedTransitJson.json, gzipped: cachedMergedTransitJson.gzipped };
  }

  const base = readJsonMaybeGzip<OldhamTransitDataset>(transitPath);
  if (!railPath) {
    const raw = JSON.stringify(base);
    const gzipped = zlib.gzipSync(raw, { level: 6 });
    cachedMergedTransitJson = {
      transitPath,
      transitMtimeMs: transitStat.mtimeMs,
      railPath: null,
      railMtimeMs: 0,
      json: raw,
      gzipped,
    };
    return { json: raw, gzipped };
  }

  const rail = readJsonMaybeGzip<RailNetworkDataset>(railPath);
  const merged: OldhamTransitDataset = {
    meta: {
      ...base.meta,
      railFeedDate: rail.meta.feedDate,
      railTimetableStartDate: rail.meta.timetableStartDate,
      railTimetableEndDate: rail.meta.timetableEndDate,
      railSourceUrl: rail.meta.sourceUrl,
      counts: {
        ...base.meta.counts,
        railStopsTotal: rail.meta.counts.railStopsTotal,
        railStopsScheduled: rail.meta.counts.railStopsScheduled,
        railServices: rail.meta.counts.railServices,
        railVariants: rail.meta.counts.railVariants,
        variantsWithPublishedGeometry:
          base.meta.counts.variantsWithPublishedGeometry +
          rail.meta.counts.variantsWithPublishedGeometry,
        variantsMissingGeometry:
          base.meta.counts.variantsMissingGeometry + rail.meta.counts.variantsMissingGeometry,
      },
      notes: [
        ...base.meta.notes,
        `National Rail coverage includes all ${rail.meta.counts.railStopsTotal} Greater Manchester railway stations and ${rail.meta.counts.railServices} train operators with scheduled timetables and published track geometry.`,
      ],
    },
    stops: [...base.stops, ...rail.stops],
    services: [...base.services, ...rail.services],
  };

  const json = JSON.stringify(merged);
  const gzipped = zlib.gzipSync(json, { level: 6 });
  cachedMergedTransitJson = {
    transitPath,
    transitMtimeMs: transitStat.mtimeMs,
    railPath,
    railMtimeMs,
    json,
    gzipped,
  };
  return { json, gzipped };
}

let cachedGmAccessBundle: {
  filePath: string;
  mtimeMs: number;
  archive: GmAccessNetworkArchive;
  index: GmAccessNetworkIndex;
  graph: TransitAccessGraph;
  dailyCache: Map<string, { weekdayName: string; trips: DailySimulationTrip[] }>;
} | null = null;

function getLoadedGmAccessBundle() {
  const filePath = getActiveGmAccessNetworkPath();
  if (!filePath) return null;
  const stat = fs.statSync(filePath);
  if (
    cachedGmAccessBundle &&
    cachedGmAccessBundle.filePath === filePath &&
    cachedGmAccessBundle.mtimeMs === stat.mtimeMs
  ) {
    return cachedGmAccessBundle;
  }
  const archive = readGmAccessNetworkGzip(filePath);
  const index = buildGmAccessNetworkIndex(archive);
  const graph = buildGmAccessGraph(archive);
  cachedGmAccessBundle = {
    filePath,
    mtimeMs: stat.mtimeMs,
    archive,
    index,
    graph,
    dailyCache: new Map(),
  };
  return cachedGmAccessBundle;
}

function getGmAccessDailyTrips(
  bundle: NonNullable<ReturnType<typeof getLoadedGmAccessBundle>>,
  rawDate: string
): { weekdayName: string; trips: DailySimulationTrip[] } | null {
  const cached = bundle.dailyCache.get(rawDate);
  if (cached) return cached;
  const expanded = expandGmAccessDailyTrips(bundle.index, rawDate);
  if (!expanded) return null;
  if (bundle.dailyCache.size >= 14) {
    const oldestKey = bundle.dailyCache.keys().next().value;
    if (oldestKey) bundle.dailyCache.delete(oldestKey);
  }
  bundle.dailyCache.set(rawDate, expanded);
  return expanded;
}

let cachedAccessGraph: {
  filePath: string;
  mtimeMs: number;
  graph: TransitAccessGraph;
} | null = null;

function getLoadedAccessGraph(): TransitAccessGraph | null {
  const filePath = getActiveTransitFilePath();
  if (!filePath) return null;
  const stat = fs.statSync(filePath);
  if (
    cachedAccessGraph &&
    cachedAccessGraph.filePath === filePath &&
    cachedAccessGraph.mtimeMs === stat.mtimeMs
  ) {
    return cachedAccessGraph.graph;
  }
  const dataset = readJsonMaybeGzip<OldhamTransitDataset>(filePath);
  const graph = buildTransitAccessGraph(dataset);
  cachedAccessGraph = { filePath, mtimeMs: stat.mtimeMs, graph };
  return graph;
}

interface LoadedScheduleArchiveCache {
  filePath: string;
  mtimeMs: number;
  archive: OldhamTransitScheduleArchive;
  calendarByServiceId: Map<string, { daysMask: number; startDate: string; endDate: string }>;
  exceptionsByDate: Map<string, Map<string, 1 | 2>>;
}

let cachedScheduleArchive: LoadedScheduleArchiveCache | null = null;
let cachedRailScheduleArchive: LoadedScheduleArchiveCache | null = null;

function loadScheduleArchiveFromPath(
  filePath: string | null,
  currentCache: LoadedScheduleArchiveCache | null
): LoadedScheduleArchiveCache | null {
  if (!filePath) return null;
  const stat = fs.statSync(filePath);
  if (
    currentCache &&
    currentCache.filePath === filePath &&
    currentCache.mtimeMs === stat.mtimeMs
  ) {
    return currentCache;
  }

  const archive = readJsonMaybeGzip<OldhamTransitScheduleArchive>(filePath);
  const calendarByServiceId = new Map<
    string,
    { daysMask: number; startDate: string; endDate: string }
  >();
  for (const c of archive.calendars) {
    calendarByServiceId.set(c.serviceId, {
      daysMask: c.daysMask,
      startDate: c.startDate,
      endDate: c.endDate,
    });
  }

  const exceptionsByDate = new Map<string, Map<string, 1 | 2>>();
  for (const ex of archive.exceptions) {
    let m = exceptionsByDate.get(ex.date);
    if (!m) {
      m = new Map<string, 1 | 2>();
      exceptionsByDate.set(ex.date, m);
    }
    m.set(ex.serviceId, ex.exceptionType);
  }

  return {
    filePath,
    mtimeMs: stat.mtimeMs,
    archive,
    calendarByServiceId,
    exceptionsByDate,
  };
}

function getLoadedScheduleArchive() {
  cachedScheduleArchive = loadScheduleArchiveFromPath(
    getActiveScheduleFilePath(),
    cachedScheduleArchive
  );
  return cachedScheduleArchive;
}

function getLoadedRailScheduleArchive() {
  cachedRailScheduleArchive = loadScheduleArchiveFromPath(
    getActiveRailScheduleFilePath(),
    cachedRailScheduleArchive
  );
  return cachedRailScheduleArchive;
}

function buildDailySchedulePayload(
  rawDate: string,
  includeRail = true
): DailySimulationScheduleResponse | null {
  const loaded = getLoadedScheduleArchive();
  if (!loaded) return null;
  const loadedRail = includeRail ? getLoadedRailScheduleArchive() : null;
  const [y, m, d] = rawDate.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(utcDate.getTime())) return null;

  const prevUtcDate = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
  const toYyyymmdd = (dt: Date) =>
    `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`;
  const toMon0 = (dt: Date) => {
    const jsDay = dt.getUTCDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  };

  const targetYmd = toYyyymmdd(utcDate);
  const prevYmd = toYyyymmdd(prevUtcDate);
  const weekdayNames = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];
  const weekdayName = weekdayNames[toMon0(utcDate)];

  const trips: DailySimulationTrip[] = [];
  let busTrips = 0;
  let tramTrips = 0;
  let trainTrips = 0;
  let afterMidnightCarryOverTrips = 0;
  let skippedAnimationTrips = 0;
  const activeBusServiceIds = new Set<string>();
  const activeTramServiceIds = new Set<string>();
  const activeTrainServiceIds = new Set<string>();

  const appendArchiveForDate = (src: LoadedScheduleArchiveCache) => {
    const activeToday = getActiveGtfsServiceIdsForDate(src, targetYmd, toMon0(utcDate));
    const activePrevDay = getActiveGtfsServiceIdsForDate(src, prevYmd, toMon0(prevUtcDate));

    for (const t of src.archive.trips) {
      if (t.endSec > 86400 && activePrevDay.has(t.gtfsServiceId)) {
        const expanded = expandCompactTrip(t, -1);
        trips.push(expanded);
        afterMidnightCarryOverTrips += 1;
        if (expanded.mode === 'bus') {
          busTrips += 1;
          activeBusServiceIds.add(expanded.serviceId);
        } else if (expanded.mode === 'tram') {
          tramTrips += 1;
          activeTramServiceIds.add(expanded.serviceId);
        } else {
          trainTrips += 1;
          activeTrainServiceIds.add(expanded.serviceId);
        }
        if (!expanded.hasValidTimings || !expanded.hasPublishedGeometry) {
          skippedAnimationTrips += 1;
        }
      }

      if (activeToday.has(t.gtfsServiceId)) {
        const expanded = expandCompactTrip(t, 0);
        trips.push(expanded);
        if (expanded.mode === 'bus') {
          busTrips += 1;
          activeBusServiceIds.add(expanded.serviceId);
        } else if (expanded.mode === 'tram') {
          tramTrips += 1;
          activeTramServiceIds.add(expanded.serviceId);
        } else {
          trainTrips += 1;
          activeTrainServiceIds.add(expanded.serviceId);
        }
        if (!expanded.hasValidTimings || !expanded.hasPublishedGeometry) {
          skippedAnimationTrips += 1;
        }
      }
    }
  };

  appendArchiveForDate(loaded);
  if (loadedRail) {
    appendArchiveForDate(loadedRail);
  }

  trips.sort((a, b) => a.startSec - b.startSec || a.tripId.localeCompare(b.tripId));

  return {
    date: rawDate,
    weekdayName,
    feedDate: loaded.archive.feedDate,
    timetableStartDate: loaded.archive.timetableStartDate,
    timetableEndDate: loaded.archive.timetableEndDate,
    summary: {
      archiveTotalTrips:
        loaded.archive.trips.length + (loadedRail ? loadedRail.archive.trips.length : 0),
      totalTrips: trips.length,
      busTrips,
      tramTrips,
      trainTrips,
      afterMidnightCarryOverTrips,
      skippedAnimationTrips,
      activeBusServices: activeBusServiceIds.size,
      activeTramServices: activeTramServiceIds.size,
      activeTrainServices: activeTrainServiceIds.size,
    },
    trips,
  };
}

function getActiveGtfsServiceIdsForDate(
  loaded: NonNullable<ReturnType<typeof getLoadedScheduleArchive>>,
  yyyymmdd: string,
  mon0Weekday: number
): Set<string> {
  const active = new Set<string>();
  const dayBit = 1 << mon0Weekday;

  for (const [serviceId, rule] of loaded.calendarByServiceId.entries()) {
    if (
      yyyymmdd >= rule.startDate &&
      yyyymmdd <= rule.endDate &&
      (rule.daysMask & dayBit) !== 0
    ) {
      active.add(serviceId);
    }
  }

  const excMap = loaded.exceptionsByDate.get(yyyymmdd);
  if (excMap) {
    for (const [serviceId, excType] of excMap.entries()) {
      if (excType === 1) active.add(serviceId);
      else if (excType === 2) active.delete(serviceId);
    }
  }

  return active;
}

function expandCompactTrip(
  trip: OldhamTransitScheduleArchive['trips'][number],
  dayOffset: 0 | -1
): DailySimulationTrip {
  const shift = dayOffset === -1 ? -86400 : 0;
  const nStops = trip.arrDeltas.length + 1;
  const arrSec = new Array<number>(nStops);
  const depSec = new Array<number>(nStops);

  let curArr = trip.arr0Sec;
  arrSec[0] = curArr >= 0 ? curArr + shift : -1;
  depSec[0] = arrSec[0];

  for (let i = 1; i < nStops; i++) {
    const delta = trip.arrDeltas[i - 1];
    if (delta < 0 || curArr < 0) {
      arrSec[i] = -1;
      depSec[i] = -1;
      curArr = -1;
    } else {
      curArr += delta;
      arrSec[i] = curArr + shift;
      depSec[i] = arrSec[i];
    }
  }

  for (const [idx, dwellSec] of trip.dwells) {
    if (idx >= 0 && idx < nStops && arrSec[idx] >= 0) {
      depSec[idx] = arrSec[idx] + dwellSec;
    }
  }

  return {
    tripId: dayOffset === -1 ? `${trip.tripId}@prev` : trip.tripId,
    variantId: trip.variantId,
    serviceId: trip.serviceId,
    serviceCode: trip.serviceCode,
    mode: trip.mode,
    directionLabel: trip.directionLabel,
    destination: trip.destination,
    dayOffset,
    startSec: trip.arr0Sec + shift,
    endSec: trip.endSec + shift,
    arrSec,
    depSec,
    hasValidTimings: trip.hasValidTimings,
    hasPublishedGeometry: trip.hasPublishedGeometry,
  };
}

async function downloadToFile(url: string, destPath: string, timeoutMs = 90000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    const lastMod = res.headers.get('last-modified');
    const buf = Buffer.from(await res.arrayBuffer());
    ensureDir(path.dirname(destPath));
    fs.writeFileSync(destPath, buf);
    if (lastMod) {
      const dt = new Date(lastMod);
      if (Number.isFinite(dt.getTime())) {
        return dt.toISOString().slice(0, 10);
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function registerTransitApiRoutes() {
  // Serve active merged public transport dataset (TfGM bus + Metrolink + Greater Manchester National Rail)
  app.get('/api/transit/data', (req, res) => {
    const payload = getMergedTransitDatasetPayload();
    if (!payload) {
      res.status(404).json({
        error: 'Public transport dataset has not been imported yet. Use Refresh or Import ZIP.',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEnc = String(req.headers['accept-encoding'] ?? '');
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(payload.gzipped);
      return;
    }
    res.send(payload.json);
  });

  // Serve date-resolved scheduled timetable trips applying GTFS calendars, date exceptions, and after-midnight continuations
  app.get('/api/transit/schedule', (req, res) => {
    const rawDate = String(req.query.date ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      res.status(400).json({ error: 'Query parameter date=YYYY-MM-DD is required.' });
      return;
    }

    const payload = buildDailySchedulePayload(rawDate);
    if (!payload) {
      res.status(404).json({
        error: 'Timetable simulation schedule is unavailable for the requested date.',
      });
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.setHeader('Vary', 'Accept-Encoding');
    const json = JSON.stringify(payload);
    const acceptEnc = String(req.headers['accept-encoding'] ?? '');
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(zlib.gzipSync(json, { level: 5 }));
      return;
    }
    res.send(json);
  });

  // Public transport access travel-time heat map across Greater Manchester (multimodal Bus + Metrolink + National Rail)
  app.post('/api/transit/access/heatmap', express.json({ limit: '1mb' }), (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        place?: Partial<AccessPlaceOption>;
        direction?: AccessDirection;
        date?: string;
        departureTimeSec?: number;
      };
      const rawDate = String(body.date ?? '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required.' });
        return;
      }
      const direction: AccessDirection =
        body.direction === 'getting_home' ? 'getting_home' : 'getting_there';
      const depSec = Number(body.departureTimeSec);
      if (!Number.isFinite(depSec) || depSec < 0 || depSec >= 86400) {
        res.status(400).json({ error: 'Valid departureTimeSec (0..86399) is required.' });
        return;
      }
      const place: AccessPlaceOption = {
        id: String(body.place?.id ?? DEFAULT_ACCESS_PLACE.id),
        label: String(body.place?.label ?? DEFAULT_ACCESS_PLACE.label),
        subtitle: String(body.place?.subtitle ?? DEFAULT_ACCESS_PLACE.subtitle),
        kind: body.place?.kind ?? DEFAULT_ACCESS_PLACE.kind,
        lat: Number(body.place?.lat ?? DEFAULT_ACCESS_PLACE.lat),
        lng: Number(body.place?.lng ?? DEFAULT_ACCESS_PLACE.lng),
      };
      if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
        res.status(400).json({ error: 'Valid place coordinates are required.' });
        return;
      }

      const gmBundle = getLoadedGmAccessBundle();
      if (gmBundle) {
        const day = getGmAccessDailyTrips(gmBundle, rawDate);
        if (!day) {
          res.status(400).json({ error: 'Invalid date.' });
          return;
        }
        const result = computeAccessHeatmap({
          graph: gmBundle.graph,
          archive: gmBundle.archive.meta,
          dailyTrips: day.trips,
          place,
          direction,
          date: rawDate,
          weekdayName: day.weekdayName,
          departureTimeSec: Math.floor(depSec),
        });
        res.setHeader('Cache-Control', 'no-cache');
        res.json(result);
        return;
      }

      const graph = getLoadedAccessGraph();
      const loadedArch = getLoadedScheduleArchive();
      const schedule = buildDailySchedulePayload(rawDate, true);
      if (!graph || !loadedArch || !schedule) {
        res.status(503).json({
          error: 'Public transport timetable or routing graph is not available.',
          dataStatus: 'missing_timetable_data',
        });
        return;
      }

      const result = computeAccessHeatmap({
        graph,
        archive: loadedArch.archive,
        dailyTrips: schedule.trips,
        place,
        direction,
        date: rawDate,
        weekdayName: schedule.weekdayName,
        departureTimeSec: Math.floor(depSec),
      });
      res.setHeader('Cache-Control', 'no-cache');
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to calculate travel-time heat map.';
      res.status(500).json({ error: msg });
    }
  });

  // Detailed step-by-step multimodal journey breakdown for any clicked Greater Manchester grid cell
  app.post('/api/transit/access/journey', express.json({ limit: '1mb' }), (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        place?: Partial<AccessPlaceOption>;
        direction?: AccessDirection;
        date?: string;
        departureTimeSec?: number;
        cellLat?: number;
        cellLng?: number;
      };
      const rawDate = String(body.date ?? '').trim();
      const cellLat = Number(body.cellLat);
      const cellLng = Number(body.cellLng);
      const depSec = Number(body.departureTimeSec);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ||
        !Number.isFinite(cellLat) ||
        !Number.isFinite(cellLng) ||
        !Number.isFinite(depSec)
      ) {
        res.status(400).json({ error: 'date, departureTimeSec, cellLat, and cellLng are required.' });
        return;
      }
      const direction: AccessDirection =
        body.direction === 'getting_home' ? 'getting_home' : 'getting_there';
      const place: AccessPlaceOption = {
        id: String(body.place?.id ?? DEFAULT_ACCESS_PLACE.id),
        label: String(body.place?.label ?? DEFAULT_ACCESS_PLACE.label),
        subtitle: String(body.place?.subtitle ?? DEFAULT_ACCESS_PLACE.subtitle),
        kind: body.place?.kind ?? DEFAULT_ACCESS_PLACE.kind,
        lat: Number(body.place?.lat ?? DEFAULT_ACCESS_PLACE.lat),
        lng: Number(body.place?.lng ?? DEFAULT_ACCESS_PLACE.lng),
      };

      const gmBundle = getLoadedGmAccessBundle();
      if (gmBundle) {
        const day = getGmAccessDailyTrips(gmBundle, rawDate);
        if (!day) {
          res.status(400).json({ error: 'Invalid date.' });
          return;
        }
        const breakdown = computeCellJourneyBreakdown({
          graph: gmBundle.graph,
          dailyTrips: day.trips,
          place,
          direction,
          date: rawDate,
          weekdayName: day.weekdayName,
          departureTimeSec: Math.floor(depSec),
          cellLat,
          cellLng,
        });
        res.setHeader('Cache-Control', 'no-cache');
        res.json(breakdown);
        return;
      }

      const graph = getLoadedAccessGraph();
      const schedule = buildDailySchedulePayload(rawDate, true);
      if (!graph || !schedule) {
        res.status(503).json({
          error: 'Public transport timetable or routing graph is not available.',
        });
        return;
      }

      const breakdown = computeCellJourneyBreakdown({
        graph,
        dailyTrips: schedule.trips,
        place,
        direction,
        date: rawDate,
        weekdayName: schedule.weekdayName,
        departureTimeSec: Math.floor(depSec),
        cellLat,
        cellLng,
      });
      res.setHeader('Cache-Control', 'no-cache');
      res.json(breakdown);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to compute journey breakdown.';
      res.status(500).json({ error: msg });
    }
  });

  // Serve lightweight import status & staged upload state
  app.get('/api/transit/status', (_req, res) => {
    const filePath = getActiveTransitFilePath();
    const staged = {
      gtfs: fs.existsSync(path.join(UPLOAD_DIR, 'gtfs.zip')),
      txc: fs.existsSync(path.join(UPLOAD_DIR, 'txc.zip')),
      naptan: fs.existsSync(path.join(UPLOAD_DIR, 'naptan.csv')),
    };
    if (!filePath) {
      res.json({ loaded: false, meta: null, staged });
      return;
    }
    try {
      const raw = readJsonMaybeGzip<OldhamTransitDataset>(filePath);
      res.json({ loaded: true, meta: raw.meta, staged });
    } catch {
      res.status(500).json({ loaded: false, error: 'Failed reading transit dataset metadata', staged });
    }
  });

  // Administrative feed refresh & upload routes (strictly blocked in public deployments)
  app.post('/api/transit/refresh', rejectPublicAdminRequest, async (_req, res) => {
    try {
      ensureDir(RUNTIME_DIR);
      const gtfsPath = path.join(RUNTIME_DIR, 'TfGMgtfsnew.zip');
      const txcPath = path.join(RUNTIME_DIR, 'TfGMtxcnew.zip');
      const naptan180Path = path.join(RUNTIME_DIR, 'naptan_180.csv');
      const naptan940Path = path.join(RUNTIME_DIR, 'naptan_940.csv');

      const feedDate = await downloadToFile(TFGM_GTFS_URL, gtfsPath, 90000);
      const naptanPaths: string[] = [];
      try {
        await downloadToFile(
          'https://naptan.api.dft.gov.uk/v1/access-nodes?atcoAreaCodes=180&dataFormat=csv',
          naptan180Path,
          60000
        );
        naptanPaths.push(naptan180Path);
        await downloadToFile(
          'https://naptan.api.dft.gov.uk/v1/access-nodes?atcoAreaCodes=940&dataFormat=csv',
          naptan940Path,
          60000
        );
        naptanPaths.push(naptan940Path);
      } catch {
        // Proceed with GTFS even if NaPTAN temporarily rate-limits, marking naptanCrossChecked accordingly
      }

      let bundle = await buildOldhamTransitBundle({
        gtfsZipPath: gtfsPath,
        naptanCsvPaths: naptanPaths,
        importMode: 'official_fetch',
        feedDateOverride: feedDate,
      });

      // Automatically fetch TransXChange fallback if any variant lacks published GTFS shapes
      if (bundle.dataset.meta.counts.variantsMissingGeometry > 0) {
        try {
          await downloadToFile(TFGM_TXC_URL, txcPath, 120000);
          bundle = await buildOldhamTransitBundle({
            gtfsZipPath: gtfsPath,
            txcZipPath: txcPath,
            naptanCsvPaths: naptanPaths,
            importMode: 'official_fetch',
            feedDateOverride: feedDate,
          });
        } catch {
          // Keep GTFS dataset with missing geometry flagged transparently
        }
      }

      fs.writeFileSync(RUNTIME_TRANSIT_PATH, zlib.gzipSync(JSON.stringify(bundle.dataset), { level: 6 }));
      fs.writeFileSync(RUNTIME_SCHEDULE_PATH, zlib.gzipSync(JSON.stringify(bundle.schedule), { level: 6 }));
      cachedMergedTransitJson = null;
      cachedScheduleArchive = null;
      cachedAccessGraph = null;
      res.json({ ok: true, meta: bundle.dataset.meta });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch official feeds';
      res.status(502).json({
        ok: false,
        error: `Could not fetch official TfGM/NaPTAN feeds directly (${msg}). Upload downloaded ZIP/CSV files below to import locally.`,
      });
    }
  });

  // Refresh Greater Manchester National Rail timetables (admin only)
  app.post('/api/transit/rail/refresh', rejectPublicAdminRequest, async (_req, res) => {
    try {
      ensureDir(RUNTIME_DIR);
      const railZipPath = path.join(RUNTIME_DIR, 'gb-nationalrail.gtfs.zip');
      const feedDate = await downloadToFile(NATIONAL_RAIL_GTFS_URL, railZipPath, 150000);
      const bundle = await buildGreaterManchesterRailBundle({
        gtfsZipPath: railZipPath,
        feedDateOverride: feedDate,
      });
      fs.writeFileSync(RUNTIME_RAIL_PATH, JSON.stringify(bundle.dataset), 'utf8');
      fs.writeFileSync(RUNTIME_RAIL_SCHEDULE_PATH, JSON.stringify(bundle.schedule), 'utf8');
      cachedMergedTransitJson = null;
      cachedRailScheduleArchive = null;
      res.json({ ok: true, meta: bundle.dataset.meta });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to refresh National Rail feed';
      res.status(502).json({ ok: false, error: msg });
    }
  });

  // Stage an uploaded local feed file (admin only)
  app.post(
    '/api/transit/upload',
    rejectPublicAdminRequest,
    express.raw({ type: '*/*', limit: '140mb' }),
    (req, res) => {
      const kind = String(req.headers['x-feed-kind'] ?? '').trim().toLowerCase();
      if (kind !== 'gtfs' && kind !== 'txc' && kind !== 'naptan') {
        res.status(400).json({ ok: false, error: 'Invalid x-feed-kind header (expected gtfs, txc, or naptan).' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length < 32) {
        res.status(400).json({ ok: false, error: 'Uploaded file is empty or unreadable.' });
        return;
      }
      // Basic magic-byte check for ZIP uploads
      if ((kind === 'gtfs' || kind === 'txc') && (req.body[0] !== 0x50 || req.body[1] !== 0x4b)) {
        res.status(400).json({ ok: false, error: 'Uploaded file does not appear to be a valid ZIP archive.' });
        return;
      }

      ensureDir(UPLOAD_DIR);
      const targetName = kind === 'gtfs' ? 'gtfs.zip' : kind === 'txc' ? 'txc.zip' : 'naptan.csv';
      const targetPath = path.join(UPLOAD_DIR, targetName);
      fs.writeFileSync(targetPath, req.body);

      res.json({
        ok: true,
        kind,
        bytes: req.body.length,
        staged: {
          gtfs: fs.existsSync(path.join(UPLOAD_DIR, 'gtfs.zip')),
          txc: fs.existsSync(path.join(UPLOAD_DIR, 'txc.zip')),
          naptan: fs.existsSync(path.join(UPLOAD_DIR, 'naptan.csv')),
        },
      });
    }
  );

  // Build dataset + timetable schedule archive from uploaded local ZIP/CSV files (admin only)
  app.post('/api/transit/run-import', rejectPublicAdminRequest, async (_req, res) => {
    try {
      const uploadedGtfs = path.join(UPLOAD_DIR, 'gtfs.zip');
      if (!fs.existsSync(uploadedGtfs)) {
        res.status(400).json({
          ok: false,
          error: 'Upload a TfGM GTFS ZIP file first before running local import.',
        });
        return;
      }
      const uploadedTxc = path.join(UPLOAD_DIR, 'txc.zip');
      const uploadedNaptan = path.join(UPLOAD_DIR, 'naptan.csv');
      const naptanPaths: string[] = [];
      if (fs.existsSync(uploadedNaptan)) {
        naptanPaths.push(uploadedNaptan);
      } else {
        // Reuse cached official NaPTAN CSVs if available on disk
        for (const p of ['/tmp/tfgm_feeds/naptan_180.csv', '/tmp/tfgm_feeds/naptan_940.csv']) {
          if (fs.existsSync(p)) naptanPaths.push(p);
        }
      }

      const bundle = await buildOldhamTransitBundle({
        gtfsZipPath: uploadedGtfs,
        txcZipPath: fs.existsSync(uploadedTxc) ? uploadedTxc : null,
        naptanCsvPaths: naptanPaths,
        importMode: 'uploaded_zip',
      });

      ensureDir(RUNTIME_DIR);
      fs.writeFileSync(RUNTIME_TRANSIT_PATH, zlib.gzipSync(JSON.stringify(bundle.dataset), { level: 6 }));
      fs.writeFileSync(RUNTIME_SCHEDULE_PATH, zlib.gzipSync(JSON.stringify(bundle.schedule), { level: 6 }));
      cachedMergedTransitJson = null;
      cachedScheduleArchive = null;
      cachedAccessGraph = null;
      res.json({ ok: true, meta: bundle.dataset.meta });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Local ZIP import failed';
      res.status(400).json({ ok: false, error: msg });
    }
  });
}

async function start() {
  const distPath = resolveDistDir();
  const isBundledServer =
    typeof process.argv[1] === 'string' &&
    (process.argv[1].endsWith('server.cjs') || process.argv[1].endsWith('server.mjs'));
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    isBundledServer ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distPath, 'index.html')));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // Always serve generated JSON/GeoJSON/CSV bundles under /data before SPA fallback
  const dataStaticOpts = {
    setHeaders: (res: express.Response, filePath: string) => {
      if (filePath.endsWith('.json') || filePath.endsWith('.geojson')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
      } else if (filePath.endsWith('.json.gz') || filePath.endsWith('.geojson.gz')) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      }
    },
  };
  const dataDirs = [
    path.join(process.cwd(), 'public', 'data'),
    path.join(distPath, 'data'),
  ];
  for (const dir of dataDirs) {
    if (fs.existsSync(dir)) {
      app.use('/data', express.static(dir, dataStaticOpts));
    }
  }
  app.use('/data', (_req, res) => {
    res.status(404).json({ error: 'Data bundle not found.' });
  });

  let cachedNwTransport: {
    filePath: string;
    mtimeMs: number;
    gzipped: Buffer;
    raw?: Buffer;
  } | null = null;

  const handleUkRoadsRequest = (req: express.Request, res: express.Response) => {
    const filePath = resolveBundledDataPath('uk-roads/manifest.json.gz');
    if (!filePath) {
      res.status(404).json({ ok: false, error: 'UK road network manifest bundle not found.' });
      return;
    }
    const stat = fs.statSync(filePath);
    if (
      !cachedNwTransport ||
      cachedNwTransport.filePath !== filePath ||
      cachedNwTransport.mtimeMs !== stat.mtimeMs
    ) {
      cachedNwTransport = {
        filePath,
        mtimeMs: stat.mtimeMs,
        gzipped: fs.readFileSync(filePath),
      };
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    const acceptEnc = String(req.headers['accept-encoding'] ?? '');
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(cachedNwTransport.gzipped);
    } else {
      if (!cachedNwTransport.raw) {
        cachedNwTransport.raw = zlib.gunzipSync(cachedNwTransport.gzipped);
      }
      res.send(cachedNwTransport.raw);
    }
  };

  app.get('/api/transport/uk-roads', handleUkRoadsRequest);
  app.get('/api/transport/northwest', handleUkRoadsRequest);

  app.get('/api/coverage/audit', (_req, res) => {
    const transportPath = resolveBundledDataPath('transport-audit.json');
    const transport = transportPath ? JSON.parse(fs.readFileSync(transportPath, 'utf8')) : null;
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ validation: null, transport });
  });

  registerTransitApiRoutes();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const indexHtmlPath = path.join(distPath, 'index.html');
    const rawIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : '';

    const resolveSafeOrigin = (req: express.Request): string | null => {
      const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
        .split(',')[0]
        .trim();
      const rawHost = forwardedHost || String(req.headers.host ?? '').trim();
      if (!rawHost || !/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
        return null;
      }
      const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const isLocal = rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
      const proto =
        forwardedProto === 'http' || forwardedProto === 'https'
          ? forwardedProto
          : isLocal
            ? 'http'
            : 'https';
      return `${proto}://${rawHost}`;
    };

    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      if (!rawIndexHtml) {
        res.sendFile(indexHtmlPath);
        return;
      }
      const origin = resolveSafeOrigin(req);
      let html = rawIndexHtml;
      if (origin) {
        html = html
          .replace(/content="\/og-preview\.jpg"/g, `content="${origin}/og-preview.jpg"`)
          .replace(
            '<meta property="og:type" content="website" />',
            `<link rel="canonical" href="${origin}/" />\n    <meta property="og:url" content="${origin}/" />\n    <meta property="og:type" content="website" />`
          );
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `BJStudio UK Transport Map running on port ${PORT} (${isProduction ? 'production' : 'development'})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start BJStudio UK Transport Map server:', err);
  process.exit(1);
});
