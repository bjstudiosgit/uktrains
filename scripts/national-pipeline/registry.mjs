import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
export const CACHE_DIR = path.join(ROOT_DIR, '.cache', 'national-sources');

/**
 * Single source of truth for registered counties and their ONS May 2024 Local Authority codes.
 * Synchronised with src/lib/nationalRegistry.ts so adding future counties automatically
 * feeds into every ingestion, filtering, and validation script.
 */
export const REGISTERED_COUNTY_MANIFEST = [
  {
    id: 'greater_manchester',
    name: 'Greater Manchester',
    shortLabel: 'GM',
    geoBundleFile: 'greater-manchester-geography.json.gz',
    expectedWards: 215,
    laCodes: [
      'E08000001', // Bolton
      'E08000002', // Bury
      'E08000003', // Manchester
      'E08000004', // Oldham
      'E08000005', // Rochdale
      'E08000006', // Salford
      'E08000007', // Stockport
      'E08000008', // Tameside
      'E08000009', // Trafford
      'E08000010', // Wigan
    ],
  },
  {
    id: 'lancashire',
    name: 'Lancashire',
    shortLabel: 'Lancs',
    geoBundleFile: 'lancashire-geography.json.gz',
    expectedWards: 253,
    laCodes: [
      'E06000008', // Blackburn with Darwen
      'E06000009', // Blackpool
      'E07000117', // Burnley
      'E07000118', // Chorley
      'E07000119', // Fylde
      'E07000120', // Hyndburn
      'E07000121', // Lancaster
      'E07000122', // Pendle
      'E07000123', // Preston
      'E07000124', // Ribble Valley
      'E07000125', // Rossendale
      'E07000126', // South Ribble
      'E07000127', // West Lancashire
      'E07000128', // Wyre
    ],
  },
  {
    id: 'merseyside',
    name: 'Merseyside',
    shortLabel: 'Mersey',
    geoBundleFile: 'merseyside-geography.json.gz',
    expectedWards: 141,
    laCodes: [
      'E08000011', // Knowsley
      'E08000012', // Liverpool
      'E08000013', // St. Helens
      'E08000014', // Sefton
      'E08000015', // Wirral
    ],
  },
  {
    id: 'cheshire',
    name: 'Cheshire',
    shortLabel: 'Cheshire',
    geoBundleFile: 'cheshire-geography.json.gz',
    expectedWards: 137,
    laCodes: [
      'E06000049', // Cheshire East
      'E06000050', // Cheshire West and Chester
      'E06000006', // Halton
      'E06000007', // Warrington
    ],
  },
  {
    id: 'cumbria',
    name: 'Cumbria',
    shortLabel: 'Cumbria',
    geoBundleFile: 'cumbria-geography.json.gz',
    expectedWards: 79,
    laCodes: [
      'E06000063', // Cumberland
      'E06000064', // Westmorland and Furness
    ],
  },
];

export function getRegistryIndex() {
  const laToCounty = new Map();
  const countyById = new Map();
  const allLaCodes = [];
  const wardToCounty = new Map();
  const wardToLa = new Map();
  const wardNameByCode = new Map();
  const laNameByCode = new Map();

  for (const county of REGISTERED_COUNTY_MANIFEST) {
    countyById.set(county.id, county);
    for (const laCode of county.laCodes) {
      laToCounty.set(laCode, county.id);
      allLaCodes.push(laCode);
    }

    const bundlePath = path.join(DATA_DIR, county.geoBundleFile);
    if (fs.existsSync(bundlePath)) {
      const geo = JSON.parse(zlib.gunzipSync(fs.readFileSync(bundlePath)).toString('utf8'));
      for (const w of geo.wards || []) {
        wardToCounty.set(w.wardCode, county.id);
        wardToLa.set(w.wardCode, w.ladCode);
        wardNameByCode.set(w.wardCode, w.wardName);
        if (w.ladCode && w.ladName) {
          laNameByCode.set(w.ladCode, w.ladName);
        }
      }
    }
  }

  return {
    counties: REGISTERED_COUNTY_MANIFEST,
    countyById,
    allLaCodes,
    laToCounty,
    wardToCounty,
    wardToLa,
    wardNameByCode,
    laNameByCode,
  };
}

export function readCountyGeoBundle(countyId) {
  const county = REGISTERED_COUNTY_MANIFEST.find((c) => c.id === countyId);
  if (!county) throw new Error(`Unknown countyId: ${countyId}`);
  const filePath = path.join(DATA_DIR, county.geoBundleFile);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf8'));
}

export function writeCountyGeoBundle(countyId, dataset) {
  const county = REGISTERED_COUNTY_MANIFEST.find((c) => c.id === countyId);
  if (!county) throw new Error(`Unknown countyId: ${countyId}`);
  const filePath = path.join(DATA_DIR, county.geoBundleFile);
  const gz = zlib.gzipSync(JSON.stringify(dataset), { level: 9 });
  fs.writeFileSync(filePath, gz);
  return { filePath, bytes: gz.length };
}
