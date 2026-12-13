/**
 * Client-side loader, spatial index, and viewport tile manager for the
 * Geofabrik United Kingdom OpenStreetMap Road Network (`/data/uk-roads/`).
 *
 * Supports four independent road layers across England, Scotland, Wales, and Northern Ireland:
 *   - `motorways`: Motorways, including slip roads and A(M) motorways
 *   - `a_roads`: A roads, including primary and non-primary routes + slip roads
 *   - `b_roads`: B roads, including secondary routes and B-numbered ways + slip roads
 *   - `minor_roads`: Minor roads and residential streets (tertiary, unclassified, residential, living_street)
 */

export type UkRoadClassId = 'motorways' | 'a_roads' | 'b_roads' | 'minor_roads';

export interface UkRoadSegmentRecord {
  id: number;
  cls: UkRoadClassId;
  hw: string;
  country: 'England' | 'Scotland' | 'Wales' | 'Northern Ireland';
  ref?: string;
  name?: string;
  maxspeed?: string;
  lanes?: string;
  oneway?: string;
  surface?: string;
  bridge?: string;
  tunnel?: string;
  operator?: string;
  nodeCount: number;
  lengthM: number;
  bbox: [number, number, number, number]; // [minLat, minLng, maxLat, maxLng]
  coords: [number, number][];
}

export interface UkRoadClassManifest {
  id: UkRoadClassId;
  label: string;
  colour: string;
  segmentCount: number;
  vertexCount: number;
  totalLengthKm: number;
  overviewSegmentCount: number;
  tileCount: number;
  tileScale: number;
  namedSegmentCount: number;
  refNumberedCount: number;
  maxspeedTaggedCount: number;
  bridgeCount: number;
  tunnelCount: number;
}

export interface UkRoadManifest {
  datasetId: string;
  generatedAt: string;
  osmReplicationTimestamp: number;
  osmReplicationIso: string;
  source: string;
  licence: string;
  coverage: {
    nations: string[];
    completeNationalCoverage: boolean;
    syntheticGeometryCount: number;
  };
  tileScales: Record<UkRoadClassId, number>;
  totals: {
    segments: number;
    vertices: number;
    uniqueNodes: number;
    junctionNodes: number;
    totalLengthKm: number;
    spatialTiles: number;
  };
  classes: Record<UkRoadClassId, UkRoadClassManifest>;
  byCountry: Record<
    string,
    {
      segmentCount: number;
      vertexCount: number;
      totalLengthKm: number;
      byClass: Record<UkRoadClassId, { segmentCount: number; totalLengthKm: number }>;
    }
  >;
  highwayTagCounts: Record<string, number>;
  tileIndex: Record<UkRoadClassId, string[]>;
}

export const UK_ROAD_CLASS_META: Record<
  UkRoadClassId,
  {
    id: UkRoadClassId;
    label: string;
    shortLabel: string;
    colour: string;
    casingColour: string;
    badgeBg: string;
    badgeText: string;
    description: string;
  }
> = {
  motorways: {
    id: 'motorways',
    label: 'Motorways (including Slip Roads)',
    shortLabel: 'Motorway',
    colour: '#0284c7',
    casingColour: '#0c4a6e',
    badgeBg: '#0284c7',
    badgeText: '#ffffff',
    description: 'M-numbered motorways, A(M) upgraded motorways, and motorway slip road connectors',
  },
  a_roads: {
    id: 'a_roads',
    label: 'A Roads (Primary & Non-Primary Routes)',
    shortLabel: 'A Road',
    colour: '#15803d',
    casingColour: '#052e16',
    badgeBg: '#15803d',
    badgeText: '#ffffff',
    description: 'Trunk A roads, primary A routes, non-primary A roads, and slip roads',
  },
  b_roads: {
    id: 'b_roads',
    label: 'B Roads',
    shortLabel: 'B Road',
    colour: '#d97706',
    casingColour: '#78350f',
    badgeBg: '#fef3c7',
    badgeText: '#92400e',
    description: 'B-numbered regional and secondary distributor routes and slip roads',
  },
  minor_roads: {
    id: 'minor_roads',
    label: 'Minor Roads & Residential Streets',
    shortLabel: 'Minor / Street',
    colour: '#475569',
    casingColour: '#1e293b',
    badgeBg: '#f1f5f9',
    badgeText: '#334155',
    description: 'Tertiary roads, unclassified rural lanes, residential streets, and living streets',
  },
};

export const UK_ROAD_CLASSES_ORDER: UkRoadClassId[] = [
  'motorways',
  'a_roads',
  'b_roads',
  'minor_roads',
];

async function fetchGzipJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const buf = await res.arrayBuffer();
  let bytes = new Uint8Array(buf);
  let passes = 0;
  while (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && passes < 2) {
    passes += 1;
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const decompressedBuf = await new Response(stream).arrayBuffer();
      bytes = new Uint8Array(decompressedBuf);
    } else {
      break;
    }
  }
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

let manifestPromise: Promise<UkRoadManifest> | null = null;
let cachedManifest: UkRoadManifest | null = null;
const tileIndexSets: Partial<Record<UkRoadClassId, Set<string>>> = {};
const overviewResolvedCache = new Map<UkRoadClassId, UkRoadSegmentRecord[]>();
const overviewCache = new Map<UkRoadClassId, Promise<UkRoadSegmentRecord[]>>();
const tileCache = new Map<string, Promise<UkRoadSegmentRecord[]>>();

export function getCachedUkRoadsOverview(cls: UkRoadClassId): UkRoadSegmentRecord[] | undefined {
  return overviewResolvedCache.get(cls);
}

export function loadUkRoadsManifest(): Promise<UkRoadManifest> {
  if (!manifestPromise) {
    manifestPromise = fetchGzipJson<UkRoadManifest>('/data/uk-roads/manifest.json.gz')
      .then((man) => {
        cachedManifest = man;
        for (const cls of UK_ROAD_CLASSES_ORDER) {
          const list = man.tileIndex?.[cls] || [];
          tileIndexSets[cls] = new Set(list);
        }
        return man;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

interface CompactRoadTagMap {
  r?: string;
  n?: string;
  s?: string;
  l?: string;
  o?: string;
  u?: string;
  b?: string;
  t?: string;
  p?: string;
}

type CompactRoadTuple = [
  number, // 0: OSM way id
  number, // 1: hwCode
  number, // 2: countryIdx
  number, // 3: lengthM
  number, // 4: nodeCount
  number[], // 5: delta-encoded 1e5 coords [lat0, lng0, dLat1, dLng1, ...]
  CompactRoadTagMap?, // 6: optional tag map
];

interface CompactRoadEnvelopeV2 {
  v: 2;
  cls: UkRoadClassId;
  hw: string[];
  c: ('England' | 'Scotland' | 'Wales' | 'Northern Ireland')[];
  r: CompactRoadTuple[];
}

function decodeUkRoadPayload(
  raw: UkRoadSegmentRecord[] | CompactRoadEnvelopeV2
): UkRoadSegmentRecord[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || raw.v !== 2 || !Array.isArray(raw.r)) return [];

  const { cls, hw: hwTable, c: countryTable, r: tuples } = raw;
  const out = new Array<UkRoadSegmentRecord>(tuples.length);

  for (let i = 0; i < tuples.length; i++) {
    const t = tuples[i];
    const deltas = t[5];
    const ptCount = deltas.length >> 1;
    const coords = new Array<[number, number]>(ptCount);
    let latE5 = 0;
    let lngE5 = 0;
    let minLat = 90;
    let maxLat = -90;
    let minLng = 180;
    let maxLng = -180;

    for (let j = 0; j < ptCount; j++) {
      latE5 += deltas[j * 2];
      lngE5 += deltas[j * 2 + 1];
      const lat = latE5 * 1e-5;
      const lng = lngE5 * 1e-5;
      coords[j] = [lat, lng];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }

    const tags = t[6];
    const rec: UkRoadSegmentRecord = {
      id: t[0],
      cls,
      hw: hwTable[t[1]] ?? 'unclassified',
      country: countryTable[t[2]] ?? 'England',
      lengthM: t[3],
      nodeCount: t[4],
      bbox: [minLat, minLng, maxLat, maxLng],
      coords,
    };
    if (tags) {
      if (tags.r) rec.ref = tags.r;
      if (tags.n) rec.name = tags.n;
      if (tags.s) rec.maxspeed = tags.s;
      if (tags.l) rec.lanes = tags.l;
      if (tags.o) rec.oneway = tags.o;
      if (tags.u) rec.surface = tags.u;
      if (tags.b) rec.bridge = tags.b;
      if (tags.t) rec.tunnel = tags.t;
      if (tags.p) rec.operator = tags.p;
    }
    out[i] = rec;
  }
  return out;
}

export function loadUkRoadsOverview(cls: UkRoadClassId): Promise<UkRoadSegmentRecord[]> {
  const resolved = overviewResolvedCache.get(cls);
  if (resolved) return Promise.resolve(resolved);
  let p = overviewCache.get(cls);
  if (!p) {
    p = fetchGzipJson<UkRoadSegmentRecord[] | CompactRoadEnvelopeV2>(
      `/data/uk-roads/overview-${cls}.json.gz`
    )
      .then((raw) => {
        const segs = decodeUkRoadPayload(raw);
        overviewResolvedCache.set(cls, segs);
        return segs;
      })
      .catch((err) => {
        overviewCache.delete(cls);
        throw err;
      });
    overviewCache.set(cls, p);
  }
  return p;
}

export function loadUkRoadsTile(cls: UkRoadClassId, tileKey: string): Promise<UkRoadSegmentRecord[]> {
  // Check manifest tileIndex if loaded so we never request non-existent ocean tiles
  const knownSet = tileIndexSets[cls];
  if (knownSet && !knownSet.has(tileKey)) {
    return Promise.resolve([]);
  }

  const cacheKey = `${cls}/${tileKey}`;
  let p = tileCache.get(cacheKey);
  if (!p) {
    p = fetchGzipJson<UkRoadSegmentRecord[] | CompactRoadEnvelopeV2>(
      `/data/uk-roads/tiles/${cls}/${tileKey}.json.gz`
    )
      .then(decodeUkRoadPayload)
      .catch(() => []);
    tileCache.set(cacheKey, p);
  }
  return p;
}

/**
 * Returns the spatial tile keys intersecting a viewport bounding box for a given road class.
 * - `motorways`, `a_roads`, `b_roads`: scale = 1 (1.0° x 1.0° tiles)
 * - `minor_roads`: scale = 4 (0.25° x 0.25° tiles)
 */
export function getUkRoadTileKeysForBounds(
  cls: UkRoadClassId,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }
): string[] {
  const scale = cachedManifest?.tileScales?.[cls] ?? (cls === 'minor_roads' ? 4 : 1);
  const clampedMinLat = Math.max(49.5, Math.min(61.2, bounds.minLat));
  const clampedMaxLat = Math.max(49.5, Math.min(61.2, bounds.maxLat));
  const clampedMinLng = Math.max(-8.8, Math.min(2.2, bounds.minLng));
  const clampedMaxLng = Math.max(-8.8, Math.min(2.2, bounds.maxLng));

  const minLa = Math.floor(clampedMinLat * scale);
  const maxLa = Math.floor(clampedMaxLat * scale);
  const minLn = Math.floor(clampedMinLng * scale);
  const maxLn = Math.floor(clampedMaxLng * scale);

  const knownSet = tileIndexSets[cls];
  const keys: string[] = [];
  for (let la = minLa; la <= maxLa; la++) {
    for (let ln = minLn; ln <= maxLn; ln++) {
      const k = `${la}_${ln}`;
      if (!knownSet || knownSet.has(k)) {
        keys.push(k);
      }
    }
  }
  return keys;
}

export function getUkRoadTileBounds(
  cls: UkRoadClassId,
  tileKey: string
): [number, number, number, number] {
  const scale = cachedManifest?.tileScales?.[cls] ?? (cls === 'minor_roads' ? 4 : 1);
  const [laStr, lnStr] = tileKey.split('_');
  const la = Number(laStr);
  const ln = Number(lnStr);
  return [la / scale, ln / scale, (la + 1) / scale, (ln + 1) / scale];
}
