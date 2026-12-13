import {
  clearAllLayerVisibilities,
  type BasemapMode,
  type LayerPreferences,
} from './layerPreferences';
import type { SimulationSpeed } from './transitTypes';
import { ALL_UK_OPERATOR_CODES } from './ukRailOperators';
import { LONDON_TUBE_LINE_META, type TubeLineId } from './londonTubeClient';
import { UK_METRO_SYSTEM_META, type UkMetroSystemId } from './ukMetroTramsClient';

export interface UkQuickLocation {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly center: { readonly lat: number; readonly lng: number };
  readonly zoom: number;
  readonly description: string;
}

/**
 * All 10 public beta geographic quick-navigation presets.
 * Navigating to any location pans and zooms the camera without altering the
 * synchronised simulation clock or enabled map layers.
 */
export const UK_QUICK_LOCATIONS: readonly UkQuickLocation[] = [
  {
    id: 'uk',
    label: 'United Kingdom',
    shortLabel: 'UK',
    center: { lat: 54.85, lng: -2.95 },
    zoom: 6.0,
    description: 'Full United Kingdom overview (England, Scotland, Wales & Northern Ireland)',
  },
  {
    id: 'london',
    label: 'London',
    shortLabel: 'London',
    center: { lat: 51.5074, lng: -0.105 },
    zoom: 11.2,
    description: 'Greater London — Underground, London Buses, DLR, London Trams & National Rail',
  },
  {
    id: 'greater-manchester',
    label: 'Greater Manchester',
    shortLabel: 'Manchester',
    center: { lat: 53.4808, lng: -2.2426 },
    zoom: 11.3,
    description: 'Greater Manchester — Metrolink, Bee Network buses & National Rail',
  },
  {
    id: 'birmingham',
    label: 'Birmingham',
    shortLabel: 'Birmingham',
    center: { lat: 52.515, lng: -1.98 },
    zoom: 11.6,
    description: 'Birmingham & Wolverhampton — West Midlands Metro & National Rail',
  },
  {
    id: 'glasgow',
    label: 'Glasgow',
    shortLabel: 'Glasgow',
    center: { lat: 55.862, lng: -4.282 },
    zoom: 12.6,
    description: 'Glasgow — Glasgow Subway circular loop & ScotRail corridors',
  },
  {
    id: 'edinburgh',
    label: 'Edinburgh',
    shortLabel: 'Edinburgh',
    center: { lat: 55.953, lng: -3.225 },
    zoom: 12.1,
    description: 'Edinburgh — Edinburgh Trams (Airport to Newhaven) & National Rail',
  },
  {
    id: 'newcastle',
    label: 'Newcastle',
    shortLabel: 'Newcastle',
    center: { lat: 54.978, lng: -1.545 },
    zoom: 11.4,
    description: 'Newcastle & Sunderland — Tyne & Wear Metro coastal loop & National Rail',
  },
  {
    id: 'sheffield',
    label: 'Sheffield',
    shortLabel: 'Sheffield',
    center: { lat: 53.385, lng: -1.435 },
    zoom: 12.0,
    description: 'Sheffield & Rotherham — Supertram & National Rail',
  },
  {
    id: 'nottingham',
    label: 'Nottingham',
    shortLabel: 'Nottingham',
    center: { lat: 52.954, lng: -1.175 },
    zoom: 11.9,
    description: 'Nottingham — Nottingham Express Transit (NET) & National Rail',
  },
  {
    id: 'blackpool',
    label: 'Blackpool',
    shortLabel: 'Blackpool',
    center: { lat: 53.852, lng: -3.04 },
    zoom: 11.9,
    description: 'Blackpool & Fleetwood — Blackpool Tramway & Fylde rail',
  },
] as const;

const LAYER_SLUG_MAP = [
  ['regions', 'englishRegionsVisible'],
  ['counties', 'countiesVisible'],
  ['rail_main', 'ukRailMainVisible'],
  ['rail_branch', 'ukRailBranchVisible'],
  ['rail_freight', 'ukRailFreightVisible'],
  ['rail_sidings', 'ukRailSidingsVisible'],
  ['rail_heritage', 'ukRailHeritageVisible'],
  ['rail_other', 'ukRailOtherVisible'],
  ['rail_stations', 'ukRailStationsVisible'],
  ['rail_ops', 'ukRailOperatorsVisible'],
  ['roads_m', 'nwMotorwaysVisible'],
  ['roads_a', 'nwARoadsVisible'],
  ['roads_b', 'nwBRoadsVisible'],
  ['roads_minor', 'nwMinorRoadsVisible'],
  ['gm_bus_stops', 'busStopsVisible'],
  ['gm_bus_routes', 'busRoutesVisible'],
  ['gm_tram_stops', 'tramStopsVisible'],
  ['gm_tram_routes', 'tramRoutesVisible'],
  ['tube_stops', 'tubeStopsVisible'],
  ['tube_lines', 'tubeRoutesVisible'],
  ['lbus_stops', 'londonBusStopsVisible'],
  ['lbus_routes', 'londonBusRoutesVisible'],
  ['metro_stops', 'ukMetroStopsVisible'],
  ['metro_lines', 'ukMetroRoutesVisible'],
  ['airports', 'airportsVisible'],
  ['access', 'publicTransportAccessVisible'],
  ['sim_rail', 'trainSimVisible'],
  ['sim_tube', 'tubeSimVisible'],
  ['sim_lbus', 'londonBusSimVisible'],
  ['sim_metro', 'ukMetroSimVisible'],
  ['sim_gm_tram', 'tramSimVisible'],
  ['sim_gm_bus', 'busSimVisible'],
] as const satisfies ReadonlyArray<readonly [string, keyof LayerPreferences]>;

type LayerPrefBoolKey = (typeof LAYER_SLUG_MAP)[number][1];

const SLUG_TO_KEY = new Map<string, LayerPrefBoolKey>(
  LAYER_SLUG_MAP.map(([slug, key]) => [slug, key])
);

const VALID_SPEEDS = new Set<number>([1, 5, 10, 30, 60, 120, 360, 720]);
const VALID_BASEMAPS = new Set<string>(['map', 'satellite', 'clean']);
const VALID_OPERATORS = new Set<string>(ALL_UK_OPERATOR_CODES);
const VALID_TUBE_LINES = new Set<string>(LONDON_TUBE_LINE_META.map((l) => l.id));
const VALID_METRO_SYSTEMS = new Set<string>(UK_METRO_SYSTEM_META.map((m) => m.id));

export interface ShareableViewState {
  lat: number;
  lng: number;
  zoom: number;
  basemapMode: BasemapMode;
  prefs: LayerPreferences;
  simTimeSec: number;
  simSpeed: SimulationSpeed;
  simPlaying: boolean;
  simDate: string;
  ukTrainFilterOp: string;
  tubeFilterLineId: TubeLineId | '';
  londonBusFilterRouteId?: string;
  ukMetroFilterSystemId: UkMetroSystemId | '';
  simFilterServiceId: string;
}

export interface ParsedShareView {
  hasShareParams: boolean;
  camera: { lat: number; lng: number; zoom: number } | null;
  basemapMode: BasemapMode | null;
  layerSlugs: string[] | null;
  selectedOperators: string[] | null;
  ukTrainFilterOp: string | null;
  tubeFilterLineId: TubeLineId | '' | null;
  londonBusFilterRouteId: string | null;
  ukMetroFilterSystemId: UkMetroSystemId | '' | null;
  simFilterServiceId: string | null;
  simTimeSec: number | null;
  simSpeed: SimulationSpeed | null;
  simPlaying: boolean | null;
  simDate: string | null;
}

export function buildShareUrl(state: ShareableViewState): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.origin + window.location.pathname);
  const params = url.searchParams;

  params.set('lat', state.lat.toFixed(4));
  params.set('lng', state.lng.toFixed(4));
  params.set('z', state.zoom.toFixed(2));

  if (state.basemapMode !== 'map') {
    params.set('bm', state.basemapMode);
  }

  const activeSlugs: string[] = [];
  for (const [slug, key] of LAYER_SLUG_MAP) {
    if (Boolean(state.prefs[key])) {
      activeSlugs.push(slug);
    }
  }
  params.set('l', activeSlugs.join(','));

  // Selected networks & operator filters
  const ops = state.prefs.ukSelectedOperators;
  if (ops && ops.length > 0 && !ops.includes('ALL') && ops.length < ALL_UK_OPERATOR_CODES.length) {
    params.set('op', ops.join(','));
  }
  if (state.ukTrainFilterOp) {
    params.set('fop', state.ukTrainFilterOp);
  }
  if (state.tubeFilterLineId) {
    params.set('tl', state.tubeFilterLineId);
  }
  if (state.londonBusFilterRouteId) {
    params.set('lbr', state.londonBusFilterRouteId);
  }
  if (state.ukMetroFilterSystemId) {
    params.set('ms', state.ukMetroFilterSystemId);
  }
  if (state.simFilterServiceId) {
    params.set('svc', state.simFilterServiceId);
  }

  // Simulation clock & speed
  params.set('t', String(Math.max(0, Math.min(86399, Math.floor(state.simTimeSec)))));
  params.set('sp', String(state.simSpeed));
  if (state.simPlaying) {
    params.set('play', '1');
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(state.simDate)) {
    params.set('d', state.simDate);
  }

  return url.toString();
}

export function parseShareUrl(search: string): ParsedShareView {
  const empty: ParsedShareView = {
    hasShareParams: false,
    camera: null,
    basemapMode: null,
    layerSlugs: null,
    selectedOperators: null,
    ukTrainFilterOp: null,
    tubeFilterLineId: null,
    londonBusFilterRouteId: null,
    ukMetroFilterSystemId: null,
    simFilterServiceId: null,
    simTimeSec: null,
    simSpeed: null,
    simPlaying: null,
    simDate: null,
  };

  if (!search || search.length <= 1) return empty;
  const params = new URLSearchParams(search);

  const recognizedKeys = ['lat', 'lng', 'z', 'l', 't', 'sp', 'bm', 'op', 'fop', 'tl', 'lbr', 'ms', 'svc', 'play', 'd'];
  const hasAny = recognizedKeys.some((k) => params.has(k));
  if (!hasAny) return empty;

  let camera: { lat: number; lng: number; zoom: number } | null = null;
  const rawLat = params.get('lat');
  const rawLng = params.get('lng');
  const rawZ = params.get('z');
  if (rawLat !== null && rawLng !== null) {
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    const zoom = rawZ !== null ? Number(rawZ) : 10;
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= 48.5 &&
      lat <= 61.5 &&
      lng >= -11.5 &&
      lng <= 3.5
    ) {
      camera = {
        lat,
        lng,
        zoom: Number.isFinite(zoom) ? Math.max(5, Math.min(19, zoom)) : 10,
      };
    }
  }

  const rawBm = params.get('bm');
  const basemapMode: BasemapMode | null =
    rawBm && VALID_BASEMAPS.has(rawBm) ? (rawBm as BasemapMode) : null;

  let layerSlugs: string[] | null = null;
  if (params.has('l')) {
    const rawL = params.get('l') ?? '';
    layerSlugs = rawL
      .split(',')
      .map((s) => s.trim())
      .filter((s) => SLUG_TO_KEY.has(s));
  }

  let selectedOperators: string[] | null = null;
  const rawOp = params.get('op');
  if (rawOp) {
    const valid = rawOp
      .split(',')
      .map((c) => c.trim())
      .filter((c) => VALID_OPERATORS.has(c));
    if (valid.length > 0) selectedOperators = valid;
  }

  const rawFop = params.get('fop');
  const ukTrainFilterOp = rawFop && VALID_OPERATORS.has(rawFop) ? rawFop : null;

  const rawTl = params.get('tl');
  const tubeFilterLineId: TubeLineId | '' | null =
    rawTl && VALID_TUBE_LINES.has(rawTl) ? (rawTl as TubeLineId) : null;

  const rawLbr = params.get('lbr');
  const londonBusFilterRouteId =
    rawLbr && /^[A-Za-z0-9]{1,8}$/.test(rawLbr) ? rawLbr.toUpperCase() : null;

  const rawMs = params.get('ms');
  const ukMetroFilterSystemId: UkMetroSystemId | '' | null =
    rawMs && VALID_METRO_SYSTEMS.has(rawMs) ? (rawMs as UkMetroSystemId) : null;

  const rawSvc = params.get('svc');
  const simFilterServiceId =
    rawSvc && /^[A-Za-z0-9:_-]{1,64}$/.test(rawSvc) ? rawSvc : null;

  const rawT = params.get('t');
  let simTimeSec: number | null = null;
  if (rawT !== null) {
    const t = Number(rawT);
    if (Number.isFinite(t)) {
      simTimeSec = Math.max(0, Math.min(86399, Math.floor(t)));
    }
  }

  const rawSp = params.get('sp');
  let simSpeed: SimulationSpeed | null = null;
  if (rawSp !== null) {
    const sp = Number(rawSp);
    if (VALID_SPEEDS.has(sp)) {
      simSpeed = sp as SimulationSpeed;
    }
  }

  const rawPlay = params.get('play');
  const simPlaying = rawPlay === '1' ? true : rawPlay === '0' ? false : null;

  const rawDate = params.get('d');
  const simDate = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;

  return {
    hasShareParams: true,
    camera,
    basemapMode,
    layerSlugs,
    selectedOperators,
    ukTrainFilterOp,
    tubeFilterLineId,
    londonBusFilterRouteId,
    ukMetroFilterSystemId,
    simFilterServiceId,
    simTimeSec,
    simSpeed,
    simPlaying,
    simDate,
  };
}

export function applyParsedShareToPrefs(
  basePrefs: LayerPreferences,
  parsed: ParsedShareView
): LayerPreferences {
  let next: LayerPreferences = { ...basePrefs };

  if (parsed.layerSlugs !== null) {
    next = clearAllLayerVisibilities(next);
    const mutable = next as unknown as Record<string, unknown>;
    for (const slug of parsed.layerSlugs) {
      const key = SLUG_TO_KEY.get(slug);
      if (key) {
        mutable[key] = true;
      }
    }
  }

  if (parsed.basemapMode) {
    next.basemapMode = parsed.basemapMode;
  }
  if (parsed.selectedOperators) {
    next.ukSelectedOperators = parsed.selectedOperators;
  }
  return next;
}
