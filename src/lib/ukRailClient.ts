import { fetchAndDecompressJson, type GeoBoundsBox } from './ukNationalBoundaries';
import {
  EUROSTAR_CONTINENTAL_RAIL_SEGMENTS,
  EUROSTAR_CONTINENTAL_STATIONS,
  EUROSTAR_DAILY_SERVICE_COUNT,
  EUROSTAR_OPERATOR_CODE,
  EUROSTAR_TRIPS,
  EUROSTAR_VARIANTS,
  EUROSTAR_VARIANT_COUNT,
} from './eurostarData';

export type UkRailLayerId =
  | 'main'
  | 'branch'
  | 'freight'
  | 'sidings'
  | 'heritage'
  | 'other';

export interface UkRailLayerMeta {
  readonly id: UkRailLayerId;
  readonly label: string;
  readonly shortLabel: string;
  readonly colour: string;
  readonly description: string;
  readonly osmRule: string;
  readonly zOrder: number;
}

export const UK_RAIL_LAYERS: readonly UkRailLayerMeta[] = [
  {
    id: 'main',
    label: 'Main Railway Lines',
    shortLabel: 'Main lines',
    colour: '#881337', // Burgundy
    description: 'Intercity and primary trunk rail routes',
    osmRule: 'OSM usage=main (including highspeed corridors)',
    zOrder: 6,
  },
  {
    id: 'branch',
    label: 'Branch & Regional Lines',
    shortLabel: 'Branch & regional',
    colour: '#2563EB', // Blue
    description: 'Secondary, commuter, and regional rail lines',
    osmRule: 'OSM usage=branch',
    zOrder: 5,
  },
  {
    id: 'freight',
    label: 'Freight & Industrial Lines',
    shortLabel: 'Freight & industrial',
    colour: '#EA580C', // Orange
    description: 'Dedicated freight, dock, quarry, and military tracks',
    osmRule: 'OSM usage=freight / industrial / military',
    zOrder: 3,
  },
  {
    id: 'sidings',
    label: 'Sidings & Railway Yards',
    shortLabel: 'Sidings & yards',
    colour: '#64748B', // Grey
    description: 'Sidings, depots, marshalling yards, spurs, and crossovers',
    osmRule: 'OSM service=siding / yard / spur / crossover',
    zOrder: 1,
  },
  {
    id: 'heritage',
    label: 'Heritage Railways',
    shortLabel: 'Heritage',
    colour: '#9333EA', // Purple
    description: 'Preserved, tourist, narrow-gauge, and heritage lines',
    osmRule: 'OSM usage=tourism or railway=preserved / narrow_gauge / miniature',
    zOrder: 4,
  },
  {
    id: 'other',
    label: 'Other Railway Tracks',
    shortLabel: 'Other tracks',
    colour: '#0D9488', // Muted teal
    description: 'Genuine active tracks without an OSM usage or service classification',
    osmRule: 'Active railway=* without usage or service tag',
    zOrder: 2,
  },
] as const;

export const UK_RAIL_LAYER_MAP: Readonly<Record<UkRailLayerId, UkRailLayerMeta>> = {
  main: UK_RAIL_LAYERS[0],
  branch: UK_RAIL_LAYERS[1],
  freight: UK_RAIL_LAYERS[2],
  sidings: UK_RAIL_LAYERS[3],
  heritage: UK_RAIL_LAYERS[4],
  other: UK_RAIL_LAYERS[5],
};

export interface UkRailSegmentRecord {
  id: number; // OSM Way ID
  cls: UkRailLayerId;
  country:
    | 'England'
    | 'Scotland'
    | 'Wales'
    | 'Northern Ireland'
    | 'Offshore / Isle of Man'
    | 'France'
    | 'Belgium'
    | 'Netherlands'
    | 'International'
    | 'Unknown';
  bounds: GeoBoundsBox;
  /** Polyline vertices as flat [lat, lng, lat, lng, ...] or [lat, lng][] */
  path: Array<[number, number]>;
  /** Full-resolution OSM node count (for connectivity/validation transparency) */
  nodeCount: number;
  /** Physical geodesic length in metres computed from full-resolution OSM vertices */
  lengthM: number;
  /** Raw OSM tags (null if absent in OpenStreetMap source — never fabricated) */
  name: string | null;
  ref: string | null;
  railway: string;
  usage: string | null;
  service: string | null;
  gauge: string | null;
  electrified: string | null;
  voltage: string | null;
  frequency: string | null;
  maxspeed: string | null;
  tracks: string | null;
  bridge: string | null;
  tunnel: string | null;
  operator: string | null;
  owner: string | null;
  network: string | null;
  highspeed: string | null;
}

export interface UkRailClassStats {
  layerId: UkRailLayerId;
  label: string;
  colour: string;
  featureCount: number;
  vertexCount: number;
  overviewFeatureCount: number;
  overviewVertexCount: number;
  physicalTrackLengthKm: number;
  estimatedRouteLengthKm: number;
  byCountry: Record<
    'England' | 'Scotland' | 'Wales' | 'Northern Ireland',
    {
      featureCount: number;
      vertexCount: number;
      physicalTrackLengthKm: number;
      estimatedRouteLengthKm: number;
    }
  >;
}

export interface UkRailTileMeta {
  key: string;
  file: string;
  bounds: GeoBoundsBox;
  featureCount: number;
  countsByClass: Partial<Record<UkRailLayerId, number>>;
  bytes: number;
}

export interface UkRailManifest {
  generatedAt: string;
  source: {
    provider: string;
    dataset: string;
    url: string;
    snapshotFile: string;
    osmReplicationTimestamp: number;
    license: string;
    attribution: string;
  };
  coverage?: {
    completedExtracts: string[];
    pendingExtracts: string[];
    isNationalComplete: boolean;
    duplicatesRemovedByOsmWayId: number;
    outsideNorthernIrelandFiltered: number;
    inactiveTracksExcluded: number;
  };
  totals: {
    featureCount: number;
    vertexCount: number;
    physicalTrackLengthKm: number;
    estimatedRouteLengthKm: number;
    uniqueNodesConnected: number;
    junctionNodesCount: number;
    tilesCount: number;
    byCountry: Record<
      'England' | 'Scotland' | 'Wales' | 'Northern Ireland',
      {
        featureCount: number;
        vertexCount: number;
        physicalTrackLengthKm: number;
        estimatedRouteLengthKm: number;
      }
    >;
  };
  classes: Record<UkRailLayerId, UkRailClassStats>;
  overviewFiles: Record<UkRailLayerId, string>;
  tiles: UkRailTileMeta[];
}

export interface UkRailOverviewBundle {
  layerId: UkRailLayerId;
  featureCount: number;
  segments: UkRailSegmentRecord[];
}

export interface UkRailTileBundle {
  key: string;
  bounds: GeoBoundsBox;
  segments: UkRailSegmentRecord[];
}

export interface UkRailVisibilityState {
  main: boolean;
  branch: boolean;
  freight: boolean;
  sidings: boolean;
  heritage: boolean;
  other: boolean;
}

// ============================================================================
// Cached Fetching & Viewport Tile Cache
// ============================================================================

let manifestPromise: Promise<UkRailManifest> | null = null;
let cachedManifest: UkRailManifest | null = null;

const overviewCache = new Map<UkRailLayerId, UkRailOverviewBundle>();
const overviewPromises = new Map<UkRailLayerId, Promise<UkRailOverviewBundle>>();

const tileCache = new Map<string, UkRailTileBundle>();
const tilePromises = new Map<string, Promise<UkRailTileBundle>>();

export function getCachedUkRailManifest(): UkRailManifest | null {
  return cachedManifest;
}

export function getCachedUkRailOverview(layerId: UkRailLayerId): UkRailOverviewBundle | undefined {
  return overviewCache.get(layerId);
}

export async function fetchUkRailManifest(): Promise<UkRailManifest> {
  if (cachedManifest) return cachedManifest;
  if (!manifestPromise) {
    manifestPromise = fetchAndDecompressJson('/data/uk-rail/manifest.json.gz')
      .then((data) => {
        if (!data || typeof data !== 'object' || !('classes' in data)) {
          throw new Error('Invalid UK rail manifest payload');
        }
        cachedManifest = data as UkRailManifest;
        return cachedManifest;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

export async function fetchUkRailOverview(layerId: UkRailLayerId): Promise<UkRailOverviewBundle> {
  const existing = overviewCache.get(layerId);
  if (existing) return existing;

  let p = overviewPromises.get(layerId);
  if (!p) {
    p = fetchUkRailManifest()
      .then((manifest) => {
        const file = manifest.overviewFiles?.[layerId] || `overview-${layerId}.json.gz`;
        return fetchAndDecompressJson(`/data/uk-rail/${file}`);
      })
      .then((data) => {
        const bundle = data as UkRailOverviewBundle | null;
        if (!bundle || !Array.isArray(bundle.segments)) {
          throw new Error(`Invalid UK rail overview payload for ${layerId}`);
        }
        const mergedBundle: UkRailOverviewBundle =
          layerId === 'main'
            ? {
                ...bundle,
                featureCount: bundle.segments.length + EUROSTAR_CONTINENTAL_RAIL_SEGMENTS.length,
                segments: [...bundle.segments, ...EUROSTAR_CONTINENTAL_RAIL_SEGMENTS],
              }
            : bundle;
        overviewCache.set(layerId, mergedBundle);
        return mergedBundle;
      })
      .catch((err) => {
        overviewPromises.delete(layerId);
        throw err;
      });
    overviewPromises.set(layerId, p);
  }
  return p;
}

export async function fetchUkRailTile(tileMeta: UkRailTileMeta): Promise<UkRailTileBundle> {
  const existing = tileCache.get(tileMeta.key);
  if (existing) return existing;

  let p = tilePromises.get(tileMeta.key);
  if (!p) {
    p = fetchAndDecompressJson(`/data/uk-rail/${tileMeta.file}`)
      .then((data) => {
        const bundle = data as UkRailTileBundle | null;
        if (!bundle || !Array.isArray(bundle.segments)) {
          throw new Error(`Invalid UK rail tile payload for ${tileMeta.key}`);
        }
        tileCache.set(tileMeta.key, bundle);
        return bundle;
      })
      .catch((err) => {
        tilePromises.delete(tileMeta.key);
        throw err;
      });
    tilePromises.set(tileMeta.key, p);
  }
  return p;
}

export function getCachedUkRailTile(key: string): UkRailTileBundle | undefined {
  return tileCache.get(key);
}

// ============================================================================
// Formatting Helpers (Strictly Honest — Never Fabricate Missing Source Fields)
// ============================================================================

export function formatRailLength(lengthM: number): string {
  if (!Number.isFinite(lengthM) || lengthM <= 0) return 'Unavailable in OSM source';
  if (lengthM < 1000) return `${Math.round(lengthM).toLocaleString('en-GB')} m`;
  return `${(lengthM / 1000).toFixed(2)} km`;
}

export function formatRailElectrification(seg: UkRailSegmentRecord): string {
  const raw = seg.electrified?.trim();
  if (!raw) return 'Unavailable in OSM source';
  if (raw === 'no') return 'Not electrified (OSM electrified=no)';
  const parts: string[] = [];
  if (raw === 'contact_line') parts.push('Overhead line (25 kV / OLE)');
  else if (raw === 'rail') parts.push('Third / conductor rail');
  else if (raw === '4th_rail') parts.push('Fourth rail');
  else if (raw === 'yes') parts.push('Electrified');
  else parts.push(raw);

  if (seg.voltage) {
    const vNum = Number(seg.voltage);
    if (Number.isFinite(vNum) && vNum >= 1000) {
      parts.push(`${(vNum / 1000).toFixed(vNum % 1000 === 0 ? 0 : 1)} kV`);
    } else {
      parts.push(`${seg.voltage} V`);
    }
  }
  if (seg.frequency) {
    parts.push(seg.frequency === '0' ? 'DC' : `${seg.frequency} Hz`);
  }
  return parts.join(' · ');
}

export function formatRailGauge(gauge: string | null): string {
  if (!gauge) return 'Unavailable in OSM source';
  const trimmed = gauge.trim();
  if (trimmed === '1435') return '1,435 mm (Standard gauge)';
  if (trimmed === '1600') return '1,600 mm (Irish gauge)';
  if (/^\d+$/.test(trimmed)) return `${Number(trimmed).toLocaleString('en-GB')} mm`;
  return trimmed;
}

export function formatRailStructureStatus(seg: UkRailSegmentRecord): string {
  const tags: string[] = [];
  if (seg.bridge && seg.bridge !== 'no') {
    tags.push(seg.bridge === 'yes' ? 'Bridge / Viaduct' : `Bridge (${seg.bridge})`);
  }
  if (seg.tunnel && seg.tunnel !== 'no') {
    tags.push(seg.tunnel === 'yes' ? 'Tunnel' : `Tunnel (${seg.tunnel})`);
  }
  if (tags.length > 0) return tags.join(' · ');
  return 'Not tagged as bridge or tunnel in OSM source';
}

export function formatRailOwnerOperator(seg: UkRailSegmentRecord): string {
  const parts: string[] = [];
  if (seg.operator) parts.push(`Operator: ${seg.operator}`);
  if (seg.owner && seg.owner !== seg.operator) parts.push(`Owner: ${seg.owner}`);
  if (parts.length > 0) return parts.join(' · ');
  return 'Unavailable in OSM source';
}

// ============================================================================
// National Railway Stations (Great Britain & Northern Ireland)
// ============================================================================

export interface UkRailwayStation {
  id: string; // CRS code (e.g. "MAN", "BFT"), or ATCO/Tiploc
  name: string;
  crs: string;
  tiploc: string | null;
  atcoCode: string | null;
  nlc: string | null;
  operator: string;
  country:
    | 'England'
    | 'Scotland'
    | 'Wales'
    | 'Northern Ireland'
    | 'France'
    | 'Belgium'
    | 'Netherlands';
  localAuthority: string;
  lat: number;
  lng: number;
  annualEntriesExits: number | null;
  stationRank: number | null;
  interchanges: number | null;
  accessibility: {
    category: string;
    summary: string;
  };
  dataSource: string;
  connectedTrack: {
    wayId: number;
    layerClass: UkRailLayerId;
    lineName: string | null;
    distanceMeters: number;
    nearestTrackPoint: [number, number];
  } | null;
}

export interface UkStationsDataset {
  generatedAt: string;
  source: {
    greatBritain: string;
    northernIreland: string;
    license: string;
    attribution: string;
  };
  totals: {
    totalStations: number;
    byCountry: Record<'England' | 'Scotland' | 'Wales' | 'Northern Ireland', number>;
    connectedToRailTopology: number;
    unmatchedToRailTopology: number;
    duplicatesRemoved: number;
    connectedByClassification: Record<string, number>;
  };
  stations: UkRailwayStation[];
}

let stationsPromise: Promise<UkStationsDataset> | null = null;
let cachedStations: UkStationsDataset | null = null;

export async function fetchUkRailwayStations(): Promise<UkStationsDataset> {
  if (cachedStations) return cachedStations;
  if (!stationsPromise) {
    stationsPromise = fetchAndDecompressJson('/data/uk-rail/stations.json.gz')
      .then((data) => {
        const raw = data as UkStationsDataset;
        const existingIds = new Set(raw.stations.map((s) => s.id));
        const extraStations = EUROSTAR_CONTINENTAL_STATIONS.filter((s) => !existingIds.has(s.id));
        cachedStations = {
          ...raw,
          totals: {
            ...raw.totals,
            totalStations: raw.totals.totalStations + extraStations.length,
            connectedToRailTopology: raw.totals.connectedToRailTopology + extraStations.length,
          },
          stations: [...raw.stations, ...extraStations],
        };
        return cachedStations;
      })
      .catch((err) => {
        stationsPromise = null;
        throw err;
      });
  }
  return stationsPromise;
}

export function formatStationAnnualUsage(st: UkRailwayStation): string {
  if (typeof st.annualEntriesExits === 'number' && Number.isFinite(st.annualEntriesExits)) {
    const formatted = st.annualEntriesExits.toLocaleString('en-GB');
    const rankStr = st.stationRank ? ` (Rank #${st.stationRank.toLocaleString('en-GB')} in Great Britain)` : '';
    return `${formatted} passenger entries & exits${rankStr}`;
  }
  if (st.country === 'Northern Ireland') {
    return 'Translink NIR annual passenger usage published by corridor (see NIR annual report)';
  }
  return 'Unavailable in ORR published annual dataset (new / unstaffed / preserved station)';
}

export function formatStationAccessibility(st: UkRailwayStation): string {
  if (st.accessibility?.category && st.accessibility.category !== 'Unavailable in published data source') {
    return `${st.accessibility.category} · ${st.accessibility.summary}`;
  }
  return 'Unavailable in published data source';
}

export function formatStationConnectedTrack(st: UkRailwayStation): string {
  if (!st.connectedTrack) {
    return 'Not connected within 250 m of active passenger railway lines';
  }
  const t = st.connectedTrack;
  const lineLabel = t.lineName ? `${t.lineName}` : `${UK_RAIL_LAYER_MAP[t.layerClass]?.label || t.layerClass}`;
  return `${lineLabel} (${t.distanceMeters.toFixed(1)} m from track · OSM Way ${t.wayId})`;
}

// ============================================================================
// National Railway Timetable Simulation (Representative Weekday)
// ============================================================================

export interface UkRailOperatorStyle {
  code: string;
  shortName: string;
  fullName: string;
  line: string;
  selected: string;
  textColor: string;
  bgClass: string;
}

export const UK_RAIL_OPERATOR_STYLES: Record<string, UkRailOperatorStyle> = {
  VT: { code: 'VT', shortName: 'Avanti', fullName: 'Avanti West Coast', line: '#004746', selected: '#003332', textColor: 'text-teal-900', bgClass: 'bg-teal-50' },
  GR: { code: 'GR', shortName: 'LNER', fullName: 'London North Eastern Railway', line: '#ce0e2d', selected: '#991b1b', textColor: 'text-red-700', bgClass: 'bg-red-50' },
  GW: { code: 'GW', shortName: 'GWR', fullName: 'Great Western Railway', line: '#0a493e', selected: '#064e3b', textColor: 'text-emerald-900', bgClass: 'bg-emerald-50' },
  SR: { code: 'SR', shortName: 'ScotRail', fullName: 'ScotRail', line: '#002664', selected: '#1e3a8a', textColor: 'text-blue-950', bgClass: 'bg-blue-50' },
  AW: { code: 'AW', shortName: 'TfW', fullName: 'Transport for Wales', line: '#e11d48', selected: '#be123c', textColor: 'text-rose-800', bgClass: 'bg-rose-50' },
  NT: { code: 'NT', shortName: 'Northern', fullName: 'Northern Trains', line: '#2563eb', selected: '#1d4ed8', textColor: 'text-blue-800', bgClass: 'bg-blue-50' },
  TP: { code: 'TP', shortName: 'TransPennine', fullName: 'TransPennine Express', line: '#06b6d4', selected: '#0891b2', textColor: 'text-cyan-800', bgClass: 'bg-cyan-50' },
  XC: { code: 'XC', shortName: 'CrossCountry', fullName: 'CrossCountry', line: '#881337', selected: '#701a75', textColor: 'text-rose-900', bgClass: 'bg-rose-50' },
  EM: { code: 'EM', shortName: 'EMR', fullName: 'East Midlands Railway', line: '#581c87', selected: '#3b0764', textColor: 'text-purple-950', bgClass: 'bg-purple-50' },
  LE: { code: 'LE', shortName: 'Greater Anglia', fullName: 'Greater Anglia', line: '#d62828', selected: '#991b1b', textColor: 'text-red-800', bgClass: 'bg-red-50' },
  SE: { code: 'SE', shortName: 'Southeastern', fullName: 'Southeastern', line: '#0284c7', selected: '#0369a1', textColor: 'text-sky-800', bgClass: 'bg-sky-50' },
  SN: { code: 'SN', shortName: 'Southern', fullName: 'Southern', line: '#15803d', selected: '#166534', textColor: 'text-green-800', bgClass: 'bg-green-50' },
  TL: { code: 'TL', shortName: 'Thameslink', fullName: 'Thameslink', line: '#d946ef', selected: '#a21caf', textColor: 'text-fuchsia-800', bgClass: 'bg-fuchsia-50' },
  SW: { code: 'SW', shortName: 'SWR', fullName: 'South Western Railway', line: '#0f172a', selected: '#020617', textColor: 'text-slate-900', bgClass: 'bg-slate-100' },
  CC: { code: 'CC', shortName: 'c2c', fullName: 'c2c', line: '#be185d', selected: '#9d174d', textColor: 'text-pink-800', bgClass: 'bg-pink-50' },
  CH: { code: 'CH', shortName: 'Chiltern', fullName: 'Chiltern Railways', line: '#0369a1', selected: '#075985', textColor: 'text-sky-900', bgClass: 'bg-sky-50' },
  ME: { code: 'ME', shortName: 'Merseyrail', fullName: 'Merseyrail', line: '#eab308', selected: '#ca8a04', textColor: 'text-amber-800', bgClass: 'bg-amber-50' },
  XR: { code: 'XR', shortName: 'Elizabeth line', fullName: 'Elizabeth line', line: '#6950a1', selected: '#581c87', textColor: 'text-purple-800', bgClass: 'bg-purple-50' },
  'LO-Windrush': { code: 'LO-Windrush', shortName: 'Windrush', fullName: 'London Overground (Windrush)', line: '#dc2626', selected: '#b91c1c', textColor: 'text-red-800', bgClass: 'bg-red-50' },
  'LO-Lioness': { code: 'LO-Lioness', shortName: 'Lioness', fullName: 'London Overground (Lioness)', line: '#f59e0b', selected: '#d97706', textColor: 'text-amber-800', bgClass: 'bg-amber-50' },
  'LO-Mildmay': { code: 'LO-Mildmay', shortName: 'Mildmay', fullName: 'London Overground (Mildmay)', line: '#2563eb', selected: '#1d4ed8', textColor: 'text-blue-800', bgClass: 'bg-blue-50' },
  'LO-Weaver': { code: 'LO-Weaver', shortName: 'Weaver', fullName: 'London Overground (Weaver)', line: '#854d0e', selected: '#713f12', textColor: 'text-amber-950', bgClass: 'bg-amber-50' },
  'LO-Suffragette': { code: 'LO-Suffragette', shortName: 'Suffragette', fullName: 'London Overground (Suffragette)', line: '#16a34a', selected: '#15803d', textColor: 'text-green-800', bgClass: 'bg-green-50' },
  'LO-Liberty': { code: 'LO-Liberty', shortName: 'Liberty', fullName: 'London Overground (Liberty)', line: '#475569', selected: '#334155', textColor: 'text-slate-800', bgClass: 'bg-slate-100' },
  CS: { code: 'CS', shortName: 'Caledonian', fullName: 'Caledonian Sleeper', line: '#115e59', selected: '#134e4a', textColor: 'text-teal-950', bgClass: 'bg-teal-50' },
  GC: { code: 'GC', shortName: 'Grand Central', fullName: 'Grand Central', line: '#18181b', selected: '#09090b', textColor: 'text-zinc-900', bgClass: 'bg-zinc-100' },
  HT: { code: 'HT', shortName: 'Hull Trains', fullName: 'Hull Trains', line: '#be185d', selected: '#9d174d', textColor: 'text-pink-900', bgClass: 'bg-pink-50' },
  LD: { code: 'LD', shortName: 'Lumo', fullName: 'Lumo (East Coast)', line: '#2563eb', selected: '#1d4ed8', textColor: 'text-blue-800', bgClass: 'bg-blue-50' },
  LF: { code: 'LF', shortName: 'Lumo WC', fullName: 'Lumo (West Coast / Stirling)', line: '#0284c7', selected: '#0369a1', textColor: 'text-sky-800', bgClass: 'bg-sky-50' },
  GX: { code: 'GX', shortName: 'Gatwick Exp', fullName: 'Gatwick Express', line: '#dc2626', selected: '#991b1b', textColor: 'text-red-800', bgClass: 'bg-red-50' },
  HX: { code: 'HX', shortName: 'Heathrow Exp', fullName: 'Heathrow Express', line: '#4c1d95', selected: '#3b0764', textColor: 'text-purple-950', bgClass: 'bg-purple-50' },
  GN: { code: 'GN', shortName: 'Great Northern', fullName: 'Great Northern', line: '#7c3aed', selected: '#6d28d9', textColor: 'text-violet-800', bgClass: 'bg-violet-50' },
  LM: { code: 'LM', shortName: 'West Midlands', fullName: 'West Midlands Railway', line: '#ea580c', selected: '#c2410c', textColor: 'text-orange-800', bgClass: 'bg-orange-50' },
  IL: { code: 'IL', shortName: 'Island Line', fullName: 'Island Line', line: '#dc2626', selected: '#991b1b', textColor: 'text-red-800', bgClass: 'bg-red-50' },
  NIR: { code: 'NIR', shortName: 'NI Railways', fullName: 'Translink NI Railways', line: '#059669', selected: '#047857', textColor: 'text-emerald-800', bgClass: 'bg-emerald-50' },
  ENT: { code: 'ENT', shortName: 'Enterprise', fullName: 'Translink / Iarnród Éireann Enterprise', line: '#831843', selected: '#701a75', textColor: 'text-pink-900', bgClass: 'bg-pink-50' },
  ES: { code: 'ES', shortName: 'Eurostar', fullName: 'Eurostar International', line: '#0B1F4B', selected: '#FACC15', textColor: 'text-slate-900', bgClass: 'bg-amber-50' },
};

const DEFAULT_OPERATOR_STYLE: UkRailOperatorStyle = {
  code: 'RAIL',
  shortName: 'National Rail',
  fullName: 'National Rail',
  line: '#b91c1c',
  selected: '#7f1d1d',
  textColor: 'text-rose-800',
  bgClass: 'bg-rose-50',
};

export function getUkRailOperatorStyle(code: string | null | undefined): UkRailOperatorStyle {
  if (!code) return DEFAULT_OPERATOR_STYLE;
  const upper = code.trim();
  if (UK_RAIL_OPERATOR_STYLES[upper]) return UK_RAIL_OPERATOR_STYLES[upper];
  for (const [k, v] of Object.entries(UK_RAIL_OPERATOR_STYLES)) {
    if (k.toLowerCase() === upper.toLowerCase()) return v;
  }
  return DEFAULT_OPERATOR_STYLE;
}

export interface UkTimetableManifest {
  generatedAt: string;
  sampleDate: string;
  sampleDateIso: string;
  feedDate: string;
  sources: Array<{ name: string; license: string; coverage: string }>;
  totals: {
    scheduledServices: number;
    gbServices: number;
    niServices: number;
    routeVariants: number;
    activeOperators: number;
    matchedStations: number;
    peakSimultaneousActiveTrains: number;
    peakTime: string;
    byCountry: Record<'England' | 'Scotland' | 'Wales' | 'Northern Ireland', number>;
    byOperator: Record<string, number>;
  };
}

export interface UkRailCallingPointRef {
  seq: number;
  crs: string;
  name: string;
  lat: number;
  lng: number;
}

export interface UkRailVariant {
  variantId: string;
  op: string;
  origin: string;
  originCrs: string;
  destination: string;
  destCrs: string;
  tripCount: number;
  totalDistM: number;
  path: Array<[number, number]>;
  callingPoints: UkRailCallingPointRef[];
  stopDistances: number[];
}

export interface UkRailCallingStopDetail {
  crs: string;
  name: string;
  arr: number;
  dep: number;
}

export interface UkRailScheduledTrip {
  id: string;
  op: string;
  varId: string;
  orig: string;
  origCrs: string;
  dest: string;
  destCrs: string;
  dayOffset: 0 | -1;
  startSec: number;
  endSec: number;
  arrDeltas: number[];
  dwells: Array<[number, number]>;
  calls: UkRailCallingStopDetail[];
}

export interface UkRailScheduleDataset {
  manifest: UkTimetableManifest;
  trips: UkRailScheduledTrip[];
}

export interface PrecomputedUkRailVariant {
  variant: UkRailVariant;
  cumDistM: Float64Array;
  totalDistM: number;
}

export interface SimulatedTrainState {
  tripId: string;
  variantId: string;
  operatorCode: string;
  operatorName: string;
  color: string;
  selectedColor: string;
  origin: string;
  originCrs: string;
  destination: string;
  destCrs: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
  currentStationName: string | null;
  prevStationName: string;
  prevStationDepSec: number;
  nextStationName: string;
  nextStationArrSec: number;
  progress01: number;
  scheduledTrip: UkRailScheduledTrip;
  variant: UkRailVariant;
}

let timetableManifestPromise: Promise<UkTimetableManifest> | null = null;
let schedulePromise: Promise<UkRailScheduleDataset> | null = null;
let variantsPromise: Promise<Record<string, UkRailVariant>> | null = null;
const precomputedVariantsCache = new Map<string, PrecomputedUkRailVariant>();

export async function fetchUkRailTimetableManifest(): Promise<UkTimetableManifest> {
  if (!timetableManifestPromise) {
    timetableManifestPromise = fetch('/data/uk-rail/timetable-manifest.json', { cache: 'force-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching timetable manifest`);
        const raw = (await res.json()) as UkTimetableManifest;
        return {
          ...raw,
          totals: {
            ...raw.totals,
            scheduledServices: raw.totals.scheduledServices + EUROSTAR_DAILY_SERVICE_COUNT,
            routeVariants: raw.totals.routeVariants + EUROSTAR_VARIANT_COUNT,
            activeOperators: raw.totals.activeOperators + 1,
            matchedStations: raw.totals.matchedStations + EUROSTAR_CONTINENTAL_STATIONS.length,
            byOperator: {
              ...raw.totals.byOperator,
              [EUROSTAR_OPERATOR_CODE]: EUROSTAR_DAILY_SERVICE_COUNT,
            },
          },
        };
      })
      .catch((err) => {
        timetableManifestPromise = null;
        throw err;
      });
  }
  return timetableManifestPromise;
}

export async function fetchUkRailSchedule(): Promise<UkRailScheduleDataset> {
  if (!schedulePromise) {
    schedulePromise = fetchAndDecompressJson('/data/uk-rail/schedule.json.gz')
      .then((data) => {
        const raw = data as UkRailScheduleDataset;
        return {
          manifest: {
            ...raw.manifest,
            totals: {
              ...raw.manifest.totals,
              scheduledServices: raw.manifest.totals.scheduledServices + EUROSTAR_DAILY_SERVICE_COUNT,
              routeVariants: raw.manifest.totals.routeVariants + EUROSTAR_VARIANT_COUNT,
              activeOperators: raw.manifest.totals.activeOperators + 1,
              matchedStations:
                raw.manifest.totals.matchedStations + EUROSTAR_CONTINENTAL_STATIONS.length,
              byOperator: {
                ...raw.manifest.totals.byOperator,
                [EUROSTAR_OPERATOR_CODE]: EUROSTAR_DAILY_SERVICE_COUNT,
              },
            },
          },
          trips: [...raw.trips, ...EUROSTAR_TRIPS],
        };
      })
      .catch((err) => {
        schedulePromise = null;
        throw err;
      });
  }
  return schedulePromise;
}

export async function fetchUkRailVariants(): Promise<Record<string, UkRailVariant>> {
  if (!variantsPromise) {
    variantsPromise = fetchAndDecompressJson('/data/uk-rail/variants.json.gz')
      .then((data) => {
        const payload = data as { variants: UkRailVariant[] };
        const map: Record<string, UkRailVariant> = {};
        for (const v of payload.variants) {
          map[v.variantId] = v;
        }
        for (const [k, v] of Object.entries(EUROSTAR_VARIANTS)) {
          map[k] = v;
        }
        return map;
      })
      .catch((err) => {
        variantsPromise = null;
        throw err;
      });
  }
  return variantsPromise;
}

const LAT_M_PER_DEG = 111320;
const LNG_M_PER_DEG = 111320 * Math.cos((54.0 * Math.PI) / 180);

export function getOrPrecomputeVariant(v: UkRailVariant): PrecomputedUkRailVariant {
  let existing = precomputedVariantsCache.get(v.variantId);
  if (existing) return existing;

  const pts = v.path;
  const n = pts.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * LAT_M_PER_DEG;
    const dx = (pts[i][1] - pts[i - 1][1]) * LNG_M_PER_DEG;
    cum[i] = cum[i - 1] + Math.hypot(dx, dy);
  }
  const total = cum[n - 1] || v.totalDistM || 1;
  existing = {
    variant: v,
    cumDistM: cum,
    totalDistM: total,
  };
  precomputedVariantsCache.set(v.variantId, existing);
  return existing;
}

function roundCoord(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Evaluates an active train at a specific simulation second (0..86399+).
 * Runs in O(1) with fast monotonic binary search along precomputed curved railway geometry.
 */
export function evaluateTrainAtTime(
  trip: UkRailScheduledTrip,
  variant: UkRailVariant,
  simTimeSec: number
): SimulatedTrainState | null {
  if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) {
    return null;
  }

  const calls = trip.calls;
  const nCalls = calls.length;
  if (nCalls < 2) return null;

  const pre = getOrPrecomputeVariant(variant);
  const pts = variant.path;
  const nPts = pts.length;
  if (nPts < 2) return null;

  const opStyle = getUkRailOperatorStyle(trip.op);

  // Find calling leg
  let legIdx = 0;
  for (let i = 0; i < nCalls - 1; i++) {
    if (simTimeSec >= calls[i].arr && simTimeSec <= calls[i + 1].arr) {
      legIdx = i;
      break;
    }
  }

  const curCall = calls[legIdx];
  const nextCall = calls[legIdx + 1] || calls[legIdx];

  const isDwelling = simTimeSec >= curCall.arr && simTimeSec <= curCall.dep;
  const callingStops = variant.callingPoints;
  const stopDistances = variant.stopDistances || [];

  const progress01 =
    trip.endSec > trip.startSec
      ? Math.max(0, Math.min(1, (simTimeSec - trip.startSec) / (trip.endSec - trip.startSec)))
      : 0;

  if (isDwelling) {
    const cp = callingStops[legIdx] || { lat: pts[0][0], lng: pts[0][1] };
    const nextCp = callingStops[legIdx + 1] || cp;
    const dy = (nextCp.lat - cp.lat) * LAT_M_PER_DEG;
    const dx = (nextCp.lng - cp.lng) * LNG_M_PER_DEG;
    const bearing = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;

    return {
      tripId: trip.id,
      variantId: variant.variantId,
      operatorCode: trip.op,
      operatorName: opStyle.fullName,
      color: opStyle.line,
      selectedColor: opStyle.selected,
      origin: trip.orig,
      originCrs: trip.origCrs,
      destination: trip.dest,
      destCrs: trip.destCrs,
      lat: cp.lat,
      lng: cp.lng,
      bearingDeg: bearing,
      isDwelling: true,
      currentStationName: curCall.name,
      prevStationName: curCall.name,
      prevStationDepSec: curCall.dep,
      nextStationName: nextCall.name,
      nextStationArrSec: nextCall.arr,
      progress01,
      scheduledTrip: trip,
      variant,
    };
  }

  // Train is moving between curCall.dep and nextCall.arr
  const moveSpan = Math.max(1, nextCall.arr - curCall.dep);
  const frac = Math.max(0, Math.min(1, (simTimeSec - curCall.dep) / moveSpan));

  const dStart = stopDistances[legIdx] ?? 0;
  const dEnd = stopDistances[legIdx + 1] ?? pre.totalDistM;
  const targetDistM = dStart + frac * (dEnd - dStart);

  // Sample polyline at targetDistM
  const cum = pre.cumDistM;
  let seg = 0;
  let low = 0;
  let high = nPts - 2;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cum[mid] <= targetDistM) {
      seg = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const segStartM = cum[seg];
  const segEndM = cum[seg + 1];
  const segSpanM = segEndM - segStartM;
  const t = segSpanM > 0 ? (targetDistM - segStartM) / segSpanM : 0;

  const lat = pts[seg][0] + t * (pts[seg + 1][0] - pts[seg][0]);
  const lng = pts[seg][1] + t * (pts[seg + 1][1] - pts[seg][1]);
  const dy = (pts[seg + 1][0] - pts[seg][0]) * LAT_M_PER_DEG;
  const dx = (pts[seg + 1][1] - pts[seg][1]) * LNG_M_PER_DEG;
  const bearing = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;

  return {
    tripId: trip.id,
    variantId: variant.variantId,
    operatorCode: trip.op,
    operatorName: opStyle.fullName,
    color: opStyle.line,
    selectedColor: opStyle.selected,
    origin: trip.orig,
    originCrs: trip.origCrs,
    destination: trip.dest,
    destCrs: trip.destCrs,
    lat: roundCoord(lat),
    lng: roundCoord(lng),
    bearingDeg: Math.round(bearing),
    isDwelling: false,
    currentStationName: null,
    prevStationName: curCall.name,
    prevStationDepSec: curCall.dep,
    nextStationName: nextCall.name,
    nextStationArrSec: nextCall.arr,
    progress01,
    scheduledTrip: trip,
    variant,
  };
}

