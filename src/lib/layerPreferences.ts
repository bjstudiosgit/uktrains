import type { RegionCountryFilter } from './ukNationalBoundaries';

export const LAYER_PREFS_STORAGE_KEY = 'bjstudio_uk_transport_layers_v1';
const LEGACY_PREFS_STORAGE_KEY = 'uk_in_numbers_layers_v8';

export type BasemapMode = 'map' | 'satellite' | 'clean';

export interface LayerPreferences {
  /** Independent UK Regions layer (19 official ONS ITL1/ITL2 regions) */
  englishRegionsVisible: boolean;
  /** Optional country filter within the Regions layer */
  regionCountryFilter: RegionCountryFilter;
  /** Merged UK Counties layer (97 UK counties, preserved counties & lieutenancy areas) */
  countiesVisible: boolean;
  /** Optional country filter within the Counties layer */
  countyCountryFilter: RegionCountryFilter;
  /** Greater Manchester public transport layers */
  busStopsVisible: boolean;
  busRoutesVisible: boolean;
  tramStopsVisible: boolean;
  tramRoutesVisible: boolean;
  /** London Underground (Tube) layers */
  tubeStopsVisible: boolean;
  tubeRoutesVisible: boolean;
  /** London Buses (TfL) layers */
  londonBusStopsVisible: boolean;
  londonBusRoutesVisible: boolean;
  /** UK Urban Metros & Trams (Glasgow Subway, Tyne & Wear, DLR, Sheffield, Nottingham, West Midlands, Edinburgh, London Trams, Blackpool) */
  ukMetroStopsVisible: boolean;
  ukMetroRoutesVisible: boolean;
  /** Regional & national licensed airports */
  airportsVisible: boolean;
  /** Public transport access travel-time heat map */
  publicTransportAccessVisible: boolean;
  /** Independent timetable-based vehicle simulations (not live GPS tracking) */
  tramSimVisible: boolean;
  busSimVisible: boolean;
  londonBusSimVisible: boolean;
  trainSimVisible: boolean;
  tubeSimVisible: boolean;
  ukMetroSimVisible: boolean;
  /** Optional amber ring flash when simulated vehicles dwell at stations/stops (off by default) */
  showStationFlash: boolean;
  /** National UK Railway Infrastructure Layers (independent toggles, all off by default) */
  ukRailMainVisible: boolean;
  ukRailBranchVisible: boolean;
  ukRailFreightVisible: boolean;
  ukRailSidingsVisible: boolean;
  ukRailHeritageVisible: boolean;
  ukRailOtherVisible: boolean;
  /** National UK passenger railway stations (Great Britain & Northern Ireland) */
  ukRailStationsVisible: boolean;
  /** National UK Railway Operator Networks (independent toggle, default off) */
  ukRailOperatorsVisible: boolean;
  /** Selected operator codes, e.g. ['ALL'] or ['VT', 'GR'] */
  ukSelectedOperators: string[];
  /** UK road network classifications */
  nwMotorwaysVisible: boolean;
  nwARoadsVisible: boolean;
  nwBRoadsVisible: boolean;
  nwMinorRoadsVisible: boolean;
  /** Google Maps basemap display mode */
  basemapMode: BasemapMode;
}

export const DEFAULT_LAYER_PREFERENCES: LayerPreferences = {
  englishRegionsVisible: false,
  regionCountryFilter: 'all',
  countiesVisible: false,
  countyCountryFilter: 'all',
  busStopsVisible: false,
  busRoutesVisible: false,
  tramStopsVisible: false,
  tramRoutesVisible: false,
  tubeStopsVisible: false,
  tubeRoutesVisible: false,
  londonBusStopsVisible: false,
  londonBusRoutesVisible: false,
  ukMetroStopsVisible: false,
  ukMetroRoutesVisible: false,
  airportsVisible: false,
  publicTransportAccessVisible: false,
  tramSimVisible: false,
  busSimVisible: false,
  londonBusSimVisible: false,
  trainSimVisible: false,
  tubeSimVisible: false,
  ukMetroSimVisible: false,
  showStationFlash: false,
  ukRailMainVisible: false,
  ukRailBranchVisible: false,
  ukRailFreightVisible: false,
  ukRailSidingsVisible: false,
  ukRailHeritageVisible: false,
  ukRailOtherVisible: false,
  ukRailStationsVisible: false,
  ukRailOperatorsVisible: false,
  ukSelectedOperators: ['ALL'],
  nwMotorwaysVisible: false,
  nwARoadsVisible: false,
  nwBRoadsVisible: false,
  nwMinorRoadsVisible: false,
  basemapMode: 'map',
};

/**
 * Returns a copy of LayerPreferences with all map layers, railway networks,
 * road layers, and simulations turned off while preserving basemap mode and settings.
 */
export function clearAllLayerVisibilities(prefs: LayerPreferences): LayerPreferences {
  return {
    ...prefs,
    englishRegionsVisible: false,
    countiesVisible: false,
    busStopsVisible: false,
    busRoutesVisible: false,
    tramStopsVisible: false,
    tramRoutesVisible: false,
    tubeStopsVisible: false,
    tubeRoutesVisible: false,
    londonBusStopsVisible: false,
    londonBusRoutesVisible: false,
    ukMetroStopsVisible: false,
    ukMetroRoutesVisible: false,
    airportsVisible: false,
    publicTransportAccessVisible: false,
    tramSimVisible: false,
    busSimVisible: false,
    londonBusSimVisible: false,
    trainSimVisible: false,
    tubeSimVisible: false,
    ukMetroSimVisible: false,
    ukRailMainVisible: false,
    ukRailBranchVisible: false,
    ukRailFreightVisible: false,
    ukRailSidingsVisible: false,
    ukRailHeritageVisible: false,
    ukRailOtherVisible: false,
    ukRailStationsVisible: false,
    ukRailOperatorsVisible: false,
    nwMotorwaysVisible: false,
    nwARoadsVisible: false,
    nwBRoadsVisible: false,
    nwMinorRoadsVisible: false,
  };
}

function isBasemapMode(v: unknown): v is BasemapMode {
  return v === 'map' || v === 'satellite' || v === 'clean';
}

export function loadLayerPreferences(): LayerPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_LAYER_PREFERENCES };
  }
  try {
    const rawSaved =
      window.localStorage.getItem(LAYER_PREFS_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
    if (!rawSaved) {
      return { ...DEFAULT_LAYER_PREFERENCES };
    }
    const parsed: unknown = JSON.parse(rawSaved);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_LAYER_PREFERENCES };
    }
    const obj = parsed as Record<string, unknown>;

    return {
      englishRegionsVisible:
        typeof obj.englishRegionsVisible === 'boolean'
          ? obj.englishRegionsVisible
          : DEFAULT_LAYER_PREFERENCES.englishRegionsVisible,
      regionCountryFilter: 'all',
      countiesVisible:
        typeof obj.countiesVisible === 'boolean'
          ? obj.countiesVisible
          : DEFAULT_LAYER_PREFERENCES.countiesVisible,
      countyCountryFilter: 'all',
      busStopsVisible:
        typeof obj.busStopsVisible === 'boolean' ? obj.busStopsVisible : false,
      busRoutesVisible:
        typeof obj.busRoutesVisible === 'boolean' ? obj.busRoutesVisible : false,
      tramStopsVisible:
        typeof obj.tramStopsVisible === 'boolean' ? obj.tramStopsVisible : false,
      tramRoutesVisible:
        typeof obj.tramRoutesVisible === 'boolean' ? obj.tramRoutesVisible : false,
      tubeStopsVisible:
        typeof obj.tubeStopsVisible === 'boolean' ? obj.tubeStopsVisible : false,
      tubeRoutesVisible:
        typeof obj.tubeRoutesVisible === 'boolean' ? obj.tubeRoutesVisible : false,
      londonBusStopsVisible:
        typeof obj.londonBusStopsVisible === 'boolean' ? obj.londonBusStopsVisible : false,
      londonBusRoutesVisible:
        typeof obj.londonBusRoutesVisible === 'boolean' ? obj.londonBusRoutesVisible : false,
      ukMetroStopsVisible:
        typeof obj.ukMetroStopsVisible === 'boolean' ? obj.ukMetroStopsVisible : false,
      ukMetroRoutesVisible:
        typeof obj.ukMetroRoutesVisible === 'boolean' ? obj.ukMetroRoutesVisible : false,
      airportsVisible:
        typeof obj.airportsVisible === 'boolean'
          ? obj.airportsVisible
          : DEFAULT_LAYER_PREFERENCES.airportsVisible,
      publicTransportAccessVisible:
        typeof obj.publicTransportAccessVisible === 'boolean'
          ? obj.publicTransportAccessVisible
          : false,
      tramSimVisible:
        typeof obj.tramSimVisible === 'boolean' ? obj.tramSimVisible : false,
      busSimVisible:
        typeof obj.busSimVisible === 'boolean' ? obj.busSimVisible : false,
      londonBusSimVisible: false,
      trainSimVisible: false,
      tubeSimVisible: false,
      ukMetroSimVisible: false,
      showStationFlash:
        typeof obj.showStationFlash === 'boolean' ? obj.showStationFlash : false,
      ukRailMainVisible:
        typeof obj.ukRailMainVisible === 'boolean' ? obj.ukRailMainVisible : false,
      ukRailBranchVisible:
        typeof obj.ukRailBranchVisible === 'boolean' ? obj.ukRailBranchVisible : false,
      ukRailFreightVisible:
        typeof obj.ukRailFreightVisible === 'boolean' ? obj.ukRailFreightVisible : false,
      ukRailSidingsVisible:
        typeof obj.ukRailSidingsVisible === 'boolean' ? obj.ukRailSidingsVisible : false,
      ukRailHeritageVisible:
        typeof obj.ukRailHeritageVisible === 'boolean' ? obj.ukRailHeritageVisible : false,
      ukRailOtherVisible:
        typeof obj.ukRailOtherVisible === 'boolean' ? obj.ukRailOtherVisible : false,
      ukRailStationsVisible:
        typeof obj.ukRailStationsVisible === 'boolean'
          ? obj.ukRailStationsVisible
          : false,
      ukRailOperatorsVisible: false,
      ukSelectedOperators: Array.isArray(obj.ukSelectedOperators)
        ? (obj.ukSelectedOperators as string[])
        : ['ALL'],
      nwMotorwaysVisible:
        typeof obj.nwMotorwaysVisible === 'boolean' ? obj.nwMotorwaysVisible : false,
      nwARoadsVisible:
        typeof obj.nwARoadsVisible === 'boolean' ? obj.nwARoadsVisible : false,
      nwBRoadsVisible:
        typeof obj.nwBRoadsVisible === 'boolean' ? obj.nwBRoadsVisible : false,
      nwMinorRoadsVisible:
        typeof obj.nwMinorRoadsVisible === 'boolean' ? obj.nwMinorRoadsVisible : false,
      basemapMode: isBasemapMode(obj.basemapMode)
        ? obj.basemapMode
        : DEFAULT_LAYER_PREFERENCES.basemapMode,
    };
  } catch {
    return { ...DEFAULT_LAYER_PREFERENCES };
  }
}

export function saveLayerPreferences(prefs: LayerPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}
