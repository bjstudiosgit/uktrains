import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = path.join(ROOT_DIR, 'public/data');

const ITL1_URL =
  "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/ITL1_JAN_2025_UK_BGC/FeatureServer/0/query?where=ITL125CD%20IN%20('TLC','TLD','TLE','TLF','TLG','TLH','TLI','TLJ','TLK')&outFields=*&outSR=4326&f=geojson";

const ITL2_URL =
  "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/ITL2_JAN_2025_UK_BGC/FeatureServer/0/query?where=ITL225CD%20IN%20('TLL3','TLL4','TLL5','TLM0','TLM1','TLM2','TLM3','TLM5','TLM9','TLN0')&outFields=*&outSR=4326&f=geojson";

const ITL1_ENGLAND_META = {
  TLC: { name: 'North East', gssCode: 'E12000001', labelCenter: [55.12, -1.78] },
  TLD: { name: 'North West', gssCode: 'E12000002', labelCenter: [54.22, -2.75] },
  TLE: { name: 'Yorkshire and The Humber', gssCode: 'E12000003', labelCenter: [53.75, -1.05] },
  TLF: { name: 'East Midlands', gssCode: 'E12000004', labelCenter: [52.95, -0.68] },
  TLG: { name: 'West Midlands', gssCode: 'E12000005', labelCenter: [52.38, -2.25] },
  TLH: { name: 'East of England', gssCode: 'E12000006', labelCenter: [52.26, 0.65] },
  TLI: { name: 'London', gssCode: 'E12000007', labelCenter: [51.5, -0.1] },
  TLJ: { name: 'South East', gssCode: 'E12000008', labelCenter: [51.02, -0.95] },
  TLK: { name: 'South West', gssCode: 'E12000009', labelCenter: [50.95, -3.45] },
};

const ITL2_COUNTRY_META = {
  TLL3: { country: 'Wales', labelCenter: [53.02, -3.65] },
  TLL4: { country: 'Wales', labelCenter: [52.22, -3.82] },
  TLL5: { country: 'Wales', labelCenter: [51.68, -3.18] },
  TLM0: { country: 'Scotland', labelCenter: [56.58, -3.65] },
  TLM1: { country: 'Scotland', labelCenter: [55.92, -2.95] },
  TLM2: { country: 'Scotland', labelCenter: [57.48, -4.65] },
  TLM3: { country: 'Scotland', labelCenter: [55.82, -4.35] },
  TLM5: { country: 'Scotland', labelCenter: [57.22, -2.65] },
  TLM9: { country: 'Scotland', labelCenter: [55.32, -3.65] },
  TLN0: { country: 'Northern Ireland', futureSubLevel: 'ITL3', labelCenter: [54.65, -6.72] },
};

async function fetchFeatureServerGeoJSON(url) {
  console.log(`Fetching from ${url}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP error ${res.status} from ${url}`);
  return await res.json();
}

function processPolygonGeometry(geom) {
  if (!geom || !geom.coordinates) return { rings: [], bounds: null };
  const rings = [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  const pushRing = (ring) => {
    const latLngRing = [];
    for (const pt of ring) {
      const lng = pt[0];
      const lat = pt[1];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      latLngRing.push([Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]);
    }
    if (latLngRing.length >= 3) rings.push(latLngRing);
  };

  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates) pushRing(ring);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (const ring of poly) pushRing(ring);
    }
  }

  const bounds = Number.isFinite(minLat)
    ? { minLat, minLng, maxLat, maxLng }
    : null;

  return { rings, bounds };
}

function isPointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0];
    const xi = ring[i][1];
    const yj = ring[j][0];
    const xj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

async function ingestUkBoundaries() {
  console.log('=== Ingesting Official ONS National Boundaries (Countries & UK Regions ITL1/ITL2 Jan 2025) ===');

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // 1. Countries (preserve existing uk-countries.json.gz if already present, or refresh)
  const countriesGeo = await fetchFeatureServerGeoJSON(
    'https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/Countries_December_2025_Boundaries_UK_BGC/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson'
  );

  const countriesProcessed = (countriesGeo.features || [])
    .map((f) => {
      const props = f.properties || {};
      const { rings, bounds } = processPolygonGeometry(f.geometry);
      const name = props.CTRY25NM || props.name || props.COUNTRY || '';
      return {
        code: props.CTRY25CD || props.code || props.id,
        name,
        rings,
        bounds,
      };
    })
    .filter((c) => c.name && !c.name.includes('Republic of Ireland'));

  const countriesPath = path.join(DATA_DIR, 'uk-countries.json.gz');
  fs.writeFileSync(countriesPath, zlib.gzipSync(JSON.stringify(countriesProcessed), { level: 9 }));
  console.log(`Saved ${countriesProcessed.length} UK countries to ${countriesPath}`);

  // 2. Combined UK Regions: 9 English ITL1 + 10 Scotland/Wales/Northern Ireland ITL2 (Jan 2025 BGC)
  const [itl1Geo, itl2Geo] = await Promise.all([
    fetchFeatureServerGeoJSON(ITL1_URL),
    fetchFeatureServerGeoJSON(ITL2_URL),
  ]);

  const ukRegions = [];

  for (const f of itl1Geo.features || []) {
    const props = f.properties || {};
    const code = String(props.ITL125CD || '').trim();
    const meta = ITL1_ENGLAND_META[code];
    if (!meta) continue;
    const officialName = String(props.ITL125NM || meta.name).trim();
    const { rings, bounds } = processPolygonGeometry(f.geometry);
    const inside = rings.some((r) => isPointInRing(meta.labelCenter[0], meta.labelCenter[1], r));
    const labelCenter = inside
      ? meta.labelCenter
      : [Number(props.LAT), Number(props.LONG)];

    ukRegions.push({
      code,
      gssCode: meta.gssCode,
      name: meta.name,
      officialName,
      country: 'England',
      classification: 'ITL1',
      classificationLabel: 'ONS ITL1 (Jan 2025)',
      futureSubLevel: null,
      source: 'ONS International Territorial Levels 1 (January 2025) Boundaries UK BGC',
      labelCenter,
      bounds,
      rings,
    });
  }

  for (const f of itl2Geo.features || []) {
    const props = f.properties || {};
    const code = String(props.ITL225CD || '').trim();
    const meta = ITL2_COUNTRY_META[code];
    if (!meta) continue;
    const officialName = String(props.ITL225NM || '').trim();
    const { rings, bounds } = processPolygonGeometry(f.geometry);
    const inside = rings.some((r) => isPointInRing(meta.labelCenter[0], meta.labelCenter[1], r));
    const labelCenter = inside
      ? meta.labelCenter
      : [Number(props.LAT), Number(props.LONG)];

    ukRegions.push({
      code,
      gssCode: null,
      name: officialName,
      officialName,
      country: meta.country,
      classification: 'ITL2',
      classificationLabel: 'ONS ITL2 (Jan 2025)',
      futureSubLevel: meta.futureSubLevel ?? null,
      source: 'ONS International Territorial Levels 2 (January 2025) Boundaries UK BGC',
      labelCenter,
      bounds,
      rings,
    });
  }

  const ukRegionsPath = path.join(DATA_DIR, 'uk-regions.json.gz');
  fs.writeFileSync(ukRegionsPath, zlib.gzipSync(JSON.stringify(ukRegions), { level: 9 }));
  console.log(`Saved ${ukRegions.length} UK regions (ITL1 England + ITL2 Sco/Wal/NI) to ${ukRegionsPath}`);
  console.log('=== Official ONS UK Regions & Countries Ingestion Complete ===');
}

ingestUkBoundaries().catch((err) => {
  console.error('Error ingesting UK boundaries:', err);
  process.exit(1);
});
