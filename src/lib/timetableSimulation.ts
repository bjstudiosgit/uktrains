import type { LatLngPoint } from '../data/greaterManchesterBoundary';
import type {
  DailySimulationTrip,
  NearbyStopDeparture,
  NearbyStopDeparturesGroup,
  SimulationShortcutId,
  SimulatedVehicleState,
  TransitRouteVariant,
  TransitStopRecord,
} from './transitTypes';

const LAT_M_PER_DEG = 111320;
const LNG_M_PER_DEG = 111320 * Math.cos((53.54 * Math.PI) / 180);

export interface PrecomputedVariantGeometry {
  variantId: string;
  fullPath: Array<[number, number]>;
  cumDistM: Float64Array;
  totalDistM: number;
  stopDistM: Float64Array;
}

export function isoFromYyyymmdd(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return null;
}

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** 0 = Mon, 1 = Tue, ..., 6 = Sun */
export function getIsoWeekdayMon0(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1;
}

export function getUkTimezoneAbbr(isoDate: string): 'GMT' | 'BST' {
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    const sample = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      timeZoneName: 'short',
    }).formatToParts(sample);
    const tz = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    return tz.includes('BST') ? 'BST' : 'GMT';
  } catch {
    return 'GMT';
  }
}

export function getUkNow(
  minYyyymmdd?: string | null,
  maxYyyymmdd?: string | null
): { dateStr: string; timeSec: number; tzAbbr: 'GMT' | 'BST' } {
  const now = new Date();
  let dateStr = '2026-11-26';
  let timeSec = 15 * 3600 + 20 * 60;
  let tzAbbr: 'GMT' | 'BST' = 'GMT';

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).formatToParts(now);

    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const y = get('year');
    const mo = get('month');
    const da = get('day');
    const h = Number(get('hour')) % 24;
    const mi = Number(get('minute'));
    const s = Number(get('second'));
    if (y && mo && da) {
      dateStr = `${y}-${mo}-${da}`;
    }
    if (Number.isFinite(h) && Number.isFinite(mi) && Number.isFinite(s)) {
      timeSec = h * 3600 + mi * 60 + s;
    }
    tzAbbr = get('timeZoneName').includes('BST') ? 'BST' : 'GMT';
  } catch {
    // Keep safe UK default
  }

  const minIso = isoFromYyyymmdd(minYyyymmdd);
  const maxIso = isoFromYyyymmdd(maxYyyymmdd);
  if (minIso && dateStr < minIso) dateStr = minIso;
  if (maxIso && dateStr > maxIso) dateStr = maxIso;

  return { dateStr, timeSec, tzAbbr: getUkTimezoneAbbr(dateStr) || tzAbbr };
}

export function formatSimTime(sec: number, includeSeconds = false): string {
  const safe = Math.max(0, Math.floor(sec));
  const wrapped = safe % 86400;
  const h = Math.floor(wrapped / 3600);
  const m = Math.floor((wrapped % 3600) / 60);
  const s = wrapped % 60;
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  if (!includeSeconds) return `${hh}:${mm}`;
  return `${hh}:${mm}:${String(s).padStart(2, '0')}`;
}

export function formatUkDateShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${days[dt.getUTCDay()]} ${d} ${months[dt.getUTCMonth()]}`;
}

/**
 * Resolves the 3 user-facing shortcuts relative to the currently selected week,
 * clamped inside the feed's scheduled timetable coverage window:
 * - Weekday afternoon: weekday (Mon–Fri) at 15:20 UK time
 * - Friday evening: Friday at 21:00 (9 pm) UK time
 * - Sunday afternoon: Sunday of the same weekend at 14:00 (2 pm) UK time
 */
export function getShortcutDateTime(
  shortcut: SimulationShortcutId,
  anchorIsoDate: string,
  minYyyymmdd?: string | null,
  maxYyyymmdd?: string | null
): { dateStr: string; timeSec: number; label: string } {
  const dow = getIsoWeekdayMon0(anchorIsoDate); // 0=Mon .. 4=Fri, 5=Sat, 6=Sun
  const mondayOfWeek = addDaysToIsoDate(anchorIsoDate, -dow);

  let targetDate: string;
  let timeSec: number;
  let label: string;

  if (shortcut === 'after_school') {
    // Use current weekday (Mon–Fri), or Thursday if currently on weekend
    const weekdayDow = dow <= 4 ? dow : 3;
    targetDate = addDaysToIsoDate(mondayOfWeek, weekdayDow);
    timeSec = 15 * 3600 + 20 * 60; // 15:20
    label = 'Weekday afternoon (15:20)';
  } else if (shortcut === 'friday_evening') {
    targetDate = addDaysToIsoDate(mondayOfWeek, 4); // Friday
    timeSec = 21 * 3600; // 21:00 (9:00 pm)
    label = 'Friday evening (21:00)';
  } else {
    targetDate = addDaysToIsoDate(mondayOfWeek, 6); // Sunday of same weekend
    timeSec = 14 * 3600; // 14:00 (2:00 pm)
    label = 'Sunday afternoon (14:00)';
  }

  const minIso = isoFromYyyymmdd(minYyyymmdd);
  const maxIso = isoFromYyyymmdd(maxYyyymmdd);
  if (minIso && targetDate < minIso) {
    // Shift forward by 7 days if earlier than start
    targetDate = addDaysToIsoDate(targetDate, 7);
    if (targetDate < minIso) targetDate = minIso;
  }
  if (maxIso && targetDate > maxIso) {
    targetDate = addDaysToIsoDate(targetDate, -7);
    if (targetDate > maxIso) targetDate = maxIso;
  }

  return { dateStr: targetDate, timeSec, label };
}

/**
 * Builds cumulative polyline distance arrays for a variant so vehicle interpolation
 * along published route geometry runs in O(log P) per active vehicle at 60fps.
 */
export function precomputeVariantGeometry(
  variant: TransitRouteVariant
): PrecomputedVariantGeometry | null {
  if (!variant.hasPublishedGeometry || variant.fullPath.length < 2 || variant.stops.length < 2) {
    return null;
  }

  const pts = variant.fullPath;
  const n = pts.length;
  const cumDistM = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * LAT_M_PER_DEG;
    const dx = (pts[i][1] - pts[i - 1][1]) * LNG_M_PER_DEG;
    cumDistM[i] = cumDistM[i - 1] + Math.hypot(dx, dy);
  }
  const totalDistM = cumDistM[n - 1];
  if (totalDistM <= 0) return null;

  const stopCount = variant.stops.length;
  const stopDistM = new Float64Array(stopCount);

  if (variant.stopShapeDistancesM && variant.stopShapeDistancesM.length === stopCount) {
    for (let i = 0; i < stopCount; i++) {
      stopDistM[i] = Math.min(totalDistM, Math.max(0, variant.stopShapeDistancesM[i]));
    }
  } else {
    // Fallback monotonic projection if precomputed distances were absent
    let lastSeg = 0;
    let lastAlong = 0;
    for (let s = 0; s < stopCount; s++) {
      const sx = variant.stops[s].lng * LNG_M_PER_DEG;
      const sy = variant.stops[s].lat * LAT_M_PER_DEG;
      let bestSq = Infinity;
      let bestAlong = lastAlong;
      let bestSeg = lastSeg;
      for (let i = lastSeg; i < n - 1; i++) {
        const ax = pts[i][1] * LNG_M_PER_DEG;
        const ay = pts[i][0] * LAT_M_PER_DEG;
        const bx = pts[i + 1][1] * LNG_M_PER_DEG;
        const by = pts[i + 1][0] * LAT_M_PER_DEG;
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        let t = lenSq > 0 ? ((sx - ax) * dx + (sy - ay) * dy) / lenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const dSq = (sx - (ax + t * dx)) ** 2 + (sy - (ay + t * dy)) ** 2;
        const along = cumDistM[i] + t * (cumDistM[i + 1] - cumDistM[i]);
        if (along + 1 < lastAlong) continue;
        if (dSq < bestSq) {
          bestSq = dSq;
          bestAlong = Math.max(lastAlong, along);
          bestSeg = i;
        }
      }
      lastSeg = bestSeg;
      lastAlong = Math.min(totalDistM, bestAlong);
      stopDistM[s] = lastAlong;
    }
  }

  return {
    variantId: variant.variantId,
    fullPath: pts,
    cumDistM,
    totalDistM,
    stopDistM,
  };
}

/**
 * Samples [lat, lng] and compass bearing (degrees clockwise from North) at distance `distM`
 * along a precomputed polyline.
 */
function samplePolylineAtDistance(
  geom: PrecomputedVariantGeometry,
  distM: number
): { lat: number; lng: number; bearingDeg: number } {
  const pts = geom.fullPath;
  const cum = geom.cumDistM;
  const n = pts.length;
  const clamped = Math.max(0, Math.min(geom.totalDistM, distM));

  // Binary search segment index where cum[lo] <= clamped <= cum[lo + 1]
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= clamped) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cum[lo];
  const segEnd = cum[lo + 1];
  const segLen = segEnd - segStart;
  const t = segLen > 0 ? (clamped - segStart) / segLen : 0;

  const latA = pts[lo][0];
  const lngA = pts[lo][1];
  const latB = pts[lo + 1][0];
  const lngB = pts[lo + 1][1];

  const lat = latA + (latB - latA) * t;
  const lng = lngA + (lngB - lngA) * t;

  const dy = (latB - latA) * LAT_M_PER_DEG;
  const dx = (lngB - lngA) * LNG_M_PER_DEG;
  // Compass bearing: 0 = North, 90 = East, 180 = South, 270 = West
  const bearingDeg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;

  return { lat, lng, bearingDeg };
}

/**
 * Evaluates a single scheduled trip at simulation time `simTimeSec` (seconds from UK midnight).
 * - Holds vehicle at stop during scheduled dwell time (arrSec[i] <= t <= depSec[i]).
 * - Moves smoothly along published route geometry between stops proportional to elapsed scheduled time.
 * - Skips animation if timings or published route geometry are missing.
 */
export function evaluateTripAtTime(
  trip: DailySimulationTrip,
  variant: TransitRouteVariant | undefined,
  geom: PrecomputedVariantGeometry | undefined,
  simTimeSec: number
): SimulatedVehicleState | null {
  if (!trip.hasValidTimings || !trip.hasPublishedGeometry || !variant || !geom) {
    return null;
  }
  if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) {
    return null;
  }

  const arr = trip.arrSec;
  const dep = trip.depSec;
  const nStops = arr.length;
  if (nStops < 2 || variant.stops.length !== nStops) return null;

  // Binary search largest index i such that arr[i] <= simTimeSec
  let lo = 0;
  let hi = nStops - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid] <= simTimeSec) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const i = lo;
  const totalSpan = Math.max(1, trip.endSec - trip.startSec);
  const progress01 = Math.max(0, Math.min(1, (simTimeSec - trip.startSec) / totalSpan));

  // Case 1: Holding at stop i during scheduled dwell time (or at exact arrival / terminus)
  if (simTimeSec <= dep[i] || i === nStops - 1) {
    const stopDist = geom.stopDistM[i];
    const sample = samplePolylineAtDistance(geom, stopDist);
    const curStop = variant.stops[i];
    const nextIdx = Math.min(nStops - 1, i + 1);
    const nextStop = variant.stops[nextIdx];
    const hasScheduledDwell = dep[i] > arr[i];

    return {
      tripId: trip.tripId,
      variantId: trip.variantId,
      serviceId: trip.serviceId,
      serviceCode: trip.serviceCode,
      mode: trip.mode,
      directionLabel: trip.directionLabel,
      destination: trip.destination,
      dayOffset: trip.dayOffset,
      lat: curStop.lat,
      lng: curStop.lng,
      bearingDeg: sample.bearingDeg,
      isDwelling: hasScheduledDwell || i === nStops - 1 || simTimeSec === arr[i],
      dwellUntilSec: hasScheduledDwell ? dep[i] : null,
      currentStopName: curStop.name,
      currentStopIndicator: curStop.indicator,
      prevStopName: curStop.name,
      prevStopDepartureSec: dep[i],
      nextStopName: nextStop.name,
      nextStopIndicator: nextStop.indicator,
      nextStopArrivalSec: arr[nextIdx],
      nextStopIdx: nextIdx,
      totalStops: nStops,
      progress01,
    };
  }

  // Case 2: Travelling between stop i (dep[i]) and stop i + 1 (arr[i + 1]) along route geometry
  const nextIdx = i + 1;
  const legStartSec = dep[i];
  const legEndSec = arr[nextIdx];
  const legDuration = legEndSec - legStartSec;
  const frac = legDuration > 0 ? Math.max(0, Math.min(1, (simTimeSec - legStartSec) / legDuration)) : 1;

  const d0 = geom.stopDistM[i];
  const d1 = geom.stopDistM[nextIdx];
  const targetDistM = d0 + (d1 - d0) * frac;
  const sample = samplePolylineAtDistance(geom, targetDistM);

  const prevStop = variant.stops[i];
  const nextStop = variant.stops[nextIdx];

  return {
    tripId: trip.tripId,
    variantId: trip.variantId,
    serviceId: trip.serviceId,
    serviceCode: trip.serviceCode,
    mode: trip.mode,
    directionLabel: trip.directionLabel,
    destination: trip.destination,
    dayOffset: trip.dayOffset,
    lat: sample.lat,
    lng: sample.lng,
    bearingDeg: sample.bearingDeg,
    isDwelling: false,
    dwellUntilSec: null,
    currentStopName: null,
    currentStopIndicator: null,
    prevStopName: prevStop.name,
    prevStopDepartureSec: dep[i],
    nextStopName: nextStop.name,
    nextStopIndicator: nextStop.indicator,
    nextStopArrivalSec: arr[nextIdx],
    nextStopIdx: nextIdx,
    totalStops: nStops,
    progress01,
  };
}

export function distanceMetersBetween(a: LatLngPoint, b: LatLngPoint): number {
  const dy = (b.lat - a.lat) * LAT_M_PER_DEG;
  const dx = (b.lng - a.lng) * LNG_M_PER_DEG;
  return Math.hypot(dx, dy);
}

/**
 * Computes nearby stops for a selected youth venue and their next scheduled departures
 * at the currently selected UK date & time (including after-midnight trips).
 */
export function computeNearbyStopDepartures(
  venuePosition: LatLngPoint,
  allStops: readonly TransitStopRecord[],
  dailyTrips: readonly DailySimulationTrip[],
  variantsById: Readonly<Record<string, TransitRouteVariant>>,
  simTimeSec: number,
  options?: {
    primaryRadiusM?: number;
    fallbackRadiusM?: number;
    maxStops?: number;
    maxDeparturesPerStop?: number;
    horizonSec?: number;
  }
): NearbyStopDeparturesGroup[] {
  const primaryRadiusM = options?.primaryRadiusM ?? 450;
  const fallbackRadiusM = options?.fallbackRadiusM ?? 900;
  const maxStops = options?.maxStops ?? 5;
  const maxDeparturesPerStop = options?.maxDeparturesPerStop ?? 4;
  const horizonSec = options?.horizonSec ?? 7200; // 2-hour lookahead

  // Score scheduled stops near venue (always prioritize stops that have scheduled services)
  const candidates: Array<{ stop: TransitStopRecord; distM: number }> = [];
  for (const stop of allStops) {
    if (!stop.hasScheduledService) continue;
    const distM = distanceMetersBetween(venuePosition, { lat: stop.lat, lng: stop.lng });
    if (distM <= fallbackRadiusM) {
      candidates.push({ stop, distM });
    }
  }
  candidates.sort((a, b) => a.distM - b.distM);

  const withinPrimary = candidates.filter((c) => c.distM <= primaryRadiusM);
  const chosen = (withinPrimary.length >= 2 ? withinPrimary : candidates).slice(0, maxStops);
  if (chosen.length === 0) return [];

  const chosenStopIds = new Set(chosen.map((c) => c.stop.id));
  const departuresByStopId = new Map<string, NearbyStopDeparture[]>();
  for (const c of chosen) {
    departuresByStopId.set(c.stop.id, []);
  }

  // Pre-index which variant stop indices match our chosen nearby stops
  const variantMatches = new Map<string, Array<{ stopIdx: number; stopId: string }>>();
  for (const variantId of Object.keys(variantsById)) {
    const v = variantsById[variantId];
    let list: Array<{ stopIdx: number; stopId: string }> | null = null;
    for (let i = 0; i < v.stops.length - 1; i++) {
      // Exclude final alighting-only terminus stop (no onward departure)
      const stId = v.stops[i].stopId;
      if (chosenStopIds.has(stId)) {
        if (!list) list = [];
        list.push({ stopIdx: i, stopId: stId });
      }
    }
    if (list) variantMatches.set(variantId, list);
  }

  const maxLookaheadSec = simTimeSec + horizonSec;

  for (const trip of dailyTrips) {
    if (trip.endSec < simTimeSec || trip.startSec > maxLookaheadSec) continue;
    const matches = variantMatches.get(trip.variantId);
    if (!matches) continue;

    for (const m of matches) {
      const depSec = trip.depSec[m.stopIdx];
      if (typeof depSec !== 'number' || depSec < 0) continue;
      if (depSec >= simTimeSec && depSec <= maxLookaheadSec) {
        const arr = departuresByStopId.get(m.stopId);
        if (arr) {
          arr.push({
            tripId: trip.tripId,
            variantId: trip.variantId,
            serviceId: trip.serviceId,
            serviceCode: trip.serviceCode,
            mode: trip.mode,
            directionLabel: trip.directionLabel,
            destination: trip.destination,
            departureSec: depSec,
            minutesAway: Math.max(0, Math.round((depSec - simTimeSec) / 60)),
          });
        }
      }
    }
  }

  return chosen.map(({ stop, distM }) => {
    const raw = departuresByStopId.get(stop.id) ?? [];
    raw.sort((a, b) => a.departureSec - b.departureSec);
    // Deduplicate identical (serviceCode, destination, departureSec) if any
    const seen = new Set<string>();
    const unique: NearbyStopDeparture[] = [];
    for (const dep of raw) {
      const key = `${dep.serviceCode}|${dep.destination}|${dep.departureSec}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(dep);
      if (unique.length >= maxDeparturesPerStop) break;
    }

    return {
      stop,
      distanceMeters: Math.round(distM),
      walkMinutes: Math.max(1, Math.round(distM / 80)),
      departures: unique,
    };
  });
}
