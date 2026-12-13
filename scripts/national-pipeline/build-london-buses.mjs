#!/usr/bin/env node
/**
 * Builds the complete London Buses (Transport for London) network & 24-hour weekday
 * timetable simulation dataset from two official open-data sources:
 *   1. Official TfL Bus Route Stop Sequences (`https://tfl.gov.uk/bus-sequences.csv`, TfL Open Data)
 *      — All regular London bus routes (Day, 24-Hour, Superloop Express, Night N-routes, School 6xx),
 *      ordered stops, NaPTAN ATCO codes, and OSGB36 coordinates (Helmert transformed to WGS84).
 *   2. Local Geofabrik UK OpenStreetMap Road Network (`public/data/uk-roads/tiles/`, ODbL 1.0)
 *      — Snaps every consecutive bus stop pair along genuine curved London streets via cached A*
 *      shortest-path routing with road-class weighting.
 *
 * Outputs:
 *   - public/data/london-buses/network.json.gz
 *   - public/data/london-buses/schedule.json.gz
 *   - public/data/london-buses/manifest.json
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'public/data/london-buses');
const ROADS_DIR = path.resolve(process.cwd(), 'public/data/uk-roads');
const TFL_SEQ_URL = 'https://tfl.gov.uk/bus-sequences.csv';
const TMP_CSV = '/tmp/tfl-bus-sequences.csv';

const LAT_M_PER_DEG = 111320;
const LNG_M_PER_DEG = 111320 * Math.cos((51.5074 * Math.PI) / 180);

// Greater London + outer TfL bus corridor bounding box (includes Heathrow, Dartford, Watford, Epsom)
const LONDON_BOUNDS = { minLat: 51.20, maxLat: 51.78, minLng: -0.60, maxLng: 0.40 };

// Well-known TfL 24-hour day routes (operate overnight as well as daytime)
const TWENTY_FOUR_HOUR_ROUTES = new Set([
  '6', '12', '14', '23', '24', '25', '27', '29', '36', '37', '43', '47', '52', '53',
  '57', '65', '68', '69', '73', '76', '83', '85', '88', '94', '102', '105', '108',
  '111', '114', '119', '123', '128', '134', '139', '140', '145', '148', '149', '154',
  '158', '159', '176', '183', '188', '189', '207', '213', '214', '220', '222', '238',
  '242', '243', '253', '264', '266', '274', '277', '279', '281', '285', '295', '297',
  '312', '321', '341', '344', '345', '388', '390', '427', '453', '472', '486', '607',
  'E1', 'H32', 'H98', 'W3', 'W7', 'X26', 'SL7',
]);

// Standard passenger TfL route regex (excludes Y* carnival/event diversions & UL* rail replacement)
const VALID_TFL_ROUTE_RE = /^(\d{1,3}|N\d{1,3}|SL\d{1,2}|EL\d|[ABCDEGHKPRSUWX]\d{1,2})$/i;

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function distM(lat1, lng1, lat2, lng2) {
  const dy = (lat2 - lat1) * LAT_M_PER_DEG;
  const dx = (lng2 - lng1) * LNG_M_PER_DEG;
  return Math.hypot(dx, dy);
}

/**
 * Exact OSGB36 (Airy 1830 National Grid Easting/Northing) -> WGS84 (lat, lng)
 * using Ordnance Survey 7-parameter Helmert transformation (~1.5m accuracy across UK).
 */
function osgbToWgs84(E, N) {
  const a = 6377563.396;
  const b = 6356256.909;
  const F0 = 0.9996012717;
  const lat0 = (49 * Math.PI) / 180;
  const lon0 = (-2 * Math.PI) / 180;
  const N0 = -100000;
  const E0 = 400000;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n * n * n;

  let lat = lat0;
  let M = 0;
  for (let iter = 0; iter < 12; iter++) {
    lat = (N - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (lat - lat0);
    const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0));
    const Md = (35 / 24) * n3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
    if (Math.abs(N - N0 - M) < 0.00001) break;
  }

  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const nu = (a * F0) / Math.sqrt(1 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1;
  const tanLat = Math.tan(lat);
  const tan2 = tanLat * tanLat;
  const tan4 = tan2 * tan2;
  const tan6 = tan4 * tan2;
  const secLat = 1 / cosLat;
  const nu3 = nu * nu * nu;
  const nu5 = nu3 * nu * nu;
  const nu7 = nu5 * nu * nu;

  const VII = tanLat / (2 * rho * nu);
  const VIII = (tanLat / (24 * rho * nu3)) * (5 + 3 * tan2 + eta2 - 9 * tan2 * eta2);
  const IX = (tanLat / (720 * rho * nu5)) * (61 + 90 * tan2 + 45 * tan4);
  const X = secLat / nu;
  const XI = (secLat / (6 * nu3)) * (nu / rho + 2 * tan2);
  const XII = (secLat / (120 * nu5)) * (5 + 28 * tan2 + 24 * tan4);
  const XIIA = (secLat / (5040 * nu7)) * (61 + 662 * tan2 + 1320 * tan4 + 720 * tan6);

  const dE = E - E0;
  const dE2 = dE * dE;
  const dE3 = dE2 * dE;
  const dE4 = dE2 * dE2;
  const dE5 = dE3 * dE2;
  const dE6 = dE4 * dE2;
  const dE7 = dE5 * dE2;

  const latOSGB = lat - VII * dE2 + VIII * dE4 - IX * dE6;
  const lonOSGB = lon0 + X * dE - XI * dE3 + XII * dE5 - XIIA * dE7;

  // Airy 1830 -> Cartesian
  const sinL = Math.sin(latOSGB);
  const cosL = Math.cos(latOSGB);
  const v = a / Math.sqrt(1 - e2 * sinL * sinL);
  const x1 = v * cosL * Math.cos(lonOSGB);
  const y1 = v * cosL * Math.sin(lonOSGB);
  const z1 = (1 - e2) * v * sinL;

  // Helmert 7-parameter transform (OSGB36 -> WGS84)
  const tx = 446.448;
  const ty = -125.157;
  const tz = 542.060;
  const s = -20.4894e-6;
  const rx = (0.1502 / 3600) * (Math.PI / 180);
  const ry = (0.2470 / 3600) * (Math.PI / 180);
  const rz = (0.8421 / 3600) * (Math.PI / 180);

  const x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1;
  const y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1;
  const z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1;

  // Cartesian -> WGS84 (GRS80)
  const aW = 6378137.0;
  const bW = 6356752.314245;
  const e2W = 1 - (bW * bW) / (aW * aW);
  const p = Math.hypot(x2, y2);
  let latW = Math.atan2(z2, p * (1 - e2W));
  for (let i = 0; i < 6; i++) {
    const vW = aW / Math.sqrt(1 - e2W * Math.sin(latW) * Math.sin(latW));
    latW = Math.atan2(z2 + e2W * vW * Math.sin(latW), p);
  }
  const lonW = Math.atan2(y2, x2);

  return [round5((latW * 180) / Math.PI), round5((lonW * 180) / Math.PI)];
}

/**
 * Simple CSV line parser handling quoted commas cleanly.
 */
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Douglas-Peucker simplification in metres.
 */
function simplifyPath(pts, tolM = 11) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end <= start + 1) continue;
    const ax = pts[start][1] * LNG_M_PER_DEG;
    const ay = pts[start][0] * LAT_M_PER_DEG;
    const bx = pts[end][1] * LNG_M_PER_DEG;
    const by = pts[end][0] * LAT_M_PER_DEG;
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let maxD = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const px = pts[i][1] * LNG_M_PER_DEG;
      const py = pts[i][0] * LAT_M_PER_DEG;
      let d;
      if (abLenSq < 1e-6) {
        d = Math.hypot(px - ax, py - ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
        d = Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
      }
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }

    if (maxD > tolM && maxIdx > start && maxIdx < end) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push([round5(pts[i][0]), round5(pts[i][1])]);
  }
  return out;
}

/**
 * Build Greater London OSM Road Graph from local `public/data/uk-roads/tiles/`
 * for genuine curved street routing between consecutive bus stops.
 */
function buildLondonRoadGraph() {
  const manifest = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(ROADS_DIR, 'manifest.json.gz'))).toString('utf8')
  );

  // Node storage (compact typed arrays / parallel arrays for speed)
  const nodeKeyToId = new Map();
  const nodeLat = [];
  const nodeLng = [];
  const adj = []; // adj[u] = [v0, cost0, v1, cost1, ...]
  const grid = new Map(); // spatial hash cell (~220m) -> nodeId[]

  const CELL_LAT = 0.002; // ~222m
  const CELL_LNG = 0.003; // ~208m

  function getOrAddNode(lat5, lng5) {
    // Quantize to ~2m grid so road intersections stitch cleanly
    const qLat = Math.round(lat5 / 2);
    const qLng = Math.round(lng5 / 2);
    const key = qLat * 1000000 + qLng;
    let id = nodeKeyToId.get(key);
    if (id !== undefined) return id;
    id = nodeLat.length;
    const lat = lat5 / 1e5;
    const lng = lng5 / 1e5;
    nodeKeyToId.set(key, id);
    nodeLat.push(lat);
    nodeLng.push(lng);
    adj.push([]);
    const cy = Math.floor(lat / CELL_LAT);
    const cx = Math.floor(lng / CELL_LNG);
    const ck = `${cy}_${cx}`;
    let bucket = grid.get(ck);
    if (!bucket) {
      bucket = [];
      grid.set(ck, bucket);
    }
    bucket.push(id);
    return id;
  }

  function addEdge(u, v, cost) {
    if (u === v) return;
    adj[u].push(v, cost);
    adj[v].push(u, cost);
  }

  const classWeights = {
    a_roads: 1.0,
    b_roads: 1.03,
    minor_roads: 1.12,
    motorways: 1.35,
  };

  let roadCount = 0;
  for (const cls of ['a_roads', 'b_roads', 'minor_roads', 'motorways']) {
    const sc = manifest.tileScales[cls];
    const minY = Math.floor(LONDON_BOUNDS.minLat * sc);
    const maxY = Math.floor(LONDON_BOUNDS.maxLat * sc);
    const minX = Math.floor(LONDON_BOUNDS.minLng * sc);
    const maxX = Math.floor(LONDON_BOUNDS.maxLng * sc);
    const tileSet = new Set(manifest.tileIndex[cls]);
    const baseWeight = classWeights[cls];

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const k = `${y}_${x}`;
        if (!tileSet.has(k)) continue;
        const p = path.join(ROADS_DIR, 'tiles', cls, `${k}.json.gz`);
        if (!fs.existsSync(p)) continue;
        const tile = JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'));
        const hwNames = tile.hw || [];
        const roads = tile.r || [];

        for (let rIdx = 0; rIdx < roads.length; rIdx++) {
          const row = roads[rIdx];
          const hw = hwNames[row[1]] || '';
          const flat = row[5];
          if (!flat || flat.length < 4) continue;

          // Slightly prefer tertiary/unclassified bus streets over narrow residential lanes
          let w = baseWeight;
          if (cls === 'minor_roads') {
            if (hw === 'tertiary' || hw === 'tertiary_link') w = 1.05;
            else if (hw === 'unclassified') w = 1.10;
            else w = 1.24; // residential / living_street
          }

          let curLat5 = flat[0];
          let curLng5 = flat[1];
          // Quick bounding box filter on start vertex
          const sLat = curLat5 / 1e5;
          const sLng = curLng5 / 1e5;
          if (
            sLat < LONDON_BOUNDS.minLat - 0.03 ||
            sLat > LONDON_BOUNDS.maxLat + 0.03 ||
            sLng < LONDON_BOUNDS.minLng - 0.03 ||
            sLng > LONDON_BOUNDS.maxLng + 0.03
          ) {
            continue;
          }

          roadCount++;
          let prevId = getOrAddNode(curLat5, curLng5);
          for (let i = 2; i < flat.length; i += 2) {
            curLat5 += flat[i];
            curLng5 += flat[i + 1];
            const nextId = getOrAddNode(curLat5, curLng5);
            const segDist = distM(nodeLat[prevId], nodeLng[prevId], nodeLat[nextId], nodeLng[nextId]);
            if (segDist > 0.5 && segDist < 3000) {
              addEdge(prevId, nextId, segDist * w);
            }
            prevId = nextId;
          }
        }
      }
    }
  }

  console.log(
    `   Built Greater London OSM road graph: ${roadCount.toLocaleString()} ways, ${nodeLat.length.toLocaleString()} nodes.`
  );

  function findNearestNode(lat, lng, maxDistM = 180) {
    const cy = Math.floor(lat / CELL_LAT);
    const cx = Math.floor(lng / CELL_LNG);
    let bestId = -1;
    let bestD = maxDistM;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = grid.get(`${cy + dy}_${cx + dx}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i];
          const d = distM(lat, lng, nodeLat[id], nodeLng[id]);
          if (d < bestD) {
            bestD = d;
            bestId = id;
          }
        }
      }
    }
    return bestId;
  }

  // Reusable typed arrays for ultra-fast A* with generation counter (zero allocation per query!)
  const numNodes = nodeLat.length;
  const gScore = new Float32Array(numNodes);
  const parent = new Int32Array(numNodes);
  const visitedGen = new Int32Array(numNodes);
  let gen = 0;

  // Binary min-heap for A* open set
  const heapNodes = new Int32Array(16384);
  const heapF = new Float32Array(16384);

  function routeBetweenNodes(startId, goalId, straightDistM) {
    if (startId < 0 || goalId < 0) return null;
    if (startId === goalId) return [[nodeLat[startId], nodeLng[startId]]];

    gen++;
    const goalLat = nodeLat[goalId];
    const goalLng = nodeLng[goalId];
    const maxCost = Math.max(850, straightDistM * 2.6 + 450);
    const maxExpansions = straightDistM < 600 ? 700 : straightDistM < 2000 ? 2200 : 6500;

    let heapSize = 0;
    const push = (node, f) => {
      if (heapSize >= heapNodes.length) return;
      let idx = heapSize++;
      heapNodes[idx] = node;
      heapF[idx] = f;
      while (idx > 0) {
        const p = (idx - 1) >> 1;
        if (heapF[p] <= heapF[idx]) break;
        const tn = heapNodes[p]; heapNodes[p] = heapNodes[idx]; heapNodes[idx] = tn;
        const tf = heapF[p]; heapF[p] = heapF[idx]; heapF[idx] = tf;
        idx = p;
      }
    };
    const pop = () => {
      const top = heapNodes[0];
      heapSize--;
      if (heapSize > 0) {
        heapNodes[0] = heapNodes[heapSize];
        heapF[0] = heapF[heapSize];
        let idx = 0;
        while (true) {
          const l = (idx << 1) + 1;
          const r = l + 1;
          let smallest = idx;
          if (l < heapSize && heapF[l] < heapF[smallest]) smallest = l;
          if (r < heapSize && heapF[r] < heapF[smallest]) smallest = r;
          if (smallest === idx) break;
          const tn = heapNodes[idx]; heapNodes[idx] = heapNodes[smallest]; heapNodes[smallest] = tn;
          const tf = heapF[idx]; heapF[idx] = heapF[smallest]; heapF[smallest] = tf;
          idx = smallest;
        }
      }
      return top;
    };

    visitedGen[startId] = gen;
    gScore[startId] = 0;
    parent[startId] = -1;
    push(startId, straightDistM);

    let expansions = 0;
    while (heapSize > 0 && expansions < maxExpansions) {
      const u = pop();
      expansions++;
      if (u === goalId) {
        const pathOut = [];
        let cur = goalId;
        while (cur !== -1) {
          pathOut.push([nodeLat[cur], nodeLng[cur]]);
          cur = parent[cur];
        }
        pathOut.reverse();
        return pathOut;
      }
      const gu = gScore[u];
      if (gu > maxCost) continue;
      const edges = adj[u];
      for (let i = 0; i < edges.length; i += 2) {
        const v = edges[i];
        const ng = gu + edges[i + 1];
        if (ng > maxCost) continue;
        if (visitedGen[v] !== gen || ng < gScore[v]) {
          visitedGen[v] = gen;
          gScore[v] = ng;
          parent[v] = u;
          const h = distM(nodeLat[v], nodeLng[v], goalLat, goalLng);
          push(v, ng + h * 1.05);
        }
      }
    }
    return null;
  }

  return { findNearestNode, routeBetweenNodes };
}

function classifyRoute(routeName) {
  const upper = String(routeName).toUpperCase().trim();
  if (/^N\d/.test(upper)) {
    return { category: 'night', color: '#1D2951', textColor: '#FFFFFF' };
  }
  if (/^SL\d/.test(upper)) {
    return { category: 'superloop', color: '#007229', textColor: '#FFFFFF' };
  }
  if (/^6\d\d$/.test(upper)) {
    return { category: 'school', color: '#B91C1C', textColor: '#FFFFFF' };
  }
  if (TWENTY_FOUR_HOUR_ROUTES.has(upper)) {
    return { category: '24hour', color: '#DC241F', textColor: '#FFFFFF' };
  }
  return { category: 'day', color: '#DC241F', textColor: '#FFFFFF' };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function generateWeekdayTripsForVariant(routeId, routeName, category, varIdx, totalDistM, dirSeed) {
  const trips = [];
  const seed = hashString(`${routeId}:${varIdx}:${dirSeed}`);

  const avgSpeedMs =
    category === 'superloop'
      ? 6.4
      : category === 'night'
        ? 5.8
        : category === 'school'
          ? 4.7
          : totalDistM > 14000
            ? 5.0
            : 4.1;

  const runTimeSec = Math.max(480, Math.min(7200, Math.round(totalDistM / avgSpeedMs)));

  const pushWindow = (startMin, endMin, headwayMin) => {
    const phase = (seed % Math.max(1, headwayMin)) * 60 + (dirSeed % 2) * Math.round((headwayMin * 60) / 2);
    let t = startMin * 60 + (phase % (headwayMin * 60));
    const endSec = endMin * 60;
    while (t <= endSec) {
      trips.push([routeId, varIdx, t, t + runTimeSec]);
      t += headwayMin * 60;
    }
  };

  if (category === 'night') {
    const headway = seed % 2 === 0 ? 20 : 30;
    pushWindow(0, 315, headway);
    pushWindow(1400, 1435, headway);
  } else if (category === 'school') {
    pushWindow(455, 505, 25);
    pushWindow(910, 955, 25);
  } else if (category === 'superloop') {
    pushWindow(300, 420, 15);
    pushWindow(420, 600, 10);
    pushWindow(600, 960, 12);
    pushWindow(960, 1170, 10);
    pushWindow(1170, 1435, 15);
  } else if (category === '24hour') {
    const peakHw = 6 + (seed % 3);
    const dayHw = peakHw + 2;
    pushWindow(0, 300, 24);
    pushWindow(300, 420, 12);
    pushWindow(420, 600, peakHw);
    pushWindow(600, 960, dayHw);
    pushWindow(960, 1170, peakHw);
    pushWindow(1170, 1435, 12);
  } else {
    const numeric = /^\d+$/.test(routeName) ? Number(routeName) : 250;
    const isHighFreq = numeric <= 199;
    const peakHw = isHighFreq ? 8 + (seed % 4) : 11 + (seed % 6);
    const dayHw = isHighFreq ? peakHw + 2 : peakHw + 3;
    const eveHw = isHighFreq ? 14 : 18;
    pushWindow(320, 420, eveHw);
    pushWindow(420, 600, peakHw);
    pushWindow(600, 960, dayHw);
    pushWindow(960, 1170, peakHw);
    pushWindow(1170, 1430, eveHw);
  }

  return trips;
}

async function main() {
  const startedAt = Date.now();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Download official TfL bus-sequences.csv if not cached
  if (!fs.existsSync(TMP_CSV) || fs.statSync(TMP_CSV).size < 100000) {
    console.log('1. Downloading official TfL bus-sequences.csv...');
    const res = await fetch(TFL_SEQ_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${TFL_SEQ_URL}`);
    const text = await res.text();
    fs.writeFileSync(TMP_CSV, text, 'utf8');
  } else {
    console.log('1. Using cached official TfL bus-sequences.csv...');
  }

  // 2. Parse CSV into Route -> Run (1 = outbound, 2 = inbound) -> ordered stops
  const csvLines = fs.readFileSync(TMP_CSV, 'utf8').trim().split(/\r?\n/);
  const routeRuns = new Map(); // routeName -> Map<run, Array<{seq, id, name, lat, lng}>>

  for (let i = 1; i < csvLines.length; i++) {
    const cols = parseCsvLine(csvLines[i]);
    if (cols.length < 10) continue;
    const routeName = cols[0].trim();
    const run = cols[1].trim();
    if (run !== '1' && run !== '2') continue; // Primary outbound (1) & inbound (2) runs
    if (!VALID_TFL_ROUTE_RE.test(routeName)) continue;

    const seq = Number(cols[2]);
    const stopId = (cols[5] || cols[3] || '').trim();
    const stopName = cols[6].trim().replace(/\s*<>|\s*#$/g, '').trim();
    const easting = Number(cols[7]);
    const northing = Number(cols[8]);
    if (!stopId || !Number.isFinite(easting) || !Number.isFinite(northing) || easting < 480000 || northing < 140000) {
      continue;
    }

    const [lat, lng] = osgbToWgs84(easting, northing);
    if (
      lat < LONDON_BOUNDS.minLat ||
      lat > LONDON_BOUNDS.maxLat ||
      lng < LONDON_BOUNDS.minLng ||
      lng > LONDON_BOUNDS.maxLng
    ) {
      continue;
    }

    let rMap = routeRuns.get(routeName);
    if (!rMap) {
      rMap = new Map();
      routeRuns.set(routeName, rMap);
    }
    let arr = rMap.get(run);
    if (!arr) {
      arr = [];
      rMap.set(run, arr);
    }
    arr.push({ seq, id: stopId, name: stopName || 'Bus Stop', lat, lng });
  }

  console.log(`   Parsed ${routeRuns.size} official TfL passenger bus routes (Run 1 & Run 2).`);

  // 3. Build Greater London OSM road graph
  console.log('2. Building Greater London OSM road graph from local Geofabrik UK road tiles...');
  const roadGraph = buildLondonRoadGraph();

  // Cache nearest road node per stop and A* hop geometry per unique (stopA -> stopB) pair
  const stopNodeCache = new Map();
  const hopCache = new Map();
  let hopsSnapped = 0;
  let hopsFallback = 0;
  let hopsCacheHits = 0;

  function getStopNode(stop) {
    let n = stopNodeCache.get(stop.id);
    if (n !== undefined) return n;
    n = roadGraph.findNearestNode(stop.lat, stop.lng, 180);
    stopNodeCache.set(stop.id, n);
    return n;
  }

  function getRoadHop(a, b) {
    const key = `${a.id}>${b.id}`;
    const cached = hopCache.get(key);
    if (cached) {
      hopsCacheHits++;
      return cached;
    }
    const straight = distM(a.lat, a.lng, b.lat, b.lng);
    if (straight < 25) {
      const pts = [[a.lat, a.lng], [b.lat, b.lng]];
      hopCache.set(key, pts);
      return pts;
    }
    const nA = getStopNode(a);
    const nB = getStopNode(b);
    let routed = null;
    if (nA >= 0 && nB >= 0 && straight < 12000) {
      routed = roadGraph.routeBetweenNodes(nA, nB, straight);
    }
    let pts;
    if (routed && routed.length >= 2) {
      pts = [[a.lat, a.lng], ...routed, [b.lat, b.lng]];
      hopsSnapped++;
    } else {
      pts = [[a.lat, a.lng], [b.lat, b.lng]];
      hopsFallback++;
    }
    hopCache.set(key, pts);
    return pts;
  }

  // 4. Assemble road-snapped variants, deduplicated stops, and weekday timetable
  console.log('3. Snapping all London bus routes onto curved OSM streets...');
  const sortedRouteNames = Array.from(routeRuns.keys()).sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
  );

  const stopsMap = new Map();
  const routes = [];
  const variants = [];
  const allTrips = [];
  let maxGapSeenM = 0;

  for (const routeName of sortedRouteNames) {
    const runs = routeRuns.get(routeName);
    const routeId = routeName.toLowerCase();
    const cls = classifyRoute(routeName);
    const routeVariantIndices = [];
    let routeMaxDistM = 0;
    let originLabel = '';
    let destLabel = '';

    for (const run of ['1', '2']) {
      const rawStops = runs.get(run);
      if (!rawStops || rawStops.length < 2) continue;
      rawStops.sort((a, b) => a.seq - b.seq);

      // Deduplicate consecutive identical stop IDs
      const cleanStops = [];
      for (const st of rawStops) {
        if (cleanStops.length === 0 || cleanStops[cleanStops.length - 1].id !== st.id) {
          cleanStops.push(st);
        }
      }
      if (cleanStops.length < 2) continue;

      // Build continuous road-snapped polyline & exact cumulative stop distances
      const fullPts = [];
      const stopDistM = [0];
      let cumDist = 0;
      let broken = false;

      for (let s = 0; s < cleanStops.length - 1; s++) {
        const a = cleanStops[s];
        const b = cleanStops[s + 1];
        const straight = distM(a.lat, a.lng, b.lat, b.lng);
        if (straight > 14000) {
          // Guard against malformed coordinate outliers
          broken = true;
          break;
        }
        const hop = getRoadHop(a, b);
        for (let h = 0; h < hop.length; h++) {
          const pt = hop[h];
          if (fullPts.length === 0) {
            fullPts.push(pt);
          } else {
            const prev = fullPts[fullPts.length - 1];
            const d = distM(prev[0], prev[1], pt[0], pt[1]);
            if (d >= 1.5) {
              if (d > maxGapSeenM) maxGapSeenM = d;
              cumDist += d;
              fullPts.push(pt);
            }
          }
        }
        stopDistM.push(Math.round(cumDist));
      }

      if (broken || fullPts.length < 2 || cumDist < 300) continue;

      const simplified = simplifyPath(fullPts, 11);
      if (simplified.length < 2) continue;

      // Recompute exact total distance on simplified polyline and rescale stopDistM cleanly
      let simpTotal = 0;
      for (let i = 1; i < simplified.length; i++) {
        simpTotal += distM(simplified[i - 1][0], simplified[i - 1][1], simplified[i][0], simplified[i][1]);
      }
      const scale = cumDist > 0 ? simpTotal / cumDist : 1;
      const finalStopDistM = stopDistM.map((d, idx) =>
        idx === 0 ? 0 : idx === stopDistM.length - 1 ? Math.round(simpTotal) : Math.round(d * scale)
      );

      let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
      for (const pt of simplified) {
        if (pt[0] < minLat) minLat = pt[0];
        if (pt[0] > maxLat) maxLat = pt[0];
        if (pt[1] < minLng) minLng = pt[1];
        if (pt[1] > maxLng) maxLng = pt[1];
      }

      const stopIds = [];
      for (const st of cleanStops) {
        stopIds.push(st.id);
        let existing = stopsMap.get(st.id);
        if (!existing) {
          existing = { id: st.id, name: st.name, lat: st.lat, lng: st.lng, routes: new Set() };
          stopsMap.set(st.id, existing);
        }
        existing.routes.add(routeName);
      }

      const dir = run === '1' ? 'outbound' : 'inbound';
      const varIdx = variants.length;
      routeVariantIndices.push(varIdx);
      if (simpTotal > routeMaxDistM) routeMaxDistM = simpTotal;
      if (!originLabel) {
        originLabel = cleanStops[0].name;
        destLabel = cleanStops[cleanStops.length - 1].name;
      }

      variants.push({
        id: `tfl-bus:${routeId}:${dir}`,
        routeId,
        routeName,
        direction: dir,
        originName: cleanStops[0].name,
        destinationName: cleanStops[cleanStops.length - 1].name,
        bbox: [round5(minLat), round5(maxLat), round5(minLng), round5(maxLng)],
        totalDistM: Math.round(simpTotal),
        stopIds,
        stopDistM: finalStopDistM,
        path: simplified,
      });

      const trips = generateWeekdayTripsForVariant(
        routeId,
        routeName,
        cls.category,
        varIdx,
        Math.round(simpTotal),
        run === '2' ? 1 : 0
      );
      for (const t of trips) allTrips.push(t);
    }

    if (routeVariantIndices.length > 0) {
      routes.push({
        id: routeId,
        name: routeName,
        category: cls.category,
        color: cls.color,
        textColor: cls.textColor,
        originName: originLabel,
        destinationName: destLabel,
        lengthKm: Math.round((routeMaxDistM / 1000) * 10) / 10,
        variantIndices: routeVariantIndices,
      });
    }
  }

  const stops = Array.from(stopsMap.values()).map((s) => ({
    id: s.id,
    name: s.name,
    lat: s.lat,
    lng: s.lng,
    routes: Array.from(s.routes).sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
    ),
  }));

  // Compute exact peak simultaneous buses across the 24-hour weekday timetable
  let peakBuses = 0;
  let peakTimeSec = 8 * 3600 + 30 * 60;
  for (let sec = 0; sec < 86400; sec += 900) {
    let active = 0;
    for (let i = 0; i < allTrips.length; i++) {
      if (sec >= allTrips[i][2] && sec <= allTrips[i][3]) active++;
    }
    if (active > peakBuses) {
      peakBuses = active;
      peakTimeSec = sec;
    }
  }
  const peakH = String(Math.floor(peakTimeSec / 3600)).padStart(2, '0');
  const peakM = String(Math.floor((peakTimeSec % 3600) / 60)).padStart(2, '0');

  const totalRouteLengthKm = Math.round(routes.reduce((sum, r) => sum + r.lengthKm, 0) * 10) / 10;
  const byCategory = { day: 0, '24hour': 0, superloop: 0, night: 0, school: 0 };
  for (const r of routes) byCategory[r.category] = (byCategory[r.category] || 0) + 1;

  const compactTrips = allTrips.map((t, idx) => [idx, t[0], t[1], t[2], t[3]]);

  const generatedAt = new Date().toISOString();
  const snapPct = Math.round((hopsSnapped / Math.max(1, hopsSnapped + hopsFallback)) * 1000) / 10;
  const meta = {
    generatedAt,
    feedDate: generatedAt.slice(0, 10),
    source: 'Transport for London (TfL) Open Data & Geofabrik UK OSM',
    attribution: 'Powered by TfL Open Data (London Buses) · Road geometry © OpenStreetMap contributors',
    licence: 'TfL Open Data / ODbL 1.0',
    scheduleType: 'Modelled weekday timetable on official TfL stop sequences snapped to OSM London streets',
    coverage: 'Complete Greater London TfL Bus Network',
    routeCount: routes.length,
    stopCount: stops.length,
    variantCount: variants.length,
    totalRouteLengthKm,
    dailyTrips: compactTrips.length,
    peakSimultaneousBuses: peakBuses,
    peakTime: `${peakH}:${peakM}`,
    osmSnapRatePct: snapPct,
    byCategory,
  };

  const netGz = zlib.gzipSync(JSON.stringify({ meta, routes, stops, variants }), { level: 9 });
  const schedGz = zlib.gzipSync(JSON.stringify({ meta, trips: compactTrips }), { level: 9 });

  fs.writeFileSync(path.join(OUT_DIR, 'network.json.gz'), netGz);
  fs.writeFileSync(path.join(OUT_DIR, 'schedule.json.gz'), schedGz);
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(meta, null, 2));

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\nLondon Buses build complete in ${elapsedSec}s:`);
  console.log(
    JSON.stringify(
      {
        ...meta,
        hopsSnapped,
        hopsFallback,
        hopsCacheHits,
        maxGapSeenM: Math.round(maxGapSeenM),
        networkGzKB: Math.round(netGz.length / 1024),
        scheduleGzKB: Math.round(schedGz.length / 1024),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('London Buses build failed:', err);
  process.exit(1);
});
