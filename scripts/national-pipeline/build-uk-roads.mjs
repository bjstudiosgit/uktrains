#!/usr/bin/env node
/**
 * Complete Geofabrik United Kingdom OpenStreetMap Road Network Pipeline (Memory-Safe Regional Mode).
 *
 * 1. Builds a 0.01° x 0.01° scanline raster lookup grid from the official ONS/NISRA UK country
 *    polygons (`public/data/uk-countries.json.gz`) for England, Scotland, Wales, and Northern Ireland.
 *    (Strict NISRA boundary for Northern Ireland to guarantee zero Republic of Ireland leakage.)
 * 2. Compiles the multi-threaded C++ PBF extractor & spatial tiler (`extract-osm-roads.cpp`).
 * 3. Iterates sequentially through all 49 official Geofabrik UK extracts (Wales, Scotland,
 *    Ireland & Northern Ireland filtered to NI, and all 46 English counties):
 *      - Single-stream download of ONE regional `.osm.pbf` at a time (bounded tmpfs footprint)
 *      - Extracts all genuine OSM roads to a compact `.bin.gz` region file
 *      - Immediately deletes the `.osm.pbf` before moving to the next region
 * 4. Runs `--merge` to deduplicate cross-border ways by OSM Way ID, calculate exact 4-nation &
 *    4-class counts/lengths/junctions, and generate compact delta-encoded v2 gzipped bundles:
 *      - `public/data/uk-roads/manifest.json.gz` (& `manifest.json`)
 *      - `public/data/uk-roads/overview-{motorways,a_roads,b_roads,minor_roads}.json.gz`
 *      - `public/data/uk-roads/tiles/<cls>/<tileKey>.json.gz`
 * 5. Cleans up all temporary region caches and prints full 4-nation validation statistics.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
import { EXTRACTS_CATALOG } from './extract-uk-rail-regions.mjs';

const CACHE_DIR = path.resolve('.cache/national-sources/uk-roads');
const REGIONS_DIR = path.join(CACHE_DIR, 'regions');
const TMP_PBF_DIR = path.join(CACHE_DIR, 'tmp-pbf');
const OUT_DIR = path.resolve('public/data/uk-roads');
const UK_COUNTRIES_PATH = path.resolve('public/data/uk-countries.json.gz');
const CPP_SRC = path.resolve('scripts/national-pipeline/extract-osm-roads.cpp');
const BIN_PATH = path.join(CACHE_DIR, 'extract_osm_roads');
const GRID_PATH = path.join(CACHE_DIR, 'uk_country_grid.bin');

const GRID_MIN_LAT = 49.5;
const GRID_MIN_LNG = -9.0;
const GRID_STEP = 0.01;
const GRID_ROWS = 1200;
const GRID_COLS = 1150;

const COUNTRY_INDEX = {
  England: 0,
  Scotland: 1,
  Wales: 2,
  'Northern Ireland': 3,
};

/**
 * Fast O(rows * edges) scanline rasterizer (~1.2s) for the official ONS/NISRA UK country polygons.
 * Cells outside UK land are marked 254 (outside UK) so Republic of Ireland roads are strictly excluded.
 */
function buildCountryGrid() {
  const t0 = Date.now();
  console.log('[1/4] Building 0.01° UK Country lookup grid from official ONS/NISRA boundaries...');
  const raw = zlib.gunzipSync(fs.readFileSync(UK_COUNTRIES_PATH));
  const countries = JSON.parse(raw.toString('utf8'));

  const grid = Buffer.alloc(GRID_ROWS * GRID_COLS, 254);

  for (const c of countries) {
    const idx = COUNTRY_INDEX[c.name];
    if (idx === undefined) continue;

    // Collect edges with [minLat, maxLat, y1, x1, y2, x2]
    const edges = [];
    for (const ring of c.rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const y1 = ring[i][0];
        const x1 = ring[i][1];
        const y2 = ring[j][0];
        const x2 = ring[j][1];
        if (y1 === y2) continue;
        edges.push(y1 < y2 ? [y1, y2, x1, x2] : [y2, y1, x2, x1]);
      }
    }

    const rMin = Math.max(0, Math.floor((c.bounds.minLat - GRID_MIN_LAT) / GRID_STEP));
    const rMax = Math.min(GRID_ROWS - 1, Math.ceil((c.bounds.maxLat - GRID_MIN_LAT) / GRID_STEP));

    for (let r = rMin; r <= rMax; r++) {
      const lat = GRID_MIN_LAT + (r + 0.5) * GRID_STEP;
      const xs = [];
      for (let e = 0; e < edges.length; e++) {
        const ed = edges[e];
        if (lat >= ed[0] && lat < ed[1]) {
          const t = (lat - ed[0]) / (ed[1] - ed[0]);
          xs.push(ed[2] + t * (ed[3] - ed[2]));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      const rowOff = r * GRID_COLS;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const cStart = Math.max(0, Math.floor((xs[k] - GRID_MIN_LNG) / GRID_STEP));
        const cEnd = Math.min(GRID_COLS - 1, Math.floor((xs[k + 1] - GRID_MIN_LNG) / GRID_STEP));
        for (let col = cStart; col <= cEnd; col++) {
          grid[rowOff + col] = idx;
        }
      }
    }
  }

  // Dilate Great Britain (England/Scotland/Wales = 0,1,2) coastal cells by 2 steps (~2 km)
  // so coastal causeways, bridges, and piers map cleanly.
  // Keep Northern Ireland (3) STRICT (no dilation across the Republic of Ireland land border!).
  let current = Buffer.from(grid);
  for (let pass = 0; pass < 2; pass++) {
    const next = Buffer.from(current);
    for (let r = 1; r < GRID_ROWS - 1; r++) {
      for (let c = 1; c < GRID_COLS - 1; c++) {
        const pos = r * GRID_COLS + c;
        if (current[pos] < 4) continue;
        const nbs = [
          current[(r - 1) * GRID_COLS + c],
          current[(r + 1) * GRID_COLS + c],
          current[r * GRID_COLS + (c - 1)],
          current[r * GRID_COLS + (c + 1)],
        ];
        for (const nb of nbs) {
          if (nb < 3) {
            next[pos] = nb;
            break;
          }
        }
      }
    }
    current = next;
  }

  fs.writeFileSync(GRID_PATH, current);
  console.log(
    `      Saved UK country lookup grid (${current.length.toLocaleString()} bytes) in ${((Date.now() - t0) / 1000).toFixed(2)}s`
  );
}

function compileCppExtractor() {
  console.log('[2/4] Compiling C++ Geofabrik OSM road extractor & spatial tiler...');
  execFileSync('g++', ['-O3', '-std=c++17', '-pthread', CPP_SRC, '-ldl', '-o', BIN_PATH], {
    stdio: 'inherit',
  });
}

function downloadSinglePbf(url, destPath) {
  const res = spawnSync(
    'curl',
    [
      '-sS',
      '-L',
      '--fail',
      '--retry',
      '4',
      '--retry-delay',
      '2',
      '--connect-timeout',
      '20',
      '-o',
      destPath,
      url,
    ],
    { stdio: 'inherit' }
  );
  if (res.status !== 0) {
    throw new Error(`curl download failed (exit ${res.status}) for ${url}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  let startIdx = 0;
  let endIdx = EXTRACTS_CATALOG.length;
  let mergeOnly = false;
  let extractOnly = false;
  for (const a of args) {
    if (a.startsWith('--start=')) startIdx = Number(a.slice(8));
    else if (a.startsWith('--end=')) endIdx = Number(a.slice(6));
    else if (a === '--merge-only') mergeOnly = true;
    else if (a === '--extract-only') extractOnly = true;
  }

  const totalT0 = Date.now();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(REGIONS_DIR, { recursive: true });
  fs.mkdirSync(TMP_PBF_DIR, { recursive: true });

  if (!fs.existsSync(GRID_PATH)) {
    buildCountryGrid();
  }
  if (!fs.existsSync(BIN_PATH)) {
    compileCppExtractor();
  }

  if (!mergeOnly) {
    console.log(
      `[3/4] Downloading & extracting Geofabrik UK extracts [${startIdx}..${Math.min(endIdx, EXTRACTS_CATALOG.length) - 1}] of ${EXTRACTS_CATALOG.length}...`
    );
    for (let i = startIdx; i < Math.min(endIdx, EXTRACTS_CATALOG.length); i++) {
      const ext = EXTRACTS_CATALOG[i];
      const outRegionPath = path.join(REGIONS_DIR, `${ext.id}.bin.gz`);
      if (fs.existsSync(outRegionPath) && fs.statSync(outRegionPath).size > 64) {
        console.log(
          `  [${i + 1}/${EXTRACTS_CATALOG.length}] ${ext.label} — cached (${(fs.statSync(outRegionPath).size / 1048576).toFixed(2)} MB)`
        );
        continue;
      }

      const tmpPbf = path.join(TMP_PBF_DIR, `${ext.id}.osm.pbf`);
      const t0 = Date.now();
      try {
        downloadSinglePbf(ext.url, tmpPbf);
        const pbfMb = (fs.statSync(tmpPbf).size / 1048576).toFixed(1);
        process.stdout.write(`  [${i + 1}/${EXTRACTS_CATALOG.length}] ${ext.label} (${pbfMb} MB PBF) `);

        const niOnly = ext.id === 'northern-ireland' ? '1' : '0';
        const exRes = spawnSync(BIN_PATH, ['--extract', tmpPbf, GRID_PATH, niOnly, outRegionPath], {
          stdio: 'inherit',
        });
        if (exRes.status !== 0) {
          throw new Error(`extract failed for ${ext.id} (exit ${exRes.status})`);
        }
        const binMb = (fs.statSync(outRegionPath).size / 1048576).toFixed(2);
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`      saved ${binMb} MB compact binary in ${sec}s`);
      } finally {
        if (fs.existsSync(tmpPbf)) {
          fs.unlinkSync(tmpPbf);
        }
      }
    }
    if (extractOnly) {
      console.log(`Batch [${startIdx}..${Math.min(endIdx, EXTRACTS_CATALOG.length) - 1}] complete in ${((Date.now() - totalT0) / 1000).toFixed(1)}s.`);
      return;
    }
  }

  // Verify all 49 regional binaries are present before merging
  const missing = EXTRACTS_CATALOG.filter(
    (e) => !fs.existsSync(path.join(REGIONS_DIR, `${e.id}.bin.gz`))
  );
  if (missing.length > 0) {
    throw new Error(`Cannot merge: missing ${missing.length} regional extracts (${missing.map((m) => m.id).slice(0, 5).join(', ')}...)`);
  }

  // Clear previous tiles if any so stale tiles never remain
  if (fs.existsSync(OUT_DIR)) {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  }
  for (const cls of ['motorways', 'a_roads', 'b_roads', 'minor_roads']) {
    fs.mkdirSync(path.join(OUT_DIR, 'tiles', cls), { recursive: true });
  }

  console.log('[4/4] Merging all 49 regions, deduplicating cross-border ways & generating spatial vector tiles...');
  const mergeT0 = Date.now();
  const mergeRes = spawnSync(BIN_PATH, ['--merge', REGIONS_DIR, CACHE_DIR, OUT_DIR], {
    stdio: 'inherit',
  });
  if (mergeRes.status !== 0) {
    throw new Error(`merge failed with exit code ${mergeRes.status}`);
  }
  console.log(`      Merge & tiling completed in ${((Date.now() - mergeT0) / 1000).toFixed(1)}s`);

  // Clean up temporary region binaries & build artifacts to keep container tmpfs RAM clean
  fs.rmSync(REGIONS_DIR, { recursive: true, force: true });
  fs.rmSync(TMP_PBF_DIR, { recursive: true, force: true });
  if (fs.existsSync(GRID_PATH)) fs.unlinkSync(GRID_PATH);
  if (fs.existsSync(BIN_PATH)) fs.unlinkSync(BIN_PATH);

  const manifest = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'manifest.json'), 'utf8'));
  const totalElapsed = ((Date.now() - totalT0) / 1000).toFixed(1);

  console.log(`\n=== UK Geofabrik OpenStreetMap Road Network Complete (${totalElapsed}s) ===`);
  console.log(`Total road segments : ${manifest.totals.segments.toLocaleString()}`);
  console.log(`Total road vertices : ${manifest.totals.vertices.toLocaleString()}`);
  console.log(`Unique road nodes   : ${manifest.totals.uniqueNodes.toLocaleString()}`);
  console.log(`Junction nodes      : ${manifest.totals.junctionNodes.toLocaleString()}`);
  console.log(`Total network length: ${manifest.totals.totalLengthKm.toLocaleString()} km`);
  console.log(`Spatial vector tiles: ${manifest.totals.spatialTiles.toLocaleString()}`);
  console.log(`OSM replication date: ${manifest.osmReplicationIso}`);
  console.log('\nBy Road Layer:');
  for (const [k, v] of Object.entries(manifest.classes)) {
    console.log(
      `  - ${k.padEnd(12)}: ${v.segmentCount.toLocaleString().padStart(10)} segments | ${v.totalLengthKm.toLocaleString().padStart(10)} km | ${v.tileCount.toLocaleString().padStart(4)} tiles | ${v.overviewSegmentCount.toLocaleString().padStart(7)} overview segs`
    );
  }
  console.log('\nBy Nation:');
  for (const [k, v] of Object.entries(manifest.byCountry)) {
    console.log(
      `  - ${k.padEnd(16)}: ${v.segmentCount.toLocaleString().padStart(10)} segments | ${v.totalLengthKm.toLocaleString().padStart(10)} km`
    );
  }

  // Strict national coverage validation check
  for (const nation of ['England', 'Scotland', 'Wales', 'Northern Ireland']) {
    const entry = manifest.byCountry[nation];
    if (!entry || entry.segmentCount < 1000 || entry.totalLengthKm < 1000) {
      throw new Error(`Validation failed: incomplete road coverage for ${nation}`);
    }
  }
  if (!manifest.coverage.completeNationalCoverage || manifest.coverage.syntheticGeometryCount !== 0) {
    throw new Error('Validation failed: national coverage or zero-synthetic check failed');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
