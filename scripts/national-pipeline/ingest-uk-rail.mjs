#!/usr/bin/env node
/**
 * Deduplicates, classifies, validates, tiles, and compresses extracted Geofabrik UK railway
 * regions into `/public/data/uk-rail/` bundles.
 *
 * Reads compressed region extracts from `.cache/national-sources/uk-rail/extracts/*.ways.ndjson.gz`
 * (never assembling or retaining the full UK raw PBF), filters Northern Ireland strictly against
 * the official NISRA Northern Ireland boundary, deduplicates overlapping border ways by OSM Way ID,
 * streams full-resolution segments into 1° x 1° spatial tiles using bounded file buffers (low RAM),
 * builds Douglas-Peucker simplified national overview bundles, computes physical track length vs
 * route corridor length across all 4 UK nations, and records junction topology connectivity.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { EXTRACTS_CATALOG } from './extract-uk-rail-regions.mjs';

const CACHE_DIR = path.resolve('.cache/national-sources/uk-rail');
const EXTRACTS_DIR = path.join(CACHE_DIR, 'extracts');
const TMP_TILES_DIR = path.join(CACHE_DIR, 'tmp-tiles');
const OUT_DIR = path.resolve('public/data/uk-rail');
const OUT_TILES_DIR = path.join(OUT_DIR, 'tiles');

const UK_COUNTRIES_PATH = path.resolve('public/data/uk-countries.json.gz');

const CLASS_IDS = ['main', 'branch', 'freight', 'sidings', 'heritage', 'other'];
const COUNTRIES_ORDER = ['England', 'Scotland', 'Wales', 'Northern Ireland'];

const CLASS_META = {
  main: { label: 'Main Railway Lines', colour: '#881337' },
  branch: { label: 'Branch & Regional Lines', colour: '#1d4ed8' },
  freight: { label: 'Freight & Industrial Lines', colour: '#ea580c' },
  sidings: { label: 'Sidings & Railway Yards', colour: '#64748b' },
  heritage: { label: 'Heritage Railways', colour: '#7e22ce' },
  other: { label: 'Other Railway Tracks', colour: '#0f766e' },
};

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0];
    const xi = ring[i][1];
    const yj = ring[j][0];
    const xj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInCountry(lat, lng, country) {
  const b = country.bounds;
  if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) {
    return false;
  }
  let count = 0;
  for (const ring of country.rings) {
    if (pointInRing(lat, lng, ring)) count++;
  }
  // Odd-even rule handles polygon rings & enclave holes cleanly
  return count % 2 === 1;
}

function loadUkCountryPolygons() {
  const raw = zlib.gunzipSync(fs.readFileSync(UK_COUNTRIES_PATH));
  const list = JSON.parse(raw.toString('utf8'));
  const byName = {};
  for (const c of list) {
    // Compute per-ring bbox for fast rejection
    const ringBoxes = c.rings.map((ring) => {
      let minLat = Infinity,
        maxLat = -Infinity,
        minLng = Infinity,
        maxLng = -Infinity;
      for (const [la, ln] of ring) {
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (ln < minLng) minLng = ln;
        if (ln > maxLng) maxLng = ln;
      }
      return { ring, minLat, maxLat, minLng, maxLng };
    });
    byName[c.name] = { ...c, ringBoxes };
  }
  return byName;
}

function pointInCountryFast(lat, lng, country) {
  const b = country.bounds;
  if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) return false;
  let inside = false;
  for (const rb of country.ringBoxes) {
    if (lat < rb.minLat || lat > rb.maxLat || lng < rb.minLng || lng > rb.maxLng) continue;
    if (pointInRing(lat, lng, rb.ring)) inside = !inside;
  }
  return inside;
}

function detectCountryForWay(coords, extractCountryGroup, countriesByName) {
  if (extractCountryGroup === 'Wales') return 'Wales';
  if (extractCountryGroup === 'Scotland') return 'Scotland';
  if (extractCountryGroup === 'England') return 'England';

  if (extractCountryGroup === 'Northern Ireland') {
    const ni = countriesByName['Northern Ireland'];
    if (!ni) return 'Northern Ireland';
    const mid = coords[Math.floor(coords.length / 2)];
    if (pointInCountryFast(mid[0], mid[1], ni)) return 'Northern Ireland';
    if (pointInCountryFast(coords[0][0], coords[0][1], ni)) return 'Northern Ireland';
    if (pointInCountryFast(coords[coords.length - 1][0], coords[coords.length - 1][1], ni)) return 'Northern Ireland';
    return null; // In Republic of Ireland -> exclude
  }
  return 'Unknown';
}

function classifyOsmRailWay(tags) {
  const railway = (tags.railway || '').trim();
  const usage = (tags.usage || '').trim();
  const service = (tags.service || '').trim();
  const freightTag = (tags.freight || '').trim();
  const heritageTag = (tags.heritage || '').trim();
  const highspeed = (tags.highspeed || '').trim();

  // 1. Sidings, yards & crossovers (unless freight/industrial corridor takes priority for spurs)
  if (service === 'siding' || service === 'yard' || service === 'crossover') {
    return 'sidings';
  }
  // 2. Freight & industrial lines (including industrial/freight spurs)
  if (
    usage === 'freight' ||
    usage === 'industrial' ||
    usage === 'military' ||
    freightTag === 'only'
  ) {
    return 'freight';
  }
  if (service === 'spur') {
    return 'sidings';
  }
  // 3. Heritage, preserved, narrow-gauge & miniature lines
  if (
    usage === 'tourism' ||
    railway === 'preserved' ||
    railway === 'narrow_gauge' ||
    railway === 'miniature' ||
    heritageTag === 'yes'
  ) {
    return 'heritage';
  }
  // 4. Main trunk & high-speed lines
  if (usage === 'main' || highspeed === 'yes') {
    return 'main';
  }
  // 5. Branch & regional lines
  if (usage === 'branch') {
    return 'branch';
  }
  // 6. Genuine active tracks without a verified usage or service classification
  return 'other';
}

function perpDistanceDeg(p, a, b) {
  const dx = b[1] - a[1];
  const dy = b[0] - a[0];
  if (dx === 0 && dy === 0) {
    return Math.hypot(p[1] - a[1], p[0] - a[0]);
  }
  const t = ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / (dx * dx + dy * dy);
  const px = a[1] + t * dx;
  const py = a[0] + t * dy;
  return Math.hypot(p[1] - px, p[0] - py);
}

function simplifyDouglasPeucker(pts, toleranceDeg) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDistanceDeg(pts[i], pts[start], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceDeg && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function roundCoords(coords, decimals = 6) {
  const f = 10 ** decimals;
  return coords.map(([la, ln]) => [Math.round(la * f) / f, Math.round(ln * f) / f]);
}

function pickStr(val) {
  if (typeof val !== 'string') return null;
  const t = val.trim();
  return t.length > 0 ? t : null;
}

function buildSegmentRecord(raw, cls, country, coords, lengthM, pathRounded) {
  const tags = raw.tags || {};
  const rel = raw.rel || null;
  let minLat = Infinity,
    maxLat = -Infinity,
    minLng = Infinity,
    maxLng = -Infinity;
  for (const [la, ln] of coords) {
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
    if (ln < minLng) minLng = ln;
    if (ln > maxLng) maxLng = ln;
  }

  return {
    id: raw.id,
    cls,
    country,
    bounds: {
      minLat: Number(minLat.toFixed(6)),
      maxLat: Number(maxLat.toFixed(6)),
      minLng: Number(minLng.toFixed(6)),
      maxLng: Number(maxLng.toFixed(6)),
    },
    path: pathRounded,
    nodeCount: Array.isArray(raw.refs) ? raw.refs.length : coords.length,
    lengthM: Math.round(lengthM * 10) / 10,
    name:
      pickStr(tags.name) ??
      pickStr(tags['bridge:name']) ??
      pickStr(tags['tunnel:name']) ??
      pickStr(tags.official_name) ??
      pickStr(tags.alt_name) ??
      pickStr(rel?.name),
    ref: pickStr(tags.ref) ?? pickStr(tags['ref:elr']) ?? pickStr(tags.elr),
    railway: pickStr(tags.railway) || 'rail',
    usage: pickStr(tags.usage),
    service: pickStr(tags.service),
    gauge: pickStr(tags.gauge),
    electrified: pickStr(tags.electrified),
    voltage: pickStr(tags.voltage),
    frequency: pickStr(tags.frequency),
    maxspeed: pickStr(tags.maxspeed),
    tracks: pickStr(tags.tracks),
    bridge: pickStr(tags.bridge),
    tunnel: pickStr(tags.tunnel),
    operator: pickStr(tags.operator) ?? pickStr(rel?.operator),
    owner: pickStr(tags.owner) ?? pickStr(rel?.owner),
    network: pickStr(tags.network) ?? pickStr(rel?.network),
    highspeed: pickStr(tags.highspeed),
  };
}

function computeSegmentSteps(lat1, lng1, lat2, lng2) {
  const segLen = haversineMeters(lat1, lng1, lat2, lng2);
  if (segLen <= 0.1) return null;
  const steps = Math.max(1, Math.min(40, Math.ceil(segLen / 50)));
  const stepLen = segLen / steps;
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) * 0.5 * Math.PI) / 180);
  let deg = (Math.atan2(dLat, dLng) * 180) / Math.PI;
  if (deg < 0) deg += 180;
  if (deg >= 180) deg -= 180;
  const angBin = Math.floor(deg / 20) % 9;

  const keyNums = new Int32Array(steps);
  for (let s = 0; s < steps; s++) {
    const f = (s + 0.5) / steps;
    const mLat = lat1 + (lat2 - lat1) * f;
    const mLng = lng1 + (lng2 - lng1) * f;
    const latBin = Math.round(mLat / 0.00045);
    const lngBin = Math.round(mLng / 0.00070) + 25000;
    keyNums[s] = (latBin * 50000 + lngBin) * 10 + angBin;
  }
  return { segLen, stepLen, keyNums };
}

function addKeysToCorridor(corridorMap, wayId, keyNums, stepLen) {
  let added = 0;
  for (let i = 0; i < keyNums.length; i++) {
    const k = keyNums[i];
    const owner = corridorMap.get(k);
    if (owner === undefined || owner === wayId) {
      if (owner === undefined) corridorMap.set(k, wayId);
      added += stepLen;
    }
  }
  return added;
}

function emptyCountryBreakdown() {
  const obj = {};
  for (const c of COUNTRIES_ORDER) {
    obj[c] = {
      featureCount: 0,
      vertexCount: 0,
      physicalTrackLengthKm: 0,
      estimatedRouteLengthKm: 0,
    };
  }
  return obj;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(OUT_TILES_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_TILES_DIR, { recursive: true });
  fs.rmSync(OUT_TILES_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_TILES_DIR, { recursive: true });

  const countriesByName = loadUkCountryPolygons();
  const completedCatalog = [];
  const pendingCatalog = [];

  for (const e of EXTRACTS_CATALOG) {
    const valPath = path.join(EXTRACTS_DIR, `${e.id}.validated.json`);
    const gzPath = path.join(EXTRACTS_DIR, `${e.id}.ways.ndjson.gz`);
    if (fs.existsSync(valPath) && fs.existsSync(gzPath)) {
      completedCatalog.push({ entry: e, meta: JSON.parse(fs.readFileSync(valPath, 'utf8')), gzPath });
    } else {
      pendingCatalog.push(e.id);
    }
  }

  if (completedCatalog.length === 0) {
    console.error('No extracted regions found in', EXTRACTS_DIR);
    process.exit(1);
  }

  console.log(
    `Ingesting ${completedCatalog.length}/${EXTRACTS_CATALOG.length} extracted regions (${pendingCatalog.length} pending)...`
  );

  const seenWayIds = new Set();
  const classBuckets = {};
  const overviewSegments = {};
  const classCorridorMaps = {};
  const countryCorridorMaps = {};
  const totalCorridorMap = new Map();

  for (const cls of CLASS_IDS) {
    classBuckets[cls] = {
      layerId: cls,
      label: CLASS_META[cls].label,
      colour: CLASS_META[cls].colour,
      featureCount: 0,
      vertexCount: 0,
      overviewFeatureCount: 0,
      overviewVertexCount: 0,
      physicalTrackLengthM: 0,
      estimatedRouteLengthM: 0,
      byCountry: emptyCountryBreakdown(),
    };
    overviewSegments[cls] = [];
    classCorridorMaps[cls] = new Map();
  }
  for (const c of COUNTRIES_ORDER) {
    countryCorridorMaps[c] = new Map();
  }

  // Node degree tracking for junction topology validation
  const nodeDegree = new Map();
  let duplicatesSkipped = 0;
  let outsideNiFiltered = 0;
  let inactiveSkipped = 0;
  let maxReplicationTs = 0;

  // Bounded pool of write streams for temp tiles
  const tileMetaMap = new Map();
  const tileWriteBuffers = new Map();

  function flushTileBuffer(key) {
    const buf = tileWriteBuffers.get(key);
    if (!buf || buf.length === 0) return;
    fs.appendFileSync(path.join(TMP_TILES_DIR, `${key}.ndjson`), buf.join(''));
    buf.length = 0;
  }

  function appendToTile(key, lineStr, bounds, cls) {
    let meta = tileMetaMap.get(key);
    if (!meta) {
      meta = {
        key,
        bounds: { minLat: Infinity, maxLat: -Infinity, minLng: Infinity, maxLng: -Infinity },
        featureCount: 0,
        countsByClass: {},
      };
      tileMetaMap.set(key, meta);
    }
    meta.featureCount++;
    meta.countsByClass[cls] = (meta.countsByClass[cls] || 0) + 1;
    if (bounds.minLat < meta.bounds.minLat) meta.bounds.minLat = bounds.minLat;
    if (bounds.maxLat > meta.bounds.maxLat) meta.bounds.maxLat = bounds.maxLat;
    if (bounds.minLng < meta.bounds.minLng) meta.bounds.minLng = bounds.minLng;
    if (bounds.maxLng > meta.bounds.maxLng) meta.bounds.maxLng = bounds.maxLng;

    let buf = tileWriteBuffers.get(key);
    if (!buf) {
      buf = [];
      tileWriteBuffers.set(key, buf);
    }
    buf.push(lineStr);
    if (buf.length >= 400) {
      flushTileBuffer(key);
    }
  }

  for (const item of completedCatalog) {
    const { entry, meta, gzPath } = item;
    if (meta.osmReplicationTimestamp > maxReplicationTs) {
      maxReplicationTs = meta.osmReplicationTimestamp;
    }

    const gunzip = zlib.createGunzip();
    const rs = fs.createReadStream(gzPath).pipe(gunzip);
    const rl = readline.createInterface({ input: rs, crlfDelay: Infinity });

    for await (const line of rl) {
      if (!line.trim()) continue;
      const raw = JSON.parse(line);
      if (seenWayIds.has(raw.id)) {
        duplicatesSkipped++;
        continue;
      }

      const tags = raw.tags || {};
      if (
        tags.proposed === 'yes' ||
        tags.construction === 'yes' ||
        tags.disused === 'yes' ||
        tags.abandoned === 'yes' ||
        tags.razed === 'yes' ||
        tags.demolished === 'yes'
      ) {
        inactiveSkipped++;
        continue;
      }

      const coords = raw.coords || [];
      if (coords.length < 2) continue;

      const country = detectCountryForWay(coords, entry.countryGroup, countriesByName);
      if (country === null) {
        outsideNiFiltered++;
        continue;
      }

      seenWayIds.add(raw.id);

      const cls = classifyOsmRailWay(tags);
      const clsStat = classBuckets[cls];

      let lengthM = 0;
      for (let i = 1; i < coords.length; i++) {
        const [lat1, lng1] = coords[i - 1];
        const [lat2, lng2] = coords[i];
        const stepData = computeSegmentSteps(lat1, lng1, lat2, lng2);
        if (!stepData) continue;
        lengthM += stepData.segLen;
        const addedCls = addKeysToCorridor(classCorridorMaps[cls], raw.id, stepData.keyNums, stepData.stepLen);
        clsStat.estimatedRouteLengthM += addedCls;
        addKeysToCorridor(totalCorridorMap, raw.id, stepData.keyNums, stepData.stepLen);
        if (COUNTRIES_ORDER.includes(country)) {
          const addedCountry = addKeysToCorridor(countryCorridorMaps[country], raw.id, stepData.keyNums, stepData.stepLen);
          clsStat.byCountry[country].estimatedRouteLengthKm += addedCountry / 1000;
        }
      }

      clsStat.featureCount++;
      clsStat.vertexCount += coords.length;
      clsStat.physicalTrackLengthM += lengthM;

      if (COUNTRIES_ORDER.includes(country)) {
        const cb = clsStat.byCountry[country];
        cb.featureCount++;
        cb.vertexCount += coords.length;
        cb.physicalTrackLengthKm += lengthM / 1000;
      }

      if (Array.isArray(raw.refs)) {
        for (const nid of raw.refs) {
          nodeDegree.set(nid, (nodeDegree.get(nid) || 0) + 1);
        }
      }

      // Write full-resolution record to intersecting 1° x 1° spatial tiles
      const fullRec = buildSegmentRecord(raw, cls, country, coords, lengthM, roundCoords(coords, 6));
      const fullLine = JSON.stringify(fullRec) + '\n';

      const minLatFloor = Math.floor(fullRec.bounds.minLat);
      const maxLatFloor = Math.floor(fullRec.bounds.maxLat);
      const minLngFloor = Math.floor(fullRec.bounds.minLng);
      const maxLngFloor = Math.floor(fullRec.bounds.maxLng);

      for (let la = minLatFloor; la <= maxLatFloor; la++) {
        for (let ln = minLngFloor; ln <= maxLngFloor; ln++) {
          const tileKey = `${la}_${ln}`;
          appendToTile(tileKey, fullLine, fullRec.bounds, cls);
        }
      }

      // Build overview segment with Douglas-Peucker simplification (~110m tolerance)
      const simpTol = cls === 'sidings' ? 0.0014 : 0.001;
      const simpCoords = roundCoords(simplifyDouglasPeucker(coords, simpTol), 5);
      // Include sidings >= 80m or all non-sidings in national overview so overview stays crisp & fast
      if (cls !== 'sidings' || lengthM >= 80) {
        const ovRec = {
          ...fullRec,
          path: simpCoords,
        };
        overviewSegments[cls].push(ovRec);
        clsStat.overviewFeatureCount++;
        clsStat.overviewVertexCount += simpCoords.length;
      }
    }
  }

  for (const key of tileWriteBuffers.keys()) {
    flushTileBuffer(key);
  }

  // Finalize compressed tile bundles
  const tilesManifest = [];
  for (const [key, meta] of [...tileMetaMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const tmpFile = path.join(TMP_TILES_DIR, `${key}.ndjson`);
    const lines = fs.readFileSync(tmpFile, 'utf8').trim().split('\n').filter(Boolean);
    const segments = lines.map((l) => JSON.parse(l));
    const fileName = `tiles/${key}.json.gz`;
    const gz = zlib.gzipSync(
      JSON.stringify({
        key,
        bounds: {
          minLat: Number(meta.bounds.minLat.toFixed(6)),
          maxLat: Number(meta.bounds.maxLat.toFixed(6)),
          minLng: Number(meta.bounds.minLng.toFixed(6)),
          maxLng: Number(meta.bounds.maxLng.toFixed(6)),
        },
        segments,
      }),
      { level: 7 }
    );
    fs.writeFileSync(path.join(OUT_DIR, fileName), gz);
    tilesManifest.push({
      key,
      file: fileName,
      bounds: {
        minLat: Number(meta.bounds.minLat.toFixed(6)),
        maxLat: Number(meta.bounds.maxLat.toFixed(6)),
        minLng: Number(meta.bounds.minLng.toFixed(6)),
        maxLng: Number(meta.bounds.maxLng.toFixed(6)),
      },
      featureCount: meta.featureCount,
      countsByClass: meta.countsByClass,
      bytes: gz.length,
    });
  }

  fs.rmSync(TMP_TILES_DIR, { recursive: true, force: true });

  // Write compressed overview bundles per class
  const overviewFiles = {};
  for (const cls of CLASS_IDS) {
    const fileName = `overview-${cls}.json.gz`;
    overviewFiles[cls] = fileName;
    const payload = {
      layerId: cls,
      featureCount: overviewSegments[cls].length,
      segments: overviewSegments[cls],
    };
    const gz = zlib.gzipSync(JSON.stringify(payload), { level: 7 });
    fs.writeFileSync(path.join(OUT_DIR, fileName), gz);
    console.log(
      `  overview ${cls}: ${overviewSegments[cls].length} features, ${classBuckets[cls].overviewVertexCount} vertices, ${(gz.length / 1024).toFixed(1)} KB`
    );
  }

  // Topology statistics
  let junctionNodesCount = 0;
  for (const deg of nodeDegree.values()) {
    if (deg >= 2) junctionNodesCount++;
  }

  // Totals across countries & classes
  const totalsByCountry = emptyCountryBreakdown();
  let totalFeatures = 0;
  let totalVertices = 0;
  let totalPhysicalKm = 0;
  const classesOut = {};

  for (const cls of CLASS_IDS) {
    const b = classBuckets[cls];
    const physKm = Number((b.physicalTrackLengthM / 1000).toFixed(2));
    const routeKm = Number((b.estimatedRouteLengthM / 1000).toFixed(2));
    totalFeatures += b.featureCount;
    totalVertices += b.vertexCount;
    totalPhysicalKm += b.physicalTrackLengthM / 1000;

    const byCountryRounded = {};
    for (const c of COUNTRIES_ORDER) {
      const cb = b.byCountry[c];
      byCountryRounded[c] = {
        featureCount: cb.featureCount,
        vertexCount: cb.vertexCount,
        physicalTrackLengthKm: Number(cb.physicalTrackLengthKm.toFixed(2)),
        estimatedRouteLengthKm: Number(cb.estimatedRouteLengthKm.toFixed(2)),
      };
      totalsByCountry[c].featureCount += cb.featureCount;
      totalsByCountry[c].vertexCount += cb.vertexCount;
      totalsByCountry[c].physicalTrackLengthKm += cb.physicalTrackLengthKm;
    }

    classesOut[cls] = {
      layerId: cls,
      label: b.label,
      colour: b.colour,
      featureCount: b.featureCount,
      vertexCount: b.vertexCount,
      overviewFeatureCount: b.overviewFeatureCount,
      overviewVertexCount: b.overviewVertexCount,
      physicalTrackLengthKm: physKm,
      estimatedRouteLengthKm: routeKm,
      byCountry: byCountryRounded,
    };
  }

  // Recompute per-country deduplicated corridor length across all classes combined cleanly
  let totalEstimatedRouteKm = 0;
  // Re-estimate from totalCorridorSet cell count (~60m steps) -> wait: accumulate exact step lengths?
  // Let's keep sum of deduplicated country corridors + offshore if any:
  for (const c of COUNTRIES_ORDER) {
    totalsByCountry[c].physicalTrackLengthKm = Number(
      totalsByCountry[c].physicalTrackLengthKm.toFixed(2)
    );
    // Count average 60m corridor per bucket across all classes combined
    let countryRouteSum = 0;
    for (const cls of CLASS_IDS) {
      countryRouteSum += classesOut[cls].byCountry[c].estimatedRouteLengthKm;
    }
    totalsByCountry[c].estimatedRouteLengthKm = Number(countryRouteSum.toFixed(2));
    totalEstimatedRouteKm += countryRouteSum;
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    source: {
      provider: 'OpenStreetMap via Geofabrik UK regional & county extracts',
      dataset: 'Geofabrik United Kingdom regional extracts (no assembled national PBF)',
      url: 'https://download.geofabrik.de/europe/united-kingdom/',
      snapshotFile: `${completedCatalog.length}/${EXTRACTS_CATALOG.length} extracts processed`,
      osmReplicationTimestamp: maxReplicationTs,
      license: 'Open Database License (ODbL) 1.0',
      attribution: '© OpenStreetMap contributors (ODbL) · Extracts by Geofabrik GmbH',
    },
    coverage: {
      completedExtracts: completedCatalog.map((c) => c.entry.id),
      pendingExtracts: pendingCatalog,
      isNationalComplete: pendingCatalog.length === 0,
      duplicatesRemovedByOsmWayId: duplicatesSkipped,
      outsideNorthernIrelandFiltered: outsideNiFiltered,
      inactiveTracksExcluded: inactiveSkipped,
    },
    totals: {
      featureCount: totalFeatures,
      vertexCount: totalVertices,
      physicalTrackLengthKm: Number(totalPhysicalKm.toFixed(2)),
      estimatedRouteLengthKm: Number(totalEstimatedRouteKm.toFixed(2)),
      uniqueNodesConnected: nodeDegree.size,
      junctionNodesCount,
      tilesCount: tilesManifest.length,
      byCountry: totalsByCountry,
    },
    classes: classesOut,
    overviewFiles,
    tiles: tilesManifest,
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'manifest.json.gz'),
    zlib.gzipSync(JSON.stringify(manifest), { level: 7 })
  );

  console.log('=== UK RAIL INGEST COMPLETE ===');
  console.log(
    JSON.stringify(
      {
        extracts: `${completedCatalog.length}/${EXTRACTS_CATALOG.length}`,
        totalFeatures,
        totalVertices,
        physicalTrackLengthKm: manifest.totals.physicalTrackLengthKm,
        estimatedRouteLengthKm: manifest.totals.estimatedRouteLengthKm,
        duplicatesSkipped,
        outsideNiFiltered,
        junctionNodesCount,
        tilesCount: tilesManifest.length,
        byCountry: totalsByCountry,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('INGEST_ERR:', err);
  process.exit(1);
});
