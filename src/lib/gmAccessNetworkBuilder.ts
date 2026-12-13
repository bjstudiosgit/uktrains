import fs from 'node:fs';
import readline from 'node:readline';
import zlib from 'node:zlib';
import yauzl from 'yauzl';
import {
  GREATER_MANCHESTER_BOUNDS,
  isPointInGreaterManchester,
} from '../data/greaterManchesterBoundary.ts';
import type { RailNetworkDataset } from './railImporter.ts';
import type { OldhamTransitScheduleArchive, TransitMode } from './transitTypes.ts';

/** 0 = bus, 1 = tram (Metrolink), 2 = train (National Rail) */
export type AccessModeCode = 0 | 1 | 2;

export function accessModeCodeToMode(code: AccessModeCode): TransitMode {
  if (code === 1) return 'tram';
  if (code === 2) return 'train';
  return 'bus';
}

export interface GmAccessNetworkArchive {
  meta: {
    generatedAt: string;
    feedDate: string | null;
    railFeedDate: string | null;
    timetableStartDate: string | null;
    timetableEndDate: string | null;
    counts: {
      stopsTotal: number;
      stopsInGm: number;
      busServices: number;
      tramServices: number;
      railServices: number;
      patterns: number;
      trips: number;
      calendars: number;
      exceptions: number;
    };
  };
  /** [stopId, name, indicator, lat, lng, modeCode, inGm(0|1)] */
  stops: Array<[string, string, string | null, number, number, AccessModeCode, 0 | 1]>;
  /** [serviceId, serviceCode, modeCode] */
  services: Array<[string, string, AccessModeCode]>;
  /** [serviceIdx, directionLabel, destination, stopIdxs[]] */
  patterns: Array<[number, string, string, number[]]>;
  /** [calId, daysMask, startDate, endDate] */
  calendars: Array<[string, number, string, string]>;
  /** [calIdx, dateYmd, exceptionType(1|2)] */
  exceptions: Array<[number, string, 1 | 2]>;
  /** [tripId, calIdx, patternIdx, arr0Sec, endSec, arrDeltas[], dwells[]] */
  trips: Array<[string, number, number, number, number, number[], Array<[number, number]>]>;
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

function roundCoord(v: number): number {
  return Math.round(v * 100000) / 100000;
}

function isInGmFast(lat: number, lng: number): boolean {
  if (
    lat < GREATER_MANCHESTER_BOUNDS.south - 0.002 ||
    lat > GREATER_MANCHESTER_BOUNDS.north + 0.002 ||
    lng < GREATER_MANCHESTER_BOUNDS.west - 0.002 ||
    lng > GREATER_MANCHESTER_BOUNDS.east + 0.002
  ) {
    return false;
  }
  return isPointInGreaterManchester({ lat, lng });
}

function streamZipCsvCols(
  zipPath: string,
  entryName: string,
  onRow: (cols: string[], colIdx: Record<string, number>) => void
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
            let colIdx: Record<string, number> | null = null;
            rl.on('line', (line) => {
              if (!line) return;
              if (!colIdx) {
                const headers = parseCsvLine(line.replace(/^\uFEFF/, '')).map((h) => h.trim());
                colIdx = {};
                for (let i = 0; i < headers.length; i++) {
                  colIdx[headers[i]] = i;
                }
                return;
              }
              const cols = parseCsvLine(line);
              onRow(cols, colIdx);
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
 * Builds the Greater Manchester-wide multimodal Public Transport Access network archive
 * combining ALL Greater Manchester Bee Network buses, ALL Metrolink tram lines, and ALL
 * Greater Manchester National Rail trains into a compact integer-indexed routing bundle.
 */
export async function buildGreaterManchesterAccessNetwork(input: {
  tfgmGtfsZipPath: string;
  railDatasetPath?: string | null;
  railSchedulePath?: string | null;
  minActiveDateYmd?: string;
}): Promise<GmAccessNetworkArchive> {
  const {
    tfgmGtfsZipPath,
    railDatasetPath = null,
    railSchedulePath = null,
    minActiveDateYmd = '20261101',
  } = input;

  if (!fs.existsSync(tfgmGtfsZipPath)) {
    throw new Error(`TfGM GTFS ZIP not found at ${tfgmGtfsZipPath}`);
  }

  // 1. Read TfGM calendars & exceptions (active from minActiveDateYmd onward)
  const tfgmCalendarById = new Map<
    string,
    { daysMask: number; startDate: string; endDate: string }
  >();
  const validTfgmCals = new Set<string>();
  await streamZipCsvCols(tfgmGtfsZipPath, 'calendar.txt', (cols, idx) => {
    const sid = cols[idx.service_id]?.trim();
    const start = cols[idx.start_date]?.trim();
    const end = cols[idx.end_date]?.trim();
    if (!sid || !start || !end) return;
    if (end < minActiveDateYmd) return;
    const daysMask =
      (cols[idx.monday]?.trim() === '1' ? 1 : 0) |
      (cols[idx.tuesday]?.trim() === '1' ? 2 : 0) |
      (cols[idx.wednesday]?.trim() === '1' ? 4 : 0) |
      (cols[idx.thursday]?.trim() === '1' ? 8 : 0) |
      (cols[idx.friday]?.trim() === '1' ? 16 : 0) |
      (cols[idx.saturday]?.trim() === '1' ? 32 : 0) |
      (cols[idx.sunday]?.trim() === '1' ? 64 : 0);
    tfgmCalendarById.set(sid, { daysMask, startDate: start, endDate: end });
    validTfgmCals.add(sid);
  });

  const tfgmExceptions: Array<{ calId: string; dateYmd: string; excType: 1 | 2 }> = [];
  await streamZipCsvCols(tfgmGtfsZipPath, 'calendar_dates.txt', (cols, idx) => {
    const sid = cols[idx.service_id]?.trim();
    const dt = cols[idx.date]?.trim();
    const exc = Number(cols[idx.exception_type]?.trim());
    if (!sid || !dt || (exc !== 1 && exc !== 2)) return;
    if (dt < minActiveDateYmd && !validTfgmCals.has(sid)) return;
    if (exc === 1 && dt >= minActiveDateYmd) validTfgmCals.add(sid);
    tfgmExceptions.push({ calId: sid, dateYmd: dt, excType: exc });
  });

  // 2. Read TfGM routes (all buses route_type=3 and Metrolink trams route_type=0)
  interface RawRoute {
    routeId: string;
    serviceKey: string;
    serviceCode: string;
    modeCode: AccessModeCode;
  }
  const tfgmRoutes = new Map<string, RawRoute>();
  await streamZipCsvCols(tfgmGtfsZipPath, 'routes.txt', (cols, idx) => {
    const rType = cols[idx.route_type]?.trim();
    if (rType !== '0' && rType !== '3') return;
    const routeId = cols[idx.route_id]?.trim();
    if (!routeId) return;
    const modeCode: AccessModeCode = rType === '0' ? 1 : 0;
    const shortName = (cols[idx.route_short_name] || '').trim();
    const longName = (cols[idx.route_long_name] || '').trim();
    const serviceCode = shortName || longName || routeId;
    const serviceKey = `${modeCode === 1 ? 'tram' : 'bus'}:${serviceCode}`;
    tfgmRoutes.set(routeId, { routeId, serviceKey, serviceCode, modeCode });
  });

  // 3. Read TfGM stops
  interface RawStop {
    stopId: string;
    name: string;
    indicator: string | null;
    lat: number;
    lng: number;
    inGm: boolean;
  }
  const rawStops: RawStop[] = [];
  const rawStopIdxById = new Map<string, number>();
  const stopsMeta = await streamZipCsvCols(tfgmGtfsZipPath, 'stops.txt', (cols, idx) => {
    const stopId = cols[idx.stop_id]?.trim();
    const lat = Number(cols[idx.stop_lat]);
    const lng = Number(cols[idx.stop_lon]);
    if (!stopId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const rawName = (cols[idx.stop_name] || stopId).trim();
    const stopCode = (cols[idx.stop_code] || '').trim();
    const inGm = isInGmFast(lat, lng);
    const sIdx = rawStops.length;
    rawStopIdxById.set(stopId, sIdx);
    rawStops.push({
      stopId,
      name: rawName,
      indicator: stopCode && stopCode.length <= 12 ? stopCode : null,
      lat: roundCoord(lat),
      lng: roundCoord(lng),
      inGm,
    });
  });

  // 4. Read TfGM trips
  interface RawTrip {
    tripId: string;
    serviceKey: string;
    serviceCode: string;
    modeCode: AccessModeCode;
    calId: string;
    directionLabel: string;
    headsign: string;
  }
  const rawTrips = new Map<string, RawTrip>();
  await streamZipCsvCols(tfgmGtfsZipPath, 'trips.txt', (cols, idx) => {
    const routeId = cols[idx.route_id]?.trim();
    const route = routeId ? tfgmRoutes.get(routeId) : undefined;
    if (!route) return;
    const calId = cols[idx.service_id]?.trim();
    if (!calId || !validTfgmCals.has(calId)) return;
    const tripId = cols[idx.trip_id]?.trim();
    if (!tripId) return;
    const dirId = cols[idx.direction_id]?.trim();
    rawTrips.set(tripId, {
      tripId,
      serviceKey: route.serviceKey,
      serviceCode: route.serviceCode,
      modeCode: route.modeCode,
      calId,
      directionLabel: dirId === '1' ? 'Inbound' : 'Outbound',
      headsign: (cols[idx.trip_headsign] || '').trim(),
    });
  });

  // 5. Stream TfGM stop_times.txt in ONE pass, packing [seq, rawStopIdx, arrSec, depSec] per trip
  const tripPackedStopTimes = new Map<string, number[]>();
  await streamZipCsvCols(tfgmGtfsZipPath, 'stop_times.txt', (cols, idx) => {
    const tid = cols[idx.trip_id]?.trim();
    if (!tid || !rawTrips.has(tid)) return;
    const sid = cols[idx.stop_id]?.trim();
    const sIdx = sid ? rawStopIdxById.get(sid) : undefined;
    if (sIdx === undefined) return;
    const seq = Number(cols[idx.stop_sequence]);
    if (!Number.isFinite(seq)) return;
    const arrSec = parseGtfsTimeSec(cols[idx.arrival_time]);
    const depSec = parseGtfsTimeSec(cols[idx.departure_time]);
    let arr = tripPackedStopTimes.get(tid);
    if (!arr) {
      arr = [];
      tripPackedStopTimes.set(tid, arr);
    }
    arr.push(seq, sIdx, arrSec, depSec);
  });

  // Output tables
  const outStops: GmAccessNetworkArchive['stops'] = [];
  const outStopIdxByKey = new Map<string, number>();
  const ensureOutStop = (
    stopId: string,
    name: string,
    indicator: string | null,
    lat: number,
    lng: number,
    modeCode: AccessModeCode,
    inGm: boolean
  ): number => {
    const existing = outStopIdxByKey.get(stopId);
    if (existing !== undefined) {
      // Upgrade stop mode if tram or train calls here
      if (modeCode > outStops[existing][5]) {
        outStops[existing][5] = modeCode;
      }
      return existing;
    }
    const idx = outStops.length;
    outStopIdxByKey.set(stopId, idx);
    outStops.push([stopId, name, indicator, roundCoord(lat), roundCoord(lng), modeCode, inGm ? 1 : 0]);
    return idx;
  };

  const outServices: GmAccessNetworkArchive['services'] = [];
  const outServiceIdxByKey = new Map<string, number>();
  const ensureOutService = (
    serviceId: string,
    serviceCode: string,
    modeCode: AccessModeCode
  ): number => {
    const existing = outServiceIdxByKey.get(serviceId);
    if (existing !== undefined) return existing;
    const idx = outServices.length;
    outServiceIdxByKey.set(serviceId, idx);
    outServices.push([serviceId, serviceCode, modeCode]);
    return idx;
  };

  const outPatterns: GmAccessNetworkArchive['patterns'] = [];
  const outPatternIdxByKey = new Map<string, number>();
  const ensureOutPattern = (
    serviceIdx: number,
    directionLabel: string,
    destination: string,
    stopIdxs: number[]
  ): number => {
    const key = `${serviceIdx}|${directionLabel}|${destination}|${stopIdxs.join(',')}`;
    const existing = outPatternIdxByKey.get(key);
    if (existing !== undefined) return existing;
    const idx = outPatterns.length;
    outPatternIdxByKey.set(key, idx);
    outPatterns.push([serviceIdx, directionLabel, destination, stopIdxs]);
    return idx;
  };

  const outCalendars: GmAccessNetworkArchive['calendars'] = [];
  const outCalIdxById = new Map<string, number>();
  const ensureOutCalendar = (
    calId: string,
    daysMask: number,
    startDate: string,
    endDate: string
  ): number => {
    const existing = outCalIdxById.get(calId);
    if (existing !== undefined) return existing;
    const idx = outCalendars.length;
    outCalIdxById.set(calId, idx);
    outCalendars.push([calId, daysMask, startDate, endDate]);
    return idx;
  };

  const outExceptions: GmAccessNetworkArchive['exceptions'] = [];
  const outTrips: GmAccessNetworkArchive['trips'] = [];

  let timetableStartDate: string | null = null;
  let timetableEndDate: string | null = null;
  const recordDateRange = (start: string, end: string) => {
    if (!timetableStartDate || start < timetableStartDate) timetableStartDate = start;
    if (!timetableEndDate || end > timetableEndDate) timetableEndDate = end;
  };

  // 6. Process all valid TfGM trips touching >= 1 Greater Manchester stop
  const usedTfgmCals = new Set<string>();
  const rowScratch: Array<{ seq: number; sIdx: number; arrSec: number; depSec: number }> = [];

  for (const [tid, packed] of tripPackedStopTimes.entries()) {
    const trip = rawTrips.get(tid);
    if (!trip) continue;
    const n = packed.length / 4;
    if (n < 2) continue;

    rowScratch.length = 0;
    let touchesGm = false;
    for (let i = 0; i < packed.length; i += 4) {
      const sIdx = packed[i + 1];
      if (rawStops[sIdx].inGm) touchesGm = true;
      rowScratch.push({
        seq: packed[i],
        sIdx,
        arrSec: packed[i + 2],
        depSec: packed[i + 3],
      });
    }
    if (!touchesGm) continue;

    rowScratch.sort((a, b) => a.seq - b.seq);

    // Validate & delta-encode timings
    const firstArr = rowScratch[0].arrSec >= 0 ? rowScratch[0].arrSec : rowScratch[0].depSec;
    const lastDep =
      rowScratch[rowScratch.length - 1].depSec >= 0
        ? rowScratch[rowScratch.length - 1].depSec
        : rowScratch[rowScratch.length - 1].arrSec;
    if (firstArr < 0 || lastDep < firstArr) continue;

    let validTimings = true;
    const arrDeltas: number[] = [];
    const dwells: Array<[number, number]> = [];
    let prevArr = firstArr;

    for (let i = 0; i < rowScratch.length; i++) {
      const r = rowScratch[i];
      const a = r.arrSec >= 0 ? r.arrSec : r.depSec;
      const d = r.depSec >= 0 ? r.depSec : r.arrSec;
      if (a < 0 || d < a) {
        validTimings = false;
        break;
      }
      if (i > 0) {
        if (a < prevArr) {
          validTimings = false;
          break;
        }
        arrDeltas.push(a - prevArr);
      }
      if (d > a) {
        dwells.push([i, d - a]);
      }
      prevArr = a;
    }
    if (!validTimings) continue;

    const calRule = tfgmCalendarById.get(trip.calId);
    const calIdx = ensureOutCalendar(
      `tfgm:${trip.calId}`,
      calRule ? calRule.daysMask : 0,
      calRule ? calRule.startDate : minActiveDateYmd,
      calRule ? calRule.endDate : minActiveDateYmd
    );
    usedTfgmCals.add(trip.calId);
    if (calRule) recordDateRange(calRule.startDate, calRule.endDate);

    const stopIdxs: number[] = new Array(rowScratch.length);
    for (let i = 0; i < rowScratch.length; i++) {
      const rs = rawStops[rowScratch[i].sIdx];
      stopIdxs[i] = ensureOutStop(
        rs.stopId,
        rs.name,
        rs.indicator,
        rs.lat,
        rs.lng,
        trip.modeCode,
        rs.inGm
      );
    }

    const lastStopName = rawStops[rowScratch[rowScratch.length - 1].sIdx].name;
    const dest = trip.headsign || lastStopName;
    const svcIdx = ensureOutService(trip.serviceKey, trip.serviceCode, trip.modeCode);
    const patIdx = ensureOutPattern(svcIdx, trip.directionLabel, dest, stopIdxs);

    outTrips.push([tid, calIdx, patIdx, firstArr, lastDep, arrDeltas, dwells]);
  }

  for (const ex of tfgmExceptions) {
    if (!usedTfgmCals.has(ex.calId)) continue;
    const calIdx = outCalIdxById.get(`tfgm:${ex.calId}`);
    if (calIdx !== undefined) {
      outExceptions.push([calIdx, ex.dateYmd, ex.excType]);
    }
  }

  // 7. Merge Greater Manchester National Rail dataset & schedule if provided
  let railFeedDate: string | null = null;
  if (
    railDatasetPath &&
    railSchedulePath &&
    fs.existsSync(railDatasetPath) &&
    fs.existsSync(railSchedulePath)
  ) {
    const railDataset = JSON.parse(fs.readFileSync(railDatasetPath, 'utf8')) as RailNetworkDataset;
    const railSchedule = JSON.parse(
      fs.readFileSync(railSchedulePath, 'utf8')
    ) as OldhamTransitScheduleArchive;
    railFeedDate = railDataset.meta.feedDate ?? null;

    const railCalRuleById = new Map(railSchedule.calendars.map((c) => [c.serviceId, c]));
    const railVariantStopIdxs = new Map<string, number[]>();

    for (const svc of railDataset.services) {
      for (const v of svc.variants) {
        const sIdxs: number[] = [];
        for (const st of v.stops) {
          const inGm = isInGmFast(st.lat, st.lng);
          const sIdx = ensureOutStop(
            `nr:${st.stopId}`,
            st.name,
            st.indicator,
            st.lat,
            st.lng,
            2,
            inGm
          );
          sIdxs.push(sIdx);
        }
        railVariantStopIdxs.set(v.variantId, sIdxs);
      }
    }

    const usedRailCals = new Set<string>();
    for (const t of railSchedule.trips) {
      if (!t.hasValidTimings) continue;
      const stopIdxs = railVariantStopIdxs.get(t.variantId);
      if (!stopIdxs || stopIdxs.length !== t.arrDeltas.length + 1) continue;

      const calRule = railCalRuleById.get(t.gtfsServiceId);
      const calIdx = ensureOutCalendar(
        t.gtfsServiceId,
        calRule ? calRule.daysMask : 0,
        calRule ? calRule.startDate : minActiveDateYmd,
        calRule ? calRule.endDate : minActiveDateYmd
      );
      usedRailCals.add(t.gtfsServiceId);
      if (calRule) recordDateRange(calRule.startDate, calRule.endDate);

      const svcIdx = ensureOutService(t.serviceId, t.serviceCode, 2);
      const patIdx = ensureOutPattern(svcIdx, t.directionLabel, t.destination, stopIdxs);
      outTrips.push([t.tripId, calIdx, patIdx, t.arr0Sec, t.endSec, t.arrDeltas, t.dwells]);
    }

    for (const ex of railSchedule.exceptions) {
      if (!usedRailCals.has(ex.serviceId)) continue;
      const calIdx = outCalIdxById.get(ex.serviceId);
      if (calIdx !== undefined) {
        outExceptions.push([calIdx, ex.date, ex.exceptionType]);
      }
    }
  }

  let busServices = 0;
  let tramServices = 0;
  let railServices = 0;
  for (const s of outServices) {
    if (s[2] === 0) busServices += 1;
    else if (s[2] === 1) tramServices += 1;
    else railServices += 1;
  }

  let stopsInGm = 0;
  for (const st of outStops) {
    if (st[6] === 1) stopsInGm += 1;
  }

  return {
    meta: {
      generatedAt: new Date().toISOString(),
      feedDate: stopsMeta.lastModIso,
      railFeedDate,
      timetableStartDate,
      timetableEndDate,
      counts: {
        stopsTotal: outStops.length,
        stopsInGm,
        busServices,
        tramServices,
        railServices,
        patterns: outPatterns.length,
        trips: outTrips.length,
        calendars: outCalendars.length,
        exceptions: outExceptions.length,
      },
    },
    stops: outStops,
    services: outServices,
    patterns: outPatterns,
    calendars: outCalendars,
    exceptions: outExceptions,
    trips: outTrips,
  };
}

export function writeGmAccessNetworkGzip(
  archive: GmAccessNetworkArchive,
  outputPath: string
): { rawBytes: number; gzipBytes: number } {
  const raw = Buffer.from(JSON.stringify(archive), 'utf8');
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(outputPath, gz);
  return { rawBytes: raw.length, gzipBytes: gz.length };
}

export function readGmAccessNetworkGzip(inputPath: string): GmAccessNetworkArchive {
  const gz = fs.readFileSync(inputPath);
  const raw = zlib.gunzipSync(gz).toString('utf8');
  return JSON.parse(raw) as GmAccessNetworkArchive;
}
