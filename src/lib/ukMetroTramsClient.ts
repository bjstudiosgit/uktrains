import { fetchAndDecompressJson } from './ukNationalBoundaries';

export type UkMetroSystemId =
  | 'glasgow-subway'
  | 'tyne-wear-metro'
  | 'london-dlr'
  | 'sheffield-supertram'
  | 'nottingham-net'
  | 'west-midlands-metro'
  | 'edinburgh-trams'
  | 'london-trams'
  | 'blackpool-tramway';

export interface UkMetroSystemMeta {
  readonly id: UkMetroSystemId;
  readonly name: string;
  readonly shortName: string;
  readonly city: string;
  readonly region: string;
  readonly operator: string;
  readonly mode: 'subway' | 'metro' | 'light_rail' | 'tram';
  readonly color: string;
  readonly textColor: string;
  readonly isLoop: boolean;
  readonly center: readonly [number, number];
  readonly zoom: number;
  readonly summary: string;
}

export const UK_METRO_SYSTEM_META: readonly UkMetroSystemMeta[] = [
  {
    id: 'glasgow-subway',
    name: 'Glasgow Subway',
    shortName: 'Glasgow',
    city: 'Glasgow',
    region: 'Scotland',
    operator: 'SPT',
    mode: 'subway',
    color: '#F58220',
    textColor: '#FFFFFF',
    isLoop: true,
    center: [55.862, -4.282],
    zoom: 13.1,
    summary: 'Inner & Outer circular underground loop · 15 stations',
  },
  {
    id: 'tyne-wear-metro',
    name: 'Tyne & Wear Metro',
    shortName: 'Tyne & Wear',
    city: 'Newcastle & Sunderland',
    region: 'North East',
    operator: 'Nexus',
    mode: 'metro',
    color: '#EAB308',
    textColor: '#111827',
    isLoop: true,
    center: [54.978, -1.545],
    zoom: 11.4,
    summary: 'Yellow coastal loop & Green Airport–Sunderland · 60 stations',
  },
  {
    id: 'london-dlr',
    name: 'London DLR',
    shortName: 'DLR',
    city: 'East & SE London',
    region: 'London',
    operator: 'TfL',
    mode: 'light_rail',
    color: '#00AFAD',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [51.508, 0.008],
    zoom: 12.1,
    summary: 'Automated Docklands light rail · 45 stations',
  },
  {
    id: 'sheffield-supertram',
    name: 'Sheffield Supertram',
    shortName: 'Sheffield',
    city: 'Sheffield & Rotherham',
    region: 'South Yorkshire',
    operator: 'SYFT',
    mode: 'tram',
    color: '#0072CE',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [53.385, -1.435],
    zoom: 12.0,
    summary: 'Yellow, Blue, Purple & Rotherham Tram-Train · 51 stops',
  },
  {
    id: 'nottingham-net',
    name: 'Nottingham NET',
    shortName: 'Nottingham',
    city: 'Nottingham',
    region: 'East Midlands',
    operator: 'NET Tram',
    mode: 'tram',
    color: '#0D9488',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [52.958, -1.182],
    zoom: 12.1,
    summary: 'Hucknall–Toton Lane & Phoenix Park–Clifton · 50 stops',
  },
  {
    id: 'west-midlands-metro',
    name: 'West Midlands Metro',
    shortName: 'W. Midlands',
    city: 'Birmingham & Wolverhampton',
    region: 'West Midlands',
    operator: 'Midland Metro',
    mode: 'tram',
    color: '#0284C7',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [52.530, -2.012],
    zoom: 11.7,
    summary: 'Edgbaston Village – Wolverhampton Station · 32 stops',
  },
  {
    id: 'edinburgh-trams',
    name: 'Edinburgh Trams',
    shortName: 'Edinburgh',
    city: 'Edinburgh',
    region: 'Scotland',
    operator: 'Edinburgh Trams',
    mode: 'tram',
    color: '#C8102E',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [55.950, -3.260],
    zoom: 12.1,
    summary: 'Edinburgh Airport – Leith & Newhaven · 23 stops',
  },
  {
    id: 'london-trams',
    name: 'London Trams',
    shortName: 'Tramlink',
    city: 'Croydon & South London',
    region: 'London',
    operator: 'TfL',
    mode: 'tram',
    color: '#65A30D',
    textColor: '#FFFFFF',
    isLoop: true,
    center: [51.384, -0.095],
    zoom: 12.2,
    summary: 'Wimbledon – Croydon loop – Beckenham / New Addington · 39 stops',
  },
  {
    id: 'blackpool-tramway',
    name: 'Blackpool Tramway',
    shortName: 'Blackpool',
    city: 'Blackpool & Fleetwood',
    region: 'North West',
    operator: 'Blackpool Transport',
    mode: 'tram',
    color: '#7E22CE',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [53.852, -3.040],
    zoom: 11.9,
    summary: 'Starr Gate – Fleetwood Ferry & North Station · 40 stops',
  },
] as const;

export const UK_METRO_SYSTEM_META_MAP: Readonly<Record<UkMetroSystemId, UkMetroSystemMeta>> =
  Object.fromEntries(UK_METRO_SYSTEM_META.map((m) => [m.id, m])) as Record<
    UkMetroSystemId,
    UkMetroSystemMeta
  >;

export interface UkMetroSystemDatasetRecord {
  id: UkMetroSystemId;
  name: string;
  shortName: string;
  city: string;
  region: string;
  operator: string;
  mode: 'subway' | 'metro' | 'light_rail' | 'tram';
  color: string;
  textColor: string;
  isLoop: boolean;
  center: [number, number];
  zoom: number;
  stationCount: number;
  lineCount: number;
  trackKm: number;
  tripCount: number;
  source: string;
}

export interface UkMetroLineRecord {
  id: string;
  systemId: UkMetroSystemId;
  name: string;
  shortName: string;
  color: string;
  textColor: string;
  isLoop: boolean;
}

export interface UkMetroStationRecord {
  id: string;
  naptanId: string;
  systemId: UkMetroSystemId;
  name: string;
  lat: number;
  lng: number;
  lines: string[];
}

export interface UkMetroVariantRecord {
  id: string;
  systemId: UkMetroSystemId;
  lineId: string;
  direction: string;
  originName: string;
  destName: string;
  stopIds: string[];
  stopNames: string[];
  stopDistM: number[];
  lengthM: number;
  path: Array<[number, number]>;
}

export interface UkMetroNetworkDataset {
  generatedAt: string;
  source: string;
  summary: {
    systemCount: number;
    stationCount: number;
    lineCount: number;
    variantCount: number;
    totalTrackKm: number;
    tripCount: number;
  };
  systems: UkMetroSystemDatasetRecord[];
  lines: UkMetroLineRecord[];
  stations: UkMetroStationRecord[];
  variants: UkMetroVariantRecord[];
}

type RawTripTuple = [
  id: string,
  systemId: UkMetroSystemId,
  lineId: string,
  variantId: string,
  depSec: number,
  arrSec: number,
  stopOffsets: number[],
];

interface RawSchedulePayload {
  generatedAt: string;
  tripCount: number;
  trips: RawTripTuple[];
}

export interface PreparedUkMetroVariant extends UkMetroVariantRecord {
  cumDistM: Float64Array;
  lineColor: string;
  lineTextColor: string;
  lineName: string;
  lineShortName: string;
  systemName: string;
  systemShortName: string;
  mode: 'subway' | 'metro' | 'light_rail' | 'tram';
}

export interface PreparedUkMetroTrip {
  id: string;
  systemId: UkMetroSystemId;
  lineId: string;
  variantId: string;
  depSec: number;
  arrSec: number;
  stopOffsets: number[];
}

export interface PreparedUkMetroTramsEngine {
  network: UkMetroNetworkDataset;
  systemsById: ReadonlyMap<UkMetroSystemId, UkMetroSystemDatasetRecord>;
  linesById: ReadonlyMap<string, UkMetroLineRecord>;
  stationsById: ReadonlyMap<string, UkMetroStationRecord>;
  variantsById: ReadonlyMap<string, PreparedUkMetroVariant>;
  trips: readonly PreparedUkMetroTrip[];
}

export interface SimulatedUkMetroVehicle {
  tripId: string;
  systemId: UkMetroSystemId;
  systemName: string;
  systemShortName: string;
  mode: 'subway' | 'metro' | 'light_rail' | 'tram';
  lineId: string;
  lineName: string;
  lineShortName: string;
  color: string;
  textColor: string;
  direction: string;
  originName: string;
  destinationName: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  progress: number;
  status: 'moving' | 'at_stop';
  currentStopName: string;
  nextStopName: string;
  depSec: number;
  arrSec: number;
  nextStopArrSec: number;
  stopNames: readonly string[];
  stopOffsets: readonly number[];
  currentStopIdx: number;
}

const NETWORK_URL = '/data/uk-metro-trams/network.json.gz';
const SCHEDULE_URL = '/data/uk-metro-trams/schedule.json.gz';

let cachedNetworkPromise: Promise<UkMetroNetworkDataset> | null = null;
let cachedEnginePromise: Promise<PreparedUkMetroTramsEngine> | null = null;

export function fetchUkMetroTramsNetwork(): Promise<UkMetroNetworkDataset> {
  if (!cachedNetworkPromise) {
    cachedNetworkPromise = fetchAndDecompressJson(NETWORK_URL).catch((err) => {
      cachedNetworkPromise = null;
      throw err;
    }) as Promise<UkMetroNetworkDataset>;
  }
  return cachedNetworkPromise;
}

function buildCumDistM(path: Array<[number, number]>): Float64Array {
  const out = new Float64Array(path.length);
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const avgLatRad = (((path[i - 1][0] + path[i][0]) * 0.5) * Math.PI) / 180;
    const dy = (path[i][0] - path[i - 1][0]) * 111320;
    const dx = (path[i][1] - path[i - 1][1]) * 111320 * Math.cos(avgLatRad);
    total += Math.hypot(dx, dy);
    out[i] = total;
  }
  return out;
}

export function fetchUkMetroTramsEngine(): Promise<PreparedUkMetroTramsEngine> {
  if (!cachedEnginePromise) {
    cachedEnginePromise = Promise.all([
      fetchUkMetroTramsNetwork(),
      fetchAndDecompressJson(SCHEDULE_URL) as Promise<RawSchedulePayload>,
    ])
      .then(([network, sched]) => {
        const systemsById = new Map<UkMetroSystemId, UkMetroSystemDatasetRecord>();
        for (const s of network.systems) systemsById.set(s.id, s);

        const linesById = new Map<string, UkMetroLineRecord>();
        for (const l of network.lines) linesById.set(l.id, l);

        const stationsById = new Map<string, UkMetroStationRecord>();
        for (const st of network.stations) stationsById.set(st.id, st);

        const variantsById = new Map<string, PreparedUkMetroVariant>();
        for (const v of network.variants) {
          const line = linesById.get(v.lineId);
          const sys = systemsById.get(v.systemId);
          variantsById.set(v.id, {
            ...v,
            cumDistM: buildCumDistM(v.path),
            lineColor: line?.color || sys?.color || '#0D9488',
            lineTextColor: line?.textColor || sys?.textColor || '#FFFFFF',
            lineName: line?.name || sys?.name || v.lineId,
            lineShortName: line?.shortName || sys?.shortName || v.lineId,
            systemName: sys?.name || v.systemId,
            systemShortName: sys?.shortName || v.systemId,
            mode: sys?.mode || 'tram',
          });
        }

        const trips: PreparedUkMetroTrip[] = (sched.trips || []).map((t) => ({
          id: t[0],
          systemId: t[1],
          lineId: t[2],
          variantId: t[3],
          depSec: t[4],
          arrSec: t[5],
          stopOffsets: t[6],
        }));

        return {
          network,
          systemsById,
          linesById,
          stationsById,
          variantsById,
          trips,
        };
      })
      .catch((err) => {
        cachedEnginePromise = null;
        throw err;
      });
  }
  return cachedEnginePromise;
}

function interpolateOnPath(
  path: Array<[number, number]>,
  cumDistM: Float64Array,
  targetDistM: number
): { lat: number; lng: number; bearingDeg: number } {
  const n = path.length;
  if (n === 0) return { lat: 53.5, lng: -2.0, bearingDeg: 0 };
  if (n === 1) return { lat: path[0][0], lng: path[0][1], bearingDeg: 0 };

  const total = cumDistM[n - 1];
  const d = Math.max(0, Math.min(total, targetDistM));

  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumDistM[mid] <= d) lo = mid;
    else hi = mid - 1;
  }

  const d0 = cumDistM[lo];
  const d1 = cumDistM[lo + 1];
  const span = d1 - d0;
  const frac = span > 1e-6 ? Math.max(0, Math.min(1, (d - d0) / span)) : 0;

  const p0 = path[lo];
  const p1 = path[lo + 1];
  const lat = p0[0] + (p1[0] - p0[0]) * frac;
  const lng = p0[1] + (p1[1] - p0[1]) * frac;

  const avgLatRad = (lat * Math.PI) / 180;
  const dNorth = p1[0] - p0[0];
  const dEast = (p1[1] - p0[1]) * Math.cos(avgLatRad);
  const bearingDeg = ((Math.atan2(dEast, dNorth) * 180) / Math.PI + 360) % 360;

  return { lat, lng, bearingDeg };
}

const DWELL_SEC = 18;

export function evaluateUkMetroVehicleAtTime(
  trip: PreparedUkMetroTrip,
  variant: PreparedUkMetroVariant,
  simTimeSec: number
): SimulatedUkMetroVehicle | null {
  // Handle post-midnight wrap seamlessly (e.g. 00:05 matching 24:05 trip)
  let t = simTimeSec;
  if (t < trip.depSec || t > trip.arrSec) {
    const tPlus = simTimeSec + 86400;
    if (tPlus >= trip.depSec && tPlus <= trip.arrSec) {
      t = tPlus;
    } else {
      return null;
    }
  }

  const elapsed = t - trip.depSec;
  const offsets = trip.stopOffsets;
  const stopCount = offsets.length;
  if (stopCount < 2 || variant.stopDistM.length < 2) return null;

  // Binary search active stop leg
  let lo = 0;
  let hi = stopCount - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= elapsed) lo = mid;
    else hi = mid - 1;
  }

  const segStartSec = offsets[lo];
  const segEndSec = offsets[lo + 1];
  const segDur = Math.max(1, segEndSec - segStartSec);
  const segElapsed = Math.max(0, elapsed - segStartSec);

  const dwell = Math.min(DWELL_SEC, segDur * 0.28);
  let status: 'moving' | 'at_stop' = 'moving';
  let legFrac = 0;

  if (lo > 0 && segElapsed < dwell) {
    status = 'at_stop';
    legFrac = 0;
  } else if (lo === stopCount - 2 && segEndSec - elapsed < 8) {
    status = 'at_stop';
    legFrac = 1;
  } else {
    const moveDur = Math.max(1, segDur - (lo > 0 ? dwell : 0));
    const moveElapsed = Math.max(0, segElapsed - (lo > 0 ? dwell : 0));
    const rawFrac = Math.max(0, Math.min(1, moveElapsed / moveDur));
    // Gentle ease-in-out acceleration/braking
    legFrac = rawFrac < 0.5
      ? 2 * rawFrac * rawFrac
      : 1 - Math.pow(-2 * rawFrac + 2, 2) / 2;
  }

  const dist0 = variant.stopDistM[lo] ?? 0;
  const dist1 = variant.stopDistM[lo + 1] ?? variant.lengthM;
  const targetDistM = dist0 + (dist1 - dist0) * legFrac;

  const { lat, lng, bearingDeg } = interpolateOnPath(
    variant.path,
    variant.cumDistM,
    targetDistM
  );

  const totalDur = Math.max(1, trip.arrSec - trip.depSec);
  const progress = Math.max(0, Math.min(1, elapsed / totalDur));

  return {
    tripId: trip.id,
    systemId: trip.systemId,
    systemName: variant.systemName,
    systemShortName: variant.systemShortName,
    mode: variant.mode,
    lineId: trip.lineId,
    lineName: variant.lineName,
    lineShortName: variant.lineShortName,
    color: variant.lineColor,
    textColor: variant.lineTextColor,
    direction: variant.direction,
    originName: variant.originName,
    destinationName: variant.destName,
    lat,
    lng,
    bearingDeg,
    progress,
    status,
    currentStopName: variant.stopNames[lo] || variant.originName,
    nextStopName: variant.stopNames[lo + 1] || variant.destName,
    depSec: trip.depSec,
    arrSec: trip.arrSec,
    nextStopArrSec: trip.depSec + segEndSec,
    stopNames: variant.stopNames,
    stopOffsets: offsets,
    currentStopIdx: lo,
  };
}

export function computeUkMetroActiveCounts(
  engine: PreparedUkMetroTramsEngine | null,
  simTimeSec: number,
  filterSystemId: UkMetroSystemId | '' = ''
): { total: number; bySystem: Record<string, number> } {
  const bySystem: Record<string, number> = {};
  if (!engine) return { total: 0, bySystem };
  let total = 0;
  const tPlus = simTimeSec + 86400;

  for (const trip of engine.trips) {
    const active =
      (simTimeSec >= trip.depSec && simTimeSec <= trip.arrSec) ||
      (tPlus >= trip.depSec && tPlus <= trip.arrSec);
    if (!active) continue;
    bySystem[trip.systemId] = (bySystem[trip.systemId] || 0) + 1;
    if (!filterSystemId || trip.systemId === filterSystemId) {
      total++;
    }
  }
  return { total, bySystem };
}

export function formatUkMetroTimeSec(sec: number): string {
  const norm = ((Math.round(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
