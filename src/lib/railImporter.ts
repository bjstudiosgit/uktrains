import fs from 'node:fs';
import readline from 'node:readline';
import yauzl from 'yauzl';
import {
  GREATER_MANCHESTER_BOUNDS,
  findGreaterManchesterArea,
  type GmAreaMatch,
  type LatLngPoint,
} from '../data/greaterManchesterBoundary.ts';
import {
  NATIONAL_RAIL_GTFS_URL,
  NATIONAL_RAIL_SOURCE_URL,
  getRailOperatorStyle,
  type CompactScheduledTrip,
  type OldhamTransitScheduleArchive,
  type TransitCalendarException,
  type TransitCalendarRule,
  type TransitRouteVariant,
  type TransitServiceRecord,
  type TransitStopRecord,
  type TransitStopServiceEntry,
  type TransitVariantStopRef,
} from './transitTypes.ts';

export interface RailNetworkDataset {
  meta: {
    importedAt: string;
    feedPublisherName: string;
    feedPublisherUrl: string;
    feedDate: string;
    timetableStartDate: string | null;
    timetableEndDate: string | null;
    sourceUrl: string;
    counts: {
      railStopsTotal: number;
      railStopsScheduled: number;
      railServices: number;
      railVariants: number;
      variantsWithPublishedGeometry: number;
      variantsMissingGeometry: number;
    };
  };
  stops: TransitStopRecord[];
  services: TransitServiceRecord[];
}

export interface RailImportBundle {
  dataset: RailNetworkDataset;
  schedule: OldhamTransitScheduleArchive;
}

interface RawRailStop {
  stopId: string;
  stopCode: string; // 3-letter CRS code (e.g. MAN, MCV, SPT, BON, GNF)
  name: string;
  lat: number;
  lng: number;
  inGm: boolean;
  inOldham: boolean;
  ward: GmAreaMatch | null;
}

interface RawRailRoute {
  routeId: string;
  agencyId: string;
  longName: string;
}

interface RawRailTrip {
  tripId: string;
  routeId: string;
  agencyId: string;
  serviceId: string;
  headsign: string;
  directionId: '0' | '1';
  shapeId: string;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function findGreaterManchesterWard(point: LatLngPoint): GmAreaMatch | null {
  return findGreaterManchesterArea(point);
}

function roundCoord(v: number): number {
  return Math.round(v * 100000) / 100000;
}

function parseGtfsTimeSec(raw: string | undefined): number {
  if (!raw) return -1;
  const trimmed = raw.trim();
  if (!trimmed) return -1;
  const parts = trimmed.split(':');
  if (parts.length < 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts.length >= 3 ? Number(parts[2]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return -1;
  if (h < 0 || m < 0 || m >= 60 || s < 0 || s >= 60) return -1;
  return Math.round(h * 3600 + m * 60 + s);
}

function simplifyPolyline(
  pts: Array<[number, number]>,
  toleranceMeters: number
): Array<[number, number]> {
  if (pts.length <= 2) return pts.map(([la, ln]) => [roundCoord(la), roundCoord(ln)]);

  const latScale = 111320;
  const lngScale = 111320 * Math.cos((53.48 * Math.PI) / 180);
  const tolSq = toleranceMeters * toleranceMeters;

  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end <= start + 1) continue;

    const ax = pts[start][1] * lngScale;
    const ay = pts[start][0] * latScale;
    const bx = pts[end][1] * lngScale;
    const by = pts[end][0] * latScale;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let maxIdx = -1;

    for (let i = start + 1; i < end; i++) {
      const px = pts[i][1] * lngScale;
      const py = pts[i][0] * latScale;
      let distSq: number;
      if (lenSq === 0) {
        distSq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      } else {
        let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const projX = ax + t * dx;
        const projY = ay + t * dy;
        distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
      }
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIdx = i;
      }
    }

    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) {
      out.push([roundCoord(pts[i][0]), roundCoord(pts[i][1])]);
    }
  }
  return out;
}

/**
 * Slices a national rail shape polyline to the contiguous sub-polyline spanning
 * from `startStop` to `endStop` (searching monotonically forward so out-and-back tracks match cleanly).
 */
function sliceShapeBetweenStops(
  rawCoords: Array<[number, number]>,
  stops: readonly TransitVariantStopRef[]
): Array<[number, number]> {
  if (rawCoords.length < 2 || stops.length < 2) return rawCoords;

  const latScale = 111320;
  const lngScale = 111320 * Math.cos((53.48 * Math.PI) / 180);

  const findClosestIdx = (lat: number, lng: number, fromIdx: number): number => {
    const sx = lng * lngScale;
    const sy = lat * latScale;
    let bestIdx = fromIdx;
    let bestSq = Infinity;
    for (let i = fromIdx; i < rawCoords.length; i++) {
      const dx = rawCoords[i][1] * lngScale - sx;
      const dy = rawCoords[i][0] * latScale - sy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) {
        bestSq = dSq;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const first = stops[0];
  const last = stops[stops.length - 1];
  const idxStart = findClosestIdx(first.lat, first.lng, 0);
  const idxEnd = findClosestIdx(last.lat, last.lng, idxStart);

  if (idxEnd <= idxStart + 1) {
    return rawCoords;
  }

  const sliceStart = Math.max(0, idxStart - 1);
  const sliceEnd = Math.min(rawCoords.length - 1, idxEnd + 1);
  return rawCoords.slice(sliceStart, sliceEnd + 1);
}

/**
 * Clips rail background geometry cleanly to a generous Greater Manchester regional envelope
 * so static rail tracks stay crisp around Greater Manchester without long spikes to London/Scotland.
 */
function clipRailPathToGmCorridor(
  fullPts: Array<[number, number]>
): Array<Array<[number, number]>> {
  if (fullPts.length < 2) return [];
  const south = GREATER_MANCHESTER_BOUNDS.south - 0.06;
  const north = GREATER_MANCHESTER_BOUNDS.north + 0.06;
  const west = GREATER_MANCHESTER_BOUNDS.west - 0.09;
  const east = GREATER_MANCHESTER_BOUNDS.east + 0.09;

  const isInside = (la: number, ln: number) =>
    la >= south && la <= north && ln >= west && ln <= east;

  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];

  for (let i = 0; i < fullPts.length; i++) {
    const pt = fullPts[i];
    if (isInside(pt[0], pt[1])) {
      if (current.length === 0 && i > 0) {
        current.push(fullPts[i - 1]);
      }
      current.push(pt);
    } else if (current.length > 0) {
      current.push(pt);
      if (current.length >= 2) {
        segments.push(simplifyPolyline(current, 14));
      }
      current = [];
    }
  }
  if (current.length >= 2) {
    segments.push(simplifyPolyline(current, 14));
  }
  return segments;
}

function projectStopsOntoPolyline(
  fullPath: Array<[number, number]>,
  stops: readonly TransitVariantStopRef[]
): number[] {
  if (fullPath.length < 2 || stops.length === 0) return [];

  const latScale = 111320;
  const lngScale = 111320 * Math.cos((53.48 * Math.PI) / 180);

  const nPts = fullPath.length;
  const cumDist = new Float64Array(nPts);
  for (let i = 1; i < nPts; i++) {
    const dy = (fullPath[i][0] - fullPath[i - 1][0]) * latScale;
    const dx = (fullPath[i][1] - fullPath[i - 1][1]) * lngScale;
    cumDist[i] = cumDist[i - 1] + Math.hypot(dx, dy);
  }
  const totalDist = cumDist[nPts - 1];
  if (totalDist <= 0) return stops.map(() => 0);

  const result: number[] = new Array(stops.length);
  let lastSegIdx = 0;
  let lastDistM = 0;

  for (let sIdx = 0; sIdx < stops.length; sIdx++) {
    const st = stops[sIdx];
    const sx = st.lng * lngScale;
    const sy = st.lat * latScale;

    let bestDistSq = Infinity;
    let bestAlongM = lastDistM;
    let bestSeg = lastSegIdx;
    let foundNear = false;

    for (let i = lastSegIdx; i < nPts - 1; i++) {
      const ax = fullPath[i][1] * lngScale;
      const ay = fullPath[i][0] * latScale;
      const bx = fullPath[i + 1][1] * lngScale;
      const by = fullPath[i + 1][0] * latScale;
      const dx = bx - ax;
      const dy = by - ay;
      const segLenSq = dx * dx + dy * dy;

      let t = 0;
      if (segLenSq > 0) {
        t = ((sx - ax) * dx + (sy - ay) * dy) / segLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const px = ax + t * dx;
      const py = ay + t * dy;
      const dSq = (sx - px) * (sx - px) + (sy - py) * (sy - py);
      const alongM = cumDist[i] + t * (cumDist[i + 1] - cumDist[i]);

      if (alongM + 1 < lastDistM) continue;

      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestAlongM = Math.max(lastDistM, alongM);
        bestSeg = i;
        if (dSq <= 400 * 400) {
          foundNear = true;
        }
      } else if (foundNear && alongM - bestAlongM > 3500) {
        break;
      }
    }

    lastSegIdx = bestSeg;
    lastDistM = Math.min(totalDist, Math.max(lastDistM, bestAlongM));
    result[sIdx] = Math.round(lastDistM);
  }

  return result;
}

function streamZipCsvEntry(
  zipPath: string,
  entryName: string,
  onRow: (row: Record<string, string>) => void
): Promise<{ found: boolean; lastModIso: string | null }> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) return reject(err || new Error(`Could not open ZIP: ${zipPath}`));
      let found = false;
      let lastModIso: string | null = null;
      const targetLower = entryName.toLowerCase();

      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        const baseName = entry.fileName.split('/').pop()?.toLowerCase() ?? '';
        if (baseName === targetLower) {
          found = true;
          try {
            const dt = entry.getLastModDate();
            if (dt && Number.isFinite(dt.getTime())) {
              lastModIso = dt.toISOString().slice(0, 10);
            }
          } catch {
            // ignore
          }
          zipfile.openReadStream(entry, (err2, stream) => {
            if (err2 || !stream) return reject(err2 || new Error(`Failed reading ${entryName}`));
            const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
            let headers: string[] | null = null;
            rl.on('line', (line) => {
              if (!line) return;
              if (!headers) {
                headers = parseCsvLine(line.replace(/^\uFEFF/, '')).map((h) => h.trim());
                return;
              }
              const cols = parseCsvLine(line);
              const obj: Record<string, string> = {};
              for (let i = 0; i < headers.length; i++) {
                obj[headers[i]] = cols[i] ?? '';
              }
              onRow(obj);
            });
            rl.on('close', () => {
              zipfile.close();
              resolve({ found, lastModIso });
            });
            rl.on('error', reject);
          });
        } else {
          zipfile.readEntry();
        }
      });

      zipfile.on('end', () => {
        if (!found) resolve({ found: false, lastModIso: null });
      });
      zipfile.on('error', reject);
    });
  });
}

/**
 * Builds the Greater Manchester National Rail dataset and compact timetable archive from
 * a GB National Rail GTFS ZIP (all heavy rail `route_type=2` services calling at any of
 * Greater Manchester's 92 railway stations, with exact railway track geometry from shapes.txt).
 */
export async function buildGreaterManchesterRailBundle(input: {
  gtfsZipPath: string;
  minActiveDateYmd?: string; // e.g. '20261101' to drop expired historical timetables
  feedDateOverride?: string | null;
}): Promise<RailImportBundle> {
  const { gtfsZipPath, minActiveDateYmd = '20261101', feedDateOverride } = input;
  if (!fs.existsSync(gtfsZipPath)) {
    throw new Error(`National Rail GTFS ZIP not found at ${gtfsZipPath}`);
  }

  // 1. feed_info.txt
  let feedPublisherName = 'National Rail';
  let feedPublisherUrl = NATIONAL_RAIL_SOURCE_URL;
  const feedInfoRes = await streamZipCsvEntry(gtfsZipPath, 'feed_info.txt', (r) => {
    if (r.feed_publisher_name) feedPublisherName = r.feed_publisher_name.trim();
    if (r.feed_publisher_url) feedPublisherUrl = r.feed_publisher_url.trim();
  });

  // 2. agency.txt
  const agencies = new Map<string, string>();
  await streamZipCsvEntry(gtfsZipPath, 'agency.txt', (r) => {
    if (r.agency_id && r.agency_name) {
      agencies.set(r.agency_id.trim(), r.agency_name.trim());
    }
  });

  // 3. calendar.txt & calendar_dates.txt (keep active calendars from minActiveDateYmd onward)
  const calendarRuleByServiceId = new Map<string, TransitCalendarRule>();
  const validCalServices = new Set<string>();
  await streamZipCsvEntry(gtfsZipPath, 'calendar.txt', (r) => {
    const sid = r.service_id?.trim();
    const start = r.start_date?.trim();
    const end = r.end_date?.trim();
    if (!sid || !start || !end) return;
    if (end < minActiveDateYmd) return;
    const daysMask =
      (r.monday?.trim() === '1' ? 1 : 0) |
      (r.tuesday?.trim() === '1' ? 2 : 0) |
      (r.wednesday?.trim() === '1' ? 4 : 0) |
      (r.thursday?.trim() === '1' ? 8 : 0) |
      (r.friday?.trim() === '1' ? 16 : 0) |
      (r.saturday?.trim() === '1' ? 32 : 0) |
      (r.sunday?.trim() === '1' ? 64 : 0);
    calendarRuleByServiceId.set(sid, {
      serviceId: `nr:${sid}`,
      daysMask,
      startDate: start,
      endDate: end,
    });
    validCalServices.add(sid);
  });

  const allCalendarExceptions: TransitCalendarException[] = [];
  await streamZipCsvEntry(gtfsZipPath, 'calendar_dates.txt', (r) => {
    const sid = r.service_id?.trim();
    const dt = r.date?.trim();
    const exc = Number(r.exception_type?.trim());
    if (!sid || !dt || (exc !== 1 && exc !== 2)) return;
    if (dt < minActiveDateYmd && !validCalServices.has(sid)) return;
    if (exc === 1 && dt >= minActiveDateYmd) validCalServices.add(sid);
    allCalendarExceptions.push({
      serviceId: `nr:${sid}`,
      date: dt,
      exceptionType: exc,
    });
  });

  // 4. routes.txt (National Rail heavy rail: route_type === '2')
  const railRoutes = new Map<string, RawRailRoute>();
  await streamZipCsvEntry(gtfsZipPath, 'routes.txt', (r) => {
    if (r.route_type?.trim() !== '2') return;
    const rid = r.route_id?.trim();
    const aid = r.agency_id?.trim();
    if (!rid || !aid) return;
    railRoutes.set(rid, {
      routeId: rid,
      agencyId: aid,
      longName: (r.route_long_name || r.route_short_name || aid).trim(),
    });
  });

  // 5. stops.txt — identify all Greater Manchester railway stations + keep all UK stations for gateway endpoints
  const railStops = new Map<string, RawRailStop>();
  const gmStopIds = new Set<string>();
  const stopsMeta = await streamZipCsvEntry(gtfsZipPath, 'stops.txt', (r) => {
    const lat = Number(r.stop_lat);
    const lng = Number(r.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const stopId = r.stop_id?.trim();
    if (!stopId) return;
    const stopCode = (r.stop_code || '').trim().toUpperCase();
    const ward = findGreaterManchesterWard({ lat, lng });
    const inGm = ward !== null;
    const inOldham = inGm && ward!.district === 'Oldham';
    railStops.set(stopId, {
      stopId,
      stopCode,
      name: (r.stop_name || stopId).trim(),
      lat,
      lng,
      inGm,
      inOldham,
      ward,
    });
    if (inGm) gmStopIds.add(stopId);
  });

  // 6. trips.txt — collect active heavy rail trips
  const candidateTrips = new Map<string, RawRailTrip>();
  await streamZipCsvEntry(gtfsZipPath, 'trips.txt', (r) => {
    const rid = r.route_id?.trim();
    const route = rid ? railRoutes.get(rid) : undefined;
    if (!rid || !route) return;
    const sid = r.service_id?.trim();
    if (!sid || !validCalServices.has(sid)) return;
    const tid = r.trip_id?.trim();
    if (!tid) return;
    candidateTrips.set(tid, {
      tripId: tid,
      routeId: rid,
      agencyId: route.agencyId,
      serviceId: sid,
      headsign: (r.trip_headsign ?? '').trim(),
      directionId: r.direction_id?.trim() === '1' ? '1' : '0',
      shapeId: (r.shape_id ?? '').trim(),
    });
  });

  // 7. Pass 1 over stop_times.txt: identify trips calling at >= 1 Greater Manchester station
  const gmTripIds = new Set<string>();
  await streamZipCsvEntry(gtfsZipPath, 'stop_times.txt', (r) => {
    const tid = r.trip_id?.trim();
    if (!tid || gmTripIds.has(tid) || !candidateTrips.has(tid)) return;
    const sid = r.stop_id?.trim();
    if (sid && gmStopIds.has(sid)) {
      gmTripIds.add(tid);
    }
  });

  // 8. Pass 2 over stop_times.txt: collect full ordered stop times for GM-serving trips
  const tripStopSequences = new Map<
    string,
    Array<{ seq: number; stopId: string; arrSec: number; depSec: number }>
  >();
  await streamZipCsvEntry(gtfsZipPath, 'stop_times.txt', (r) => {
    const tid = r.trip_id?.trim();
    if (!tid || !gmTripIds.has(tid)) return;
    const sid = r.stop_id?.trim();
    const seq = Number(r.stop_sequence);
    if (!sid || !Number.isFinite(seq)) return;
    let list = tripStopSequences.get(tid);
    if (!list) {
      list = [];
      tripStopSequences.set(tid, list);
    }
    list.push({
      seq,
      stopId: sid,
      arrSec: parseGtfsTimeSec(r.arrival_time),
      depSec: parseGtfsTimeSec(r.departure_time),
    });
  });

  // 9. Trim each trip to [firstGm - 1 .. lastGm + 1] while preserving true end-to-end destination,
  //    and group by Train Operating Company (`train:NT`, `train:TP`, `train:VT`, `train:XC`, `train:EM`, `train:AW`)
  interface RailVariantAcc {
    serviceKey: string;
    agencyId: string;
    directionId: '0' | '1';
    stopIds: string[];
    tripCount: number;
    originCounts: Map<string, number>;
    destCounts: Map<string, number>;
    shapeCounts: Map<string, number>;
  }

  interface TrimmedTripData {
    trip: RawRailTrip;
    patternKey: string;
    ultimateDestination: string;
    trimmedRows: Array<{ seq: number; stopId: string; arrSec: number; depSec: number }>;
  }

  const variantByPatternKey = new Map<string, RailVariantAcc>();
  const trimmedTrips: TrimmedTripData[] = [];
  const gmStopsServed = new Set<string>();

  let timetableStartDate: string | null = null;
  let timetableEndDate: string | null = null;

  for (const tid of gmTripIds) {
    const trip = candidateTrips.get(tid);
    const fullStops = tripStopSequences.get(tid);
    if (!trip || !fullStops || fullStops.length < 2) continue;

    fullStops.sort((a, b) => a.seq - b.seq);
    const validFull = fullStops.filter((row) => railStops.has(row.stopId));
    if (validFull.length < 2) continue;

    let firstGm = -1;
    let lastGm = -1;
    for (let i = 0; i < validFull.length; i++) {
      if (gmStopIds.has(validFull[i].stopId)) {
        if (firstGm === -1) firstGm = i;
        lastGm = i;
        gmStopsServed.add(validFull[i].stopId);
      }
    }
    if (firstGm === -1) continue;

    const trimStart = Math.max(0, firstGm - 1);
    const trimEnd = Math.min(validFull.length - 1, lastGm + 1);
    const trimmedRows = validFull.slice(trimStart, trimEnd + 1);
    if (trimmedRows.length < 2) continue;

    const ultimateOrigin = railStops.get(validFull[0].stopId)?.name ?? '';
    const ultimateDestination =
      trip.headsign || railStops.get(validFull[validFull.length - 1].stopId)?.name || '';

    const cal = calendarRuleByServiceId.get(trip.serviceId);
    if (cal) {
      if (!timetableStartDate || cal.startDate < timetableStartDate) timetableStartDate = cal.startDate;
      if (!timetableEndDate || cal.endDate > timetableEndDate) timetableEndDate = cal.endDate;
    }

    const serviceKey = `train:${trip.agencyId}`;
    const orderedStopIds = trimmedRows.map((r) => r.stopId);
    const patternKey = `${serviceKey}|${trip.directionId}|${orderedStopIds.join(',')}`;

    let acc = variantByPatternKey.get(patternKey);
    if (!acc) {
      acc = {
        serviceKey,
        agencyId: trip.agencyId,
        directionId: trip.directionId,
        stopIds: orderedStopIds,
        tripCount: 0,
        originCounts: new Map<string, number>(),
        destCounts: new Map<string, number>(),
        shapeCounts: new Map<string, number>(),
      };
      variantByPatternKey.set(patternKey, acc);
    }
    acc.tripCount += 1;
    if (ultimateOrigin) {
      acc.originCounts.set(ultimateOrigin, (acc.originCounts.get(ultimateOrigin) ?? 0) + 1);
    }
    if (ultimateDestination) {
      acc.destCounts.set(ultimateDestination, (acc.destCounts.get(ultimateDestination) ?? 0) + 1);
    }
    if (trip.shapeId) {
      acc.shapeCounts.set(trip.shapeId, (acc.shapeCounts.get(trip.shapeId) ?? 0) + 1);
    }

    trimmedTrips.push({
      trip,
      patternKey,
      ultimateDestination,
      trimmedRows,
    });
  }

  // Pick canonical shape_id per variant
  const neededShapeIds = new Set<string>();
  const variantPrimaryShape = new Map<string, string | null>();
  for (const [pKey, acc] of variantByPatternKey.entries()) {
    let bestShape: string | null = null;
    let bestCnt = -1;
    for (const [sh, cnt] of acc.shapeCounts.entries()) {
      if (cnt > bestCnt) {
        bestCnt = cnt;
        bestShape = sh;
      }
    }
    variantPrimaryShape.set(pKey, bestShape);
    if (bestShape) neededShapeIds.add(bestShape);
  }

  // 10. Stream shapes.txt ONCE for only the needed GM rail shape_ids
  const shapePointsById = new Map<string, Array<{ seq: number; lat: number; lng: number }>>();
  await streamZipCsvEntry(gtfsZipPath, 'shapes.txt', (r) => {
    const sh = r.shape_id?.trim();
    if (!sh || !neededShapeIds.has(sh)) return;
    const lat = Number(r.shape_pt_lat);
    const lng = Number(r.shape_pt_lon);
    const seq = Number(r.shape_pt_sequence);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(seq)) return;
    let arr = shapePointsById.get(sh);
    if (!arr) {
      arr = [];
      shapePointsById.set(sh, arr);
    }
    arr.push({ seq, lat, lng });
  });

  const sortedShapeCoords = new Map<string, Array<[number, number]>>();
  for (const [sh, pts] of shapePointsById.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    sortedShapeCoords.set(
      sh,
      pts.map((p) => [p.lat, p.lng])
    );
  }

  // 11. Build final rail TransitRouteVariants & TransitServiceRecords (grouped by TOC)
  const accsByService = new Map<string, Array<[string, RailVariantAcc]>>();
  for (const entry of variantByPatternKey.entries()) {
    const sKey = entry[1].serviceKey;
    let list = accsByService.get(sKey);
    if (!list) {
      list = [];
      accsByService.set(sKey, list);
    }
    list.push(entry);
  }

  let variantsWithPublishedGeometry = 0;
  let variantsMissingGeometry = 0;
  const variantByPatternResolved = new Map<string, TransitRouteVariant>();
  const stopServiceEntriesByStopId = new Map<string, Map<string, TransitStopServiceEntry>>();
  const services: TransitServiceRecord[] = [];

  for (const [serviceKey, accEntries] of accsByService.entries()) {
    const agencyId = accEntries[0][1].agencyId;
    const opStyle = getRailOperatorStyle(agencyId);
    const agencyName = agencies.get(agencyId) || opStyle.fullName;

    accEntries.sort((a, b) => b[1].tripCount - a[1].tripCount);

    const builtVariants: TransitRouteVariant[] = [];
    const wardCodeSet = new Set<string>();
    const destSet = new Set<string>();
    let totalTrips = 0;
    let hasMissingGeometryVariant = false;

    let vCounter = 0;
    for (const [pKey, acc] of accEntries) {
      vCounter += 1;
      const variantId = `${serviceKey}:d${acc.directionId}:v${vCounter}`;

      const orderedStopRefs: TransitVariantStopRef[] = [];
      for (let i = 0; i < acc.stopIds.length; i++) {
        const rs = railStops.get(acc.stopIds[i]);
        if (!rs) continue;
        if (rs.ward) wardCodeSet.add(rs.ward.wardCode);
        orderedStopRefs.push({
          seq: i + 1,
          stopId: rs.stopId,
          name: rs.name,
          indicator: rs.stopCode || null,
          lat: roundCoord(rs.lat),
          lng: roundCoord(rs.lng),
          inOldham: rs.inOldham,
          ward: rs.ward?.wardName ?? null,
        });
      }
      if (orderedStopRefs.length < 2) continue;

      let dominantOrigin = orderedStopRefs[0].name;
      let maxOrig = -1;
      for (const [orig, cnt] of acc.originCounts.entries()) {
        if (cnt > maxOrig) {
          maxOrig = cnt;
          dominantOrigin = orig;
        }
      }

      let dominantDest = orderedStopRefs[orderedStopRefs.length - 1].name;
      let maxDest = -1;
      for (const [dest, cnt] of acc.destCounts.entries()) {
        if (cnt > maxDest) {
          maxDest = cnt;
          dominantDest = dest;
        }
      }

      const directionLabel = acc.directionId === '0' ? 'Outbound' : 'Inbound';
      const shapeId = variantPrimaryShape.get(pKey) ?? null;
      const rawShape = shapeId ? sortedShapeCoords.get(shapeId) : undefined;
      const slicedRaw = rawShape && rawShape.length >= 2 ? sliceShapeBetweenStops(rawShape, orderedStopRefs) : null;
      const hasPublishedGeometry = slicedRaw !== null && slicedRaw.length >= 2;
      if (hasPublishedGeometry) variantsWithPublishedGeometry += 1;
      else {
        variantsMissingGeometry += 1;
        hasMissingGeometryVariant = true;
      }

      const fullPath = slicedRaw ? simplifyPolyline(slicedRaw, 18) : [];
      const localSegments = fullPath.length >= 2 ? clipRailPathToGmCorridor(fullPath) : [];
      const stopShapeDistancesM =
        fullPath.length >= 2 ? projectStopsOntoPolyline(fullPath, orderedStopRefs) : undefined;

      const built: TransitRouteVariant = {
        variantId,
        serviceId: serviceKey,
        serviceCode: agencyId,
        mode: 'train',
        directionId: acc.directionId,
        directionLabel,
        origin: dominantOrigin,
        destination: dominantDest,
        headsign: dominantDest,
        tripCount: acc.tripCount,
        crossesOldhamBoundary: false,
        hasPublishedGeometry,
        geometrySource: hasPublishedGeometry ? 'gtfs_shapes' : 'missing',
        shapeId,
        localSegments,
        fullPath,
        stopShapeDistancesM,
        stops: orderedStopRefs,
      };
      builtVariants.push(built);
      variantByPatternResolved.set(pKey, built);

      totalTrips += acc.tripCount;
      if (dominantDest) destSet.add(dominantDest);

      // Register onto every Greater Manchester railway station served
      for (const sid of acc.stopIds) {
        if (!gmStopIds.has(sid)) continue;
        let stopMap = stopServiceEntriesByStopId.get(sid);
        if (!stopMap) {
          stopMap = new Map<string, TransitStopServiceEntry>();
          stopServiceEntriesByStopId.set(sid, stopMap);
        }
        const entryKey = `${serviceKey}|${dominantDest}`;
        const existing = stopMap.get(entryKey);
        if (!existing) {
          stopMap.set(entryKey, {
            serviceId: serviceKey,
            serviceCode: agencyId,
            mode: 'train',
            directionId: acc.directionId,
            directionLabel,
            destination: dominantDest,
            variantId,
            tripCount: acc.tripCount,
          });
        } else {
          existing.tripCount += acc.tripCount;
        }
      }
    }

    if (builtVariants.length > 0) {
      services.push({
        serviceId: serviceKey,
        serviceCode: agencyId,
        routeLongName: agencyName,
        mode: 'train',
        operators: [agencyName],
        wardCodes: Array.from(wardCodeSet).sort(),
        crossesOldhamBoundary: false,
        hasMissingGeometryVariant,
        totalTrips,
        destinations: Array.from(destSet).sort(),
        variants: builtVariants,
      });
    }
  }

  services.sort((a, b) => b.totalTrips - a.totalTrips || a.serviceCode.localeCompare(b.serviceCode));

  // 12. Build Greater Manchester railway stations list
  const stops: TransitStopRecord[] = [];
  for (const sid of gmStopIds) {
    const rs = railStops.get(sid);
    if (!rs || !rs.ward) continue;
    const svcMap = stopServiceEntriesByStopId.get(sid);
    const stopServices = svcMap
      ? Array.from(svcMap.values()).sort(
          (a, b) => b.tripCount - a.tripCount || a.serviceCode.localeCompare(b.serviceCode)
        )
      : [];
    stops.push({
      id: rs.stopId,
      gtfsStopId: rs.stopId,
      atcoCode: rs.stopId,
      naptanCode: rs.stopCode || null,
      name: rs.name,
      indicator: rs.stopCode || null,
      bearing: null,
      street: null,
      locality: rs.ward.district,
      mode: 'train',
      stopType: 'RLY',
      lat: roundCoord(rs.lat),
      lng: roundCoord(rs.lng),
      wardCode: rs.ward.wardCode,
      ward: rs.ward.wardName,
      district: rs.ward.district,
      hasScheduledService: stopServices.length > 0 && gmStopsServed.has(sid),
      source: 'gtfs_only',
      services: stopServices,
    });
  }
  stops.sort((a, b) => a.name.localeCompare(b.name));

  // 13. Build compact per-trip schedule archive
  const usedGtfsServiceIds = new Set<string>();
  const compactTrips: CompactScheduledTrip[] = [];

  for (const item of trimmedTrips) {
    const variant = variantByPatternResolved.get(item.patternKey);
    if (!variant) continue;
    const validRows = item.trimmedRows;
    if (validRows.length !== variant.stops.length || validRows.length < 2) continue;

    usedGtfsServiceIds.add(item.trip.serviceId);

    let hasValidTimings = true;
    const firstArr = validRows[0].arrSec >= 0 ? validRows[0].arrSec : validRows[0].depSec;
    const lastDep =
      validRows[validRows.length - 1].depSec >= 0
        ? validRows[validRows.length - 1].depSec
        : validRows[validRows.length - 1].arrSec;
    if (firstArr < 0 || lastDep < 0 || lastDep < firstArr) {
      hasValidTimings = false;
    }

    const arrDeltas: number[] = [];
    const dwells: Array<[number, number]> = [];
    let prevArr = firstArr;

    for (let i = 0; i < validRows.length; i++) {
      const r = validRows[i];
      const a = r.arrSec >= 0 ? r.arrSec : r.depSec;
      const d = r.depSec >= 0 ? r.depSec : r.arrSec;
      if (a < 0 || d < 0 || d < a) {
        hasValidTimings = false;
      }
      if (i > 0) {
        if (a < 0 || prevArr < 0 || a < prevArr) {
          hasValidTimings = false;
          arrDeltas.push(-1);
        } else {
          arrDeltas.push(a - prevArr);
        }
      }
      if (a >= 0 && d > a) {
        dwells.push([i, d - a]);
      }
      if (a >= 0) prevArr = a;
    }

    compactTrips.push({
      tripId: `nr:${item.trip.tripId}`,
      gtfsServiceId: `nr:${item.trip.serviceId}`,
      variantId: variant.variantId,
      serviceId: variant.serviceId,
      serviceCode: variant.serviceCode,
      mode: 'train',
      directionLabel: variant.directionLabel,
      destination: item.ultimateDestination || variant.destination,
      arr0Sec: firstArr,
      endSec: lastDep,
      arrDeltas,
      dwells,
      hasValidTimings,
      hasPublishedGeometry: variant.hasPublishedGeometry,
    });
  }

  compactTrips.sort((a, b) => a.arr0Sec - b.arr0Sec || a.tripId.localeCompare(b.tripId));

  const usedCalendars: TransitCalendarRule[] = [];
  for (const sid of usedGtfsServiceIds) {
    const rule = calendarRuleByServiceId.get(sid);
    if (rule) usedCalendars.push(rule);
  }
  const usedPrefixedIds = new Set(Array.from(usedGtfsServiceIds, (s) => `nr:${s}`));
  const usedExceptions = allCalendarExceptions.filter((e) => usedPrefixedIds.has(e.serviceId));

  const feedDate =
    feedDateOverride ||
    feedInfoRes.lastModIso ||
    stopsMeta.lastModIso ||
    new Date().toISOString().slice(0, 10);
  const generatedAt = new Date().toISOString();

  const dataset: RailNetworkDataset = {
    meta: {
      importedAt: generatedAt,
      feedPublisherName,
      feedPublisherUrl,
      feedDate,
      timetableStartDate,
      timetableEndDate,
      sourceUrl: NATIONAL_RAIL_GTFS_URL,
      counts: {
        railStopsTotal: stops.length,
        railStopsScheduled: stops.filter((s) => s.hasScheduledService).length,
        railServices: services.length,
        railVariants: services.reduce((sum, s) => sum + s.variants.length, 0),
        variantsWithPublishedGeometry,
        variantsMissingGeometry,
      },
    },
    stops,
    services,
  };

  const schedule: OldhamTransitScheduleArchive = {
    generatedAt,
    feedDate,
    timetableStartDate,
    timetableEndDate,
    calendars: usedCalendars,
    exceptions: usedExceptions,
    trips: compactTrips,
  };

  return { dataset, schedule };
}
