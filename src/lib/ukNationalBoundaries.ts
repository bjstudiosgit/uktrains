export type LatLngTuple = [number, number];

export type UkCountryName = 'England' | 'Scotland' | 'Wales' | 'Northern Ireland';
export type RegionCountryFilter = 'all' | UkCountryName;
export type RegionItlClassification = 'ITL1' | 'ITL2';

export interface GeoBoundsBox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface UkCountryBoundary {
  code: string;
  name: string;
  rings: ReadonlyArray<ReadonlyArray<LatLngTuple>>;
  bounds: GeoBoundsBox | null;
}

export interface UkRegionBoundary {
  code: string;
  gssCode: string | null;
  name: string;
  officialName: string;
  country: UkCountryName;
  classification: RegionItlClassification;
  classificationLabel: string;
  futureSubLevel: 'ITL3' | null;
  source: string;
  labelCenter: LatLngTuple | null;
  rings: ReadonlyArray<ReadonlyArray<LatLngTuple>>;
  bounds: GeoBoundsBox | null;
}

/** Backward-compatible alias */
export type EnRegionBoundary = UkRegionBoundary;

export interface UkRegionsLoadResult {
  regions: UkRegionBoundary[];
  downloadedCount: number;
  validatedCount: number;
}

/** Backward-compatible alias */
export type EnRegionsLoadResult = UkRegionsLoadResult;

let cachedCountries: UkCountryBoundary[] | null = null;
let cachedRegionsResult: UkRegionsLoadResult | null = null;

export async function fetchAndDecompressJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new Error(`Unexpected HTML response fetching ${url}`);
  }
  const ab = await res.arrayBuffer();
  let uint8 = new Uint8Array(ab);
  let passes = 0;
  while (uint8.length >= 2 && uint8[0] === 0x1f && uint8[1] === 0x8b && passes < 2) {
    passes += 1;
    const ds = new DecompressionStream('gzip');
    const blob = new Blob([uint8]);
    const decompressedStream = blob.stream().pipeThrough(ds);
    const decompressedBuf = await new Response(decompressedStream).arrayBuffer();
    uint8 = new Uint8Array(decompressedBuf);
  }
  const text = new TextDecoder().decode(uint8);
  if (text.trimStart().startsWith('<')) {
    throw new Error(`Unexpected non-JSON response fetching ${url}`);
  }
  return JSON.parse(text);
}

export function validateAndComputeBounds(
  ringsRaw: unknown
): { rings: LatLngTuple[][]; bounds: GeoBoundsBox } | null {
  if (!Array.isArray(ringsRaw) || ringsRaw.length === 0) return null;

  const validRings: LatLngTuple[][] = [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const ring of ringsRaw) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    const cleanRing: LatLngTuple[] = [];
    for (const pt of ring) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number' &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        pt[0] >= -90 &&
        pt[0] <= 90 &&
        pt[1] >= -180 &&
        pt[1] <= 180
      ) {
        const lat = pt[0];
        const lng = pt[1];
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        cleanRing.push([lat, lng]);
      }
    }
    if (cleanRing.length >= 3) {
      validRings.push(cleanRing);
    }
  }

  if (validRings.length === 0 || !Number.isFinite(minLat)) return null;
  return {
    rings: validRings,
    bounds: { minLat, minLng, maxLat, maxLng },
  };
}

function isValidUkCountryName(v: unknown): v is UkCountryName {
  return (
    v === 'England' ||
    v === 'Scotland' ||
    v === 'Wales' ||
    v === 'Northern Ireland'
  );
}

function isValidLatLngTuple(v: unknown): v is LatLngTuple {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    v[0] >= -90 &&
    v[0] <= 90 &&
    v[1] >= -180 &&
    v[1] <= 180
  );
}

export async function fetchUkCountries(): Promise<UkCountryBoundary[]> {
  if (cachedCountries) return cachedCountries;
  try {
    const parsed = await fetchAndDecompressJson('/data/uk-countries.json.gz');
    if (!Array.isArray(parsed)) return [];
    const validated: UkCountryBoundary[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.code !== 'string' || typeof rec.name !== 'string') continue;
      const geom = validateAndComputeBounds(rec.rings);
      if (!geom) continue;
      validated.push({
        code: rec.code,
        name: rec.name,
        rings: geom.rings,
        bounds: geom.bounds,
      });
    }
    cachedCountries = validated;
    return validated;
  } catch (e) {
    console.error('Failed to load UK countries boundary:', e);
    return [];
  }
}

export async function fetchUkRegionsWithValidation(): Promise<UkRegionsLoadResult> {
  if (cachedRegionsResult) return cachedRegionsResult;
  try {
    const parsed = await fetchAndDecompressJson('/data/uk-regions.json.gz');
    if (!Array.isArray(parsed)) {
      return { regions: [], downloadedCount: 0, validatedCount: 0 };
    }
    const downloadedCount = parsed.length;
    const regions: UkRegionBoundary[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.code !== 'string' || !rec.code.trim()) continue;
      if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
      if (!isValidUkCountryName(rec.country)) continue;
      const classification: RegionItlClassification =
        rec.classification === 'ITL1' || rec.classification === 'ITL2'
          ? rec.classification
          : 'ITL1';
      const geom = validateAndComputeBounds(rec.rings);
      if (!geom) continue;

      regions.push({
        code: rec.code.trim(),
        gssCode: typeof rec.gssCode === 'string' && rec.gssCode.trim() ? rec.gssCode.trim() : null,
        name: rec.name.trim(),
        officialName:
          typeof rec.officialName === 'string' && rec.officialName.trim()
            ? rec.officialName.trim()
            : rec.name.trim(),
        country: rec.country,
        classification,
        classificationLabel:
          typeof rec.classificationLabel === 'string' && rec.classificationLabel.trim()
            ? rec.classificationLabel.trim()
            : `ONS ${classification} (Jan 2025)`,
        futureSubLevel: rec.futureSubLevel === 'ITL3' ? 'ITL3' : null,
        source:
          typeof rec.source === 'string' && rec.source.trim()
            ? rec.source.trim()
            : 'ONS International Territorial Levels (January 2025) BGC',
        labelCenter: isValidLatLngTuple(rec.labelCenter) ? [rec.labelCenter[0], rec.labelCenter[1]] : null,
        rings: geom.rings,
        bounds: geom.bounds,
      });
    }
    const result: UkRegionsLoadResult = {
      regions,
      downloadedCount,
      validatedCount: regions.length,
    };
    cachedRegionsResult = result;
    return result;
  } catch (e) {
    console.error('Failed to load UK regions boundary:', e);
    return { regions: [], downloadedCount: 0, validatedCount: 0 };
  }
}

export async function fetchEnRegionsWithValidation(): Promise<UkRegionsLoadResult> {
  return fetchUkRegionsWithValidation();
}

export async function fetchEnRegions(): Promise<UkRegionBoundary[]> {
  const res = await fetchUkRegionsWithValidation();
  return res.regions;
}
