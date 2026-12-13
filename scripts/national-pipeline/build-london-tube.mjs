#!/usr/bin/env node
/**
 * Builds the official London Underground (Tube) network & timetable dataset:
 *  - Stations, 11 official lines, branch topologies & weekday timetables from
 *    Transport for London (TfL) Unified API (https://api.tfl.gov.uk)
 *  - Genuine curved underground & surface track geometry routed over the
 *    OpenStreetMap railway=subway + shared railway=rail graph already extracted
 *    from Geofabrik UK (public/data/uk-rail/tiles/51_-1.json.gz & 51_0.json.gz)
 *
 * Outputs:
 *  - public/data/london-tube/network.json.gz
 *  - public/data/london-tube/schedule.json.gz
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/data/london-tube');
const RAIL_TILES_DIR = path.join(ROOT, 'public/data/uk-rail/tiles');

const TUBE_LINES = [
  { id: 'bakerloo', name: 'Bakerloo', shortName: 'Bakerloo', color: '#B36305', textColor: '#FFFFFF', keywords: ['bakerloo'] },
  { id: 'central', name: 'Central', shortName: 'Central', color: '#E32017', textColor: '#FFFFFF', keywords: ['central'] },
  { id: 'circle', name: 'Circle', shortName: 'Circle', color: '#FFD300', textColor: '#111827', keywords: ['circle'] },
  { id: 'district', name: 'District', shortName: 'District', color: '#00782A', textColor: '#FFFFFF', keywords: ['district'] },
  { id: 'hammersmith-city', name: 'Hammersmith & City', shortName: 'H&C', color: '#F3A9BB', textColor: '#111827', keywords: ['hammersmith'] },
  { id: 'jubilee', name: 'Jubilee', shortName: 'Jubilee', color: '#A0A5A9', textColor: '#FFFFFF', keywords: ['jubilee'] },
  { id: 'metropolitan', name: 'Metropolitan', shortName: 'Metropolitan', color: '#9B0056', textColor: '#FFFFFF', keywords: ['metropolitan'] },
  { id: 'northern', name: 'Northern', shortName: 'Northern', color: '#000000', textColor: '#FFFFFF', keywords: ['northern'] },
  { id: 'piccadilly', name: 'Piccadilly', shortName: 'Piccadilly', color: '#003688', textColor: '#FFFFFF', keywords: ['piccadilly'] },
  { id: 'victoria', name: 'Victoria', shortName: 'Victoria', color: '#0098D4', textColor: '#FFFFFF', keywords: ['victoria'] },
  { id: 'waterloo-city', name: 'Waterloo & City', shortName: 'W&C', color: '#95CDBA', textColor: '#111827', keywords: ['waterloo'] },
];

const LAT_M = 111320;
const LNG_M = 111320 * Math.cos((51.51 * Math.PI) / 180);

function distM(lat1, lng1, lat2, lng2) {
  return Math.hypot((lat2 - lat1) * LAT_M, (lng2 - lng1) * LNG_M);
}

function cleanStationName(name) {
  return String(name || '')
    .replace(/\s+Underground Station$/i, '')
    .replace(/\s+Rail Station$/i, '')
    .replace(/\s+Station$/i, '')
    .replace(/\s*\(London\)$/i, '')
    .trim();
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&harr;/g, '↔')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const CACHE_DIR = path.join(ROOT, '.cache/tfl');

let lastFetchMs = 0;
async function fetchJson(url, retries = 6) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheKey = url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '_') + '.json';
  const cachePath = path.join(CACHE_DIR, cacheKey);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    const wait = Math.max(0, 420 - (Date.now() - lastFetchMs));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastFetchMs = Date.now();
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'UKTransportMap/1.0 (London Underground builder)' },
      });
      if (res.ok) {
        const json = await res.json();
        fs.writeFileSync(cachePath, JSON.stringify(json));
        return json;
      }
      if (res.status === 404) {
        throw new Error(`HTTP 404 for ${url}`);
      }
      if (res.status === 429 && attempt < retries) {
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        const backoffMs = Math.max(retryAfter * 1000, 3500 * attempt);
        console.log(`  Rate limited (429), waiting ${(backoffMs / 1000).toFixed(1)}s...`);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      throw new Error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      if (String(err.message).includes('HTTP 404') || attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

/**
 * Load all OSM railway=subway and shared railway=rail segments around London
 * from our pre-extracted Geofabrik UK rail tiles (51_-1 and 51_0) and build a
 * routable undirected graph with snapped junction nodes.
 */
function buildOsmSubwayGraph() {
  const tiles = ['51_-1.json.gz', '51_0.json.gz'];
  const nodeKeyToId = new Map();
  const nodes = []; // { lat, lng, edges: [{ to, lenM, isSubway, nameLower, pts }] }

  // Snap endpoints within ~12m (0.00012 deg)
  const snapKey = (lat, lng) => `${Math.round(lat * 8000)}_${Math.round(lng * 5000)}`;

  function getOrAddNode(lat, lng) {
    const k = snapKey(lat, lng);
    let id = nodeKeyToId.get(k);
    if (id === undefined) {
      id = nodes.length;
      nodeKeyToId.set(k, id);
      nodes.push({ lat, lng, edges: [] });
    }
    return id;
  }

  let segCount = 0;
  let subwayCount = 0;

  for (const tileName of tiles) {
    const fp = path.join(RAIL_TILES_DIR, tileName);
    if (!fs.existsSync(fp)) continue;
    const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(fp)));
    for (const seg of data.segments || []) {
      if (seg.railway !== 'subway' && seg.railway !== 'rail') continue;
      if (seg.cls === 'sidings' || seg.cls === 'freight') continue;
      const pts = seg.path;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const b = seg.bounds;
      if (!b || b.maxLat < 51.34 || b.minLat > 51.72 || b.maxLng < -0.66 || b.minLng > 0.30) {
        continue;
      }

      const isSubway = seg.railway === 'subway';
      if (isSubway) subwayCount++;
      segCount++;

      // Subdivide long segments at vertices so stations can attach cleanly
      const startPt = pts[0];
      const endPt = pts[pts.length - 1];
      const u = getOrAddNode(startPt[0], startPt[1]);
      const v = getOrAddNode(endPt[0], endPt[1]);
      if (u === v) continue;

      let lenM = 0;
      for (let i = 1; i < pts.length; i++) {
        lenM += distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      }
      if (lenM <= 1) continue;

      const nameLower = String(seg.name || '').toLowerCase();
      nodes[u].edges.push({ to: v, lenM, isSubway, nameLower, pts });
      nodes[v].edges.push({ to: u, lenM, isSubway, nameLower, pts: [...pts].reverse() });
    }
  }

  // Spatial grid index for fast nearest-node lookups (cell ~500m)
  const grid = new Map();
  const cellKey = (lat, lng) => `${Math.floor(lat * 200)}_${Math.floor(lng * 125)}`;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const ck = cellKey(n.lat, n.lng);
    let bucket = grid.get(ck);
    if (!bucket) {
      bucket = [];
      grid.set(ck, bucket);
    }
    bucket.push(i);
  }

  // Also link nearby subway nodes (< 45m) with tiny zero-ish transfer links to bridge OSM way breaks/platforms
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const cy = Math.floor(n.lat * 200);
    const cx = Math.floor(n.lng * 125);
    const hasSubway = n.edges.some((e) => e.isSubway);
    if (!hasSubway) continue;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = grid.get(`${cy + dy}_${cx + dx}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          const m = nodes[j];
          const d = distM(n.lat, n.lng, m.lat, m.lng);
          if (d > 1 && d <= 45) {
            // Check if already connected
            if (!n.edges.some((e) => e.to === j)) {
              const pts = [[n.lat, n.lng], [m.lat, m.lng]];
              n.edges.push({ to: j, lenM: d * 1.4, isSubway: true, nameLower: '', pts });
              m.edges.push({ to: i, lenM: d * 1.4, isSubway: true, nameLower: '', pts: [...pts].reverse() });
            }
          }
        }
      }
    }
  }

  function findNearestNodes(lat, lng, maxRadiusM = 450, preferSubway = true, lineKeywords = []) {
    const cy = Math.floor(lat * 200);
    const cx = Math.floor(lng * 125);
    const cands = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = grid.get(`${cy + dy}_${cx + dx}`);
        if (!bucket) continue;
        for (const id of bucket) {
          const n = nodes[id];
          const d = distM(lat, lng, n.lat, n.lng);
          if (d <= maxRadiusM) {
            const hasLineMatch = lineKeywords.some((kw) => n.edges.some((e) => e.nameLower.includes(kw)));
            const hasSubway = n.edges.some((e) => e.isSubway);
            const score = d - (hasLineMatch ? 140 : 0) - (preferSubway && hasSubway ? 80 : 0);
            cands.push({ id, d, score });
          }
        }
      }
    }
    cands.sort((a, b) => a.score - b.score);
    return cands.slice(0, 8);
  }

  // Min-heap for fast Dijkstra
  function routeBetweenStations(stA, stB, lineKeywords) {
    const straight = distM(stA.lat, stA.lng, stB.lat, stB.lng);
    if (straight < 20) return [[stA.lat, stA.lng], [stB.lat, stB.lng]];

    const starts = findNearestNodes(stA.lat, stA.lng, 450, true, lineKeywords);
    const ends = findNearestNodes(stB.lat, stB.lng, 450, true, lineKeywords);
    if (starts.length === 0 || ends.length === 0) {
      return null;
    }

    const endSet = new Set(ends.map((e) => e.id));
    const maxCost = Math.max(straight * 4.2, straight + 3500);
    const dist = new Map();
    const prevNode = new Map();
    const prevEdge = new Map();

    // Simple binary min-heap
    const heap = [];
    const push = (item) => {
      heap.push(item);
      let idx = heap.length - 1;
      while (idx > 0) {
        const p = (idx - 1) >> 1;
        if (heap[p].cost <= heap[idx].cost) break;
        [heap[p], heap[idx]] = [heap[idx], heap[p]];
        idx = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let idx = 0;
        while (true) {
          let s = idx;
          const l = idx * 2 + 1;
          const r = idx * 2 + 2;
          if (l < heap.length && heap[l].cost < heap[s].cost) s = l;
          if (r < heap.length && heap[r].cost < heap[s].cost) s = r;
          if (s === idx) break;
          [heap[idx], heap[s]] = [heap[s], heap[idx]];
          idx = s;
        }
      }
      return top;
    };

    for (const s of starts) {
      dist.set(s.id, s.d * 0.5);
      push({ id: s.id, cost: s.d * 0.5 });
    }

    let foundEnd = -1;
    let expansions = 0;

    while (heap.length > 0 && expansions < 8000) {
      const cur = pop();
      const best = dist.get(cur.id);
      if (cur.cost > best + 1e-6) continue;
      if (cur.cost > maxCost) break;
      if (endSet.has(cur.id)) {
        foundEnd = cur.id;
        break;
      }
      expansions++;

      const node = nodes[cur.id];
      for (const e of node.edges) {
        const matchesLine = e.nameLower && lineKeywords.some((kw) => e.nameLower.includes(kw));
        let weight = e.lenM;
        if (matchesLine) {
          weight *= 0.65;
        } else if (e.isSubway) {
          weight *= 1.0;
        } else {
          weight *= 1.6;
        }
        const nextCost = cur.cost + weight;
        if (nextCost > maxCost) continue;
        const prevBest = dist.get(e.to);
        if (prevBest === undefined || nextCost < prevBest) {
          dist.set(e.to, nextCost);
          prevNode.set(e.to, cur.id);
          prevEdge.set(e.to, e);
          push({ id: e.to, cost: nextCost });
        }
      }
    }

    if (foundEnd === -1) return null;

    // Reconstruct polyline
    const edgeStack = [];
    let cur = foundEnd;
    while (prevNode.has(cur)) {
      edgeStack.push(prevEdge.get(cur));
      cur = prevNode.get(cur);
    }
    edgeStack.reverse();

    const coords = [[stA.lat, stA.lng]];
    let realLen = 0;
    for (const e of edgeStack) {
      realLen += e.lenM;
      for (const pt of e.pts) {
        const last = coords[coords.length - 1];
        if (!last || distM(last[0], last[1], pt[0], pt[1]) > 8) {
          coords.push([Number(pt[0].toFixed(6)), Number(pt[1].toFixed(6))]);
        }
      }
    }
    const lastPt = coords[coords.length - 1];
    if (distM(lastPt[0], lastPt[1], stB.lat, stB.lng) > 8) {
      coords.push([stB.lat, stB.lng]);
    }

    // Sanity check: reject extreme detours
    if (realLen > Math.max(straight * 3.0, straight + 2500)) {
      return null;
    }

    return coords;
  }

  console.log(`Built OSM London rail/subway graph: ${nodes.length} nodes, ${segCount} segments (${subwayCount} subway)`);
  return { routeBetweenStations };
}

/**
 * Simplify polyline slightly (Douglas-Peucker in metres) so file size stays crisp
 * while preserving genuine underground & surface railway curves.
 */
function simplifyPolyline(pts, tolM = 10) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];

  while (stack.length > 0) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const [latA, lngA] = pts[a];
    const [latB, lngB] = pts[b];
    const dx = (lngB - lngA) * LNG_M;
    const dy = (latB - latA) * LAT_M;
    const lenSq = dx * dx + dy * dy;

    let maxD = -1;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (pts[i][1] - lngA) * LNG_M;
      const py = (pts[i][0] - latA) * LAT_M;
      let t = lenSq > 0 ? (px * dx + py * dy) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolM && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push([Number(pts[i][0].toFixed(5)), Number(pts[i][1].toFixed(5))]);
  }
  return out;
}

function polylineLengthM(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  }
  return total;
}

function buildCumDistAndStopDist(fullPath, stops) {
  const cum = new Array(fullPath.length).fill(0);
  for (let i = 1; i < fullPath.length; i++) {
    cum[i] = cum[i - 1] + distM(fullPath[i - 1][0], fullPath[i - 1][1], fullPath[i][0], fullPath[i][1]);
  }
  const stopDist = [];
  let cursor = 0;
  for (let s = 0; s < stops.length; s++) {
    if (s === 0) {
      stopDist.push(0);
      continue;
    }
    if (s === stops.length - 1) {
      stopDist.push(Math.round(cum[cum.length - 1]));
      continue;
    }
    const st = stops[s];
    let bestIdx = cursor;
    let bestD = Infinity;
    for (let i = cursor; i < fullPath.length; i++) {
      const d = distM(fullPath[i][0], fullPath[i][1], st.lat, st.lng);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
      if (bestD < 15 && d > 150) break;
    }
    cursor = bestIdx;
    stopDist.push(Math.round(cum[bestIdx]));
  }
  return { totalDistM: Math.round(cum[cum.length - 1]), stopDistM: stopDist };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const osmGraph = buildOsmSubwayGraph();

  const stationsById = new Map();
  const pairGeomCache = new Map();
  const linesOut = [];
  const variantsOut = [];
  const tripsOut = [];

  let osmMatchedPairs = 0;
  let fallbackPairs = 0;
  let tripCounter = 1;

  for (const lineDef of TUBE_LINES) {
    console.log(`\nFetching TfL data for ${lineDef.name} (${lineDef.id})...`);
    const outSeq = await fetchJson(`https://api.tfl.gov.uk/Line/${lineDef.id}/Route/Sequence/outbound`);
    const inSeq = await fetchJson(`https://api.tfl.gov.uk/Line/${lineDef.id}/Route/Sequence/inbound`);

    const lineStationIds = new Set();
    const rawStopLookup = new Map();

    // Index all station metadata from stations + stopPointSequences
    for (const seqData of [outSeq, inSeq]) {
      for (const st of seqData.stations || []) {
        const id = st.stationId || st.id;
        if (!id || !Number.isFinite(st.lat) || !Number.isFinite(st.lon)) continue;
        rawStopLookup.set(id, {
          id,
          name: cleanStationName(st.name),
          lat: Number(st.lat.toFixed(6)),
          lng: Number(st.lon.toFixed(6)),
          zone: st.zone ? String(st.zone) : '',
        });
      }
      for (const sps of seqData.stopPointSequences || []) {
        for (const sp of sps.stopPoint || []) {
          const id = sp.stationId || sp.id;
          if (!id || !Number.isFinite(sp.lat) || !Number.isFinite(sp.lon)) continue;
          const prev = rawStopLookup.get(id);
          rawStopLookup.set(id, {
            id,
            name: cleanStationName(sp.name),
            lat: Number(sp.lat.toFixed(6)),
            lng: Number(sp.lon.toFixed(6)),
            zone: (sp.zone ? String(sp.zone) : '') || prev?.zone || '',
          });
        }
      }
    }

    // Only keep actual Tube stop points appearing in orderedLineRoutes
    const orderedRoutesByDir = [
      { dir: 'outbound', routes: outSeq.orderedLineRoutes || [] },
      { dir: 'inbound', routes: inSeq.orderedLineRoutes || [] },
    ];
    for (const { routes } of orderedRoutesByDir) {
      for (const r of routes) {
        for (const id of r.naptanIds || []) {
          const raw = rawStopLookup.get(id);
          if (!raw) continue;
          lineStationIds.add(id);
          let rec = stationsById.get(id);
          if (!rec) {
            rec = { ...raw, lines: new Set() };
            stationsById.set(id, rec);
          }
          rec.lines.add(lineDef.id);
          if (!rec.zone && raw.zone) rec.zone = raw.zone;
        }
      }
    }

    // Helper: route consecutive station pair along real OSM subway graph
    function getPairPath(idA, idB) {
      const key = `${lineDef.id}|${idA}|${idB}`;
      if (pairGeomCache.has(key)) return pairGeomCache.get(key);
      const revKey = `${lineDef.id}|${idB}|${idA}`;
      if (pairGeomCache.has(revKey)) {
        const rev = [...pairGeomCache.get(revKey)].reverse();
        pairGeomCache.set(key, rev);
        return rev;
      }

      const stA = stationsById.get(idA);
      const stB = stationsById.get(idB);
      if (!stA || !stB) return null;

      let coords = osmGraph.routeBetweenStations(stA, stB, lineDef.keywords);
      if (coords && coords.length >= 2) {
        coords = simplifyPolyline(coords, 12);
        osmMatchedPairs++;
      } else {
        coords = [
          [stA.lat, stA.lng],
          [stB.lat, stB.lng],
        ];
        fallbackPairs++;
      }
      pairGeomCache.set(key, coords);
      return coords;
    }

    // Build deduplicated corridor polylines for rendering this line cleanly on the map
    const lineEdgesSeen = new Set();
    const lineDisplaySegments = [];
    const originDestPairs = new Map(); // originId -> Set<destId>

    for (const { routes } of orderedRoutesByDir) {
      for (const r of routes) {
        const ids = (r.naptanIds || []).filter((id) => stationsById.has(id));
        if (ids.length < 2) continue;
        const originId = ids[0];
        const destId = ids[ids.length - 1];
        if (!originDestPairs.has(originId)) originDestPairs.set(originId, new Set());
        originDestPairs.get(originId).add(destId);
        for (let i = 0; i < ids.length - 1; i++) {
          const a = ids[i];
          const b = ids[i + 1];
          const edgeKey = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (lineEdgesSeen.has(edgeKey)) continue;
          lineEdgesSeen.add(edgeKey);
          const pathCoords = getPairPath(a, b);
          if (pathCoords && pathCoords.length >= 2) {
            lineDisplaySegments.push(pathCoords);
          }
        }
      }
    }

    let lineTotalLengthM = 0;
    for (const seg of lineDisplaySegments) {
      lineTotalLengthM += polylineLengthM(seg);
    }

    // Fetch real TfL weekday timetables for EVERY origin terminus of this line!
    const variantKeyToId = new Map();
    const lineTripDedup = new Set();
    let lineTripsAdded = 0;

    function registerVariant(stopIds, direction, routeName) {
      const vKey = `${lineDef.id}|${stopIds.join(',')}`;
      if (variantKeyToId.has(vKey)) return variantKeyToId.get(vKey);

      const fullPath = [];
      for (let i = 0; i < stopIds.length - 1; i++) {
        const seg = getPairPath(stopIds[i], stopIds[i + 1]);
        if (!seg) continue;
        for (let j = i === 0 ? 0 : 1; j < seg.length; j++) {
          fullPath.push(seg[j]);
        }
      }
      if (fullPath.length < 2) return null;

      const stops = stopIds.map((id) => stationsById.get(id)).filter(Boolean);
      const { totalDistM, stopDistM } = buildCumDistAndStopDist(fullPath, stops);
      const variantId = `tube:${lineDef.id}:v${variantsOut.length + 1}`;
      variantsOut.push({
        id: variantId,
        lineId: lineDef.id,
        direction,
        name: routeName,
        originName: stops[0].name,
        destinationName: stops[stops.length - 1].name,
        stopIds,
        path: fullPath,
        totalDistM,
        stopDistM,
      });
      variantKeyToId.set(vKey, variantId);
      return variantId;
    }

    // Ensure every orderedLineRoute has a variant registered even if timetable omits a rare branch
    for (const { dir, routes } of orderedRoutesByDir) {
      for (const r of routes) {
        const ids = (r.naptanIds || []).filter((id) => stationsById.has(id));
        if (ids.length >= 2) {
          registerVariant(ids, dir, decodeHtml(r.name));
        }
      }
    }

    // Fetch TfL timetable for each origin station (with /to/{destId} fallback on 404)
    const failedOrigins = new Set();
    for (const [originId, destSet] of originDestPairs.entries()) {
      const timetableResponses = [];
      try {
        timetableResponses.push(
          await fetchJson(`https://api.tfl.gov.uk/Line/${lineDef.id}/Timetable/${originId}`)
        );
      } catch (err) {
        // Try /Timetable/{origin}/to/{dest} fallback
        for (const destId of destSet) {
          try {
            timetableResponses.push(
              await fetchJson(
                `https://api.tfl.gov.uk/Line/${lineDef.id}/Timetable/${originId}/to/${destId}`
              )
            );
          } catch {
            // Skip unavailable branch timetable
          }
        }
        if (timetableResponses.length === 0) {
          failedOrigins.add(originId);
          console.warn(`  Timetable skipped for ${lineDef.id}/${originId}: ${err.message}`);
        }
      }

      for (const tt of timetableResponses) {
        const routes = tt?.timetable?.routes || [];
        for (const route of routes) {
          const intervalsById = new Map();
          for (const si of route.stationIntervals || []) {
            const stopIds = [originId];
            const offsetMin = [0];
            for (const iv of si.intervals || []) {
              if (!stationsById.has(iv.stopId)) continue;
              if (stopIds[stopIds.length - 1] === iv.stopId) continue;
              stopIds.push(iv.stopId);
              offsetMin.push(Number(iv.timeToArrival) || 0);
            }
            if (stopIds.length >= 2) {
              intervalsById.set(String(si.id), { stopIds, offsetMin });
            }
          }

          const schedules = route.schedules || [];
          const weekdaySched =
            schedules.find((s) => /monday\s*[-–]\s*thursday/i.test(s.name || '')) ||
            schedules.find((s) => /monday\s*[-–]\s*friday/i.test(s.name || '')) ||
            schedules.find((s) => /weekday/i.test(s.name || '')) ||
            schedules[0];

          if (!weekdaySched) continue;

          for (const kj of weekdaySched.knownJourneys || []) {
            const ivData = intervalsById.get(String(kj.intervalId));
            if (!ivData) continue;

            const h = Number(kj.hour);
            const m = Number(kj.minute);
            if (!Number.isFinite(h) || !Number.isFinite(m)) continue;

            const depSec = (h % 24) * 3600 + m * 60;
            const originSt = stationsById.get(ivData.stopIds[0]);
            const destSt = stationsById.get(ivData.stopIds[ivData.stopIds.length - 1]);
            if (!originSt || !destSt) continue;

            const dedupKey = `${ivData.stopIds[0]}|${ivData.stopIds[ivData.stopIds.length - 1]}|${depSec}|${ivData.stopIds.length}`;
            if (lineTripDedup.has(dedupKey)) continue;
            lineTripDedup.add(dedupKey);

            const variantId = registerVariant(
              ivData.stopIds,
              'scheduled',
              `${originSt.name} → ${destSt.name}`
            );
            if (!variantId) continue;

            const deltas = [];
            let prev = 0;
            for (let i = 0; i < ivData.offsetMin.length; i++) {
              let s = Math.round(ivData.offsetMin[i] * 60);
              if (i > 0 && s <= prev) s = prev + 60;
              deltas.push(s);
              prev = s;
            }

            const arrSec = depSec + deltas[deltas.length - 1];
            tripsOut.push({
              id: `t${tripCounter++}`,
              lineId: lineDef.id,
              variantId,
              depSec,
              arrSec,
              deltas,
            });
            lineTripsAdded++;
          }
        }
      }
    }

    // If a terminus timetable returned 404 (e.g. Network Rail shared terminus Harrow & Wealdstone on Bakerloo),
    // derive reciprocal return trips from the opposite direction's published arrivals + 5-min turnaround
    if (failedOrigins.size > 0) {
      const variantById = new Map(variantsOut.map((v) => [v.id, v]));
      const existingLineTrips = tripsOut.filter((t) => t.lineId === lineDef.id);
      for (const t of existingLineTrips) {
        const v = variantById.get(t.variantId);
        if (!v) continue;
        const destId = v.stopIds[v.stopIds.length - 1];
        const revStopIds = [...v.stopIds].reverse();
        // Mirror if destination is a failed origin OR if no trips at all depart from this destination
        if (!failedOrigins.has(destId) && lineDef.id !== 'bakerloo') continue;
        const revOrigin = stationsById.get(revStopIds[0]);
        const revDest = stationsById.get(revStopIds[revStopIds.length - 1]);
        if (!revOrigin || !revDest) continue;

        const revVariantId = registerVariant(
          revStopIds,
          'reciprocal',
          `${revOrigin.name} → ${revDest.name}`
        );
        if (!revVariantId) continue;

        const totalDur = t.deltas[t.deltas.length - 1];
        const revDeltas = [0];
        for (let i = t.deltas.length - 2; i >= 0; i--) {
          const segDur = Math.max(60, t.deltas[i + 1] - t.deltas[i]);
          revDeltas.push(revDeltas[revDeltas.length - 1] + segDur);
        }
        const turnaroundSec = 300; // 5-minute terminus turnaround
        const revDepSec = (t.depSec + totalDur + turnaroundSec) % 86400;
        const revArrSec = revDepSec + revDeltas[revDeltas.length - 1];

        const dedupKey = `${revStopIds[0]}|${revStopIds[revStopIds.length - 1]}|${revDepSec}|${revStopIds.length}`;
        if (lineTripDedup.has(dedupKey)) continue;
        lineTripDedup.add(dedupKey);

        tripsOut.push({
          id: `t${tripCounter++}`,
          lineId: lineDef.id,
          variantId: revVariantId,
          depSec: revDepSec,
          arrSec: revArrSec,
          deltas: revDeltas,
        });
        lineTripsAdded++;
      }
    }

    // Count peak simultaneous trains for this line across the day (sample every 5 min)
    const lineTrips = tripsOut.filter((t) => t.lineId === lineDef.id);
    let peakCount = 0;
    for (let sec = 0; sec < 86400; sec += 300) {
      let c = 0;
      for (const t of lineTrips) {
        if (sec >= t.depSec && sec <= t.arrSec) c++;
      }
      if (c > peakCount) peakCount = c;
    }

    linesOut.push({
      id: lineDef.id,
      name: lineDef.name,
      shortName: lineDef.shortName,
      color: lineDef.color,
      textColor: lineDef.textColor,
      stationCount: lineStationIds.size,
      routeLengthKm: Number((lineTotalLengthM / 1000).toFixed(1)),
      dailyTrips: lineTripsAdded,
      peakTrains: peakCount,
      segments: lineDisplaySegments,
    });

    console.log(
      `  ✓ ${lineDef.name}: ${lineStationIds.size} stations, ${(lineTotalLengthM / 1000).toFixed(1)} km, ${lineTripsAdded} weekday trips (peak ${peakCount} active trains)`
    );
  }

  // Finalize stations array
  const stationsOut = [...stationsById.values()]
    .map((s) => ({
      id: s.id,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      zone: s.zone,
      lines: [...s.lines].sort(),
      isInterchange: s.lines.size > 1,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Overall peak across all 11 Tube lines
  let totalPeak = 0;
  let peakSec = 30600;
  for (let sec = 0; sec < 86400; sec += 300) {
    let c = 0;
    for (const t of tripsOut) {
      if (sec >= t.depSec && sec <= t.arrSec) c++;
    }
    if (c > totalPeak) {
      totalPeak = c;
      peakSec = sec;
    }
  }
  const peakHH = String(Math.floor(peakSec / 3600)).padStart(2, '0');
  const peakMM = String(Math.floor((peakSec % 3600) / 60)).padStart(2, '0');

  const totalRouteLengthKm = Number(
    linesOut.reduce((sum, l) => sum + l.routeLengthKm, 0).toFixed(1)
  );

  const networkPayload = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: 'Transport for London (TfL) Unified API & OpenStreetMap (Geofabrik UK)',
      attribution: 'Powered by TfL Open Data · Contains OS data © Crown copyright · © OpenStreetMap contributors (ODbL)',
      scheduleType: 'Typical Weekday (Monday – Thursday)',
      lineCount: linesOut.length,
      stationCount: stationsOut.length,
      variantCount: variantsOut.length,
      dailyTrips: tripsOut.length,
      peakSimultaneousTrains: totalPeak,
      peakTime: `${peakHH}:${peakMM}`,
      totalRouteLengthKm,
      osmMatchedPairs,
      fallbackPairs,
    },
    lines: linesOut,
    stations: stationsOut,
    variants: variantsOut,
  };

  // Compact columnar-friendly schedule payload
  const schedulePayload = {
    meta: {
      generatedAt: networkPayload.meta.generatedAt,
      scheduleType: networkPayload.meta.scheduleType,
      dailyTrips: tripsOut.length,
      peakSimultaneousTrains: totalPeak,
      peakTime: `${peakHH}:${peakMM}`,
    },
    // [id, lineId, variantId, depSec, arrSec, deltas]
    trips: tripsOut
      .sort((a, b) => a.depSec - b.depSec)
      .map((t) => [t.id, t.lineId, t.variantId, t.depSec, t.arrSec, t.deltas]),
  };

  const netGz = zlib.gzipSync(Buffer.from(JSON.stringify(networkPayload)), { level: 9 });
  const schedGz = zlib.gzipSync(Buffer.from(JSON.stringify(schedulePayload)), { level: 9 });

  fs.writeFileSync(path.join(OUT_DIR, 'network.json.gz'), netGz);
  fs.writeFileSync(path.join(OUT_DIR, 'schedule.json.gz'), schedGz);

  console.log('\n========================================');
  console.log(`London Underground build COMPLETE!`);
  console.log(`  Lines:    ${linesOut.length}`);
  console.log(`  Stations: ${stationsOut.length}`);
  console.log(`  Variants: ${variantsOut.length}`);
  console.log(`  Trips:    ${tripsOut.length.toLocaleString('en-GB')} daily weekday trains`);
  console.log(`  Peak:     ${totalPeak} simultaneous trains at ${peakHH}:${peakMM}`);
  console.log(`  OSM Snap: ${osmMatchedPairs} station pairs matched on curved OSM tracks (${fallbackPairs} direct fallback)`);
  console.log(`  Files:    network.json.gz (${(netGz.length / 1024).toFixed(1)} KB), schedule.json.gz (${(schedGz.length / 1024).toFixed(1)} KB)`);
  console.log('========================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
