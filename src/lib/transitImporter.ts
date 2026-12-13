import fs from 'node:fs';
import readline from 'node:readline';
import yauzl from 'yauzl';
import {
  GREATER_MANCHESTER_BOUNDS,
  GREATER_MANCHESTER_TOWNS,
  findGreaterManchesterArea,
  isPointInGreaterManchester,
  type GmAreaMatch,
  type LatLngPoint,
} from '../data/greaterManchesterBoundary.ts';
import {
  DFT_NAPTAN_DOWNLOAD_URL,
  TFGM_GTFS_URL,
  TFGM_TXC_URL,
  type CompactScheduledTrip,
  type OldhamTransitDataset,
  type OldhamTransitScheduleArchive,
  type TransitCalendarException,
  type TransitCalendarRule,
  type TransitGeometrySource,
  type TransitMode,
  type TransitRouteVariant,
  type TransitServiceRecord,
  type TransitStopRecord,
  type TransitStopServiceEntry,
  type TransitVariantStopRef,
} from './transitTypes.ts';

export interface TransitImportBundle {
  dataset: OldhamTransitDataset;
  schedule: OldhamTransitScheduleArchive;
}

export interface TransitImportInput {
  gtfsZipPath: string;
  txcZipPath?: string | null;
  naptanCsvPaths?: string[];
  importMode: 'official_fetch' | 'uploaded_zip' | 'bundled_official';
  feedDateOverride?: string | null;
}

interface RawGtfsStop {
  stopId: string;
  stopCode: string;
  name: string;
  lat: number;
  lng: number;
  inOldham: boolean;
  ward: GmAreaMatch | null;
}

interface RawGtfsRoute {
  routeId: string;
  agencyId: string;
  shortName: string;
  longName: string;
  mode: TransitMode;
}

interface RawGtfsTrip {
  tripId: string;
  routeId: string;
  serviceId: string;
  headsign: string;
  directionId: '0' | '1';
  shapeId: string;
}

interface RawNaptanStop {
  atcoCode: string;
  naptanCode: string | null;
  commonName: string;
  shortCommonName: string | null;
  indicator: string | null;
  bearing: string | null;
  street: string | null;
  locality: string | null;
  lat: number;
  lng: number;
  stopType: string;
  status: string;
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

function isPointInsideGreaterManchesterWithBuffer(lat: number, lng: number): boolean {
  if (
    lat < GREATER_MANCHESTER_BOUNDS.south - 0.005 ||
    lat > GREATER_MANCHESTER_BOUNDS.north + 0.005 ||
    lng < GREATER_MANCHESTER_BOUNDS.west - 0.008 ||
    lng > GREATER_MANCHESTER_BOUNDS.east + 0.008
  ) {
    return false;
  }
  return isPointInGreaterManchester({ lat, lng });
}

function roundCoord(v: number): number {
  return Math.round(v * 100000) / 100000;
}

/**
 * Douglas-Peucker polyline simplification in approximate metres at Oldham's latitude (53.54°N).
 */
function simplifyPolyline(
  pts: Array<[number, number]>,
  toleranceMeters: number
): Array<[number, number]> {
  if (pts.length <= 2) return pts.map(([la, ln]) => [roundCoord(la), roundCoord(ln)]);

  const latScale = 111320;
  const lngScale = 111320 * Math.cos((53.54 * Math.PI) / 180);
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
 * Parses GTFS HH:MM:SS (supporting >= 24:00:00 for after-midnight service) to integer seconds.
 * Returns -1 if empty or invalid.
 */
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

/**
 * Projects ordered variant stops monotonically onto a published route polyline (`fullPath`)
 * returning cumulative distance in metres along `fullPath` for each stop.
 */
function projectStopsOntoPolyline(
  fullPath: Array<[number, number]>,
  stops: readonly TransitVariantStopRef[]
): number[] {
  if (fullPath.length < 2 || stops.length === 0) return [];

  const latScale = 111320;
  const lngScale = 111320 * Math.cos((53.54 * Math.PI) / 180);

  // Build cumulative distances along fullPath segments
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

    // Search forward from lastSegIdx; prefer nearby match within 180m before searching farther
    // so looping / out-and-back routes match the current leg rather than the return leg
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
        if (dSq <= 160 * 160) {
          foundNear = true;
        }
      } else if (foundNear && alongM - bestAlongM > 1400) {
        // Once we've found a close match on the current leg and moved >1.4km past it, stop searching
        break;
      }
    }

    lastSegIdx = bestSeg;
    lastDistM = Math.min(totalDist, Math.max(lastDistM, bestAlongM));
    result[sIdx] = Math.round(lastDistM);
  }

  return result;
}

/**
 * Extracts Greater Manchester polyline segments from a cross-county route polyline, keeping one
 * boundary transition vertex on each side so clipped routes reach the GM border cleanly.
 */
function clipPathToGreaterManchester(
  fullPts: Array<[number, number]>
): Array<Array<[number, number]>> {
  if (fullPts.length < 2) return [];
  const insideFlags = fullPts.map(([lat, lng]) =>
    isPointInsideGreaterManchesterWithBuffer(lat, lng)
  );
  const segments: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];

  for (let i = 0; i < fullPts.length; i++) {
    const inside = insideFlags[i];
    if (inside) {
      if (current.length === 0 && i > 0) {
        const prev = fullPts[i - 1];
        const curr = fullPts[i];
        current.push([(prev[0] + curr[0]) / 2, (prev[1] + curr[1]) / 2]);
      }
      current.push(fullPts[i]);
    } else if (current.length > 0) {
      const prev = fullPts[i - 1];
      const curr = fullPts[i];
      current.push([(prev[0] + curr[0]) / 2, (prev[1] + curr[1]) / 2]);
      if (current.length >= 2) {
        segments.push(simplifyPolyline(current, 16));
      }
      current = [];
    }
  }

  if (current.length >= 2) {
    segments.push(simplifyPolyline(current, 16));
  }
  return segments;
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
            // ignore date parse error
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

async function readNaptanCsvFile(
  csvPath: string,
  byAtco: Map<string, RawNaptanStop>
): Promise<void> {
  if (!fs.existsSync(csvPath)) return;
  const stream = fs.createReadStream(csvPath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let headers: string[] | null = null;
  let idxAtco = -1;
  let idxNaptan = -1;
  let idxCommon = -1;
  let idxShort = -1;
  let idxInd = -1;
  let idxBearing = -1;
  let idxStreet = -1;
  let idxLocality = -1;
  let idxLat = -1;
  let idxLng = -1;
  let idxStopType = -1;
  let idxStatus = -1;

  for await (const line of rl) {
    if (!line) continue;
    if (!headers) {
      headers = parseCsvLine(line.replace(/^\uFEFF/, '')).map((h) => h.trim());
      idxAtco = headers.indexOf('ATCOCode');
      idxNaptan = headers.indexOf('NaptanCode');
      idxCommon = headers.indexOf('CommonName');
      idxShort = headers.indexOf('ShortCommonName');
      idxInd = headers.indexOf('Indicator');
      idxBearing = headers.indexOf('Bearing');
      idxStreet = headers.indexOf('Street');
      idxLocality = headers.indexOf('LocalityName');
      idxLat = headers.indexOf('Latitude');
      idxLng = headers.indexOf('Longitude');
      idxStopType = headers.indexOf('StopType');
      idxStatus = headers.indexOf('Status');
      continue;
    }
    if (idxAtco < 0 || idxLat < 0 || idxLng < 0) continue;
    const cols = parseCsvLine(line);
    const atco = (cols[idxAtco] ?? '').trim();
    if (!atco) continue;
    const lat = Number(cols[idxLat]);
    const lng = Number(cols[idxLng]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    // Keep records inside/near Greater Manchester (buses + Metrolink platforms 9400ZZMA*)
    const nearGm =
      lat >= GREATER_MANCHESTER_BOUNDS.south - 0.03 &&
      lat <= GREATER_MANCHESTER_BOUNDS.north + 0.03 &&
      lng >= GREATER_MANCHESTER_BOUNDS.west - 0.04 &&
      lng <= GREATER_MANCHESTER_BOUNDS.east + 0.04;
    const isMetrolinkAtco = atco.toUpperCase().startsWith('9400ZZMA');

    if (!nearGm && !isMetrolinkAtco) continue;

    byAtco.set(atco, {
      atcoCode: atco,
      naptanCode: (cols[idxNaptan] ?? '').trim() || null,
      commonName: (cols[idxCommon] ?? '').trim(),
      shortCommonName: (cols[idxShort] ?? '').trim() || null,
      indicator: (cols[idxInd] ?? '').trim() || null,
      bearing: (cols[idxBearing] ?? '').trim() || null,
      street: (cols[idxStreet] ?? '').trim() || null,
      locality: (cols[idxLocality] ?? '').trim() || null,
      lat,
      lng,
      stopType: (cols[idxStopType] ?? '').trim(),
      status: (cols[idxStatus] ?? '').trim().toLowerCase(),
    });
  }
}

/**
 * Optional TransXChange XML fallback extractor: collects published RouteLink tracks
 * keyed by `fromAtco->toAtco` only for stop pairs needed by variants lacking GTFS shapes.
 */
function extractTxcFallbackTracks(
  txcZipPath: string,
  neededPairs: Set<string>
): Promise<Map<string, Array<[number, number]>>> {
  return new Promise((resolve, reject) => {
    const tracks = new Map<string, Array<[number, number]>>();
    if (neededPairs.size === 0 || !fs.existsSync(txcZipPath)) {
      resolve(tracks);
      return;
    }

    yauzl.open(txcZipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) return reject(err || new Error('Failed opening TransXChange ZIP'));
      const linkRegex = /<RouteLink\b[^>]*>([\s\S]*?)<\/RouteLink>/g;
      const fromRegex = /<From>[\s\S]*?<StopPointRef>([^<]+)<\/StopPointRef>/;
      const toRegex = /<To>[\s\S]*?<StopPointRef>([^<]+)<\/StopPointRef>/;
      const locRegex =
        /<Location\b[^>]*>[\s\S]*?<Longitude>([^<]+)<\/Longitude>[\s\S]*?<Latitude>([^<]+)<\/Latitude>[\s\S]*?<\/Location>/g;

      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        if (!entry.fileName.toLowerCase().endsWith('.xml') || tracks.size >= neededPairs.size) {
          zipfile.readEntry();
          return;
        }
        zipfile.openReadStream(entry, (err2, stream) => {
          if (err2 || !stream) {
            zipfile.readEntry();
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (c: Buffer) => chunks.push(c));
          stream.on('end', () => {
            const xml = Buffer.concat(chunks).toString('utf8');
            let match: RegExpExecArray | null;
            while ((match = linkRegex.exec(xml)) !== null) {
              const block = match[1];
              const fromM = fromRegex.exec(block);
              const toM = toRegex.exec(block);
              if (!fromM || !toM) continue;
              const pairKey = `${fromM[1].trim()}->${toM[1].trim()}`;
              if (!neededPairs.has(pairKey) || tracks.has(pairKey)) continue;

              const pts: Array<[number, number]> = [];
              let lm: RegExpExecArray | null;
              locRegex.lastIndex = 0;
              while ((lm = locRegex.exec(block)) !== null) {
                const lng = Number(lm[1]);
                const lat = Number(lm[2]);
                if (Number.isFinite(lat) && Number.isFinite(lng)) {
                  pts.push([lat, lng]);
                }
              }
              if (pts.length >= 2) {
                tracks.set(pairKey, pts);
              }
            }
            zipfile.readEntry();
          });
          stream.on('error', () => zipfile.readEntry());
        });
      });

      zipfile.on('end', () => resolve(tracks));
      zipfile.on('error', reject);
    });
  });
}

function compareServiceCodes(a: string, b: string): number {
  const numA = Number.parseInt(a, 10);
  const numB = Number.parseInt(b, 10);
  const hasNumA = !Number.isNaN(numA) && /^\d/.test(a);
  const hasNumB = !Number.isNaN(numB) && /^\d/.test(b);
  if (hasNumA && hasNumB) {
    if (numA !== numB) return numA - numB;
    return a.localeCompare(b);
  }
  if (hasNumA) return -1;
  if (hasNumB) return 1;
  return a.localeCompare(b);
}

/**
 * Reusable Oldham public transport builder:
 * 1. Parses TfGM GTFS ZIP (`feed_info`, `agency`, `calendar`, `routes`, `stops`, `trips`, `stop_times`, `shapes`)
 * 2. Filters all bus & Metrolink services with >=1 scheduled stop inside the official Oldham borough boundary
 * 3. Preserves meaningful direction & route variants + ordered stop lists + local & full beyond-Oldham geometry
 * 4. Falls back to TfGM TransXChange published geometry if any variant lacks GTFS shapes; flags missing geometry
 * 5. Cross-checks DfT NaPTAN to enrich stop indicators/bearings and add active Oldham stops missing from GTFS
 *    with `hasScheduledService: false` ("No scheduled service in this feed")
 */
export async function buildOldhamTransitDataset(
  input: TransitImportInput
): Promise<OldhamTransitDataset> {
  const bundle = await buildOldhamTransitBundle(input);
  return bundle.dataset;
}

export async function buildOldhamTransitBundle(
  input: TransitImportInput
): Promise<TransitImportBundle> {
  const { gtfsZipPath, txcZipPath, naptanCsvPaths = [], importMode, feedDateOverride } = input;
  if (!fs.existsSync(gtfsZipPath)) {
    throw new Error(`GTFS ZIP file not found at ${gtfsZipPath}`);
  }

  // 1. Read feed_info.txt
  let feedPublisherName = 'Transport for Greater Manchester (TfGM)';
  let feedPublisherUrl = 'https://tfgm.com';
  let feedInfoStartDate: string | null = null;
  let feedInfoEndDate: string | null = null;
  let feedVersion: string | null = null;

  const feedInfoRes = await streamZipCsvEntry(gtfsZipPath, 'feed_info.txt', (r) => {
    if (r.feed_publisher_name) {
      feedPublisherName =
        r.feed_publisher_name === 'TfGM'
          ? 'Transport for Greater Manchester (TfGM)'
          : r.feed_publisher_name;
    }
    if (r.feed_publisher_url) feedPublisherUrl = r.feed_publisher_url;
    if (r.feed_start_date) feedInfoStartDate = r.feed_start_date;
    if (r.feed_end_date) feedInfoEndDate = r.feed_end_date;
    if (r.feed_version) feedVersion = r.feed_version;
  });

  // 2. Read agency.txt
  const agencies = new Map<string, string>();
  await streamZipCsvEntry(gtfsZipPath, 'agency.txt', (r) => {
    if (r.agency_id && r.agency_name) {
      agencies.set(r.agency_id.trim(), r.agency_name.trim());
    }
  });

  // 3. Read full calendar.txt + calendar_dates.txt for active service schedules & date exceptions
  const calendarRangeByServiceId = new Map<string, { start: string; end: string }>();
  const calendarRuleByServiceId = new Map<string, TransitCalendarRule>();
  await streamZipCsvEntry(gtfsZipPath, 'calendar.txt', (r) => {
    const sid = r.service_id?.trim();
    const start = r.start_date?.trim();
    const end = r.end_date?.trim();
    if (sid && start && end) {
      calendarRangeByServiceId.set(sid, { start, end });
      const daysMask =
        (r.monday?.trim() === '1' ? 1 : 0) |
        (r.tuesday?.trim() === '1' ? 2 : 0) |
        (r.wednesday?.trim() === '1' ? 4 : 0) |
        (r.thursday?.trim() === '1' ? 8 : 0) |
        (r.friday?.trim() === '1' ? 16 : 0) |
        (r.saturday?.trim() === '1' ? 32 : 0) |
        (r.sunday?.trim() === '1' ? 64 : 0);
      calendarRuleByServiceId.set(sid, {
        serviceId: sid,
        daysMask,
        startDate: start,
        endDate: end,
      });
    }
  });

  const allCalendarExceptions: TransitCalendarException[] = [];
  await streamZipCsvEntry(gtfsZipPath, 'calendar_dates.txt', (r) => {
    const sid = r.service_id?.trim();
    const dt = r.date?.trim();
    const exc = Number(r.exception_type?.trim());
    if (sid && dt && (exc === 1 || exc === 2)) {
      allCalendarExceptions.push({
        serviceId: sid,
        date: dt,
        exceptionType: exc,
      });
    }
  });

  // 4. Read routes.txt (Bus = 3, Metrolink Tram = 0)
  const gtfsRoutes = new Map<string, RawGtfsRoute>();
  await streamZipCsvEntry(gtfsZipPath, 'routes.txt', (r) => {
    const type = r.route_type?.trim();
    if (type !== '3' && type !== '0') return;
    const mode: TransitMode = type === '0' ? 'tram' : 'bus';
    gtfsRoutes.set(r.route_id.trim(), {
      routeId: r.route_id.trim(),
      agencyId: r.agency_id?.trim() ?? '',
      shortName: (r.route_short_name || r.route_long_name || r.route_id).trim(),
      longName: (r.route_long_name || r.route_short_name || '').trim(),
      mode,
    });
  });

  // 5. Read stops.txt and tag every stop across all 10 Greater Manchester boroughs (215 ONS wards)
  const gtfsStops = new Map<string, RawGtfsStop>();
  const gmGtfsStopIds = new Set<string>();
  const stopsMeta = await streamZipCsvEntry(gtfsZipPath, 'stops.txt', (r) => {
    const lat = Number(r.stop_lat);
    const lng = Number(r.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const stopId = r.stop_id.trim();
    const stopCode = (r.stop_code || r.stop_id).trim();
    const gmWard = findGreaterManchesterWard({ lat, lng });
    const inGm = gmWard !== null;
    const stop: RawGtfsStop = {
      stopId,
      stopCode,
      name: r.stop_name.trim(),
      lat,
      lng,
      inOldham: inGm,
      ward: gmWard,
    };
    gtfsStops.set(stop.stopId, stop);
    if (inGm) {
      gmGtfsStopIds.add(stop.stopId);
    }
  });

  // Identify active calendars (skip expired historical timetables older than 14 days)
  const minActiveDate = new Date(Date.now() - 14 * 86400 * 1000);
  const minActiveYmd = `${minActiveDate.getUTCFullYear()}${String(minActiveDate.getUTCMonth() + 1).padStart(2, '0')}${String(minActiveDate.getUTCDate()).padStart(2, '0')}`;
  const activeCalendarIds = new Set<string>();
  for (const [sid, rule] of calendarRuleByServiceId.entries()) {
    if (rule.endDate >= minActiveYmd) {
      activeCalendarIds.add(sid);
    }
  }
  for (const ex of allCalendarExceptions) {
    if (ex.exceptionType === 1 && ex.date >= minActiveYmd) {
      activeCalendarIds.add(ex.serviceId);
    }
  }
  const filterByActiveCalendar = activeCalendarIds.size > 0;

  // 6. Read trips.txt for ALL Greater Manchester bus & Metrolink tram routes
  const gtfsTrips = new Map<string, RawGtfsTrip>();
  const includedTripIds = new Set<string>();
  await streamZipCsvEntry(gtfsZipPath, 'trips.txt', (r) => {
    const rid = r.route_id?.trim();
    const route = rid ? gtfsRoutes.get(rid) : undefined;
    if (!rid || !route) return;
    const tid = r.trip_id?.trim();
    if (!tid) return;
    const serviceId = r.service_id?.trim() ?? '';
    if (filterByActiveCalendar && !activeCalendarIds.has(serviceId)) return;
    gtfsTrips.set(tid, {
      tripId: tid,
      routeId: rid,
      serviceId,
      headsign: (r.trip_headsign ?? '').trim(),
      directionId: r.direction_id?.trim() === '1' ? '1' : '0',
      shapeId: (r.shape_id ?? '').trim(),
    });
    // Include ALL Metrolink tram trips across the entire Greater Manchester Bee Network
    if (route.mode === 'tram') {
      includedTripIds.add(tid);
    }
  });

  // 7. Pass 1 over stop_times.txt: include all Greater Manchester bus trips serving >= 1 stop inside GM
  await streamZipCsvEntry(gtfsZipPath, 'stop_times.txt', (r) => {
    const tid = r.trip_id?.trim();
    const sid = r.stop_id?.trim();
    if (!tid || !sid) return;
    if (!includedTripIds.has(tid) && gmGtfsStopIds.has(sid) && gtfsTrips.has(tid)) {
      includedTripIds.add(tid);
    }
  });

  // 8. Pass 2 over stop_times.txt: collect full ordered stop sequences + arrival/departure times for included trips
  const tripStopSequences = new Map<
    string,
    Array<{ seq: number; stopId: string; arrSec: number; depSec: number }>
  >();
  await streamZipCsvEntry(gtfsZipPath, 'stop_times.txt', (r) => {
    const tid = r.trip_id?.trim();
    if (!tid || !includedTripIds.has(tid)) return;
    const sid = r.stop_id?.trim();
    const seq = Number(r.stop_sequence);
    if (!sid || !Number.isFinite(seq)) return;
    const arrSec = parseGtfsTimeSec(r.arrival_time);
    const depSec = parseGtfsTimeSec(r.departure_time);
    let list = tripStopSequences.get(tid);
    if (!list) {
      list = [];
      tripStopSequences.set(tid, list);
    }
    list.push({ seq, stopId: sid, arrSec, depSec });
  });

  // Compute scheduled timetable start/end dates across all included trips
  let timetableStartDate: string | null = null;
  let timetableEndDate: string | null = null;
  for (const tid of includedTripIds) {
    const t = gtfsTrips.get(tid);
    if (!t) continue;
    const cal = calendarRangeByServiceId.get(t.serviceId);
    if (!cal) continue;
    if (!timetableStartDate || cal.start < timetableStartDate) timetableStartDate = cal.start;
    if (!timetableEndDate || cal.end > timetableEndDate) timetableEndDate = cal.end;
  }

  // 9. Read NaPTAN CSVs to enrich GTFS stops and cross-check missing active stops
  const naptanByAtco = new Map<string, RawNaptanStop>();
  for (const csvPath of naptanCsvPaths) {
    await readNaptanCsvFile(csvPath, naptanByAtco);
  }
  const naptanCrossChecked = naptanByAtco.size > 0;

  // 10. Group included trips into services + meaningful direction/route variants
  interface VariantAccumulator {
    serviceKey: string;
    serviceCode: string;
    mode: TransitMode;
    directionId: '0' | '1';
    stopIds: string[];
    tripCount: number;
    headsignCounts: Map<string, number>;
    shapeCounts: Map<string, number>;
    routeIds: Set<string>;
    agencyIds: Set<string>;
  }

  const variantByPatternKey = new Map<string, VariantAccumulator>();
  const tripPatternKeyByTripId = new Map<string, string>();
  const serviceMetaByKey = new Map<
    string,
    {
      serviceCode: string;
      mode: TransitMode;
      longNames: Set<string>;
      operators: Set<string>;
    }
  >();

  // Track which modes actually serve each included GTFS stop across all of Greater Manchester
  const includedGtfsStopIds = new Set<string>(gmGtfsStopIds);
  const stopModesServed = new Map<string, Set<TransitMode>>();

  for (const tid of includedTripIds) {
    const trip = gtfsTrips.get(tid);
    const stopList = tripStopSequences.get(tid);
    if (!trip || !stopList || stopList.length < 2) continue;

    const route = gtfsRoutes.get(trip.routeId);
    if (!route) continue;

    stopList.sort((a, b) => a.seq - b.seq);
    const orderedStopIds = stopList.map((s) => s.stopId);

    for (const sid of orderedStopIds) {
      if (route.mode === 'tram' || gmGtfsStopIds.has(sid)) {
        includedGtfsStopIds.add(sid);
        let mset = stopModesServed.get(sid);
        if (!mset) {
          mset = new Set<TransitMode>();
          stopModesServed.set(sid, mset);
        }
        mset.add(route.mode);
        if (route.mode === 'tram') {
          const gs = gtfsStops.get(sid);
          if (gs && !gs.ward) {
            gs.ward = findGreaterManchesterWard({ lat: gs.lat, lng: gs.lng });
          }
        }
      }
    }

    const serviceKey = `${route.mode}:${route.shortName}`;
    let sm = serviceMetaByKey.get(serviceKey);
    if (!sm) {
      sm = {
        serviceCode: route.shortName,
        mode: route.mode,
        longNames: new Set<string>(),
        operators: new Set<string>(),
      };
      serviceMetaByKey.set(serviceKey, sm);
    }
    if (route.longName) sm.longNames.add(route.longName);
    const agencyName = agencies.get(route.agencyId);
    if (agencyName) sm.operators.add(agencyName);

    // Deduplicate identical stop-sequence trips within (serviceKey, directionId)
    // preserving distinct return journeys and genuine branch/short-working variants
    const patternKey = `${serviceKey}|${trip.directionId}|${orderedStopIds.join(',')}`;
    tripPatternKeyByTripId.set(tid, patternKey);
    let acc = variantByPatternKey.get(patternKey);
    if (!acc) {
      acc = {
        serviceKey,
        serviceCode: route.shortName,
        mode: route.mode,
        directionId: trip.directionId,
        stopIds: orderedStopIds,
        tripCount: 0,
        headsignCounts: new Map<string, number>(),
        shapeCounts: new Map<string, number>(),
        routeIds: new Set<string>(),
        agencyIds: new Set<string>(),
      };
      variantByPatternKey.set(patternKey, acc);
    }
    acc.tripCount += 1;
    acc.routeIds.add(route.routeId);
    if (route.agencyId) acc.agencyIds.add(route.agencyId);
    if (trip.headsign) {
      acc.headsignCounts.set(trip.headsign, (acc.headsignCounts.get(trip.headsign) ?? 0) + 1);
    }
    if (trip.shapeId) {
      acc.shapeCounts.set(trip.shapeId, (acc.shapeCounts.get(trip.shapeId) ?? 0) + 1);
    }
  }

  // Pick canonical shape_id for each variant and collect all needed shape_ids
  const neededShapeIds = new Set<string>();
  const variantPrimaryShape = new Map<string, string | null>();
  for (const [pKey, acc] of variantByPatternKey.entries()) {
    let bestShape: string | null = null;
    let bestCount = -1;
    for (const [sh, cnt] of acc.shapeCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestShape = sh;
      }
    }
    variantPrimaryShape.set(pKey, bestShape);
    if (bestShape) neededShapeIds.add(bestShape);
  }

  // 11. Stream shapes.txt for needed Oldham route shapes only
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

  // Sort shape points once
  const sortedShapeCoords = new Map<string, Array<[number, number]>>();
  for (const [sh, pts] of shapePointsById.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    sortedShapeCoords.set(
      sh,
      pts.map((p) => [p.lat, p.lng])
    );
  }

  // Check if any variant is missing GTFS shape geometry and needs TransXChange fallback
  const missingShapeVariants: string[] = [];
  const neededTxcPairs = new Set<string>();
  for (const [pKey, acc] of variantByPatternKey.entries()) {
    const sh = variantPrimaryShape.get(pKey);
    const coords = sh ? sortedShapeCoords.get(sh) : undefined;
    if (!coords || coords.length < 2) {
      missingShapeVariants.push(pKey);
      for (let i = 0; i < acc.stopIds.length - 1; i++) {
        const a = gtfsStops.get(acc.stopIds[i]);
        const b = gtfsStops.get(acc.stopIds[i + 1]);
        if (a && b) neededTxcPairs.add(`${a.stopCode}->${b.stopCode}`);
      }
    }
  }

  let usedTxcFallback = false;
  let txcTracks = new Map<string, Array<[number, number]>>();
  if (missingShapeVariants.length > 0 && txcZipPath && fs.existsSync(txcZipPath)) {
    txcTracks = await extractTxcFallbackTracks(txcZipPath, neededTxcPairs);
    if (txcTracks.size > 0) usedTxcFallback = true;
  }

  // 12. Build final TransitServiceRecord + TransitRouteVariant list and stop->service index
  const stopServiceEntriesByGtfsId = new Map<string, Map<string, TransitStopServiceEntry>>();
  const variantsByServiceKey = new Map<string, TransitRouteVariant[]>();

  // Sort accumulators per service so primary (highest trip count) variants get v1, v2...
  const accsByService = new Map<string, Array<[string, VariantAccumulator]>>();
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

  for (const [serviceKey, accEntries] of accsByService.entries()) {
    accEntries.sort((a, b) => {
      if (a[1].directionId !== b[1].directionId) {
        return a[1].directionId.localeCompare(b[1].directionId);
      }
      return b[1].tripCount - a[1].tripCount;
    });

    const builtVariants: TransitRouteVariant[] = [];
    let vCounter = 0;

    for (const [pKey, acc] of accEntries) {
      vCounter += 1;
      const variantId = `${serviceKey}:d${acc.directionId}:v${vCounter}`;

      const orderedStopRefs: TransitVariantStopRef[] = [];
      let crossesBoundary = false;

      for (let i = 0; i < acc.stopIds.length; i++) {
        const sid = acc.stopIds[i];
        const gs = gtfsStops.get(sid);
        if (!gs) continue;
        const nap = naptanByAtco.get(gs.stopCode);
        if (!gs.inOldham) crossesBoundary = true;
        orderedStopRefs.push({
          seq: i + 1,
          stopId: gs.stopCode || `gtfs:${gs.stopId}`,
          name: nap?.commonName || gs.name,
          indicator: nap?.indicator || null,
          lat: roundCoord(gs.lat),
          lng: roundCoord(gs.lng),
          inOldham: gs.inOldham,
          ward: gs.ward?.wardName ?? null,
        });
      }

      if (orderedStopRefs.length < 2) continue;

      const origin = orderedStopRefs[0].name;
      const lastStopName = orderedStopRefs[orderedStopRefs.length - 1].name;

      // Pick dominant headsign
      let bestHeadsign = '';
      let bestHeadsignCnt = -1;
      for (const [hs, cnt] of acc.headsignCounts.entries()) {
        if (cnt > bestHeadsignCnt) {
          bestHeadsignCnt = cnt;
          bestHeadsign = hs;
        }
      }
      const destination = bestHeadsign || lastStopName;
      const directionLabel = acc.directionId === '0' ? 'Outbound' : 'Inbound';

      // Resolve published route geometry
      const shapeId = variantPrimaryShape.get(pKey) ?? null;
      let rawPath: Array<[number, number]> | null =
        shapeId && sortedShapeCoords.has(shapeId) ? sortedShapeCoords.get(shapeId)! : null;
      let geometrySource: TransitGeometrySource = 'gtfs_shapes';

      if (!rawPath || rawPath.length < 2) {
        // Attempt TransXChange stitched track fallback
        const stitched: Array<[number, number]> = [];
        let missingLinks = 0;
        for (let i = 0; i < acc.stopIds.length - 1; i++) {
          const a = gtfsStops.get(acc.stopIds[i]);
          const b = gtfsStops.get(acc.stopIds[i + 1]);
          if (!a || !b) {
            missingLinks++;
            continue;
          }
          const track = txcTracks.get(`${a.stopCode}->${b.stopCode}`);
          if (track && track.length >= 2) {
            if (stitched.length > 0) stitched.push(...track.slice(1));
            else stitched.push(...track);
          } else {
            missingLinks++;
          }
        }
        if (stitched.length >= 2 && missingLinks === 0) {
          rawPath = stitched;
          geometrySource = 'txc_fallback';
        } else {
          rawPath = null;
          geometrySource = 'missing';
        }
      }

      const hasPublishedGeometry = rawPath !== null && rawPath.length >= 2;
      if (hasPublishedGeometry) variantsWithPublishedGeometry += 1;
      else variantsMissingGeometry += 1;

      const fullPath = rawPath
        ? simplifyPolyline(rawPath, acc.mode === 'tram' ? 12 : 18)
        : [];
      // All bus & Metrolink routes render across the entire Greater Manchester Bee Network by default.
      // Only cross-county bus routes leaving Greater Manchester store clipped localSegments;
      // purely in-GM routes leave localSegments empty so fullPath is used directly without duplicating coordinates.
      const localSegments =
        rawPath && acc.mode === 'bus' && crossesBoundary
          ? clipPathToGreaterManchester(rawPath)
          : [];
      const stopShapeDistancesM =
        fullPath.length >= 2 ? projectStopsOntoPolyline(fullPath, orderedStopRefs) : undefined;

      const built: TransitRouteVariant = {
        variantId,
        serviceId: serviceKey,
        serviceCode: acc.serviceCode,
        mode: acc.mode,
        directionId: acc.directionId,
        directionLabel,
        origin,
        destination,
        headsign: bestHeadsign || destination,
        tripCount: acc.tripCount,
        crossesOldhamBoundary: acc.mode === 'tram' ? false : crossesBoundary,
        hasPublishedGeometry,
        geometrySource,
        shapeId,
        localSegments,
        fullPath,
        stopShapeDistancesM,
        stops: orderedStopRefs,
      };
      builtVariants.push(built);
      variantByPatternResolved.set(pKey, built);

      // Register this service/direction/destination onto every included Greater Manchester stop it visits
      for (const sid of acc.stopIds) {
        if (acc.mode !== 'tram' && !gmGtfsStopIds.has(sid)) continue;
        let stopMap = stopServiceEntriesByGtfsId.get(sid);
        if (!stopMap) {
          stopMap = new Map<string, TransitStopServiceEntry>();
          stopServiceEntriesByGtfsId.set(sid, stopMap);
        }
        const entryKey = `${serviceKey}|${acc.directionId}|${destination}`;
        const existing = stopMap.get(entryKey);
        if (!existing) {
          stopMap.set(entryKey, {
            serviceId: serviceKey,
            serviceCode: acc.serviceCode,
            mode: acc.mode,
            directionId: acc.directionId,
            directionLabel,
            destination,
            variantId,
            tripCount: acc.tripCount,
          });
        } else {
          existing.tripCount += acc.tripCount;
        }
      }
    }

    if (builtVariants.length > 0) {
      variantsByServiceKey.set(serviceKey, builtVariants);
    }
  }

  // Index GTFS stops by their resolved public stopId (`stopCode || gtfs:<stopId>`) for exact wardCode lookups
  const wardCodeByPublicStopId = new Map<string, string>();
  for (const gs of gtfsStops.values()) {
    if (gs.ward) {
      wardCodeByPublicStopId.set(gs.stopCode || `gtfs:${gs.stopId}`, gs.ward.wardCode);
    }
  }

  // Assemble services list
  const services: TransitServiceRecord[] = [];
  for (const [serviceKey, variants] of variantsByServiceKey.entries()) {
    const meta = serviceMetaByKey.get(serviceKey)!;
    const wardCodeSet = new Set<string>();
    const destSet = new Set<string>();
    let totalTrips = 0;
    let crossesOldhamBoundary = false;
    let hasMissingGeometryVariant = false;

    for (const v of variants) {
      totalTrips += v.tripCount;
      if (v.crossesOldhamBoundary) crossesOldhamBoundary = true;
      if (!v.hasPublishedGeometry) hasMissingGeometryVariant = true;
      if (v.destination) destSet.add(v.destination);
      for (const st of v.stops) {
        if (meta.mode === 'tram' || st.inOldham) {
          const wc = wardCodeByPublicStopId.get(st.stopId);
          if (wc) {
            wardCodeSet.add(wc);
          } else if (st.ward) {
            const t = GREATER_MANCHESTER_TOWNS.find((tw) => tw.name === st.ward);
            if (t) wardCodeSet.add(t.code);
          }
        }
      }
    }

    const routeLongName =
      [...meta.longNames].sort((a, b) => b.length - a.length)[0] ||
      `${variants[0].origin} – ${variants[0].destination}`;

    services.push({
      serviceId: serviceKey,
      serviceCode: meta.serviceCode,
      routeLongName,
      mode: meta.mode,
      operators: [...meta.operators].sort(),
      wardCodes: [...wardCodeSet].sort(),
      crossesOldhamBoundary,
      hasMissingGeometryVariant,
      totalTrips,
      destinations: [...destSet],
      variants,
    });
  }

  services.sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === 'tram' ? -1 : 1;
    return compareServiceCodes(a.serviceCode, b.serviceCode);
  });

  // 13. Build stops list (entire Greater Manchester Bee Network bus + Metrolink stops)
  const stops: TransitStopRecord[] = [];
  const seenAtcoCodes = new Set<string>();

  for (const sid of includedGtfsStopIds) {
    const gs = gtfsStops.get(sid);
    if (!gs) continue;
    const modesServed = stopModesServed.get(sid);
    if (!modesServed || modesServed.size === 0) continue;

    const mode: TransitMode =
      modesServed.has('tram') || gs.stopCode.startsWith('9400ZZMA') ? 'tram' : 'bus';
    const ward = gs.ward ?? findGreaterManchesterWard({ lat: gs.lat, lng: gs.lng });
    if (!ward) continue;

    const nap = naptanByAtco.get(gs.stopCode);
    const serviceEntriesMap = stopServiceEntriesByGtfsId.get(sid);
    const serviceEntries = serviceEntriesMap
      ? [...serviceEntriesMap.values()].sort((a, b) => {
          if (a.mode !== b.mode) return a.mode === 'tram' ? -1 : 1;
          const codeDiff = compareServiceCodes(a.serviceCode, b.serviceCode);
          if (codeDiff !== 0) return codeDiff;
          return a.directionId.localeCompare(b.directionId);
        })
      : [];

    const id = gs.stopCode || `gtfs:${gs.stopId}`;
    seenAtcoCodes.add(gs.stopCode);

    stops.push({
      id,
      gtfsStopId: gs.stopId,
      atcoCode: gs.stopCode,
      naptanCode: nap?.naptanCode ?? null,
      name: nap?.commonName || gs.name,
      indicator: nap?.indicator ?? null,
      bearing: nap?.bearing ?? null,
      street: nap?.street ?? null,
      locality: nap?.locality ?? null,
      mode,
      stopType: nap?.stopType ?? (mode === 'tram' ? 'PLT' : 'BCT'),
      lat: roundCoord(gs.lat),
      lng: roundCoord(gs.lng),
      wardCode: ward.wardCode,
      ward: ward.wardName,
      district: ward.district,
      hasScheduledService: serviceEntries.length > 0,
      source: nap ? 'gtfs+naptan' : 'gtfs_only',
      services: serviceEntries,
    });
  }

  // Add active NaPTAN stops missing from GTFS timetable feed across Greater Manchester
  const BUS_NAPTAN_TYPES = new Set(['BCT', 'BCS', 'BCQ']);

  for (const nap of naptanByAtco.values()) {
    if (nap.status !== 'active') continue;
    if (seenAtcoCodes.has(nap.atcoCode)) continue;

    const isTramPlatform =
      nap.stopType === 'PLT' && nap.atcoCode.toUpperCase().startsWith('9400ZZMA');
    const isBusStop = BUS_NAPTAN_TYPES.has(nap.stopType);
    if (!isTramPlatform && !isBusStop) continue;

    const ward = findGreaterManchesterWard({ lat: nap.lat, lng: nap.lng });
    if (!ward) continue;

    seenAtcoCodes.add(nap.atcoCode);
    stops.push({
      id: nap.atcoCode,
      gtfsStopId: null,
      atcoCode: nap.atcoCode,
      naptanCode: nap.naptanCode,
      name: nap.commonName || nap.shortCommonName || nap.atcoCode,
      indicator: nap.indicator,
      bearing: nap.bearing,
      street: nap.street,
      locality: nap.locality,
      mode: isTramPlatform ? 'tram' : 'bus',
      stopType: nap.stopType,
      lat: roundCoord(nap.lat),
      lng: roundCoord(nap.lng),
      wardCode: ward.wardCode,
      ward: ward.wardName,
      district: ward.district,
      hasScheduledService: false,
      source: 'naptan_only',
      services: [],
    });
  }

  stops.sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === 'tram' ? -1 : 1;
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;
    return (a.indicator ?? '').localeCompare(b.indicator ?? '');
  });

  // Compute final counts
  const busStops = stops.filter((s) => s.mode === 'bus');
  const tramStops = stops.filter((s) => s.mode === 'tram');
  const busServicesList = services.filter((s) => s.mode === 'bus');
  const tramServicesList = services.filter((s) => s.mode === 'tram');

  const feedDate =
    feedDateOverride ||
    feedInfoRes.lastModIso ||
    stopsMeta.lastModIso ||
    new Date().toISOString().slice(0, 10);

  const notes: string[] = [
    'Metrolink coverage includes the entire Greater Manchester Bee Network tram network (all lines, platforms, and scheduled timetables) from TfGM GTFS.',
    'Bus coverage includes the entire Greater Manchester Bee Network bus network (all 10 boroughs, scheduled routes, road-following shapes, and stops) from TfGM GTFS.',
    'Route lines use published geometry from GTFS shapes.txt (with TransXChange fallback if unavailable); any variant lacking published geometry is explicitly flagged.',
  ];

  // 14. Build compact per-trip timetable simulation archive reusing exact GTFS calendars & exceptions
  const usedGtfsServiceIds = new Set<string>();
  const compactTrips: CompactScheduledTrip[] = [];

  for (const tid of includedTripIds) {
    const trip = gtfsTrips.get(tid);
    const stopList = tripStopSequences.get(tid);
    const pKey = tripPatternKeyByTripId.get(tid);
    if (!trip || !stopList || !pKey) continue;
    const variant = variantByPatternResolved.get(pKey);
    if (!variant) continue;

    // stopList was already sorted by seq in step 10, and matches variant.stops length (skipping stops missing from gtfsStops)
    const validRows = stopList.filter((row) => gtfsStops.has(row.stopId));
    if (validRows.length !== variant.stops.length || validRows.length < 2) continue;

    usedGtfsServiceIds.add(trip.serviceId);

    // Inspect timings; mark hasValidTimings=false if any arrival/departure is missing or goes backwards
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
      tripId: tid,
      gtfsServiceId: trip.serviceId,
      variantId: variant.variantId,
      serviceId: variant.serviceId,
      serviceCode: variant.serviceCode,
      mode: variant.mode,
      directionLabel: variant.directionLabel,
      destination: trip.headsign || variant.destination,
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
  const usedExceptions = allCalendarExceptions.filter((e) => usedGtfsServiceIds.has(e.serviceId));

  const generatedAt = new Date().toISOString();

  const dataset: OldhamTransitDataset = {
    meta: {
      importedAt: generatedAt,
      importMode,
      feedPublisherName,
      feedPublisherUrl,
      feedVersion,
      feedDate,
      feedInfoStartDate,
      feedInfoEndDate,
      timetableStartDate,
      timetableEndDate,
      gtfsSourceUrl: TFGM_GTFS_URL,
      txcSourceUrl: TFGM_TXC_URL,
      naptanSourceUrl: DFT_NAPTAN_DOWNLOAD_URL,
      usedTxcFallback,
      naptanCrossChecked,
      counts: {
        busStopsTotal: busStops.length,
        busStopsScheduled: busStops.filter((s) => s.hasScheduledService).length,
        busStopsNoScheduledService: busStops.filter((s) => !s.hasScheduledService).length,
        tramStopsTotal: tramStops.length,
        tramStopsScheduled: tramStops.filter((s) => s.hasScheduledService).length,
        tramStopsNoScheduledService: tramStops.filter((s) => !s.hasScheduledService).length,
        busServices: busServicesList.length,
        busVariants: busServicesList.reduce((sum, s) => sum + s.variants.length, 0),
        tramServices: tramServicesList.length,
        tramVariants: tramServicesList.reduce((sum, s) => sum + s.variants.length, 0),
        variantsWithPublishedGeometry,
        variantsMissingGeometry,
      },
      notes,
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
