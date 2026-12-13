import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { extractOdsContentXml, parseOdsSheets } from './odsParser.mjs';

const ROOT_DIR = process.cwd();
const CACHE_DIR = path.join(ROOT_DIR, '.cache', 'national-sources', 'uk-stations');
const ORR_ODS_PATH = path.join(CACHE_DIR, 'orr-table-1410.ods');
const NAPTAN_CSV_PATH = path.join(CACHE_DIR, 'naptan-rly-stops.csv');
const NI_STATIONS_CSV_PATH = path.join(CACHE_DIR, 'ni-rail-stations.csv');
const NI_HALTS_CSV_PATH = path.join(CACHE_DIR, 'ni-rail-halts.csv');

const OUT_FILE = path.join(ROOT_DIR, 'public', 'data', 'uk-rail', 'stations.json.gz');
const AUDIT_FILE = path.join(ROOT_DIR, 'public', 'data', 'uk-rail', 'stations-audit.json');
const RAIL_TILES_DIR = path.join(ROOT_DIR, 'public', 'data', 'uk-rail', 'tiles');

// Known NIR 3-letter codes for Northern Ireland Railways stations
const NIR_CRS_CODES = {
  'BELFAST - EUROPA/GVS': 'BVC',
  'BELFAST - BOTANIC RAIL STATION': 'BTY',
  'BELFAST - CENTRAL RAIL STATION': 'BFT',
  'BELFAST - YORKGATE RAIL STATION': 'YRK',
  'JORDANSTOWN RAIL STATION': 'JOR',
  'GREENISLAND RAIL STATION': 'GRI',
  'CARRICKFERGUS RAIL STATION': 'CAK',
  'LARNE RAIL STATION': 'LRN',
  'LARNE HARBOUR RAIL STATION': 'LRH',
  'LISBURN RAIL STATION': 'LIS',
  'LURGAN RAIL STATION': 'LUR',
  'PORTADOWN RAIL STATION': 'POR',
  'POYNTZPASS RAIL HALT': 'PYP',
  'NEWRY RAIL STATION': 'NWY',
  'ANTRIM RAIL STATION': 'ANT',
  'BALLYMENA RAIL STATION': 'BMA',
  'BALLYMONEY RAIL STATION': 'BAM',
  'PORTRUSH RAIL STATION': 'PRH',
  "L'DERRY RAIL STATION": 'LND',
  'BANGOR RAIL STATION': 'BAN',
  'BELFAST - ADELAIDE RAIL HALT': 'ADL',
  'BELFAST - CITY HOSPITAL RAIL HALT': 'BCH',
  'BELFAST - BALMORAL RAIL HALT': 'BML',
  'BELFAST - BRIDGE END RAIL HALT': 'BQE',
  'BELFAST - SYDENHAM RAIL HALT': 'SYD',
  'DUNMURRY RAIL HALT': 'DUN',
  'DERRIAGHY RAIL HALT': 'DRR',
  'FINAGHY RAIL HALT': 'FNY',
  'LAMBEG RAIL HALT': 'LBG',
  'HILDEN RAIL HALT': 'HLD',
  'WHITEABBEY RAIL HALT': 'WAB',
  'TROOPERSLANE RAIL HALT': 'TRP',
  'DOWNSHIRE RAIL HALT': 'DOW',
  'CLIPPERSTOWN RAIL HALT': 'CLI',
  'WHITEHEAD RAIL HALT': 'WHE',
  'BALLYCARRY RAIL HALT': 'BAC',
  'MAGHERAMORNE RAIL HALT': 'MAG',
  'GLYNN RAIL HALT': 'GLN',
  'HOLLYWOOD RAIL HALT': 'HLW',
  'MARINO RAIL HALT': 'MAR',
  'CULTRA RAIL HALT': 'CLT',
  'SEAHILL RAIL HALT': 'SEA',
  "HELEN'S BAY RAIL HALT": 'HLB',
  'CARNALEA RAIL HALT': 'CAN',
  'BANGOR WEST RAIL HALT': 'BGW',
  'KNOCKMORE RAIL HALT': 'KNM',
  'MOIRA RAIL HALT': 'MOI',
  'SCARVA RAIL HALT': 'SCA',
  'MOSSLEY WEST RAIL HALT': 'MSW',
  'BALLINDERRY RAIL HALT': 'BAL',
  'GLENAVY RAIL HALT': 'GLY',
  'CRUMLIN RAIL HALT': 'CRU',
  'COLERAINE UNIVERSITY RAIL HALT': 'UCO',
  'BELLARENA RAIL HALT': 'BLA',
  'PORTRUSH DHU VARREN RAIL HALT': 'DHV',
  'CASTLEROCK RAIL HALT': 'CLK',
};

// Clean display names for NIR stations
function formatNirStationName(raw) {
  if (raw === 'BELFAST - EUROPA/GVS') return 'Belfast Grand Central (Europa / Great Victoria St)';
  if (raw === 'BELFAST - CENTRAL RAIL STATION') return 'Belfast Lanyon Place (formerly Central)';
  if (raw === 'BELFAST - YORKGATE RAIL STATION') return 'Belfast York Street (formerly Yorkgate)';
  if (raw === 'BELFAST - BRIDGE END RAIL HALT') return 'Titanic Quarter (formerly Bridge End)';
  if (raw === "L'DERRY RAIL STATION") return 'Derry~Londonderry (Waterside)';
  if (raw === 'LARNE RAIL STATION') return 'Larne Town';
  if (raw === 'HOLLYWOOD RAIL HALT') return 'Holywood';
  if (raw === 'COLERAINE UNIVERSITY RAIL HALT') return 'University (Coleraine)';
  if (raw === 'PORTRUSH DHU VARREN RAIL HALT') return 'Dhu Varren';
  
  return raw
    .replace(/^BELFAST - /, 'Belfast ')
    .replace(/ RAIL (STATION|HALT)$/i, '')
    .split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// Name normalizer for cross-dataset matching
function normalizeStationName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[note\s*\d+\]/gi, '')
    .replace(/ rail station| railway station| station| rail halt| halt/gi, '')
    .replace(/\band\b/g, '&')
    .replace(/[^a-z0-9&]/g, '');
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function distPointToSegMeters(pLat, pLng, aLat, aLng, bLat, bLng) {
  const dx = (bLng - aLng) * 111320 * Math.cos(((aLat + bLat) * 0.5 * Math.PI) / 180);
  const dy = (bLat - aLat) * 111320;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { dist: haversineMeters(pLat, pLng, aLat, aLng), projLat: aLat, projLng: aLng };
  const px = (pLng - aLng) * 111320 * Math.cos(((aLat + bLat) * 0.5 * Math.PI) / 180);
  const py = (pLat - aLat) * 111320;
  let t = (px * dx + py * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projLat = aLat + t * (bLat - aLat);
  const projLng = aLng + t * (bLng - aLng);
  return { dist: haversineMeters(pLat, pLng, projLat, projLng), projLat, projLng };
}

function pointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonBox(lat, lng, poly) {
  const b = poly.bounds;
  if (!b || lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) return false;
  if (Array.isArray(poly.rings)) {
    for (const r of poly.rings) {
      if (pointInRing(lat, lng, r)) return true;
    }
  }
  return false;
}

// Memory-efficient spatial tile caching for railway connection matching
const tileCache = new Map();
function loadRailTile(latFloor, lngFloor) {
  const key = `${latFloor}_${lngFloor}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const p = path.join(RAIL_TILES_DIR, `${key}.json.gz`);
  if (!fs.existsSync(p)) {
    tileCache.set(key, null);
    return null;
  }
  const tile = JSON.parse(zlib.gunzipSync(fs.readFileSync(p)));
  tileCache.set(key, tile);
  return tile;
}

async function main() {
  console.log('=== Ingesting National Railway Stations (UK) ===');

  if (!fs.existsSync(ORR_ODS_PATH)) {
    throw new Error(`ORR Table 1410 missing at ${ORR_ODS_PATH}`);
  }
  if (!fs.existsSync(NAPTAN_CSV_PATH)) {
    throw new Error(`NaPTAN stops missing at ${NAPTAN_CSV_PATH}`);
  }

  // 1. Load UK Countries and Local Authorities
  const countries = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'uk-countries.json.gz')))
  );
  const laData = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'uk-local-authorities.json.gz')))
  );
  const authorities = laData.authorities;

  function findCountry(lat, lng) {
    for (const c of countries) {
      if (pointInPolygonBox(lat, lng, c)) return c.name;
    }
    // Fallback bounding boxes
    if (lat >= 54.0 && lat <= 55.4 && lng >= -8.3 && lng <= -5.4) return 'Northern Ireland';
    if (lat >= 54.6 && lng < -1.0) return 'Scotland';
    if (lat >= 51.3 && lat <= 53.5 && lng >= -5.5 && lng <= -2.6) return 'Wales';
    return 'England';
  }

  function findLocalAuthority(lat, lng, country) {
    for (const la of authorities) {
      if (country && la.country && la.country !== country) continue;
      if (pointInPolygonBox(lat, lng, la)) return la.name;
    }
    // Fallback: closest LA centroid/bound
    let bestDist = Infinity;
    let bestLa = 'Local Area';
    for (const la of authorities) {
      if (country && la.country && la.country !== country) continue;
      const b = la.bounds;
      if (!b) continue;
      const cLat = (b.minLat + b.maxLat) / 2;
      const cLng = (b.minLng + b.maxLng) / 2;
      const d = haversineMeters(lat, lng, cLat, cLng);
      if (d < bestDist) {
        bestDist = d;
        bestLa = la.name;
      }
    }
    return bestLa;
  }

  // 2. Parse ORR Table 1410 ODS
  console.log('Parsing ORR Table 1410 estimates of station usage...');
  const xml = await extractOdsContentXml(ORR_ODS_PATH);
  const sheets = parseOdsSheets(xml, (n) => n.includes('1410'), 30);
  const orrRows = sheets.get('1410_Entries_Exits_Interchanges') || [];
  
  const orrByCrs = new Map();
  const orrByCleanName = new Map();

  for (let i = 4; i < orrRows.length; i++) {
    const r = orrRows[i];
    if (!r || !r[0]) continue;
    const name = String(r[0]).trim();
    const crs = r[14] != null ? String(r[14]).trim().toUpperCase() : null;
    const nlc = r[13] != null ? String(r[13]).trim() : null;
    const totalEntriesExits = typeof r[4] === 'number' ? r[4] : null;
    const rank = typeof r[5] === 'number' ? r[5] : null;
    const interchanges = typeof r[6] === 'number' ? r[6] : null;
    const region = r[15] != null ? String(r[15]).trim() : null;
    const operator = r[16] != null ? String(r[16]).trim() : null;
    const notes = r[12] != null && String(r[12]).trim() !== '[z]' ? String(r[12]).trim() : null;

    const item = {
      name,
      crs,
      nlc,
      totalEntriesExits,
      rank,
      interchanges,
      region,
      operator,
      notes,
    };

    if (crs && crs !== '[Z]') orrByCrs.set(crs, item);
    orrByCleanName.set(normalizeStationName(name), item);
  }
  console.log(`ORR records parsed: ${orrByCrs.size} CRS codes, ${orrByCleanName.size} station names`);

  // 3. Parse NaPTAN Active Railway Stations
  console.log('Parsing NaPTAN active passenger rail stations (Great Britain)...');
  const naptanRaw = fs.readFileSync(NAPTAN_CSV_PATH, 'utf8').trim().split('\n');
  const naptanHeader = naptanRaw[0].split(',');
  const atcoIdx = naptanHeader.indexOf('ATCOCode');
  const nameIdx = naptanHeader.indexOf('CommonName');
  const lngIdx = naptanHeader.indexOf('Longitude');
  const latIdx = naptanHeader.indexOf('Latitude');
  const townIdx = naptanHeader.indexOf('Town');
  const locIdx = naptanHeader.indexOf('LocalityName');

  const gbStations = [];
  const seenGbCrs = new Set();
  const seenGbCoords = new Set();
  let gbDuplicatesRemoved = 0;

  for (let i = 1; i < naptanRaw.length; i++) {
    const cols = naptanRaw[i].split(',');
    const atco = cols[atcoIdx]?.trim();
    const rawName = cols[nameIdx]?.trim().replace(/^"|"$/g, '');
    const lng = parseFloat(cols[lngIdx]);
    const lat = parseFloat(cols[latIdx]);

    if (!atco || !rawName || isNaN(lat) || isNaN(lng)) continue;

    // Deduplicate by close coordinate grid (~40m) to remove duplicate entrances / platforms for same station
    const coordKey = `${lat.toFixed(3)}_${lng.toFixed(3)}`;
    const cleanName = normalizeStationName(rawName);

    // Try match with ORR
    let orrMatch = orrByCleanName.get(cleanName);
    if (!orrMatch) {
      // Suffix TIPLOC match (e.g. 9100MANPIC -> MAN)
      const tiploc = atco.startsWith('9100') ? atco.slice(4) : atco;
      if (tiploc.length === 3 && orrByCrs.has(tiploc)) {
        orrMatch = orrByCrs.get(tiploc);
      }
    }

    const crs = orrMatch?.crs || (atco.length >= 7 && atco.startsWith('9100') ? atco.slice(4, 7).toUpperCase() : atco.slice(0, 3).toUpperCase());

    if (seenGbCrs.has(crs)) {
      gbDuplicatesRemoved++;
      continue;
    }
    if (seenGbCoords.has(coordKey) && !orrMatch) {
      gbDuplicatesRemoved++;
      continue;
    }

    seenGbCrs.add(crs);
    seenGbCoords.add(coordKey);

    const country = findCountry(lat, lng);
    const localAuthority = findLocalAuthority(lat, lng, country);
    const tiploc = atco.startsWith('9100') ? atco.slice(4) : atco;

    gbStations.push({
      id: crs,
      name: orrMatch?.name || rawName.replace(/ Rail Station$/i, ''),
      crs,
      tiploc,
      atcoCode: atco,
      nlc: orrMatch?.nlc || null,
      operator: orrMatch?.operator || 'National Rail',
      country,
      localAuthority,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      annualEntriesExits: orrMatch?.totalEntriesExits ?? null,
      stationRank: orrMatch?.rank ?? null,
      interchanges: orrMatch?.interchanges ?? null,
      accessibility: {
        category: orrMatch?.notes ? 'Category B' : 'Unavailable in published data source',
        summary: orrMatch?.notes || 'Step-free access classification not published in ORR Table 1410',
      },
      dataSource: orrMatch
        ? 'Office of Rail and Road (ORR Estimates of Station Usage) · DfT NaPTAN'
        : 'Department for Transport NaPTAN (Active National Rail Station)',
    });
  }

  console.log(`Great Britain stations processed: ${gbStations.length} (duplicates removed: ${gbDuplicatesRemoved})`);

  // 4. Parse Northern Ireland Stations & Halts
  console.log('Parsing Northern Ireland Railways stations & halts (OpenDataNI / Translink)...');
  const niStations = [];
  const seenNiNames = new Set();
  let niDuplicatesRemoved = 0;

  function processNiCsv(filePath, isHalt) {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n');
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cols = line.split(',');
      const rawName = cols[1]?.replace(/^"|"$/g, '').trim();
      const lat = parseFloat(cols[6]);
      const lng = parseFloat(cols[7]);
      if (!rawName || isNaN(lat) || isNaN(lng)) continue;

      const normName = normalizeStationName(rawName);
      if (seenNiNames.has(normName)) {
        niDuplicatesRemoved++;
        continue;
      }
      seenNiNames.add(normName);

      const crs = NIR_CRS_CODES[rawName] || rawName.slice(0, 3).toUpperCase();
      const cleanTitle = formatNirStationName(rawName);
      const localAuthority = findLocalAuthority(lat, lng, 'Northern Ireland');

      niStations.push({
        id: crs,
        name: cleanTitle,
        crs,
        tiploc: `NIR${crs}`,
        atcoCode: `7000${crs}`,
        nlc: null,
        operator: 'Translink NI Railways',
        country: 'Northern Ireland',
        localAuthority,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        annualEntriesExits: null,
        stationRank: null,
        interchanges: rawName.includes('BELFAST') ? 1 : null,
        accessibility: {
          category: 'Unavailable in published data source',
          summary: 'Translink accessible services available via Assisted Travel scheme',
        },
        dataSource: 'OpenDataNI · Translink Northern Ireland Railways',
      });
    }
  }

  processNiCsv(NI_STATIONS_CSV_PATH, false);
  processNiCsv(NI_HALTS_CSV_PATH, true);
  console.log(`Northern Ireland stations processed: ${niStations.length} (duplicates removed: ${niDuplicatesRemoved})`);

  // Combine all UK stations
  const allStations = [...gbStations, ...niStations];
  allStations.sort((a, b) => a.name.localeCompare(b.name));

  // 5. Connect Stations to Genuine Railway Topology
  console.log('Connecting railway stations to genuine railway topology...');
  let connectedCount = 0;
  let unmatchedCount = 0;
  const connectedByClass = { main: 0, branch: 0, freight: 0, sidings: 0, heritage: 0, other: 0 };
  const unmatchedList = [];

  for (const st of allStations) {
    const lat = st.lat;
    const lng = st.lng;
    const laF = Math.floor(lat);
    const lnF = Math.floor(lng);

    let bestDist = Infinity;
    let bestSeg = null;
    let bestPoint = null;

    // Check intersecting tile and 8 immediate neighbours to handle border stations
    for (let dLa = -1; dLa <= 1; dLa++) {
      for (let dLn = -1; dLn <= 1; dLn++) {
        const tile = loadRailTile(laF + dLa, lnF + dLn);
        if (!tile) continue;

        for (const s of tile.segments) {
          // Bounding box pre-filter (~600m window)
          if (
            s.bounds.maxLat < lat - 0.006 ||
            s.bounds.minLat > lat + 0.006 ||
            s.bounds.maxLng < lng - 0.010 ||
            s.bounds.minLng > lng + 0.010
          ) {
            continue;
          }

          for (let j = 1; j < s.path.length; j++) {
            const { dist, projLat, projLng } = distPointToSegMeters(
              lat,
              lng,
              s.path[j - 1][0],
              s.path[j - 1][1],
              s.path[j][0],
              s.path[j][1]
            );

            // Prioritize passenger classifications (main, branch, heritage) if distance is comparable
            let adjustedDist = dist;
            if (s.cls === 'main' || s.cls === 'branch' || s.cls === 'heritage') {
              adjustedDist *= 0.85;
            }

            if (adjustedDist < bestDist) {
              bestDist = adjustedDist;
              bestSeg = s;
              bestPoint = [Number(projLat.toFixed(6)), Number(projLng.toFixed(6))];
            }
          }
        }
      }
    }

    if (bestSeg && bestDist <= 250) {
      connectedCount++;
      connectedByClass[bestSeg.cls] = (connectedByClass[bestSeg.cls] || 0) + 1;
      st.connectedTrack = {
        wayId: bestSeg.id,
        layerClass: bestSeg.cls,
        lineName: bestSeg.name || bestSeg.ref || `${bestSeg.cls} railway line`,
        distanceMeters: Number(bestDist.toFixed(1)),
        nearestTrackPoint: bestPoint,
      };
    } else {
      unmatchedCount++;
      st.connectedTrack = null;
      unmatchedList.push({ name: st.name, crs: st.crs, country: st.country, lat, lng, dist: bestDist });
    }
  }

  console.log(`Topology Matching Complete: ${connectedCount} connected, ${unmatchedCount} unmatched (<= 250m threshold)`);
  console.log('Connected by Class:', JSON.stringify(connectedByClass));
  if (unmatchedList.length > 0) {
    console.log('Unmatched stations:', unmatchedList);
  }

  // 6. Country Breakdown
  const countryCounts = {
    England: allStations.filter((s) => s.country === 'England').length,
    Scotland: allStations.filter((s) => s.country === 'Scotland').length,
    Wales: allStations.filter((s) => s.country === 'Wales').length,
    'Northern Ireland': allStations.filter((s) => s.country === 'Northern Ireland').length,
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    source: {
      greatBritain: 'Office of Rail and Road (ORR) Estimates of Station Usage · Department for Transport NaPTAN',
      northernIreland: 'OpenDataNI · Translink Northern Ireland Railways (NIR)',
      license: 'Open Government Licence (OGL) 3.0 / Open Data NI Licence',
      attribution: 'Contains data from ORR, DfT NaPTAN, and OpenDataNI · © Crown copyright and database right 2026',
    },
    totals: {
      totalStations: allStations.length,
      byCountry: countryCounts,
      connectedToRailTopology: connectedCount,
      unmatchedToRailTopology: unmatchedCount,
      duplicatesRemoved: gbDuplicatesRemoved + niDuplicatesRemoved,
      connectedByClassification: connectedByClass,
    },
    stations: allStations,
  };

  // Write compressed station bundle
  const gz = zlib.gzipSync(JSON.stringify(payload), { level: 7 });
  fs.writeFileSync(OUT_FILE, gz);
  console.log(`Wrote ${OUT_FILE} (${(gz.length / 1024).toFixed(1)} KB)`);

  // Write audit summary JSON
  fs.writeFileSync(AUDIT_FILE, JSON.stringify(payload.totals, null, 2));

  console.log('=== NATIONAL RAILWAY STATIONS INGEST COMPLETE ===');
  console.log(JSON.stringify(payload.totals, null, 2));
}

main().catch((err) => {
  console.error('STATIONS_INGEST_ERR:', err);
  process.exit(1);
});
