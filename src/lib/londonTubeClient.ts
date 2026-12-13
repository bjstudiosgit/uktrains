import { fetchAndDecompressJson } from './ukNationalBoundaries';

export type TubeLineId =
  | 'bakerloo'
  | 'central'
  | 'circle'
  | 'district'
  | 'hammersmith-city'
  | 'jubilee'
  | 'metropolitan'
  | 'northern'
  | 'piccadilly'
  | 'victoria'
  | 'waterloo-city';

export interface TubeLineMeta {
  readonly id: TubeLineId;
  readonly name: string;
  readonly shortName: string;
  readonly color: string;
  readonly textColor: string;
  readonly summary: string;
}

export const LONDON_TUBE_LINE_META: readonly TubeLineMeta[] = [
  {
    id: 'bakerloo',
    name: 'Bakerloo',
    shortName: 'BAK',
    color: '#B36305',
    textColor: '#FFFFFF',
    summary: 'Harrow & Wealdstone – Elephant & Castle',
  },
  {
    id: 'central',
    name: 'Central',
    shortName: 'CEN',
    color: '#E32017',
    textColor: '#FFFFFF',
    summary: 'West Ruislip / Ealing Broadway – Epping / Hainault',
  },
  {
    id: 'circle',
    name: 'Circle',
    shortName: 'CIR',
    color: '#FFD300',
    textColor: '#111827',
    summary: 'Hammersmith – Edgware Road via Victoria & Liverpool St',
  },
  {
    id: 'district',
    name: 'District',
    shortName: 'DIS',
    color: '#00782A',
    textColor: '#FFFFFF',
    summary: 'Wimbledon / Richmond / Ealing Broadway – Upminster',
  },
  {
    id: 'hammersmith-city',
    name: 'Hammersmith & City',
    shortName: 'H&C',
    color: '#F3A9BB',
    textColor: '#111827',
    summary: 'Hammersmith – Barking',
  },
  {
    id: 'jubilee',
    name: 'Jubilee',
    shortName: 'JUB',
    color: '#A0A5A9',
    textColor: '#111827',
    summary: 'Stanmore – Stratford via Canary Wharf',
  },
  {
    id: 'metropolitan',
    name: 'Metropolitan',
    shortName: 'MET',
    color: '#9B0056',
    textColor: '#FFFFFF',
    summary: 'Amersham / Chesham / Uxbridge / Watford – Aldgate',
  },
  {
    id: 'northern',
    name: 'Northern',
    shortName: 'NOR',
    color: '#000000',
    textColor: '#FFFFFF',
    summary: 'Edgware / High Barnet – Morden / Battersea Power Stn',
  },
  {
    id: 'piccadilly',
    name: 'Piccadilly',
    shortName: 'PIC',
    color: '#003688',
    textColor: '#FFFFFF',
    summary: 'Heathrow / Uxbridge – Cockfosters',
  },
  {
    id: 'victoria',
    name: 'Victoria',
    shortName: 'VIC',
    color: '#0098D4',
    textColor: '#FFFFFF',
    summary: 'Brixton – Walthamstow Central',
  },
  {
    id: 'waterloo-city',
    name: 'Waterloo & City',
    shortName: 'W&C',
    color: '#95CDBA',
    textColor: '#111827',
    summary: 'Waterloo – Bank',
  },
] as const;

export const LONDON_TUBE_LINE_META_MAP: Readonly<Record<TubeLineId, TubeLineMeta>> = {
  bakerloo: LONDON_TUBE_LINE_META[0],
  central: LONDON_TUBE_LINE_META[1],
  circle: LONDON_TUBE_LINE_META[2],
  district: LONDON_TUBE_LINE_META[3],
  'hammersmith-city': LONDON_TUBE_LINE_META[4],
  jubilee: LONDON_TUBE_LINE_META[5],
  metropolitan: LONDON_TUBE_LINE_META[6],
  northern: LONDON_TUBE_LINE_META[7],
  piccadilly: LONDON_TUBE_LINE_META[8],
  victoria: LONDON_TUBE_LINE_META[9],
  'waterloo-city': LONDON_TUBE_LINE_META[10],
};

export const LONDON_TUBE_BOUNDS = {
  north: 51.675,
  south: 51.395,
  east: 0.165,
  west: -0.52,
} as const;

export interface TubeLineRecord {
  id: TubeLineId;
  name: string;
  shortName: string;
  color: string;
  textColor: string;
  stationCount: number;
  routeLengthKm: number;
  dailyTrips: number;
  peakTrains: number;
  segments: Array<Array<[number, number]>>;
}

export interface TubeStationRecord {
  id: string;
  name: string;
  lat: number;
  lng: number;
  zone: string;
  lines: TubeLineId[];
  isInterchange: boolean;
}

export interface TubeRouteVariant {
  id: string;
  lineId: TubeLineId;
  direction: string;
  name: string;
  originName: string;
  destinationName: string;
  stopIds: string[];
  path: Array<[number, number]>;
  totalDistM: number;
  stopDistM: number[];
}

export interface TubeNetworkMeta {
  generatedAt: string;
  source: string;
  attribution: string;
  scheduleType: string;
  lineCount: number;
  stationCount: number;
  variantCount: number;
  dailyTrips: number;
  peakSimultaneousTrains: number;
  peakTime: string;
  totalRouteLengthKm: number;
  osmMatchedPairs: number;
  fallbackPairs: number;
}

export interface TubeNetworkDataset {
  meta: TubeNetworkMeta;
  lines: TubeLineRecord[];
  stations: TubeStationRecord[];
  variants: TubeRouteVariant[];
}

export type TubeTripTuple = [
  id: string,
  lineId: TubeLineId,
  variantId: string,
  depSec: number,
  arrSec: number,
  deltas: number[],
];

export interface TubeScheduleDataset {
  meta: {
    generatedAt: string;
    scheduleType: string;
    dailyTrips: number;
    peakSimultaneousTrains: number;
    peakTime: string;
  };
  trips: TubeTripTuple[];
}

export interface PreparedTubeVariant extends TubeRouteVariant {
  cumDistM: Float64Array;
  bounds: [number, number, number, number]; // [minLat, maxLat, minLng, maxLng]
}

export interface TubeExpandedTrip {
  id: string;
  lineId: TubeLineId;
  variantId: string;
  depSec: number;
  arrSec: number;
  deltas: number[];
}

export interface TubeStationDeparture {
  tripId: string;
  lineId: TubeLineId;
  destinationName: string;
  depSec: number;
}

export interface PreparedLondonTubeEngine {
  network: TubeNetworkDataset;
  schedule: TubeScheduleDataset;
  lineById: Map<TubeLineId, TubeLineRecord>;
  stationById: Map<string, TubeStationRecord>;
  variantById: Map<string, PreparedTubeVariant>;
  trips: TubeExpandedTrip[];
  departuresByStationId: Map<string, TubeStationDeparture[]>;
}

export interface TubeCallingPoint {
  stationId: string;
  stationName: string;
  lat: number;
  lng: number;
  arrSec: number;
  depSec: number;
  hasPassed: boolean;
  isCurrent: boolean;
}

export interface SimulatedTubeTrainState {
  tripId: string;
  variantId: string;
  lineId: TubeLineId;
  lineName: string;
  shortName: string;
  color: string;
  textColor: string;
  originName: string;
  destinationName: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
  currentStationName: string;
  nextStationName: string;
  nextStopArrivalSec: number;
  startSec: number;
  endSec: number;
  progress01: number;
  stopIndex: number;
  totalStops: number;
  callingPoints: TubeCallingPoint[];
}

const DWELL_SEC = 20; // Realistic 20s London Underground platform dwell
const LAT_M = 111320;
const LNG_M = 111320 * Math.cos((51.5074 * Math.PI) / 180);

let networkPromise: Promise<TubeNetworkDataset> | null = null;
let schedulePromise: Promise<TubeScheduleDataset> | null = null;
let enginePromise: Promise<PreparedLondonTubeEngine> | null = null;

export function fetchLondonTubeNetwork(): Promise<TubeNetworkDataset> {
  if (!networkPromise) {
    networkPromise = (
      fetchAndDecompressJson('/data/london-tube/network.json.gz') as Promise<TubeNetworkDataset>
    ).catch((err) => {
      networkPromise = null;
      throw err;
    });
  }
  return networkPromise;
}

export function fetchLondonTubeSchedule(): Promise<TubeScheduleDataset> {
  if (!schedulePromise) {
    schedulePromise = (
      fetchAndDecompressJson('/data/london-tube/schedule.json.gz') as Promise<TubeScheduleDataset>
    ).catch((err) => {
      schedulePromise = null;
      throw err;
    });
  }
  return schedulePromise;
}

function distM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dx = (lng2 - lng1) * LNG_M;
  const dy = (lat2 - lat1) * LAT_M;
  return Math.hypot(dx, dy);
}

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dx = (lng2 - lng1) * LNG_M;
  const dy = (lat2 - lat1) * LAT_M;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return 0;
  const rad = Math.atan2(dx, dy);
  return ((rad * 180) / Math.PI + 360) % 360;
}

function prepareVariant(v: TubeRouteVariant): PreparedTubeVariant {
  const n = v.path.length;
  const cum = new Float64Array(n);
  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;

  for (let i = 0; i < n; i++) {
    const [lat, lng] = v.path[i];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (i > 0) {
      cum[i] = cum[i - 1] + distM(v.path[i - 1][0], v.path[i - 1][1], lat, lng);
    }
  }

  return {
    ...v,
    cumDistM: cum,
    bounds: [minLat, maxLat, minLng, maxLng],
  };
}

export function fetchLondonTubeEngine(): Promise<PreparedLondonTubeEngine> {
  if (!enginePromise) {
    enginePromise = Promise.all([fetchLondonTubeNetwork(), fetchLondonTubeSchedule()])
      .then(([network, schedule]) => {
        const lineById = new Map<TubeLineId, TubeLineRecord>();
        for (const l of network.lines) {
          lineById.set(l.id, l);
        }

        const stationById = new Map<string, TubeStationRecord>();
        for (const st of network.stations) {
          stationById.set(st.id, st);
        }

        const variantById = new Map<string, PreparedTubeVariant>();
        for (const v of network.variants) {
          variantById.set(v.id, prepareVariant(v));
        }

        const trips: TubeExpandedTrip[] = [];
        const departuresByStationId = new Map<string, TubeStationDeparture[]>();

        for (const tuple of schedule.trips) {
          const [id, lineId, variantId, depSec, arrSec, deltas] = tuple;
          const variant = variantById.get(variantId);
          if (!variant) continue;

          trips.push({ id, lineId, variantId, depSec, arrSec, deltas });

          // Include post-midnight wrap-around so late-night trains run smoothly past 00:00
          if (arrSec > 86400) {
            trips.push({
              id: `${id}@prev`,
              lineId,
              variantId,
              depSec: depSec - 86400,
              arrSec: arrSec - 86400,
              deltas,
            });
          }

          // Index station departures (excluding final terminus)
          const stopCount = Math.min(variant.stopIds.length, deltas.length);
          for (let s = 0; s < stopCount - 1; s++) {
            const stId = variant.stopIds[s];
            const stDepSec = (depSec + deltas[s]) % 86400;
            let list = departuresByStationId.get(stId);
            if (!list) {
              list = [];
              departuresByStationId.set(stId, list);
            }
            list.push({
              tripId: id,
              lineId,
              destinationName: variant.destinationName,
              depSec: stDepSec,
            });
          }
        }

        for (const list of departuresByStationId.values()) {
          list.sort((a, b) => a.depSec - b.depSec);
        }

        return {
          network,
          schedule,
          lineById,
          stationById,
          variantById,
          trips,
          departuresByStationId,
        };
      })
      .catch((err) => {
        enginePromise = null;
        throw err;
      });
  }
  return enginePromise;
}

function samplePolylineAtDistance(
  path: Array<[number, number]>,
  cumDistM: Float64Array,
  targetDistM: number
): { lat: number; lng: number; bearingDeg: number } {
  const n = path.length;
  if (n === 0) return { lat: 51.5074, lng: -0.1278, bearingDeg: 0 };
  if (n === 1) return { lat: path[0][0], lng: path[0][1], bearingDeg: 0 };

  const total = cumDistM[n - 1];
  if (targetDistM <= 0 || total <= 0) {
    return {
      lat: path[0][0],
      lng: path[0][1],
      bearingDeg: computeBearingDeg(path[0][0], path[0][1], path[1][0], path[1][1]),
    };
  }
  if (targetDistM >= total) {
    return {
      lat: path[n - 1][0],
      lng: path[n - 1][1],
      bearingDeg: computeBearingDeg(path[n - 2][0], path[n - 2][1], path[n - 1][0], path[n - 1][1]),
    };
  }

  // Binary search segment containing targetDistM
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumDistM[mid] <= targetDistM) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cumDistM[lo];
  const segEnd = cumDistM[lo + 1];
  const segLen = segEnd - segStart;
  const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetDistM - segStart) / segLen)) : 0;

  const p0 = path[lo];
  const p1 = path[lo + 1];
  const lat = p0[0] + (p1[0] - p0[0]) * t;
  const lng = p0[1] + (p1[1] - p0[1]) * t;
  const bearingDeg = computeBearingDeg(p0[0], p0[1], p1[0], p1[1]);

  return { lat, lng, bearingDeg };
}

export function evaluateTubeTrainAtTime(
  trip: TubeExpandedTrip,
  variant: PreparedTubeVariant,
  line: TubeLineRecord,
  stationById: Map<string, TubeStationRecord>,
  simTimeSec: number,
  includeCallingPoints = false
): SimulatedTubeTrainState | null {
  if (simTimeSec < trip.depSec || simTimeSec > trip.arrSec) return null;

  const stopCount = Math.min(variant.stopIds.length, trip.deltas.length, variant.stopDistM.length);
  if (stopCount < 2) return null;

  const elapsed = simTimeSec - trip.depSec;
  const totalDur = Math.max(1, trip.arrSec - trip.depSec);
  const progress01 = Math.max(0, Math.min(1, elapsed / totalDur));

  // Find current leg i -> i + 1 via binary search on trip.deltas
  let lo = 0;
  let hi = stopCount - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (trip.deltas[mid] <= elapsed) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const legStartDelta = trip.deltas[lo];
  const legEndDelta = trip.deltas[lo + 1];
  const legDur = Math.max(1, legEndDelta - legStartDelta);
  const dwell = lo === 0 ? Math.min(10, legDur * 0.2) : Math.min(DWELL_SEC, legDur * 0.35);

  const timeIntoLeg = elapsed - legStartDelta;
  let isDwelling = false;
  let legFrac = 0;

  if (timeIntoLeg <= dwell) {
    isDwelling = true;
    legFrac = 0;
  } else {
    const moveDur = Math.max(1, legDur - dwell);
    legFrac = Math.max(0, Math.min(1, (timeIntoLeg - dwell) / moveDur));
  }

  const d0 = variant.stopDistM[lo];
  const d1 = variant.stopDistM[lo + 1];
  const targetDistM = d0 + (d1 - d0) * legFrac;
  const sampled = samplePolylineAtDistance(variant.path, variant.cumDistM, targetDistM);

  const curStopId = variant.stopIds[lo];
  const nextStopId = variant.stopIds[lo + 1];
  const curStop = stationById.get(curStopId);
  const nextStop = stationById.get(nextStopId);

  let callingPoints: TubeCallingPoint[] = [];
  if (includeCallingPoints) {
    callingPoints = [];
    for (let i = 0; i < stopCount; i++) {
      const stId = variant.stopIds[i];
      const st = stationById.get(stId);
      const arrS = trip.depSec + trip.deltas[i];
      const depS = i === stopCount - 1 ? arrS : arrS + (i === 0 ? 0 : DWELL_SEC);
      callingPoints.push({
        stationId: stId,
        stationName: st?.name ?? stId,
        lat: st?.lat ?? variant.path[0][0],
        lng: st?.lng ?? variant.path[0][1],
        arrSec: arrS,
        depSec: depS,
        hasPassed: simTimeSec > depS,
        isCurrent: i === lo && isDwelling,
      });
    }
  }

  return {
    tripId: trip.id,
    variantId: trip.variantId,
    lineId: line.id,
    lineName: line.name,
    shortName: line.shortName,
    color: line.color,
    textColor: line.textColor,
    originName: variant.originName,
    destinationName: variant.destinationName,
    lat: sampled.lat,
    lng: sampled.lng,
    bearingDeg: sampled.bearingDeg,
    isDwelling,
    currentStationName: curStop?.name ?? variant.originName,
    nextStationName: nextStop?.name ?? variant.destinationName,
    nextStopArrivalSec: trip.depSec + legEndDelta,
    startSec: trip.depSec,
    endSec: trip.arrSec,
    progress01,
    stopIndex: lo,
    totalStops: stopCount,
    callingPoints,
  };
}

export function getUpcomingTubeDepartures(
  engine: PreparedLondonTubeEngine,
  stationId: string,
  simTimeSec: number,
  limit = 10
): Array<TubeStationDeparture & { inMin: number }> {
  const list = engine.departuresByStationId.get(stationId);
  if (!list || list.length === 0) return [];
  const normSec = ((simTimeSec % 86400) + 86400) % 86400;

  // Binary search first departure >= normSec
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].depSec < normSec) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const results: Array<TubeStationDeparture & { inMin: number }> = [];
  for (let i = 0; i < Math.min(limit, list.length); i++) {
    const idx = (lo + i) % list.length;
    const item = list[idx];
    const diff = item.depSec >= normSec ? item.depSec - normSec : item.depSec + 86400 - normSec;
    results.push({
      ...item,
      inMin: Math.max(0, Math.round(diff / 60)),
    });
  }
  return results;
}

export function formatTubeTimeSec(sec: number): string {
  const norm = ((Math.floor(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
