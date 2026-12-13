import {
  fetchAndDecompressJson,
  validateAndComputeBounds,
  type GeoBoundsBox,
  type LatLngTuple,
  type UkCountryName,
} from './ukNationalBoundaries';

export type UkCountyClassification =
  | 'Ceremonial County'
  | 'Preserved County'
  | 'Lieutenancy Area'
  | 'Traditional County';

export interface UkCountyBoundary {
  code: string;
  sourceId: string;
  name: string;
  officialName: string;
  country: UkCountryName;
  classification: UkCountyClassification;
  designation: string;
  vintage: string;
  source: string;
  attribution: string;
  areaKm2: number | null;
  color: string;
  labelCenter: LatLngTuple | null;
  rings: ReadonlyArray<ReadonlyArray<LatLngTuple>>;
  bounds: GeoBoundsBox | null;
}

/** Backward-compatible alias */
export type EnCeremonialCountyBoundary = UkCountyBoundary;

export interface UkCountiesLoadResult {
  counties: UkCountyBoundary[];
  downloadedCount: number;
  validatedCount: number;
}

/** Backward-compatible alias */
export type CeremonialCountiesLoadResult = UkCountiesLoadResult;

let cachedResult: UkCountiesLoadResult | null = null;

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

function isValidUkCountryName(v: unknown): v is UkCountryName {
  return (
    v === 'England' ||
    v === 'Scotland' ||
    v === 'Wales' ||
    v === 'Northern Ireland'
  );
}

function isValidClassification(v: unknown): v is UkCountyClassification {
  return (
    v === 'Ceremonial County' ||
    v === 'Preserved County' ||
    v === 'Lieutenancy Area' ||
    v === 'Traditional County'
  );
}

export async function fetchUkCountiesWithValidation(): Promise<UkCountiesLoadResult> {
  if (cachedResult) return cachedResult;
  try {
    const parsed = await fetchAndDecompressJson('/data/uk-counties.json.gz');
    if (!Array.isArray(parsed)) {
      return { counties: [], downloadedCount: 0, validatedCount: 0 };
    }
    const downloadedCount = parsed.length;
    const counties: UkCountyBoundary[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.code !== 'string' || !rec.code.trim()) continue;
      if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
      if (!isValidUkCountryName(rec.country)) continue;
      const geom = validateAndComputeBounds(rec.rings);
      if (!geom) continue;
      const classification: UkCountyClassification = isValidClassification(rec.classification)
        ? rec.classification
        : rec.country === 'Wales'
          ? 'Preserved County'
          : rec.country === 'Scotland'
            ? 'Lieutenancy Area'
            : rec.country === 'Northern Ireland'
              ? 'Traditional County'
              : 'Ceremonial County';
      const areaKm2 =
        typeof rec.areaKm2 === 'number' && Number.isFinite(rec.areaKm2) && rec.areaKm2 > 0
          ? rec.areaKm2
          : null;
      counties.push({
        code: rec.code.trim(),
        sourceId:
          typeof rec.sourceId === 'string' && rec.sourceId.trim()
            ? rec.sourceId.trim()
            : rec.code.trim(),
        name: rec.name.trim(),
        officialName:
          typeof rec.officialName === 'string' && rec.officialName.trim()
            ? rec.officialName.trim()
            : rec.name.trim(),
        country: rec.country,
        classification,
        designation:
          typeof rec.designation === 'string' && rec.designation.trim()
            ? rec.designation.trim()
            : classification,
        vintage:
          typeof rec.vintage === 'string' && rec.vintage.trim()
            ? rec.vintage.trim()
            : 'OS Boundary-Line Supplementary (July 2015)',
        source:
          typeof rec.source === 'string' && rec.source.trim()
            ? rec.source.trim()
            : 'Ordnance Survey Boundary-Line Supplementary Ceremonial Counties',
        attribution:
          typeof rec.attribution === 'string' && rec.attribution.trim()
            ? rec.attribution.trim()
            : 'Contains OS data © Crown copyright and database right (UK OGL v3.0)',
        areaKm2,
        color:
          typeof rec.color === 'string' && rec.color.trim() ? rec.color.trim() : '#7c3aed',
        labelCenter: isValidLatLngTuple(rec.labelCenter)
          ? [rec.labelCenter[0], rec.labelCenter[1]]
          : null,
        rings: geom.rings,
        bounds: geom.bounds,
      });
    }
    const result: UkCountiesLoadResult = {
      counties,
      downloadedCount,
      validatedCount: counties.length,
    };
    cachedResult = result;
    return result;
  } catch (e) {
    console.error('Failed to load UK county boundaries:', e);
    return { counties: [], downloadedCount: 0, validatedCount: 0 };
  }
}

export async function fetchCeremonialCountiesWithValidation(): Promise<CeremonialCountiesLoadResult> {
  return fetchUkCountiesWithValidation();
}

export async function fetchCeremonialCounties(): Promise<UkCountyBoundary[]> {
  const res = await fetchUkCountiesWithValidation();
  return res.counties;
}
