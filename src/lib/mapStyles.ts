import type { StyleSpecification } from 'maplibre-gl';

export type BasemapMode = 'standard' | 'light' | 'dark' | 'transport' | 'satellite';

export interface MapStyleOption {
  readonly id: BasemapMode;
  readonly label: string;
  readonly shortLabel: string;
  readonly title: string;
  readonly isDark: boolean;
}

export const MAP_STYLE_OPTIONS: readonly MapStyleOption[] = [
  {
    id: 'standard',
    label: 'Standard',
    shortLabel: 'Standard',
    title: 'Standard street map (OpenFreeMap Liberty vector tiles · OpenStreetMap)',
    isDark: false,
  },
  {
    id: 'light',
    label: 'Light',
    shortLabel: 'Light',
    title: 'Clean light cartography (OpenFreeMap Positron vector tiles · OpenStreetMap)',
    isDark: false,
  },
  {
    id: 'dark',
    label: 'Dark',
    shortLabel: 'Dark',
    title: 'High-contrast dark mode (OpenFreeMap Dark vector tiles · OpenStreetMap)',
    isDark: true,
  },
  {
    id: 'transport',
    label: 'Transport',
    shortLabel: 'Transport',
    title:
      'Transport-focused map with reduced background detail so railways, metros, and vehicles stand out',
    isDark: false,
  },
  {
    id: 'satellite',
    label: 'Satellite',
    shortLabel: 'Satellite',
    title: 'Open-licensed Sentinel-2 Cloudless satellite imagery (EOX · CC BY 4.0) with place labels',
    isDark: true,
  },
] as const;

export const VALID_BASEMAP_MODES = new Set<BasemapMode>([
  'standard',
  'light',
  'dark',
  'transport',
  'satellite',
]);

/**
 * Normalises saved/shared basemap IDs, including backward compatibility with
 * Public Beta v0.1 values ('map' -> 'standard', 'clean' -> 'transport').
 */
export function normalizeBasemapMode(raw: unknown): BasemapMode {
  if (raw === 'standard' || raw === 'light' || raw === 'dark' || raw === 'transport' || raw === 'satellite') {
    return raw;
  }
  if (raw === 'map') return 'standard';
  if (raw === 'clean') return 'transport';
  return 'standard';
}

export function isDarkBasemapMode(mode: BasemapMode): boolean {
  return mode === 'dark' || mode === 'satellite';
}

const OPENFREEMAP_STYLE_URLS: Record<'standard' | 'light' | 'dark', string> = {
  standard: 'https://tiles.openfreemap.org/styles/liberty',
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

const styleCache = new Map<BasemapMode, StyleSpecification>();

function buildSatelliteStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'BJStudio Sentinel-2 Satellite',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      'eox-s2cloudless': {
        type: 'raster',
        tiles: [
          'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
        ],
        tileSize: 256,
        maxzoom: 14,
        attribution:
          'Imagery: <a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless by EOX</a> (CC BY 4.0)',
      },
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution:
          '© <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      {
        id: 'satellite-bg',
        type: 'background',
        paint: {
          'background-color': '#0b1522',
        },
      },
      {
        id: 'satellite-imagery',
        type: 'raster',
        source: 'eox-s2cloudless',
        paint: {
          'raster-opacity': 1,
          'raster-saturation': 0.05,
          'raster-contrast': 0.06,
        },
      },
      {
        id: 'satellite-boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.45)',
          'line-width': 1,
          'line-dasharray': [3, 2],
        },
      },
      {
        id: 'satellite-place-town',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 8,
        filter: ['in', ['get', 'class'], ['literal', ['town', 'village']]],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 13, 13],
          'text-max-width': 8,
        },
        paint: {
          'text-color': '#f8fafc',
          'text-halo-color': 'rgba(15, 23, 42, 0.85)',
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'satellite-place-city',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 4.5,
        filter: ['==', ['get', 'class'], 'city'],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 15],
          'text-max-width': 8,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(15, 23, 42, 0.9)',
          'text-halo-width': 1.8,
        },
      },
    ],
  };
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification;
}

/**
 * Strips POIs, buildings, noisy road labels, and reduces background saturation from
 * OpenFreeMap Positron so national rail, metro, bus, and simulated vehicles remain crisp.
 */
function transformToTransportStyle(base: StyleSpecification): StyleSpecification {
  const cloned = cloneStyle(base);
  cloned.name = 'BJStudio Transport Focus';

  const hiddenPattern =
    /poi|shop|amenity|building|housenumber|aerodrome_label|water_name|park_label|highway_name|road_label|shield|oneway|railway|rail|transit|suburb|neighbourhood|quarter/i;

  cloned.layers = cloned.layers
    .filter((layer) => !hiddenPattern.test(layer.id))
    .map((layer) => {
      const id = layer.id.toLowerCase();
      if (layer.type === 'background') {
        return {
          ...layer,
          paint: { ...(layer.paint ?? {}), 'background-color': '#f3f5f8' },
        };
      }
      if (id.includes('water') && layer.type === 'fill') {
        return {
          ...layer,
          paint: { ...(layer.paint ?? {}), 'fill-color': '#d7e6f2' },
        };
      }
      if ((id.includes('landuse') || id.includes('landcover') || id.includes('park')) && layer.type === 'fill') {
        return {
          ...layer,
          paint: { ...(layer.paint ?? {}), 'fill-opacity': 0.35 },
        };
      }
      if (layer.type === 'line' && (id.includes('road') || id.includes('highway') || id.includes('bridge') || id.includes('tunnel'))) {
        return {
          ...layer,
          paint: {
            ...(layer.paint ?? {}),
            'line-opacity': 0.42,
          },
        };
      }
      if (layer.type === 'symbol' && (id.includes('place') || id.includes('city') || id.includes('town'))) {
        return {
          ...layer,
          paint: {
            ...(layer.paint ?? {}),
            'text-color': '#64748b',
            'text-halo-color': 'rgba(248, 250, 252, 0.92)',
            'text-halo-width': 1.4,
          },
        };
      }
      return layer;
    });

  return cloned;
}

/**
 * Loads and caches a MapLibre StyleSpecification (or style URL) for the requested basemap mode.
 * Inline style objects are always freshly cloned so MapLibre never mutates cached specs across switches.
 */
export async function loadMapLibreStyle(mode: BasemapMode): Promise<StyleSpecification | string> {
  if (mode === 'satellite') {
    return buildSatelliteStyle();
  }

  if (mode === 'transport') {
    const cached = styleCache.get('transport');
    if (cached) return cloneStyle(cached);
    try {
      const res = await fetch(OPENFREEMAP_STYLE_URLS.light);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const base = (await res.json()) as StyleSpecification;
      const transport = transformToTransportStyle(base);
      styleCache.set('transport', transport);
      return cloneStyle(transport);
    } catch {
      return OPENFREEMAP_STYLE_URLS.light;
    }
  }

  return OPENFREEMAP_STYLE_URLS[mode];
}
