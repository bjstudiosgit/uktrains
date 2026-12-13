export type TransitMode = 'bus' | 'tram' | 'train';

export type TransitGeometrySource = 'gtfs_shapes' | 'txc_fallback' | 'missing';

export interface TransitStopServiceEntry {
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionId: '0' | '1';
  directionLabel: string;
  destination: string;
  variantId: string;
  tripCount: number;
}

export interface TransitStopRecord {
  id: string;
  gtfsStopId: string | null;
  atcoCode: string;
  naptanCode: string | null;
  name: string;
  indicator: string | null;
  bearing: string | null;
  street: string | null;
  locality: string | null;
  mode: TransitMode;
  stopType: string | null;
  lat: number;
  lng: number;
  wardCode: string;
  ward: string;
  district: string;
  hasScheduledService: boolean;
  source: 'gtfs+naptan' | 'gtfs_only' | 'naptan_only';
  services: TransitStopServiceEntry[];
}

export interface TransitVariantStopRef {
  seq: number;
  stopId: string;
  name: string;
  indicator: string | null;
  lat: number;
  lng: number;
  inOldham: boolean;
  ward: string | null;
}

export interface TransitRouteVariant {
  variantId: string;
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionId: '0' | '1';
  directionLabel: string;
  origin: string;
  destination: string;
  headsign: string;
  tripCount: number;
  crossesOldhamBoundary: boolean;
  hasPublishedGeometry: boolean;
  geometrySource: TransitGeometrySource;
  shapeId: string | null;
  /** Clipped [lat, lng] polyline segments inside/adjacent to Oldham borough */
  localSegments: Array<Array<[number, number]>>;
  /** Complete end-to-end [lat, lng] published polyline including beyond Oldham */
  fullPath: Array<[number, number]>;
  /** Monotonic cumulative distance in metres along fullPath for each ordered stop in stops */
  stopShapeDistancesM?: number[];
  /** Ordered stops along this exact direction / route variant */
  stops: TransitVariantStopRef[];
}

export interface TransitServiceRecord {
  serviceId: string;
  serviceCode: string;
  routeLongName: string;
  mode: TransitMode;
  operators: string[];
  wardCodes: string[];
  crossesOldhamBoundary: boolean;
  hasMissingGeometryVariant: boolean;
  totalTrips: number;
  destinations: string[];
  variants: TransitRouteVariant[];
}

export interface TransitDatasetCounts {
  busStopsTotal: number;
  busStopsScheduled: number;
  busStopsNoScheduledService: number;
  tramStopsTotal: number;
  tramStopsScheduled: number;
  tramStopsNoScheduledService: number;
  busServices: number;
  busVariants: number;
  tramServices: number;
  tramVariants: number;
  railStopsTotal?: number;
  railStopsScheduled?: number;
  railServices?: number;
  railVariants?: number;
  variantsWithPublishedGeometry: number;
  variantsMissingGeometry: number;
}

export interface TransitDatasetMeta {
  importedAt: string;
  importMode: 'official_fetch' | 'uploaded_zip' | 'bundled_official';
  feedPublisherName: string;
  feedPublisherUrl: string;
  feedVersion: string | null;
  feedDate: string;
  feedInfoStartDate: string | null;
  feedInfoEndDate: string | null;
  timetableStartDate: string | null;
  timetableEndDate: string | null;
  gtfsSourceUrl: string;
  txcSourceUrl: string;
  naptanSourceUrl: string;
  railFeedDate?: string | null;
  railTimetableStartDate?: string | null;
  railTimetableEndDate?: string | null;
  railSourceUrl?: string;
  usedTxcFallback: boolean;
  naptanCrossChecked: boolean;
  counts: TransitDatasetCounts;
  notes: string[];
}

export interface OldhamTransitDataset {
  meta: TransitDatasetMeta;
  stops: TransitStopRecord[];
  services: TransitServiceRecord[];
}

/* =========================================================================
 * Timetable Simulation Archive & Daily Schedule Types
 * ========================================================================= */

export interface TransitCalendarRule {
  serviceId: string;
  /** Bitmask: bit 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun */
  daysMask: number;
  startDate: string; // YYYYMMDD
  endDate: string; // YYYYMMDD
}

export interface TransitCalendarException {
  serviceId: string;
  date: string; // YYYYMMDD
  /** 1 = service added on date, 2 = service removed on date */
  exceptionType: 1 | 2;
}

/**
 * Compact per-trip timetable record stored in oldham-transit-schedule.json.
 * Arrival times are delta-encoded from arr0Sec (seconds after service-day midnight;
 * >= 86400 for after-midnight trips). Non-zero dwells are stored sparsely as [stopIdx, dwellSec].
 */
export interface CompactScheduledTrip {
  tripId: string;
  gtfsServiceId: string;
  variantId: string;
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionLabel: string;
  destination: string;
  arr0Sec: number;
  endSec: number;
  /** Length = stops.length - 1; delta seconds from previous stop's arrival (-1 if missing) */
  arrDeltas: number[];
  /** Sparse pairs [stopIdx, dwellSec] where departure_time > arrival_time */
  dwells: Array<[number, number]>;
  hasValidTimings: boolean;
  hasPublishedGeometry: boolean;
}

export interface OldhamTransitScheduleArchive {
  generatedAt: string;
  feedDate: string;
  timetableStartDate: string | null;
  timetableEndDate: string | null;
  calendars: TransitCalendarRule[];
  exceptions: TransitCalendarException[];
  trips: CompactScheduledTrip[];
}

/** Expanded active trip returned by GET /api/transit/schedule?date=YYYY-MM-DD */
export interface DailySimulationTrip {
  tripId: string;
  variantId: string;
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionLabel: string;
  destination: string;
  /** 0 = runs on requested date; -1 = previous service day's after-midnight trip continuing into early morning */
  dayOffset: 0 | -1;
  /** Normalized to requested UK date seconds (0..97200+) */
  startSec: number;
  endSec: number;
  arrSec: number[];
  depSec: number[];
  hasValidTimings: boolean;
  hasPublishedGeometry: boolean;
}

export interface DailySimulationScheduleResponse {
  date: string; // YYYY-MM-DD
  weekdayName: string;
  feedDate: string;
  timetableStartDate: string | null;
  timetableEndDate: string | null;
  summary: {
    archiveTotalTrips?: number;
    totalTrips: number;
    busTrips: number;
    tramTrips: number;
    trainTrips?: number;
    afterMidnightCarryOverTrips: number;
    skippedAnimationTrips: number;
    activeBusServices: number;
    activeTramServices: number;
    activeTrainServices?: number;
  };
  trips: DailySimulationTrip[];
}

export type SimulationSpeed = 1 | 5 | 10 | 30 | 60 | 120 | 360 | 720;
export type SimulationShortcutId = 'after_school' | 'friday_evening' | 'sunday_afternoon';

export interface SimulatedVehicleState {
  tripId: string;
  variantId: string;
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionLabel: string;
  destination: string;
  dayOffset: 0 | -1;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
  dwellUntilSec: number | null;
  currentStopName: string | null;
  currentStopIndicator: string | null;
  prevStopName: string;
  prevStopDepartureSec: number;
  nextStopName: string;
  nextStopIndicator: string | null;
  nextStopArrivalSec: number;
  nextStopIdx: number;
  totalStops: number;
  progress01: number;
}

export interface NearbyStopDeparture {
  tripId: string;
  variantId: string;
  serviceId: string;
  serviceCode: string;
  mode: TransitMode;
  directionLabel: string;
  destination: string;
  departureSec: number;
  minutesAway: number;
}

export interface NearbyStopDeparturesGroup {
  stop: TransitStopRecord;
  distanceMeters: number;
  walkMinutes: number;
  departures: NearbyStopDeparture[];
}

export const TFGM_GTFS_URL = 'https://odata.tfgm.com/opendata/downloads/TfGMgtfsnew.zip';
export const TFGM_TXC_URL = 'https://odata.tfgm.com/opendata/downloads/TfGMtxcnew.zip';
export const DFT_NAPTAN_DOWNLOAD_URL = 'https://beta-naptan.dft.gov.uk/Download';
export const DFT_NAPTAN_GM_CSV_URL =
  'https://naptan.api.dft.gov.uk/v1/access-nodes?atcoAreaCodes=180,940&dataFormat=csv';
export const NATIONAL_RAIL_GTFS_URL =
  'https://storage.travelwhiz.app/generated-gtfs/gb-nationalrail.gtfs.zip';
export const NATIONAL_RAIL_SOURCE_URL = 'https://www.nationalrail.co.uk/';

export const OLDHAM_TOWN_CENTRE_VIEW = {
  center: { lat: 53.5418, lng: -2.1105 },
  zoom: 15.3,
} as const;

export function formatGtfsDate(yyyymmdd: string | null | undefined): string {
  if (!yyyymmdd) return 'Not stated';
  const clean = yyyymmdd.trim();
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(clean);
  if (!match) return clean;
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
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  if (m < 0 || m > 11) return clean;
  return `${d} ${months[m]} ${match[1]}`;
}

export interface MetrolinkLinePalette {
  line: string;
  selected: string;
  textClass: string;
  bgTintClass: string;
}

const METROLINK_LINE_COLORS: Record<string, MetrolinkLinePalette> = {
  'blue line': {
    line: '#0072bc',
    selected: '#075985',
    textClass: 'text-sky-800',
    bgTintClass: 'bg-sky-50/90',
  },
  'green line': {
    line: '#00843d',
    selected: '#065f46',
    textClass: 'text-emerald-800',
    bgTintClass: 'bg-emerald-50/90',
  },
  'navy line': {
    line: '#1d3c78',
    selected: '#1e293b',
    textClass: 'text-indigo-900',
    bgTintClass: 'bg-indigo-50/90',
  },
  'pink line': {
    line: '#db2777',
    selected: '#9d174d',
    textClass: 'text-pink-700',
    bgTintClass: 'bg-pink-50/90',
  },
  'purple line': {
    line: '#7c3aed',
    selected: '#5b21b6',
    textClass: 'text-violet-800',
    bgTintClass: 'bg-violet-50/90',
  },
  'red line': {
    line: '#dc2626',
    selected: '#991b1b',
    textClass: 'text-red-700',
    bgTintClass: 'bg-red-50/90',
  },
  'yellow line': {
    line: '#d97706',
    selected: '#92400e',
    textClass: 'text-amber-700',
    bgTintClass: 'bg-amber-50/90',
  },
};

const DEFAULT_METROLINK_PALETTE: MetrolinkLinePalette = METROLINK_LINE_COLORS['pink line'];

export function getMetrolinkLineColor(serviceCode: string | null | undefined): MetrolinkLinePalette {
  if (!serviceCode) return DEFAULT_METROLINK_PALETTE;
  const key = serviceCode.trim().toLowerCase();
  if (METROLINK_LINE_COLORS[key]) return METROLINK_LINE_COLORS[key];
  for (const [name, palette] of Object.entries(METROLINK_LINE_COLORS)) {
    const base = name.replace(' line', '');
    if (key.includes(base)) return palette;
  }
  return DEFAULT_METROLINK_PALETTE;
}

export interface RailOperatorStyle {
  code: string;
  shortName: string;
  fullName: string;
  line: string;
  selected: string;
  textClass: string;
  bgTintClass: string;
}

const RAIL_OPERATOR_STYLES: Record<string, RailOperatorStyle> = {
  NT: {
    code: 'NT',
    shortName: 'Northern',
    fullName: 'Northern Trains',
    line: '#1e40af',
    selected: '#1e3a8a',
    textClass: 'text-blue-900',
    bgTintClass: 'bg-blue-50/90',
  },
  TP: {
    code: 'TP',
    shortName: 'TransPennine',
    fullName: 'TransPennine Express',
    line: '#0891b2',
    selected: '#155e75',
    textClass: 'text-cyan-800',
    bgTintClass: 'bg-cyan-50/90',
  },
  VT: {
    code: 'VT',
    shortName: 'Avanti',
    fullName: 'Avanti West Coast',
    line: '#0f766e',
    selected: '#115e59',
    textClass: 'text-teal-800',
    bgTintClass: 'bg-teal-50/90',
  },
  XC: {
    code: 'XC',
    shortName: 'CrossCountry',
    fullName: 'CrossCountry',
    line: '#9f1239',
    selected: '#881337',
    textClass: 'text-rose-900',
    bgTintClass: 'bg-rose-50/90',
  },
  EM: {
    code: 'EM',
    shortName: 'EMR',
    fullName: 'East Midlands Railway',
    line: '#6d28d9',
    selected: '#4c1d95',
    textClass: 'text-violet-900',
    bgTintClass: 'bg-violet-50/90',
  },
  AW: {
    code: 'AW',
    shortName: 'TfW',
    fullName: 'Transport for Wales',
    line: '#dc2626',
    selected: '#991b1b',
    textClass: 'text-red-800',
    bgTintClass: 'bg-red-50/90',
  },
};

const DEFAULT_RAIL_OPERATOR_STYLE: RailOperatorStyle = {
  code: 'NR',
  shortName: 'National Rail',
  fullName: 'National Rail',
  line: '#b91c1c',
  selected: '#7f1d1d',
  textClass: 'text-red-900',
  bgTintClass: 'bg-red-50/90',
};

export function getRailOperatorStyle(serviceCode: string | null | undefined): RailOperatorStyle {
  if (!serviceCode) return DEFAULT_RAIL_OPERATOR_STYLE;
  const key = serviceCode.trim().toUpperCase();
  if (RAIL_OPERATOR_STYLES[key]) return RAIL_OPERATOR_STYLES[key];
  return {
    ...DEFAULT_RAIL_OPERATOR_STYLE,
    code: key.slice(0, 3) || 'NR',
    shortName: key || 'Rail',
  };
}


