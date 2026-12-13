import type { TransitMode } from './transitTypes';

export type AccessDirection = 'getting_there' | 'getting_home';

export type AccessPlaceKind =
  | 'transport_stop'
  | 'airport'
  | 'town_centre'
  | 'youth_venue'
  | 'family_hub'
  | 'health_venue'
  | 'custom_map_point';

export interface AccessPlaceClinicPreset {
  label: string;
  timeSec: number;
}

export interface AccessPlaceOption {
  id: string;
  label: string;
  subtitle: string;
  kind: AccessPlaceKind;
  lat: number;
  lng: number;
  /** Optional published opening/clinic hours note for verified health venues */
  clinicTimesNote?: string;
  /** Optional published clinic/session start times for quick timetable checking */
  clinicTimePresets?: readonly AccessPlaceClinicPreset[];
}

export type AccessTravelBandId =
  | 'walkable'
  | '0-15'
  | '15-30'
  | '30-45'
  | '45-60'
  | '60-90'
  | 'unreachable'
  | 'missing_data';

export interface AccessTravelBandMeta {
  id: AccessTravelBandId;
  label: string;
  shortLabel: string;
  fillHex: string;
  strokeHex: string;
  textClass: string;
  hatched?: boolean;
}

/**
 * Distinct, accessible travel-time bands:
 * - Walkable: teal with subtle diagonal hatch so streets next to a venue read immediately
 * - <=15 min: green
 * - 15-30 min: yellow
 * - 30-45 min: orange
 * - 45-60 min: red
 * - 60-90 min: deep crimson red
 * - No journey found within 90 min: neutral grey
 * - Missing timetable or routing data: distinct slate/amber cross-hatch state
 */
export const ACCESS_TRAVEL_BANDS: readonly AccessTravelBandMeta[] = [
  {
    id: 'walkable',
    label: 'Walkable (walking is quickest)',
    shortLabel: 'Walkable',
    fillHex: '#0d9488',
    strokeHex: '#0f766e',
    textClass: 'text-teal-900',
    hatched: true,
  },
  {
    id: '0-15',
    label: 'Up to 15 min',
    shortLabel: '≤ 15 min',
    fillHex: '#22c55e',
    strokeHex: '#15803d',
    textClass: 'text-emerald-900',
  },
  {
    id: '15-30',
    label: '15–30 min',
    shortLabel: '15–30 min',
    fillHex: '#facc15',
    strokeHex: '#a16207',
    textClass: 'text-amber-900',
  },
  {
    id: '30-45',
    label: '30–45 min',
    shortLabel: '30–45 min',
    fillHex: '#fb923c',
    strokeHex: '#c2410c',
    textClass: 'text-orange-900',
  },
  {
    id: '45-60',
    label: '45–60 min',
    shortLabel: '45–60 min',
    fillHex: '#ef4444',
    strokeHex: '#b91c1c',
    textClass: 'text-red-900',
  },
  {
    id: '60-90',
    label: '60–90 min',
    shortLabel: '60–90 min',
    fillHex: '#991b1b',
    strokeHex: '#7f1d1d',
    textClass: 'text-red-950',
  },
  {
    id: 'unreachable',
    label: 'No journey found within 90 min',
    shortLabel: 'No journey (90m)',
    fillHex: '#64748b',
    strokeHex: '#334155',
    textClass: 'text-slate-700',
  },
  {
    id: 'missing_data',
    label: 'Timetable or routing data unavailable',
    shortLabel: 'Missing data',
    fillHex: '#cbd5e1',
    strokeHex: '#64748b',
    textClass: 'text-slate-600',
    hatched: true,
  },
] as const;

export const ACCESS_BAND_BY_ID: Record<AccessTravelBandId, AccessTravelBandMeta> =
  ACCESS_TRAVEL_BANDS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AccessTravelBandId, AccessTravelBandMeta>
  );

export const DEFAULT_ACCESS_PLACE: AccessPlaceOption = {
  id: 'place:manchester-piccadilly',
  label: 'Manchester Piccadilly',
  subtitle: 'Manchester City Centre · Rail, Metrolink & bus hub',
  kind: 'transport_stop',
  lat: 53.4774,
  lng: -2.2309,
};

export const OLDHAM_BUS_STATION_ACCESS_PLACE: AccessPlaceOption = {
  id: 'place:oldham-bus-station',
  label: 'Oldham Bus Station',
  subtitle: 'Cheapside, Oldham Town Centre · Transport interchange',
  kind: 'transport_stop',
  lat: 53.54325,
  lng: -2.11605,
};

export interface AccessHeatmapCell {
  id: number;
  lat: number;
  lng: number;
  wardCode: string;
  wardName: string;
  district: string;
  /** Total elapsed seconds from selected departure time to arrival (-1 if unreachable or missing data) */
  totalSec: number;
  band: AccessTravelBandId;
  /** true when direct walk is quicker than any scheduled public transport option */
  walkOnly: boolean;
  /** Number of transit legs (0 = walk-only or unreachable, 1 = direct, 2+ = with change) */
  transitLegs: number;
}

export interface AccessHeatmapSummary {
  totalCells: number;
  walkableCells: number;
  within15Cells: number;
  within30Cells: number;
  within45Cells: number;
  within60Cells: number;
  within90Cells: number;
  unreachableCells: number;
  missingDataCells: number;
  activeTripsInWindow: number;
  activeStopsInWindow: number;
  outsideOldhamStopsUsed: number;
}

export interface AccessHeatmapResponse {
  place: AccessPlaceOption;
  direction: AccessDirection;
  date: string; // YYYY-MM-DD
  weekdayName: string;
  departureTimeSec: number;
  cellLatStep: number;
  cellLngStep: number;
  walkingModel: 'straight_line_approximate' | 'street_network';
  walkingLabel: string;
  walkingAssumptions: string;
  dataStatus: 'ok' | 'no_timetable_for_date' | 'missing_timetable_data';
  dataStatusMessage: string | null;
  feedDate: string | null;
  timetableStartDate: string | null;
  timetableEndDate: string | null;
  computeMs: number;
  summary: AccessHeatmapSummary;
  cells: AccessHeatmapCell[];
}

export type JourneyLeg =
  | {
      kind: 'walk';
      label: string;
      fromName: string;
      toName: string;
      distanceMeters: number;
      durationSec: number;
      startSec: number;
      endSec: number;
      approximate: boolean;
    }
  | {
      kind: 'wait';
      label: string;
      stopName: string;
      durationSec: number;
      startSec: number;
      endSec: number;
    }
  | {
      kind: 'transit';
      mode: TransitMode;
      serviceId: string;
      serviceCode: string;
      directionLabel: string;
      destination: string;
      tripId: string;
      variantId: string;
      boardStopId: string;
      boardStopName: string;
      boardStopIndicator: string | null;
      boardInOldham: boolean;
      alightStopId: string;
      alightStopName: string;
      alightStopIndicator: string | null;
      alightInOldham: boolean;
      departureSec: number;
      arrivalSec: number;
      durationSec: number;
      stopCount: number;
    };

export interface AccessJourneyBreakdownResponse {
  cell: {
    lat: number;
    lng: number;
    wardCode: string;
    wardName: string;
    district: string;
  };
  place: AccessPlaceOption;
  direction: AccessDirection;
  date: string;
  weekdayName: string;
  departureTimeSec: number;
  band: AccessTravelBandId;
  totalSec: number; // -1 if unreachable
  arrivalSec: number | null;
  walkOnly: boolean;
  changesCount: number;
  usesOutsideOldhamTransfer: boolean;
  walkingLabel: string;
  legs: JourneyLeg[];
  /** Optional fastest transit alternative when direct walking won */
  transitAlternativeSec: number | null;
  /** Helpful diagnostic when unreachable within 90 min */
  unreachableReason: string | null;
  nearestStopName: string | null;
  nearestStopDistanceM: number | null;
}

export function classifyTravelTimeBand(
  totalSec: number,
  walkOnly: boolean,
  dataMissing = false
): AccessTravelBandId {
  if (dataMissing) return 'missing_data';
  if (totalSec < 0 || totalSec > 5400) return 'unreachable';
  if (walkOnly) return 'walkable';
  if (totalSec <= 900) return '0-15';
  if (totalSec <= 1800) return '15-30';
  if (totalSec <= 2700) return '30-45';
  if (totalSec <= 3600) return '45-60';
  return '60-90';
}

export function formatDurationMin(totalSec: number): string {
  if (totalSec < 0) return 'No journey (90 min)';
  const mins = Math.round(totalSec / 60);
  if (mins <= 0) return '< 1 min';
  return `${mins} min`;
}

export function formatClockHHMM(secFromMidnight: number): string {
  const norm = ((Math.floor(secFromMidnight) % 86400) + 86400) % 86400;
  const hh = Math.floor(norm / 3600);
  const mm = Math.floor((norm % 3600) / 60);
  const nextDay = secFromMidnight >= 86400 ? ' (+1d)' : '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${nextDay}`;
}
