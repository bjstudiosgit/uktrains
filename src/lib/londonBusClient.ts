import { fetchAndDecompressJson } from './ukNationalBoundaries';

export type LondonBusCategory = 'day' | '24hour' | 'superloop' | 'night' | 'school';

export const LONDON_BUS_BOUNDS = {
  north: 51.72,
  south: 51.26,
  east: 0.34,
  west: -0.54,
} as const;

export const LONDON_BUS_CATEGORY_META: Readonly<
  Record<LondonBusCategory, { label: string; color: string; shortLabel: string }>
> = {
  day: { label: 'Day Bus', color: '#DC241F', shortLabel: 'Day' },
  '24hour': { label: '24-Hour Bus', color: '#DC241F', shortLabel: '24h' },
  superloop: { label: 'Superloop Express', color: '#007229', shortLabel: 'Superloop' },
  night: { label: 'Night Bus', color: '#1D2951', shortLabel: 'Night' },
  school: { label: 'School Service', color: '#B91C1C', shortLabel: 'School' },
};

export interface LondonBusMeta {
  generatedAt: string;
  feedDate: string;
  source: string;
  attribution: string;
  licence: string;
  scheduleType: string;
  coverage: string;
  routeCount: number;
  stopCount: number;
  variantCount: number;
  totalRouteLengthKm: number;
  dailyTrips: number;
  peakSimultaneousBuses: number;
  peakTime: string;
  osmSnapRatePct: number;
  byCategory: Record<LondonBusCategory, number>;
}

export interface LondonBusRouteRecord {
  id: string;
  name: string;
  category: LondonBusCategory;
  color: string;
  textColor: string;
  originName: string;
  destinationName: string;
  lengthKm: number;
  variantIndices: number[];
}

export interface LondonBusStopRecord {
  id: string;
  name: string;
  lat: number;
  lng: number;
  routes: string[];
}

export interface LondonBusVariantRecord {
  id: string;
  routeId: string;
  routeName: string;
  direction: 'outbound' | 'inbound' | string;
  originName: string;
  destinationName: string;
  bbox: [number, number, number, number]; // [minLat, maxLat, minLng, maxLng]
  totalDistM: number;
  stopIds: string[];
  stopDistM: number[];
  path: Array<[number, number]>;
}

export interface LondonBusNetworkDataset {
  meta: LondonBusMeta;
  routes: LondonBusRouteRecord[];
  stops: LondonBusStopRecord[];
  variants: LondonBusVariantRecord[];
}

/** Compact tuple: [tripNumericId, routeId, variantIndex, startSec, endSec] */
export type CompactLondonBusTrip = [number, string, number, number, number];

export interface LondonBusScheduleDataset {
  meta: LondonBusMeta;
  trips: CompactLondonBusTrip[];
}

export interface SimulatedLondonBusState {
  tripId: string;
  routeId: string;
  routeName: string;
  category: LondonBusCategory;
  color: string;
  direction: string;
  originName: string;
  destinationName: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
  currentStopName: string | null;
  prevStopName: string;
  nextStopName: string;
  startSec: number;
  endSec: number;
  progress01: number;
  path: Array<[number, number]>;
  stopCount: number;
}

const LAT_M_PER_DEG = 111320;
const LNG_M_PER_DEG = 111320 * Math.cos((51.5074 * Math.PI) / 180);

let manifestPromise: Promise<LondonBusMeta> | null = null;
let networkPromise: Promise<LondonBusNetworkDataset> | null = null;
let schedulePromise: Promise<LondonBusScheduleDataset> | null = null;

export async function fetchLondonBusManifest(): Promise<LondonBusMeta> {
  if (!manifestPromise) {
    manifestPromise = fetch('/data/london-buses/manifest.json', { cache: 'force-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching London Bus manifest`);
        return (await res.json()) as LondonBusMeta;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

export async function fetchLondonBusNetwork(): Promise<LondonBusNetworkDataset> {
  if (!networkPromise) {
    networkPromise = fetchAndDecompressJson('/data/london-buses/network.json.gz')
      .then((d) => d as LondonBusNetworkDataset)
      .catch((err) => {
        networkPromise = null;
        throw err;
      });
  }
  return networkPromise;
}

export async function fetchLondonBusSchedule(): Promise<LondonBusScheduleDataset> {
  if (!schedulePromise) {
    schedulePromise = fetchAndDecompressJson('/data/london-buses/schedule.json.gz')
      .then((d) => d as LondonBusScheduleDataset)
      .catch((err) => {
        schedulePromise = null;
        throw err;
      });
  }
  return schedulePromise;
}

export function precomputeVariantCumDist(path: Array<[number, number]>): Float64Array {
  const n = path.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const dy = (path[i][0] - path[i - 1][0]) * LAT_M_PER_DEG;
    const dx = (path[i][1] - path[i - 1][1]) * LNG_M_PER_DEG;
    cum[i] = cum[i - 1] + Math.hypot(dx, dy);
  }
  return cum;
}

/**
 * Evaluates a single London Bus trip along its road-snapped curved polyline at simTimeSec.
 */
export function evaluateLondonBusPosition(
  trip: CompactLondonBusTrip,
  variant: LondonBusVariantRecord,
  route: LondonBusRouteRecord,
  cum: Float64Array,
  simTimeSec: number
): {
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
  progress01: number;
  stopIdx: number;
} | null {
  const startSec = trip[3];
  const endSec = trip[4];
  if (simTimeSec < startSec || simTimeSec > endSec) return null;

  const pts = variant.path;
  const nPts = pts.length;
  if (nPts < 2) return null;

  const span = Math.max(1, endSec - startSec);
  const progress01 = Math.max(0, Math.min(1, (simTimeSec - startSec) / span));
  const totalDist = cum[nPts - 1] || variant.totalDistM || 1;
  const targetDistM = progress01 * totalDist;

  // Determine nearest stop leg for dwell indicator (stops within +/- 22m of scheduled stop position)
  const stopDist = variant.stopDistM;
  let stopIdx = 0;
  let sLo = 0;
  let sHi = stopDist.length - 1;
  while (sLo <= sHi) {
    const mid = (sLo + sHi) >> 1;
    if (stopDist[mid] <= targetDistM) {
      stopIdx = mid;
      sLo = mid + 1;
    } else {
      sHi = mid - 1;
    }
  }
  const distToPrevStop = Math.abs(targetDistM - (stopDist[stopIdx] ?? 0));
  const distToNextStop =
    stopIdx + 1 < stopDist.length ? Math.abs((stopDist[stopIdx + 1] ?? totalDist) - targetDistM) : Infinity;
  const isDwelling = Math.min(distToPrevStop, distToNextStop) < 22;

  // Binary search segment along cumulative distance
  let seg = 0;
  let lo = 0;
  let hi = nPts - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= targetDistM) {
      seg = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cum[seg];
  const segEnd = cum[seg + 1];
  const segLen = segEnd - segStart;
  const t = segLen > 0.01 ? (targetDistM - segStart) / segLen : 0;

  const lat = pts[seg][0] + t * (pts[seg + 1][0] - pts[seg][0]);
  const lng = pts[seg][1] + t * (pts[seg + 1][1] - pts[seg][1]);
  const dy = (pts[seg + 1][0] - pts[seg][0]) * LAT_M_PER_DEG;
  const dx = (pts[seg + 1][1] - pts[seg][1]) * LNG_M_PER_DEG;
  const bearingDeg = Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);

  // Use route color to keep type reference clean
  void route;

  return {
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    bearingDeg,
    isDwelling,
    progress01,
    stopIdx,
  };
}

export function buildFullLondonBusState(
  trip: CompactLondonBusTrip,
  variant: LondonBusVariantRecord,
  route: LondonBusRouteRecord,
  stopsById: Map<string, LondonBusStopRecord>,
  cum: Float64Array,
  simTimeSec: number
): SimulatedLondonBusState | null {
  const pos = evaluateLondonBusPosition(trip, variant, route, cum, simTimeSec);
  if (!pos) return null;

  const prevStopId = variant.stopIds[pos.stopIdx];
  const nextStopId = variant.stopIds[Math.min(variant.stopIds.length - 1, pos.stopIdx + 1)];
  const prevStopName = stopsById.get(prevStopId)?.name ?? variant.originName;
  const nextStopName = stopsById.get(nextStopId)?.name ?? variant.destinationName;

  return {
    tripId: `lbus:${trip[0]}`,
    routeId: route.id,
    routeName: route.name,
    category: route.category,
    color: route.color,
    direction: variant.direction,
    originName: variant.originName,
    destinationName: variant.destinationName,
    lat: pos.lat,
    lng: pos.lng,
    bearingDeg: pos.bearingDeg,
    isDwelling: pos.isDwelling,
    currentStopName: pos.isDwelling ? prevStopName : null,
    prevStopName,
    nextStopName,
    startSec: trip[3],
    endSec: trip[4],
    progress01: pos.progress01,
    path: variant.path,
    stopCount: variant.stopIds.length,
  };
}
