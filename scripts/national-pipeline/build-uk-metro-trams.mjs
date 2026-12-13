#!/usr/bin/env node
/**
 * Unified UK Urban Metro, Underground, Light Rail & Tram Network + Timetable Builder
 *
 * Covers all 9 UK regional metro/light-rail/tram networks outside London Underground &
 * Manchester Metrolink (which already have dedicated engines):
 *   1. Glasgow Subway ("Clockwork Orange" — Inner & Outer Circles)
 *   2. Tyne & Wear Metro (Yellow Coastal Loop & Green Airport–South Hylton)
 *   3. London DLR (Docklands Light Railway — TfL Unified API)
 *   4. Sheffield Supertram (Yellow, Blue, Purple & Rotherham Tram-Train)
 *   5. Nottingham Express Transit (NET Lines 1 & 2)
 *   6. West Midlands Metro (Birmingham Edgbaston Village – Wolverhampton Station)
 *   7. Edinburgh Trams (Edinburgh Airport – Leith & Newhaven)
 *   8. London Trams / Tramlink (Croydon – Wimbledon / Beckenham / Elmers End / New Addington)
 *   9. Blackpool Tramway (Starr Gate – Fleetwood Ferry & North Station Spur)
 *
 * Data sources:
 *   - Official UK DfT NaPTAN 940 Metro/Tram access nodes (https://naptan.api.dft.gov.uk)
 *   - Official Transport for London (TfL) Unified API for DLR & London Trams
 *   - Geofabrik OpenStreetMap curved track geometry (public/data/uk-rail/tiles/*.json.gz)
 *
 * Outputs:
 *   - public/data/uk-metro-trams/network.json.gz
 *   - public/data/uk-metro-trams/schedule.json.gz
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/data/uk-metro-trams');
const RAIL_TILES_DIR = path.join(ROOT, 'public/data/uk-rail/tiles');
const NAPTAN_CACHE = path.join(ROOT, '.cache/naptan/940.csv');
const TFL_CACHE_DIR = path.join(ROOT, '.cache/tfl');

function distM(lat1, lng1, lat2, lng2) {
  const avgLat = ((lat1 + lat2) * 0.5 * Math.PI) / 180;
  const dy = (lat2 - lat1) * 111320;
  const dx = (lng2 - lng1) * 111320 * Math.cos(avgLat);
  return Math.hypot(dx, dy);
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&harr;/g, '↔')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStopName(name) {
  return String(name || '')
    .replace(/\s*\(Tyne (?:and|&) Wear Metro Station\)$/i, '')
    .replace(/\s*SPT Subway Station$/i, '')
    .replace(/\s*\(Edinburgh Trams\)$/i, '')
    .replace(/\s*\(West Midlands Metro\)$/i, '')
    .replace(/\s*\(Blackpool Tramway\)$/i, '')
    .replace(/\s*Tram Stop$/i, '')
    .replace(/\s*DLR Station$/i, '')
    .replace(/\s*Underground Station$/i, '')
    .replace(/\s*Station$/i, (m, offset, full) => {
      // Keep "Central Station", "Nottingham Station", "Wolverhampton Station", "Rotherham Station", "North Station", "Edinburgh Park Station"
      if (/(Central|Nottingham|Wolverhampton|Rotherham|North|Edinburgh Park)\s+Station$/i.test(full)) {
        return m;
      }
      return '';
    })
    .trim();
}

async function fetchCachedJson(url) {
  fs.mkdirSync(TFL_CACHE_DIR, { recursive: true });
  const key = url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '_') + '.json';
  const fp = path.join(TFL_CACHE_DIR, key);
  if (fs.existsSync(fp)) return JSON.parse(fs.readFileSync(fp, 'utf8'));
  const res = await fetch(url, {
    headers: { 'User-Agent': 'UKTransportMap/1.0 (UK Metro & Trams builder)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const data = await res.json();
  fs.writeFileSync(fp, JSON.stringify(data));
  return data;
}

async function loadNaptan940() {
  fs.mkdirSync(path.dirname(NAPTAN_CACHE), { recursive: true });
  let csvText;
  if (fs.existsSync(NAPTAN_CACHE)) {
    csvText = fs.readFileSync(NAPTAN_CACHE, 'utf8');
  } else {
    console.log('Downloading official DfT NaPTAN 940 CSV...');
    const res = await fetch('https://naptan.api.dft.gov.uk/v1/access-nodes?atcoAreaCodes=940&dataFormat=csv');
    if (!res.ok) throw new Error(`NaPTAN HTTP ${res.status}`);
    csvText = await res.text();
    fs.writeFileSync(NAPTAN_CACHE, csvText);
  }

  const lines = csvText.trim().split('\n');
  const header = lines[0].split(',');
  const iAtco = header.indexOf('ATCOCode');
  const iName = header.indexOf('CommonName');
  const iType = header.indexOf('StopType');
  const iLat = header.indexOf('Latitude');
  const iLng = header.indexOf('Longitude');
  const iStat = header.indexOf('Status');

  const byAtco = new Map();
  for (let i = 1; i < lines.length; i++) {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (const ch of lines[i]) {
      if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) {
        cols.push(cur);
        cur = '';
      } else cur += ch;
    }
    cols.push(cur);
    if (cols[iType] !== 'MET') continue;
    if (cols[iStat] && cols[iStat].toLowerCase() !== 'active') continue;
    const lat = Number(cols[iLat]);
    const lng = Number(cols[iLng]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0) continue;
    const atco = cols[iAtco];
    byAtco.set(atco, {
      id: atco,
      name: cleanStopName(cols[iName]),
      rawName: cols[iName],
      lat,
      lng,
    });
  }
  return byAtco;
}

/**
 * Build a local routable OSM track graph for a city bounding box from public/data/uk-rail/tiles/*.json.gz
 */
function buildCityTrackGraph(bounds, preferredTypes, allowSharedRail = false) {
  const prefSet = new Set(preferredTypes);
  const allowedSet = new Set(preferredTypes);
  if (allowSharedRail) allowedSet.add('rail');

  const nodeKeyToId = new Map();
  const nodes = [];

  const avgLatRad = (((bounds.minLat + bounds.maxLat) * 0.5) * Math.PI) / 180;
  const lngScale = Math.round(8000 * Math.cos(avgLatRad));
  const snapKey = (lat, lng) => `${Math.round(lat * 8000)}_${Math.round(lng * lngScale)}`;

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

  const minLatTile = Math.floor(bounds.minLat);
  const maxLatTile = Math.floor(bounds.maxLat);
  const minLngTile = Math.floor(bounds.minLng);
  const maxLngTile = Math.floor(bounds.maxLng);

  let segCount = 0;
  for (let tLat = minLatTile; tLat <= maxLatTile; tLat++) {
    for (let tLng = minLngTile; tLng <= maxLngTile; tLng++) {
      const fp = path.join(RAIL_TILES_DIR, `${tLat}_${tLng}.json.gz`);
      if (!fs.existsSync(fp)) continue;
      const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(fp)));
      for (const seg of data.segments || []) {
        if (!allowedSet.has(seg.railway)) continue;
        if (seg.cls === 'sidings' || seg.cls === 'freight') continue;
        const b = seg.bounds;
        if (
          !b ||
          b.maxLat < bounds.minLat ||
          b.minLat > bounds.maxLat ||
          b.maxLng < bounds.minLng ||
          b.minLng > bounds.maxLng
        ) {
          continue;
        }
        const pts = seg.path;
        if (!Array.isArray(pts) || pts.length < 2) continue;

        const isPref = prefSet.has(seg.railway);

        // Subdivide long continuous OSM ways (~120m chunks) so intermediate tram/metro stops snap cleanly
        let chunkStart = 0;
        let chunkLen = 0;
        for (let i = 1; i < pts.length; i++) {
          chunkLen += distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
          const isEnd = i === pts.length - 1;
          if (isEnd || chunkLen >= 120) {
            const subPts = pts.slice(chunkStart, i + 1);
            const u = getOrAddNode(subPts[0][0], subPts[0][1]);
            const v = getOrAddNode(subPts[subPts.length - 1][0], subPts[subPts.length - 1][1]);
            if (u !== v && chunkLen > 0.5) {
              segCount++;
              nodes[u].edges.push({ to: v, lenM: chunkLen, isPref, pts: subPts });
              nodes[v].edges.push({ to: u, lenM: chunkLen, isPref, pts: [...subPts].reverse() });
            }
            chunkStart = i;
            chunkLen = 0;
          }
        }
      }
    }
  }

  // Spatial grid (~450m cells)
  const grid = new Map();
  const cellY = (lat) => Math.floor(lat * 220);
  const cellX = (lng) => Math.floor(lng * 130);
  for (let i = 0; i < nodes.length; i++) {
    const ck = `${cellY(nodes[i].lat)}_${cellX(nodes[i].lng)}`;
    let b = grid.get(ck);
    if (!b) {
      b = [];
      grid.set(ck, b);
    }
    b.push(i);
  }

  // Bridge micro-gaps between preferred-track endpoints (< 55m) so dual tracks/crossovers connect cleanly
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const hasPref = n.edges.some((e) => e.isPref);
    if (!hasPref && !allowSharedRail) continue;
    const cy = cellY(n.lat);
    const cx = cellX(n.lng);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = grid.get(`${cy + dy}_${cx + dx}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          const m = nodes[j];
          const d = distM(n.lat, n.lng, m.lat, m.lng);
          if (d > 1 && d <= 55 && !n.edges.some((e) => e.to === j)) {
            const mPref = m.edges.some((e) => e.isPref);
            if (!hasPref && !mPref) continue;
            const pts = [[n.lat, n.lng], [m.lat, m.lng]];
            n.edges.push({ to: j, lenM: d * 1.35, isPref: hasPref && mPref, pts });
            m.edges.push({ to: i, lenM: d * 1.35, isPref: hasPref && mPref, pts: [...pts].reverse() });
          }
        }
      }
    }
  }

  function findNearestNodes(lat, lng, maxRadiusM = 400) {
    const cy = cellY(lat);
    const cx = cellX(lng);
    const cands = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = grid.get(`${cy + dy}_${cx + dx}`);
        if (!bucket) continue;
        for (const id of bucket) {
          const n = nodes[id];
          const d = distM(lat, lng, n.lat, n.lng);
          if (d <= maxRadiusM) {
            const hasPref = n.edges.some((e) => e.isPref);
            cands.push({ id, d, score: d - (hasPref ? 90 : 0) });
          }
        }
      }
    }
    cands.sort((a, b) => a.score - b.score);
    return cands.slice(0, 8);
  }

  function routeSegment(stA, stB) {
    const straight = distM(stA.lat, stA.lng, stB.lat, stB.lng);
    if (straight < 15) return [[stA.lat, stA.lng], [stB.lat, stB.lng]];

    const starts = findNearestNodes(stA.lat, stA.lng, 450);
    const ends = findNearestNodes(stB.lat, stB.lng, 450);
    if (!starts.length || !ends.length) return null;

    const endSet = new Set(ends.map((e) => e.id));
    const maxCost = Math.max(straight * 3.8, straight + 2800);
    const dist = new Map();
    const prevNode = new Map();
    const prevEdge = new Map();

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
      dist.set(s.id, s.d * 0.45);
      push({ id: s.id, cost: s.d * 0.45 });
    }

    let foundEnd = -1;
    let expansions = 0;
    while (heap.length > 0 && expansions < 6500) {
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
        const weight = e.lenM * (e.isPref ? 1.0 : 1.75);
        const nc = cur.cost + weight;
        if (nc > maxCost) continue;
        const pb = dist.get(e.to);
        if (pb === undefined || nc < pb) {
          dist.set(e.to, nc);
          prevNode.set(e.to, cur.id);
          prevEdge.set(e.to, e);
          push({ id: e.to, cost: nc });
        }
      }
    }

    if (foundEnd < 0) return null;

    const edgeChain = [];
    let curId = foundEnd;
    while (prevNode.has(curId)) {
      edgeChain.push(prevEdge.get(curId));
      curId = prevNode.get(curId);
    }
    edgeChain.reverse();

    const coords = [[stA.lat, stA.lng]];
    for (const e of edgeChain) {
      for (const pt of e.pts) {
        const last = coords[coords.length - 1];
        if (distM(last[0], last[1], pt[0], pt[1]) > 4) {
          coords.push([pt[0], pt[1]]);
        }
      }
    }
    const last = coords[coords.length - 1];
    if (distM(last[0], last[1], stB.lat, stB.lng) > 4) {
      coords.push([stB.lat, stB.lng]);
    }

    // Sanity check against runaway detours
    let totalLen = 0;
    for (let i = 1; i < coords.length; i++) {
      totalLen += distM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
    }
    if (totalLen > Math.max(straight * 3.1, straight + 2200)) return null;
    return coords;
  }

  return { segCount, nodeCount: nodes.length, routeSegment };
}

/**
 * Light Douglas-Peucker simplification (tolerance in meters) to keep payloads crisp & tiny
 */
function simplifyPath(pts, tolM = 8) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const pA = pts[a];
    const pB = pts[b];
    const avgLat = ((pA[0] + pB[0]) * 0.5 * Math.PI) / 180;
    const cosLat = Math.cos(avgLat);
    const dx = (pB[1] - pA[1]) * 111320 * cosLat;
    const dy = (pB[0] - pA[0]) * 111320;
    const len2 = dx * dx + dy * dy;
    let maxD = 0;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (pts[i][1] - pA[1]) * 111320 * cosLat;
      const py = (pts[i][0] - pA[0]) * 111320;
      let d;
      if (len2 < 1e-6) {
        d = Math.hypot(px, py);
      } else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        d = Math.hypot(px - t * dx, py - t * dy);
      }
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolM && maxIdx > a) {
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

/**
 * Assemble a full curved variant polyline and cumulative station distances from ordered stops.
 */
function buildVariantGeometry(stopObjs, graph) {
  const fullPath = [];
  const stopDistM = [0];
  let cumM = 0;
  let routedHops = 0;
  let fallbackHops = 0;

  for (let i = 0; i < stopObjs.length - 1; i++) {
    const a = stopObjs[i];
    const b = stopObjs[i + 1];
    let segPts = graph.routeSegment(a, b);
    if (segPts && segPts.length >= 2) {
      routedHops++;
      segPts = simplifyPath(segPts, 8);
    } else {
      fallbackHops++;
      segPts = [
        [Number(a.lat.toFixed(5)), Number(a.lng.toFixed(5))],
        [Number(b.lat.toFixed(5)), Number(b.lng.toFixed(5))],
      ];
    }

    for (let k = 0; k < segPts.length; k++) {
      if (fullPath.length > 0 && k === 0) continue;
      if (fullPath.length > 0) {
        const prev = fullPath[fullPath.length - 1];
        cumM += distM(prev[0], prev[1], segPts[k][0], segPts[k][1]);
      }
      fullPath.push(segPts[k]);
    }
    stopDistM.push(Math.round(cumM));
  }

  return {
    path: fullPath,
    stopDistM,
    lengthM: Math.round(cumM),
    routedHops,
    fallbackHops,
  };
}

/**
 * Generate realistic weekday departure schedule from published operating hours & headway bands.
 * Each band: { startSec, endSec, headwaySec }
 */
function generateDepartures(bands, phaseOffsetSec = 0) {
  const deps = [];
  for (const band of bands) {
    let t = band.startSec + (phaseOffsetSec % band.headwaySec);
    while (t < band.endSec) {
      if (deps.length === 0 || t - deps[deps.length - 1] >= Math.min(180, band.headwaySec * 0.5)) {
        deps.push(Math.round(t));
      }
      t += band.headwaySec;
    }
  }
  return deps;
}

/**
 * Compute realistic per-stop arrival seconds given cumulative track distances, cruising speed (m/s), and dwell/accel penalty per stop.
 */
function buildStopOffsetsSec(stopDistM, cruiseMps, stopPenaltySec) {
  const offsets = [0];
  let elapsed = 0;
  for (let i = 1; i < stopDistM.length; i++) {
    const segM = Math.max(60, stopDistM[i] - stopDistM[i - 1]);
    const runSec = Math.max(45, Math.round(segM / cruiseMps + stopPenaltySec));
    elapsed += runSec;
    offsets.push(elapsed);
  }
  return offsets;
}

// ============================================================================
// SYSTEM DEFINITIONS (Official NaPTAN ATCO sequences + published weekday headways)
// ============================================================================

const REGIONAL_SYSTEM_SPECS = [
  {
    id: 'glasgow-subway',
    name: 'Glasgow Subway',
    shortName: 'Glasgow Subway',
    city: 'Glasgow',
    region: 'Scotland',
    operator: 'Strathclyde Partnership for Transport (SPT)',
    mode: 'subway',
    color: '#F58220',
    textColor: '#FFFFFF',
    isLoop: true,
    center: [55.862, -4.282],
    zoom: 13.1,
    bounds: { minLat: 55.82, maxLat: 55.90, minLng: -4.34, maxLng: -4.20 },
    trackTypes: ['subway'],
    allowSharedRail: false,
    cruiseMps: 9.2,
    stopPenaltySec: 32,
    lines: [
      {
        id: 'outer-circle',
        name: 'Outer Circle (Clockwise)',
        shortName: 'Outer Circle',
        color: '#F58220',
        textColor: '#FFFFFF',
        direction: 'Clockwise',
        isLoop: true,
        stops: [
          '9400ZZGLSTE', '9400ZZGLBUC', '9400ZZGLCOW', '9400ZZGLSTG', '9400ZZGLKEB',
          '9400ZZGLHIL', '9400ZZGLKEL', '9400ZZGLPRT', '9400ZZGLGOV', '9400ZZGLIBX',
          '9400ZZGLCES', '9400ZZGLKIN', '9400ZZGLSHL', '9400ZZGLWES', '9400ZZGLBRI',
          '9400ZZGLSTE',
        ],
        headways: [
          { startSec: 6.5 * 3600, endSec: 7.5 * 3600, headwaySec: 360 },
          { startSec: 7.5 * 3600, endSec: 19 * 3600, headwaySec: 240 },
          { startSec: 19 * 3600, endSec: 23.5 * 3600, headwaySec: 420 },
        ],
        phaseOffsetSec: 0,
      },
      {
        id: 'inner-circle',
        name: 'Inner Circle (Anticlockwise)',
        shortName: 'Inner Circle',
        color: '#4B5563',
        textColor: '#FFFFFF',
        direction: 'Anticlockwise',
        isLoop: true,
        stops: [
          '9400ZZGLSTE', '9400ZZGLBRI', '9400ZZGLWES', '9400ZZGLSHL', '9400ZZGLKIN',
          '9400ZZGLCES', '9400ZZGLIBX', '9400ZZGLGOV', '9400ZZGLPRT', '9400ZZGLKEL',
          '9400ZZGLHIL', '9400ZZGLKEB', '9400ZZGLSTG', '9400ZZGLCOW', '9400ZZGLBUC',
          '9400ZZGLSTE',
        ],
        headways: [
          { startSec: 6.5 * 3600, endSec: 7.5 * 3600, headwaySec: 360 },
          { startSec: 7.5 * 3600, endSec: 19 * 3600, headwaySec: 240 },
          { startSec: 19 * 3600, endSec: 23.5 * 3600, headwaySec: 420 },
        ],
        phaseOffsetSec: 120,
      },
    ],
  },

  {
    id: 'tyne-wear-metro',
    name: 'Tyne & Wear Metro',
    shortName: 'Tyne & Wear',
    city: 'Newcastle & Sunderland',
    region: 'North East England',
    operator: 'Nexus',
    mode: 'metro',
    color: '#FFCD00',
    textColor: '#111827',
    isLoop: true,
    center: [54.978, -1.545],
    zoom: 11.4,
    bounds: { minLat: 54.88, maxLat: 55.07, minLng: -1.75, maxLng: -1.35 },
    trackTypes: ['light_rail'],
    allowSharedRail: true, // Pelaw–Sunderland shared with Network Rail
    cruiseMps: 13.5,
    stopPenaltySec: 38,
    lines: [
      {
        id: 'yellow-line',
        name: 'Yellow Line (Coastal Loop)',
        shortName: 'Yellow Line',
        color: '#EAB308',
        textColor: '#111827',
        bidirectional: true,
        stops: [
          '9400ZZTWSTJ', '9400ZZTWMMT', '9400ZZTWMNS', '9400ZZTWBKR', '9400ZZTWCHM',
          '9400ZZTWWGT', '9400ZZTWWND', '9400ZZTWHRN', '9400ZZTWHDN', '9400ZZTWPYM',
          '9400ZZTWMDW', '9400ZZTWNSH', '9400ZZTWTYM', '9400ZZTWCCS', '9400ZZTWWHB',
          '9400ZZTWMST', '9400ZZTWWMS', '9400ZZTWSHM', '9400ZZTWNDP', '9400ZZTWPVL',
          '9400ZZTWBTN', '9400ZZTWFLE', '9400ZZTWLBT', '9400ZZTWSGF', '9400ZZTWIFD',
          '9400ZZTWWJM', '9400ZZTWJMD', '9400ZZTWHMT', '9400ZZTWMMT', '9400ZZTWCST',
          '9400ZZTWGHD', '9400ZZTWGHS', '9400ZZTWFLG', '9400ZZTWHPW', '9400ZZTWPLW',
          '9400ZZTWHBN', '9400ZZTWJRW', '9400ZZTWBDE', '9400ZZTWSIM', '9400ZZTWTYD',
          '9400ZZTWCHT', '9400ZZTWSSH',
        ],
        headways: [
          { startSec: 5.25 * 3600, endSec: 6.5 * 3600, headwaySec: 900 },
          { startSec: 6.5 * 3600, endSec: 20 * 3600, headwaySec: 720 },
          { startSec: 20 * 3600, endSec: 23.75 * 3600, headwaySec: 900 },
        ],
        phaseOffsetSec: 0,
      },
      {
        id: 'green-line',
        name: 'Green Line (Airport – South Hylton)',
        shortName: 'Green Line',
        color: '#008752',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZTWAPT', '9400ZZTWCTP', '9400ZZTWBKF', '9400ZZTWKSP', '9400ZZTWFDN',
          '9400ZZTWWBK', '9400ZZTWRGC', '9400ZZTWSGF', '9400ZZTWIFD', '9400ZZTWWJM',
          '9400ZZTWJMD', '9400ZZTWHMT', '9400ZZTWMMT', '9400ZZTWCST', '9400ZZTWGHD',
          '9400ZZTWGHS', '9400ZZTWFLG', '9400ZZTWHPW', '9400ZZTWPLW', '9400ZZTWFGT',
          '9400ZZTWBRW', '9400ZZTWEBN', '9400ZZTWSBN', '9400ZZTWSOL', '9400ZZTWSTP',
          '9400ZZTWSND', '9400ZZTWPRK', '9400ZZTWUNI', '9400ZZTWMFD', '9400ZZTWPLN',
          '9400ZZTWSHY',
        ],
        headways: [
          { startSec: 5.25 * 3600, endSec: 6.5 * 3600, headwaySec: 900 },
          { startSec: 6.5 * 3600, endSec: 20 * 3600, headwaySec: 720 },
          { startSec: 20 * 3600, endSec: 23.75 * 3600, headwaySec: 900 },
        ],
        phaseOffsetSec: 360,
      },
    ],
  },

  {
    id: 'sheffield-supertram',
    name: 'Sheffield Supertram',
    shortName: 'Supertram',
    city: 'Sheffield & Rotherham',
    region: 'South Yorkshire',
    operator: 'South Yorkshire Future Trams',
    mode: 'tram',
    color: '#0072CE',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [53.385, -1.435],
    zoom: 12.0,
    bounds: { minLat: 53.31, maxLat: 53.46, minLng: -1.55, maxLng: -1.32 },
    trackTypes: ['tram', 'light_rail'],
    allowSharedRail: true, // Tram-Train to Rotherham Parkgate
    cruiseMps: 9.8,
    stopPenaltySec: 34,
    lines: [
      {
        id: 'yellow',
        name: 'Yellow Route (Middlewood – Meadowhall)',
        shortName: 'Yellow',
        color: '#EAB308',
        textColor: '#111827',
        bidirectional: true,
        stops: [
          '9400ZZSYMID', '9400ZZSYLEP', '9400ZZSYHLP', '9400ZZSYHIL', '9400ZZSYBAM',
          '9400ZZSYLPH', '9400ZZSYINF', '9400ZZSYSHL', '9400ZZSYNET', '9400ZZSYUNI',
          '9400ZZSYWTS', '9400ZZSYCYH', '9400ZZSYCAT', '9400ZZSYCAS', '9400ZZSYFIZ',
          '9400ZZSYHYP', '9400ZZSYCIR', '9400ZZSYNUN', '9400ZZSYWBN', '9400ZZSYATT',
          '9400ZZSYDVS', '9400ZZSYVEN', '9400ZZSYCRB', '9400ZZSYMHS', '9400ZZSYMHI',
        ],
        headways: [
          { startSec: 5.5 * 3600, endSec: 7 * 3600, headwaySec: 900 },
          { startSec: 7 * 3600, endSec: 19 * 3600, headwaySec: 720 },
          { startSec: 19 * 3600, endSec: 23.75 * 3600, headwaySec: 1200 },
        ],
        phaseOffsetSec: 0,
      },
      {
        id: 'blue',
        name: 'Blue Route (Malin Bridge – Halfway)',
        shortName: 'Blue',
        color: '#0072CE',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZSYMAL', '9400ZZSYHIL', '9400ZZSYBAM', '9400ZZSYLPH', '9400ZZSYINF',
          '9400ZZSYSHL', '9400ZZSYNET', '9400ZZSYUNI', '9400ZZSYWTS', '9400ZZSYCYH',
          '9400ZZSYCAT', '9400ZZSYCAS', '9400ZZSYFIZ', '9400ZZSYSHU', '9400ZZSYGRC',
          '9400ZZSYPGC', '9400ZZSYPGR', '9400ZZSYABR', '9400ZZSYSPL', '9400ZZSYMRT',
          '9400ZZSYHOL', '9400ZZSYGLE', '9400ZZSYWTL', '9400ZZSYBRL', '9400ZZSYBMR',
          '9400ZZSYHAK', '9400ZZSYDON', '9400ZZSYMWY', '9400ZZSYCRY', '9400ZZSYDHL',
          '9400ZZSYWTR', '9400ZZSYWTF', '9400ZZSYHFW',
        ],
        headways: [
          { startSec: 5.5 * 3600, endSec: 7 * 3600, headwaySec: 900 },
          { startSec: 7 * 3600, endSec: 19 * 3600, headwaySec: 720 },
          { startSec: 19 * 3600, endSec: 23.75 * 3600, headwaySec: 1200 },
        ],
        phaseOffsetSec: 240,
      },
      {
        id: 'purple',
        name: 'Purple Route (Cathedral – Herdings Park)',
        shortName: 'Purple',
        color: '#7C3AED',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZSYCAT', '9400ZZSYCAS', '9400ZZSYFIZ', '9400ZZSYSHU', '9400ZZSYGRC',
          '9400ZZSYPGC', '9400ZZSYPGR', '9400ZZSYABR', '9400ZZSYSPL', '9400ZZSYMRT',
          '9400ZZSYHOL', '9400ZZSYGLE', '9400ZZSYHLR', '9400ZZSYHDP',
        ],
        headways: [
          { startSec: 6.5 * 3600, endSec: 19.5 * 3600, headwaySec: 1200 },
          { startSec: 19.5 * 3600, endSec: 23.25 * 3600, headwaySec: 1800 },
        ],
        phaseOffsetSec: 480,
      },
      {
        id: 'tram-train',
        name: 'Tram-Train (Cathedral – Rotherham Parkgate)',
        shortName: 'Tram-Train',
        color: '#1E293B',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZSYCAT', '9400ZZSYCAS', '9400ZZSYFIZ', '9400ZZSYHYP', '9400ZZSYCIR',
          '9400ZZSYNUN', '9400ZZSYWBN', '9400ZZSYATT', '9400ZZSYDVS', '9400ZZSYVEN',
          '9400ZZSYCRB', '9400ZZSYMHS', '9400ZZSYMAG', '9400ZZSYRTH', '9400ZZSYPAR',
        ],
        headways: [
          { startSec: 6 * 3600, endSec: 20 * 3600, headwaySec: 1200 },
          { startSec: 20 * 3600, endSec: 23.5 * 3600, headwaySec: 1800 },
        ],
        phaseOffsetSec: 600,
      },
    ],
  },

  {
    id: 'nottingham-net',
    name: 'Nottingham Express Transit',
    shortName: 'Nottingham NET',
    city: 'Nottingham',
    region: 'East Midlands',
    operator: 'NET Tram',
    mode: 'tram',
    color: '#0D9488',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [52.958, -1.182],
    zoom: 12.1,
    bounds: { minLat: 52.89, maxLat: 53.05, minLng: -1.28, maxLng: -1.12 },
    trackTypes: ['tram'],
    allowSharedRail: false,
    cruiseMps: 9.6,
    stopPenaltySec: 32,
    lines: [
      {
        id: 'net-line-1',
        name: 'Line 1 (Hucknall – Toton Lane)',
        shortName: 'Hucknall – Toton',
        color: '#0D9488',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZNOHKL', '9400ZZNOBTH', '9400ZZNOMRB', '9400ZZNOBWF', '9400ZZNOBWL',
          '9400ZZNOHBV', '9400ZZNODVL', '9400ZZNOBFD', '9400ZZNOWKS', '9400ZZNORDF',
          '9400ZZNOHGM', '9400ZZNOTFR', '9400ZZNOHSC', '9400ZZNONTU', '9400ZZNORYC',
          '9400ZZNOOMS', '9400ZZNOLCM', '9400ZZNONOT', '9400ZZNOMDW', '9400ZZNONGT',
          '9400ZZNOGRE', '9400ZZNOQMC', '9400ZZNOUNI', '9400ZZNOBLV', '9400ZZNOMID',
          '9400ZZNOBEE', '9400ZZNOCHL', '9400ZZNOHIG', '9400ZZNOCAT', '9400ZZNOBCL',
          '9400ZZNOESK', '9400ZZNOINH', '9400ZZNOTOT',
        ],
        headways: [
          { startSec: 5.75 * 3600, endSec: 7 * 3600, headwaySec: 600 },
          { startSec: 7 * 3600, endSec: 19 * 3600, headwaySec: 450 },
          { startSec: 19 * 3600, endSec: 24 * 3600, headwaySec: 720 },
        ],
        phaseOffsetSec: 0,
      },
      {
        id: 'net-line-2',
        name: 'Line 2 (Phoenix Park – Clifton South)',
        shortName: 'Phoenix – Clifton',
        color: '#16A34A',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZNOPHP', '9400ZZNOCDH', '9400ZZNOHBV', '9400ZZNODVL', '9400ZZNOBFD',
          '9400ZZNOWKS', '9400ZZNOSHN', '9400ZZNOBCF', '9400ZZNONLE', '9400ZZNOTFR',
          '9400ZZNOHSC', '9400ZZNONTU', '9400ZZNORYC', '9400ZZNOOMS', '9400ZZNOLCM',
          '9400ZZNONOT', '9400ZZNOQWK', '9400ZZNOMDE', '9400ZZNOWFV', '9400ZZNOWFL',
          '9400ZZNOCOM', '9400ZZNORUD', '9400ZZNOSCD', '9400ZZNORIV', '9400ZZNOCLC',
          '9400ZZNOHOL', '9400ZZNOSUM', '9400ZZNOCLS',
        ],
        headways: [
          { startSec: 5.75 * 3600, endSec: 7 * 3600, headwaySec: 600 },
          { startSec: 7 * 3600, endSec: 19 * 3600, headwaySec: 450 },
          { startSec: 19 * 3600, endSec: 24 * 3600, headwaySec: 720 },
        ],
        phaseOffsetSec: 225,
      },
    ],
  },

  {
    id: 'west-midlands-metro',
    name: 'West Midlands Metro',
    shortName: 'West Midlands',
    city: 'Birmingham & Wolverhampton',
    region: 'West Midlands',
    operator: 'Midland Metro Ltd',
    mode: 'tram',
    color: '#0284C7',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [52.530, -2.012],
    zoom: 11.7,
    bounds: { minLat: 52.45, maxLat: 52.60, minLng: -2.16, maxLng: -1.87 },
    trackTypes: ['tram', 'light_rail'],
    allowSharedRail: false,
    cruiseMps: 10.2,
    stopPenaltySec: 32,
    lines: [
      {
        id: 'wm-line-1',
        name: 'Line 1 (Edgbaston Village – Wolverhampton)',
        shortName: 'Line 1',
        color: '#0284C7',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZWMEDG', '9400ZZWMFW', '9400ZZWMBPL', '9400ZZWMCSQ', '9400ZZWMTOH',
          '9400ZZWMNWS', '9400ZZWMCOR', '9400ZZWMBUL', '9400ZZWMBS', '9400ZZWMST',
          '9400ZZWMJQ', '9400ZZWMSH', '9400ZZWMWI', '9400ZZWMBO', '9400ZZWMHA',
          '9400ZZWMKE', '9400ZZWMTR', '9400ZZWMWB', '9400ZZWMLR', '9400ZZWMDR',
          '9400ZZWMSG', '9400ZZWMBL', '9400ZZWMWW', '9400ZZWMWP', '9400ZZWMBR',
          '9400ZZWMLO', '9400ZZWMBI', '9400ZZWMCR', '9400ZZWMPR', '9400ZZWMRO',
          '9400ZZWMPI', '9400ZZWMWR',
        ],
        headways: [
          { startSec: 5 * 3600, endSec: 7 * 3600, headwaySec: 720 },
          { startSec: 7 * 3600, endSec: 19 * 3600, headwaySec: 420 },
          { startSec: 19 * 3600, endSec: 24.25 * 3600, headwaySec: 720 },
        ],
        phaseOffsetSec: 0,
      },
    ],
  },

  {
    id: 'edinburgh-trams',
    name: 'Edinburgh Trams',
    shortName: 'Edinburgh Trams',
    city: 'Edinburgh',
    region: 'Scotland',
    operator: 'Edinburgh Trams',
    mode: 'tram',
    color: '#C8102E',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [55.950, -3.260],
    zoom: 12.1,
    bounds: { minLat: 55.91, maxLat: 55.99, minLng: -3.39, maxLng: -3.14 },
    trackTypes: ['tram'],
    allowSharedRail: false,
    cruiseMps: 10.0,
    stopPenaltySec: 34,
    lines: [
      {
        id: 'edinburgh-t1',
        name: 'Edinburgh Airport – Newhaven',
        shortName: 'Airport – Newhaven',
        color: '#C8102E',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZEDAIR', '9400ZZEDING', '9400ZZEDGOG', '9400ZZEDGAT', '9400ZZEDGYL',
          '9400ZZEDPKC', '9400ZZEDPKS', '9400ZZEDBAN', '9400ZZEDSAU', '9400ZZEDBAL',
          '9400ZZEDMUR', '9400ZZEDHAY', '9400ZZEDSHA', '9400ZZEDPRS', '9400ZZEDSTA',
          '9400ZZTWWJU', '9400ZZTWWJT', '9400ZZTWWJS', '9400ZZTWWJR', '9400ZZTWWJQ',
          '9400ZZTWWJP', '9400ZZTWWJO', '9400ZZTWWJN',
        ],
        headways: [
          { startSec: 5.25 * 3600, endSec: 7 * 3600, headwaySec: 600 },
          { startSec: 7 * 3600, endSec: 19.5 * 3600, headwaySec: 420 },
          { startSec: 19.5 * 3600, endSec: 24.25 * 3600, headwaySec: 600 },
        ],
        phaseOffsetSec: 0,
      },
    ],
  },

  {
    id: 'blackpool-tramway',
    name: 'Blackpool Tramway',
    shortName: 'Blackpool',
    city: 'Blackpool & Fleetwood',
    region: 'North West England',
    operator: 'Blackpool Transport',
    mode: 'tram',
    color: '#7E22CE',
    textColor: '#FFFFFF',
    isLoop: false,
    center: [53.852, -3.040],
    zoom: 11.9,
    bounds: { minLat: 53.76, maxLat: 53.94, minLng: -3.08, maxLng: -2.99 },
    trackTypes: ['tram'],
    allowSharedRail: false,
    cruiseMps: 9.2,
    stopPenaltySec: 26,
    lines: [
      {
        id: 'bp-t1',
        name: 'T1 Coastal (Starr Gate – Fleetwood Ferry)',
        shortName: 'T1 Coastal',
        color: '#7E22CE',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZBPSRG', '9400ZZBPHRW', '9400ZZBPBUT', '9400ZZBPPLB', '9400ZZBPSHP',
          '9400ZZBPWTL', '9400ZZBPSTC', '9400ZZBPMCS', '9400ZZBPCLP', '9400ZZBPTOW',
          '9400ZZBPNPR', '9400ZZBPPLT', '9400ZZBPWTP', '9400ZZBPGNS', '9400ZZBPCLH',
          '9400ZZBPCBN', '9400ZZBPLWR', '9400ZZBPCVD', '9400ZZBPBSH', '9400ZZBPMDN',
          '9400ZZBPNBK', '9400ZZBPNBN', '9400ZZBPLBH', '9400ZZBPAHM', '9400ZZBPCLY',
          '9400ZZBPWST', '9400ZZBPTHG', '9400ZZBPRSB', '9400ZZBPRSC', '9400ZZBPRSQ',
          '9400ZZBPBWR', '9400ZZBPHFD', '9400ZZBPLDL', '9400ZZBPSLY', '9400ZZBPFMW',
          '9400ZZBPPRT', '9400ZZBPVTA', '9400ZZBPFWF',
        ],
        headways: [
          { startSec: 5.5 * 3600, endSec: 7.5 * 3600, headwaySec: 900 },
          { startSec: 7.5 * 3600, endSec: 19 * 3600, headwaySec: 600 },
          { startSec: 19 * 3600, endSec: 23.75 * 3600, headwaySec: 900 },
        ],
        phaseOffsetSec: 0,
      },
      {
        id: 'bp-t2',
        name: 'T2 North Station (Starr Gate – North Station)',
        shortName: 'T2 North Stn',
        color: '#0D9488',
        textColor: '#FFFFFF',
        bidirectional: true,
        stops: [
          '9400ZZBPSRG', '9400ZZBPHRW', '9400ZZBPBUT', '9400ZZBPPLB', '9400ZZBPSHP',
          '9400ZZBPWTL', '9400ZZBPSTC', '9400ZZBPMCS', '9400ZZBPCLP', '9400ZZBPTOW',
          '9400ZZBPNPR', '9400ZZBPTAL', '9400ZZBPNRS',
        ],
        headways: [
          { startSec: 7 * 3600, endSec: 20 * 3600, headwaySec: 900 },
        ],
        phaseOffsetSec: 300,
      },
    ],
  },
];

// ============================================================================
// BUILDER MAIN
// ============================================================================

async function main() {
  console.log('=== Building Unified UK Urban Metro & Tram Systems (9 UK networks) ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const naptan = await loadNaptan940();
  console.log(`Loaded ${naptan.size} active NaPTAN 940 metro/tram parent stations.`);

  const systems = [];
  const allStations = [];
  const allLines = [];
  const allVariants = [];
  const allTrips = [];
  const stationMap = new Map();
  let tripCounter = 1;

  function registerStation(systemId, st, lineId) {
    const key = `${systemId}:${st.id}`;
    let existing = stationMap.get(key);
    if (!existing) {
      existing = {
        id: key,
        naptanId: st.id,
        systemId,
        name: st.name,
        lat: Number(st.lat.toFixed(5)),
        lng: Number(st.lng.toFixed(5)),
        lines: [],
      };
      stationMap.set(key, existing);
      allStations.push(existing);
    }
    if (!existing.lines.includes(lineId)) {
      existing.lines.push(lineId);
    }
    return existing;
  }

  // 1. Build the 7 Regional UK Systems (NaPTAN + OSM track tiles)
  for (const spec of REGIONAL_SYSTEM_SPECS) {
    console.log(`\n[${spec.name}] Building OSM track graph...`);
    const graph = buildCityTrackGraph(spec.bounds, spec.trackTypes, spec.allowSharedRail);
    let sysRouted = 0;
    let sysFallback = 0;
    let sysTrackM = 0;
    let sysTripCount = 0;
    const sysStationIds = new Set();

    for (const lineSpec of spec.lines) {
      const stopObjs = [];
      for (const atco of lineSpec.stops) {
        const st = naptan.get(atco);
        if (!st) {
          throw new Error(`Missing NaPTAN station ${atco} in ${spec.id}/${lineSpec.id}`);
        }
        const reg = registerStation(spec.id, st, `${spec.id}:${lineSpec.id}`);
        sysStationIds.add(reg.id);
        stopObjs.push(reg);
      }

      const fullLineId = `${spec.id}:${lineSpec.id}`;
      allLines.push({
        id: fullLineId,
        systemId: spec.id,
        name: lineSpec.name,
        shortName: lineSpec.shortName,
        color: lineSpec.color,
        textColor: lineSpec.textColor,
        isLoop: Boolean(lineSpec.isLoop),
      });

      const directions = lineSpec.bidirectional
        ? [
            { suffix: 'out', dirLabel: `${stopObjs[0].name} → ${stopObjs[stopObjs.length - 1].name}`, stops: stopObjs, phase: lineSpec.phaseOffsetSec },
            { suffix: 'in', dirLabel: `${stopObjs[stopObjs.length - 1].name} → ${stopObjs[0].name}`, stops: [...stopObjs].reverse(), phase: lineSpec.phaseOffsetSec + 180 },
          ]
        : [
            { suffix: 'loop', dirLabel: lineSpec.direction || lineSpec.shortName, stops: stopObjs, phase: lineSpec.phaseOffsetSec },
          ];

      for (const dir of directions) {
        const geom = buildVariantGeometry(dir.stops, graph);
        sysRouted += geom.routedHops;
        sysFallback += geom.fallbackHops;
        if (dir.suffix === 'out' || dir.suffix === 'loop') sysTrackM += geom.lengthM;

        const varId = `${fullLineId}:${dir.suffix}`;
        allVariants.push({
          id: varId,
          systemId: spec.id,
          lineId: fullLineId,
          direction: dir.dirLabel,
          originName: dir.stops[0].name,
          destName: dir.stops[dir.stops.length - 1].name,
          stopIds: dir.stops.map((s) => s.id),
          stopNames: dir.stops.map((s) => s.name),
          stopDistM: geom.stopDistM,
          lengthM: geom.lengthM,
          path: geom.path,
        });

        const stopOffsets = buildStopOffsetsSec(geom.stopDistM, spec.cruiseMps, spec.stopPenaltySec);
        const totalDur = stopOffsets[stopOffsets.length - 1];
        const deps = generateDepartures(lineSpec.headways, dir.phase);
        for (const depSec of deps) {
          const arrSec = depSec + totalDur;
          allTrips.push([
            `m${tripCounter++}`,
            spec.id,
            fullLineId,
            varId,
            depSec,
            arrSec,
            stopOffsets,
          ]);
          sysTripCount++;
        }
      }
    }

    const totalHops = sysRouted + sysFallback;
    const snapPct = totalHops > 0 ? ((sysRouted / totalHops) * 100).toFixed(1) : '0.0';
    console.log(
      `  ✓ ${spec.name}: ${sysStationIds.size} stations, ${(sysTrackM / 1000).toFixed(1)} km routed, ${sysRouted}/${totalHops} hops snapped (${snapPct}%), ${sysTripCount} trips`
    );

    systems.push({
      id: spec.id,
      name: spec.name,
      shortName: spec.shortName,
      city: spec.city,
      region: spec.region,
      operator: spec.operator,
      mode: spec.mode,
      color: spec.color,
      textColor: spec.textColor,
      isLoop: spec.isLoop,
      center: spec.center,
      zoom: spec.zoom,
      stationCount: sysStationIds.size,
      lineCount: spec.lines.length,
      trackKm: Number((sysTrackM / 1000).toFixed(1)),
      tripCount: sysTripCount,
      source: 'DfT NaPTAN 940 · Geofabrik UK OpenStreetMap',
    });
  }

  // 2. Build the 2 TfL Rapid Transit Systems (London DLR & London Trams / Tramlink)
  const TFL_SYSTEM_SPECS = [
    {
      id: 'london-dlr',
      tflLineId: 'dlr',
      name: 'London DLR',
      shortName: 'DLR',
      city: 'East & South East London',
      region: 'Greater London',
      operator: 'Transport for London (KeolisAmey)',
      mode: 'light_rail',
      color: '#00AFAD',
      textColor: '#FFFFFF',
      isLoop: false,
      center: [51.508, 0.008],
      zoom: 12.1,
      bounds: { minLat: 51.45, maxLat: 51.56, minLng: -0.11, maxLng: 0.10 },
      trackTypes: ['light_rail'],
      allowSharedRail: true,
      cruiseMps: 11.8,
      stopPenaltySec: 32,
      headways: [
        { startSec: 5.5 * 3600, endSec: 7 * 3600, headwaySec: 600 },
        { startSec: 7 * 3600, endSec: 19.5 * 3600, headwaySec: 420 },
        { startSec: 19.5 * 3600, endSec: 24.5 * 3600, headwaySec: 600 },
      ],
    },
    {
      id: 'london-trams',
      tflLineId: 'tram',
      name: 'London Trams (Tramlink)',
      shortName: 'London Trams',
      city: 'Croydon & South London',
      region: 'Greater London',
      operator: 'Transport for London',
      mode: 'tram',
      color: '#65A30D',
      textColor: '#FFFFFF',
      isLoop: true,
      center: [51.384, -0.095],
      zoom: 12.2,
      bounds: { minLat: 51.33, maxLat: 51.44, minLng: -0.23, maxLng: 0.03 },
      trackTypes: ['tram'],
      allowSharedRail: false,
      cruiseMps: 9.5,
      stopPenaltySec: 30,
      headways: [
        { startSec: 5.25 * 3600, endSec: 7 * 3600, headwaySec: 720 },
        { startSec: 7 * 3600, endSec: 19.5 * 3600, headwaySec: 480 },
        { startSec: 19.5 * 3600, endSec: 24.25 * 3600, headwaySec: 720 },
      ],
    },
  ];

  for (const spec of TFL_SYSTEM_SPECS) {
    console.log(`\n[${spec.name}] Fetching TfL Route Sequence & building OSM track graph...`);
    const tfl = await fetchCachedJson(`https://api.tfl.gov.uk/Line/${spec.tflLineId}/Route/Sequence/all`);
    const graph = buildCityTrackGraph(spec.bounds, spec.trackTypes, spec.allowSharedRail);

    const tflStationsById = new Map();
    const indexTflStop = (s) => {
      const sid = s.stationId || s.naptanId || s.id;
      if (!sid || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return;
      const rec = {
        id: sid,
        name: cleanStopName(s.name),
        lat: s.lat,
        lng: s.lon,
      };
      if (!tflStationsById.has(sid)) tflStationsById.set(sid, rec);
      if (s.id && !tflStationsById.has(s.id)) tflStationsById.set(s.id, rec);
      if (s.icsId && !tflStationsById.has(s.icsId)) tflStationsById.set(s.icsId, rec);
    };
    for (const s of tfl.stations || []) indexTflStop(s);
    for (const seq of tfl.stopPointSequences || []) {
      for (const sp of seq.stopPoint || []) indexTflStop(sp);
    }

    const fullLineId = `${spec.id}:${spec.tflLineId}`;
    allLines.push({
      id: fullLineId,
      systemId: spec.id,
      name: spec.name,
      shortName: spec.shortName,
      color: spec.color,
      textColor: spec.textColor,
      isLoop: spec.isLoop,
    });

    let sysRouted = 0;
    let sysFallback = 0;
    let sysTrackM = 0;
    let sysTripCount = 0;
    const sysStationIds = new Set();
    const seenPairs = new Set();

    const routes = tfl.orderedLineRoutes || [];
    for (let rIdx = 0; rIdx < routes.length; rIdx++) {
      const seq = routes[rIdx];
      const stopObjs = [];
      for (const nid of seq.naptanIds || []) {
        const st = tflStationsById.get(nid);
        if (!st) continue;
        const reg = registerStation(spec.id, st, fullLineId);
        sysStationIds.add(reg.id);
        stopObjs.push(reg);
      }
      if (stopObjs.length < 2) continue;

      const geom = buildVariantGeometry(stopObjs, graph);
      sysRouted += geom.routedHops;
      sysFallback += geom.fallbackHops;

      // Count undirected track length once per corridor pair
      const pairKey = [stopObjs[0].naptanId, stopObjs[stopObjs.length - 1].naptanId].sort().join('_');
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        sysTrackM += geom.lengthM;
      }

      const varId = `${fullLineId}:v${rIdx + 1}`;
      const dirLabel = decodeHtml(seq.name || `${stopObjs[0].name} → ${stopObjs[stopObjs.length - 1].name}`);
      allVariants.push({
        id: varId,
        systemId: spec.id,
        lineId: fullLineId,
        direction: dirLabel,
        originName: stopObjs[0].name,
        destName: stopObjs[stopObjs.length - 1].name,
        stopIds: stopObjs.map((s) => s.id),
        stopNames: stopObjs.map((s) => s.name),
        stopDistM: geom.stopDistM,
        lengthM: geom.lengthM,
        path: geom.path,
      });

      const stopOffsets = buildStopOffsetsSec(geom.stopDistM, spec.cruiseMps, spec.stopPenaltySec);
      const totalDur = stopOffsets[stopOffsets.length - 1];
      const deps = generateDepartures(spec.headways, rIdx * 95);
      for (const depSec of deps) {
        allTrips.push([
          `m${tripCounter++}`,
          spec.id,
          fullLineId,
          varId,
          depSec,
          depSec + totalDur,
          stopOffsets,
        ]);
        sysTripCount++;
      }
    }

    const totalHops = sysRouted + sysFallback;
    const snapPct = totalHops > 0 ? ((sysRouted / totalHops) * 100).toFixed(1) : '0.0';
    console.log(
      `  ✓ ${spec.name}: ${sysStationIds.size} stations, ${routes.length} routes, ${(sysTrackM / 1000).toFixed(1)} km routed, ${sysRouted}/${totalHops} hops snapped (${snapPct}%), ${sysTripCount} trips`
    );

    systems.push({
      id: spec.id,
      name: spec.name,
      shortName: spec.shortName,
      city: spec.city,
      region: spec.region,
      operator: spec.operator,
      mode: spec.mode,
      color: spec.color,
      textColor: spec.textColor,
      isLoop: spec.isLoop,
      center: spec.center,
      zoom: spec.zoom,
      stationCount: sysStationIds.size,
      lineCount: 1,
      trackKm: Number((sysTrackM / 1000).toFixed(1)),
      tripCount: sysTripCount,
      source: 'TfL Unified API · Geofabrik UK OpenStreetMap',
    });
  }

  // Sort trips by departure time
  allTrips.sort((a, b) => a[4] - b[4]);

  const totalTrackKm = Number(systems.reduce((acc, s) => acc + s.trackKm, 0).toFixed(1));
  const networkPayload = {
    generatedAt: new Date().toISOString(),
    source: 'DfT NaPTAN 940 · TfL Unified API · Geofabrik UK OpenStreetMap (ODbL)',
    summary: {
      systemCount: systems.length,
      stationCount: allStations.length,
      lineCount: allLines.length,
      variantCount: allVariants.length,
      totalTrackKm,
      tripCount: allTrips.length,
    },
    systems,
    lines: allLines,
    stations: allStations,
    variants: allVariants,
  };

  const schedulePayload = {
    generatedAt: new Date().toISOString(),
    tripCount: allTrips.length,
    tupleSchema: ['id', 'systemId', 'lineId', 'variantId', 'depSec', 'arrSec', 'stopOffsets'],
    trips: allTrips,
  };

  const netGz = zlib.gzipSync(JSON.stringify(networkPayload), { level: 9 });
  const schedGz = zlib.gzipSync(JSON.stringify(schedulePayload), { level: 9 });
  fs.writeFileSync(path.join(OUT_DIR, 'network.json.gz'), netGz);
  fs.writeFileSync(path.join(OUT_DIR, 'schedule.json.gz'), schedGz);

  console.log('\n=== SUMMARY ===');
  console.log(`Systems : ${systems.length}`);
  console.log(`Stations: ${allStations.length}`);
  console.log(`Lines   : ${allLines.length}`);
  console.log(`Variants: ${allVariants.length}`);
  console.log(`Track km: ${totalTrackKm} km`);
  console.log(`Trips   : ${allTrips.length}`);
  console.log(`network.json.gz  : ${(netGz.length / 1024).toFixed(1)} KB`);
  console.log(`schedule.json.gz : ${(schedGz.length / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
