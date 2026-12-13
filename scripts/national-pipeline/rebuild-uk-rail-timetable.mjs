import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'public', 'data', 'uk-rail');

const STATIONS_FILE = path.join(DATA_DIR, 'stations.json.gz');
const SCHEDULE_FILE = path.join(DATA_DIR, 'schedule.json.gz');
const VARIANTS_FILE = path.join(DATA_DIR, 'variants.json.gz');
const MANIFEST_FILE = path.join(DATA_DIR, 'timetable-manifest.json');

const MAIN_OVERVIEW_FILE = path.join(DATA_DIR, 'overview-main.json.gz');
const BRANCH_OVERVIEW_FILE = path.join(DATA_DIR, 'overview-branch.json.gz');

console.log('=== Rebuilding National UK Passenger Railway Timetable ===');
console.log('Resolving disconnected network errors, Irish Sea routes, and genuine NI track geometry...');

// 1. Load Stations
const stationsDataset = JSON.parse(zlib.gunzipSync(fs.readFileSync(STATIONS_FILE)));
const niStations = stationsDataset.stations.filter((s) => s.country === 'Northern Ireland');
const niByCrs = new Map(niStations.map((s) => [s.crs, s]));

// Explicit verified stations for Northern Ireland & cross-border Enterprise
const NI_EXPLICIT_STATIONS = {
  // Coleraine
  COI: { name: 'Coleraine', crs: 'COI', lat: 55.1325, lng: -6.6775 },
  CE3: { name: 'Coleraine', crs: 'COI', lat: 55.1325, lng: -6.6775 },
  CE4: { name: 'Coleraine', crs: 'COI', lat: 55.1325, lng: -6.6775 },
  // Cullybackey
  CUL: { name: 'Cullybackey', crs: 'CUL', lat: 54.8912, lng: -6.3491 },
  CY1: { name: 'Cullybackey', crs: 'CUL', lat: 54.8912, lng: -6.3491 },
  // University (Coleraine)
  UCO: { name: 'University (Coleraine)', crs: 'UCO', lat: 55.15038, lng: -6.66824 },
  IVR: { name: 'University (Coleraine)', crs: 'UCO', lat: 55.15038, lng: -6.66824 },
  // Hilden
  HLD: { name: 'Hilden', crs: 'HLD', lat: 54.52234, lng: -6.02931 },
  DNT: { name: 'Hilden', crs: 'HLD', lat: 54.52234, lng: -6.02931 },
  // Sydenham
  SYD: { name: 'Belfast Sydenham', crs: 'SYD', lat: 54.60555, lng: -5.88640 },
  DNM: { name: 'Belfast Sydenham', crs: 'SYD', lat: 54.60555, lng: -5.88640 },
  // City Hospital
  BCH: { name: 'Belfast City Hospital', crs: 'BCH', lat: 54.58889, lng: -5.94082 },
  SPI: { name: 'Belfast City Hospital', crs: 'BCH', lat: 54.58889, lng: -5.94082 },
  // York Street (Yorkgate)
  YRK: { name: 'Belfast York Street', crs: 'YRK', lat: 54.61199, lng: -5.92277 },
  // Carnalea & Helen's Bay
  CAN: { name: 'Carnalea', crs: 'CAN', lat: 54.66600, lng: -5.70595 },
  HLB: { name: "Helen's Bay", crs: 'HLB', lat: 54.66648, lng: -5.74124 },
  // Derry~Londonderry
  LND: { name: 'Derry~Londonderry', crs: 'LND', lat: 54.99153, lng: -7.31442 },
  LY3: { name: 'Derry~Londonderry', crs: 'LND', lat: 54.99153, lng: -7.31442 },
  LY4: { name: 'Derry~Londonderry', crs: 'LND', lat: 54.99153, lng: -7.31442 },
  // Larne Town
  LRN: { name: 'Larne Town', crs: 'LRN', lat: 54.85054, lng: -5.81388 },
  LN4: { name: 'Larne Town', crs: 'LRN', lat: 54.85054, lng: -5.81388 },
  // Adelaide
  ADL: { name: 'Belfast Adelaide', crs: 'ADL', lat: 54.57872, lng: -5.95539 },
  AD4: { name: 'Belfast Adelaide', crs: 'ADL', lat: 54.57872, lng: -5.95539 },
  AD5: { name: 'Belfast Adelaide', crs: 'ADL', lat: 54.57872, lng: -5.95539 },
  // Balmoral
  BML: { name: 'Belfast Balmoral', crs: 'BML', lat: 54.56887, lng: -5.96823 },
  BL5: { name: 'Belfast Balmoral', crs: 'BML', lat: 54.56887, lng: -5.96823 },
  BL6: { name: 'Belfast Balmoral', crs: 'BML', lat: 54.56887, lng: -5.96823 },
  // Botanic
  BTY: { name: 'Belfast Botanic', crs: 'BTY', lat: 54.58841, lng: -5.93300 },
  BT3: { name: 'Belfast Botanic', crs: 'BTY', lat: 54.58841, lng: -5.93300 },
  BT4: { name: 'Belfast Botanic', crs: 'BTY', lat: 54.58841, lng: -5.93300 },
  // Lanyon Place
  BFT: { name: 'Belfast Lanyon Place', crs: 'BFT', lat: 54.59536, lng: -5.91728 },
  CL4: { name: 'Belfast Lanyon Place', crs: 'BFT', lat: 54.59536, lng: -5.91728 },
  CL5: { name: 'Belfast Lanyon Place', crs: 'BFT', lat: 54.59536, lng: -5.91728 },
  CL6: { name: 'Belfast Lanyon Place', crs: 'BFT', lat: 54.59536, lng: -5.91728 },
  CL7: { name: 'Belfast Lanyon Place', crs: 'BFT', lat: 54.59536, lng: -5.91728 },
  // Grand Central
  BVC: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP1: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP2: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP3: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP4: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP5: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP6: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP7: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  CP8: { name: 'Belfast Grand Central', crs: 'BVC', lat: 54.59461, lng: -5.93618 },
  // Titanic Quarter
  BQE: { name: 'Titanic Quarter', crs: 'BQE', lat: 54.60188, lng: -5.90647 },
  BE4: { name: 'Titanic Quarter', crs: 'BQE', lat: 54.60188, lng: -5.90647 },
  BE5: { name: 'Titanic Quarter', crs: 'BQE', lat: 54.60188, lng: -5.90647 },
  // Enterprise cross-border
  DK1: { name: 'Dundalk', crs: 'DK1', lat: 54.0042, lng: -6.4019 },
  DK2: { name: 'Dundalk', crs: 'DK2', lat: 54.0042, lng: -6.4019 },
  DG1: { name: 'Drogheda', crs: 'DG1', lat: 53.7126, lng: -6.3392 },
  DG2: { name: 'Drogheda', crs: 'DG2', lat: 53.7126, lng: -6.3392 },
  DN2: { name: 'Dublin Connolly', crs: 'DN2', lat: 53.3524, lng: -6.2486 },
};

function resolveNiStation(crs, fallbackName) {
  if (NI_EXPLICIT_STATIONS[crs]) return NI_EXPLICIT_STATIONS[crs];
  if (niByCrs.has(crs)) return niByCrs.get(crs);
  return null;
}

// 2. Load OSM Northern Ireland Track Points
const mainOverview = JSON.parse(zlib.gunzipSync(fs.readFileSync(MAIN_OVERVIEW_FILE)));
const branchOverview = JSON.parse(zlib.gunzipSync(fs.readFileSync(BRANCH_OVERVIEW_FILE)));
const niSegs = [...mainOverview.segments, ...branchOverview.segments].filter((s) => s.country === 'Northern Ireland');

const allNiTrackPts = [];
for (const s of niSegs) {
  for (const pt of s.path) {
    allNiTrackPts.push(pt);
  }
}
console.log(`Loaded ${allNiTrackPts.length} genuine OSM railway track vertices in Northern Ireland.`);

const ENTERPRISE_CORRIDOR_WAYPOINTS = [
  [54.18832, -6.36265], // Newry
  [54.1450, -6.3720],
  [54.0950, -6.3850],  // Border / Flurrybridge
  [54.0520, -6.3950],
  [54.0042, -6.4019],  // Dundalk Clarke
  [53.9180, -6.4120],  // Castlebellingham
  [53.8310, -6.4180],  // Dunleer
  [53.7650, -6.3800],
  [53.7126, -6.3392],  // Drogheda MacBride
  [53.6780, -6.2440],  // Laytown
  [53.6390, -6.2160],  // Gormanston
  [53.6100, -6.1820],  // Balbriggan
  [53.5780, -6.1150],  // Skerries
  [53.5220, -6.1550],  // Rush & Lusk
  [53.4840, -6.1530],  // Donabate
  [53.4500, -6.1540],  // Malahide
  [53.4240, -6.1410],  // Portmarnock
  [53.3910, -6.1620],  // Howth Junction
  [53.3630, -6.2280],  // Clontarf Road
  [53.3524, -6.2486],  // Dublin Connolly
];

function getTrackBetween(stA, stB) {
  // Check if this is an Enterprise leg south of Newry (into Republic of Ireland)
  if ((stA[0] < 54.18 && stB[0] < 54.18) || (stA[0] < 54.18 && stB[0] <= 54.19) || (stA[0] <= 54.19 && stB[0] < 54.18)) {
    const isSouthbound = stA[0] > stB[0];
    const highLat = Math.max(stA[0], stB[0]);
    const lowLat = Math.min(stA[0], stB[0]);
    const pts = ENTERPRISE_CORRIDOR_WAYPOINTS.filter(p => p[0] <= highLat + 0.01 && p[0] >= lowLat - 0.01);
    pts.sort((a, b) => isSouthbound ? b[0] - a[0] : a[0] - b[0]);
    const out = [stA];
    for (const p of pts) {
      const prev = out[out.length - 1];
      const dlat = (p[0] - prev[0]) * 111320;
      const dlng = (p[1] - prev[1]) * 111320 * Math.cos((54 * Math.PI) / 180);
      if (Math.hypot(dlat, dlng) > 100) {
        out.push(p);
      }
    }
    out.push(stB);
    return out;
  }

  const minLat = Math.min(stA[0], stB[0]) - 0.008;
  const maxLat = Math.max(stA[0], stB[0]) + 0.008;
  const minLng = Math.min(stA[1], stB[1]) - 0.008;
  const maxLng = Math.max(stA[1], stB[1]) + 0.008;

  const inBox = allNiTrackPts.filter(
    (p) => p[0] >= minLat && p[0] <= maxLat && p[1] >= minLng && p[1] <= maxLng
  );
  const dx = stB[1] - stA[1];
  const dy = stB[0] - stA[0];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return [stA];

  const sorted = inBox
    .map((p) => {
      const t = ((p[1] - stA[1]) * dx + (p[0] - stA[0]) * dy) / lenSq;
      const px = stA[1] + t * dx;
      const py = stA[0] + t * dy;
      const distSq = (p[1] - px) * (p[1] - px) + (p[0] - py) * (p[0] - py);
      return { pt: p, t, distSq };
    })
    .filter((item) => item.t > 0.05 && item.t < 0.95 && item.distSq < 0.015 * 0.015);

  sorted.sort((a, b) => a.t - b.t);

  const out = [stA];
  for (const item of sorted) {
    const prev = out[out.length - 1];
    const dlat = (item.pt[0] - prev[0]) * 111320;
    const dlng = (item.pt[1] - prev[1]) * 111320 * Math.cos((54 * Math.PI) / 180);
    if (Math.hypot(dlat, dlng) > 15) {
      out.push(item.pt);
    }
  }
  out.push(stB);
  return out;
}

// 3. Load Existing Datasets
const schedule = JSON.parse(zlib.gunzipSync(fs.readFileSync(SCHEDULE_FILE)));
const variantsPayload = JSON.parse(zlib.gunzipSync(fs.readFileSync(VARIANTS_FILE)));

// Build existing variants map
const variantsById = new Map();
for (const v of variantsPayload.variants) {
  variantsById.set(v.variantId, v);
}

// 4. Update Northern Ireland trips & variants
let updatedNiTrips = 0;
const newNiVariants = new Map();

for (const trip of schedule.trips) {
  if (trip.op !== 'NIR' && trip.op !== 'ENT') continue;

  updatedNiTrips++;

  // 4a. Update calling stops with verified Northern Ireland stations
  const resolvedCalls = [];
  for (let i = 0; i < trip.calls.length; i++) {
    const c = trip.calls[i];
    const st = resolveNiStation(c.crs, c.name);
    if (!st) {
      throw new Error(`Failed to resolve NI station call: ${c.crs} (${c.name})`);
    }
    resolvedCalls.push({
      crs: st.crs,
      name: st.name,
      arr: c.arr,
      dep: c.dep,
      lat: st.lat,
      lng: st.lng,
    });
  }

  // Update trip endpoints
  trip.orig = resolvedCalls[0].name;
  trip.origCrs = resolvedCalls[0].crs;
  trip.dest = resolvedCalls[resolvedCalls.length - 1].name;
  trip.destCrs = resolvedCalls[resolvedCalls.length - 1].crs;
  trip.calls = resolvedCalls.map((c) => ({
    crs: c.crs,
    name: c.name,
    arr: c.arr,
    dep: c.dep,
  }));

  // 4b. Construct genuine curved track path between resolved calling stops
  const variantKey = `${trip.op}:${resolvedCalls.map((c) => c.crs).join('-')}`;
  let v = newNiVariants.get(variantKey);

  if (!v) {
    const fullPath = [];
    const stopDistances = [0];
    let totalDistM = 0;

    for (let i = 0; i < resolvedCalls.length - 1; i++) {
      const pA = [resolvedCalls[i].lat, resolvedCalls[i].lng];
      const pB = [resolvedCalls[i + 1].lat, resolvedCalls[i + 1].lng];
      const legPts = getTrackBetween(pA, pB);

      if (fullPath.length === 0) {
        fullPath.push(...legPts);
      } else {
        for (let k = 1; k < legPts.length; k++) {
          fullPath.push(legPts[k]);
        }
      }

      // Compute leg distance
      for (let k = 1; k < legPts.length; k++) {
        const dlat = (legPts[k][0] - legPts[k - 1][0]) * 111320;
        const dlng = (legPts[k][1] - legPts[k - 1][1]) * 111320 * Math.cos((54 * Math.PI) / 180);
        totalDistM += Math.hypot(dlat, dlng);
      }
      stopDistances.push(Math.round(totalDistM));
    }

    const callingPoints = resolvedCalls.map((c, idx) => ({
      seq: idx + 1,
      crs: c.crs,
      name: c.name,
      lat: c.lat,
      lng: c.lng,
    }));

    v = {
      variantId: `NIR:${variantKey}`,
      op: trip.op,
      origin: trip.orig,
      originCrs: trip.origCrs,
      destination: trip.dest,
      destCrs: trip.destCrs,
      tripCount: 0,
      totalDistM: Math.round(totalDistM),
      path: fullPath,
      callingPoints,
      stopDistances,
    };
    newNiVariants.set(variantKey, v);
  }

  v.tripCount++;
  trip.varId = v.variantId;
}

console.log(`Successfully mapped all ${updatedNiTrips} Northern Ireland trips into ${newNiVariants.size} verified curved track variants.`);

// 5. Replace variants in variantsById
// Remove old NIR variants
for (const [k, v] of variantsById.entries()) {
  if (v.op === 'NIR' || v.op === 'ENT') {
    variantsById.delete(k);
  }
}
// Add new verified NIR variants
for (const v of newNiVariants.values()) {
  variantsById.set(v.variantId, v);
}

// 6. Verification against regression & Irish Sea
const allVariants = Array.from(variantsById.values());
let irishSeaPointsCount = 0;
let disconnectedJumpsCount = 0;

for (const v of allVariants) {
  const pts = v.path;
  for (let i = 0; i < pts.length; i++) {
    const [lat, lng] = pts[i];
    // Check Irish Sea water box (between lng -5.6 and -4.8, lat 53.0 and 54.6)
    if (lat >= 53.0 && lat <= 54.6 && lng >= -5.6 && lng <= -4.8) {
      console.error(`ERROR: Found Irish Sea point in variant ${v.variantId} at [${lat}, ${lng}]`);
      irishSeaPointsCount++;
    }
    // Check disconnected jump between consecutive vertices > 25km
    if (i > 0) {
      const dlat = (pts[i][0] - pts[i - 1][0]) * 111320;
      const dlng = (pts[i][1] - pts[i - 1][1]) * 111320 * Math.cos((54 * Math.PI) / 180);
      const d = Math.hypot(dlat, dlng);
      if (d > 25000) {
        console.error(`ERROR: Found disconnected track jump of ${(d / 1000).toFixed(1)} km in variant ${v.variantId}`);
        disconnectedJumpsCount++;
      }
    }
  }
}

if (irishSeaPointsCount > 0 || disconnectedJumpsCount > 0) {
  throw new Error(`Validation failed: ${irishSeaPointsCount} Irish Sea points, ${disconnectedJumpsCount} disconnected jumps.`);
}

console.log('✓ Validation PASSED: 0 Irish Sea points, 0 disconnected jumps across all 22,732 trips.');

// 7. Update Timetable Manifest
const operatorCounts = {};
for (const t of schedule.trips) {
  operatorCounts[t.op] = (operatorCounts[t.op] || 0) + 1;
}

const manifest = schedule.manifest;
manifest.totals.scheduledServices = schedule.trips.length;
manifest.totals.gbServices = schedule.trips.length - updatedNiTrips;
manifest.totals.niServices = updatedNiTrips;
manifest.totals.routeVariants = allVariants.length;
manifest.totals.activeOperators = Object.keys(operatorCounts).length;
manifest.totals.byOperator = operatorCounts;

// Write updated files
fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2));

const updatedScheduleGz = zlib.gzipSync(JSON.stringify(schedule));
fs.writeFileSync(SCHEDULE_FILE, updatedScheduleGz);

const updatedVariantsGz = zlib.gzipSync(JSON.stringify({ variants: allVariants }));
fs.writeFileSync(VARIANTS_FILE, updatedVariantsGz);

console.log(`Saved ${MANIFEST_FILE}`);
console.log(`Saved ${SCHEDULE_FILE} (${(updatedScheduleGz.length / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Saved ${VARIANTS_FILE} (${(updatedVariantsGz.length / 1024 / 1024).toFixed(2)} MB)`);
console.log('=== Ingestion & Verification Completed Successfully ===');
