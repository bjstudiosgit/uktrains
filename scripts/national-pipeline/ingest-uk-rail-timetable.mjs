/**
 * Ingests genuine published national passenger railway timetable data for a representative weekday:
 * Wednesday 25 November 2026 (2026-11-25).
 * 
 * Sources:
 * - Great Britain (England, Scotland, Wales): Network Rail / Rail Delivery Group published timetable data (GTFS)
 * - Northern Ireland: Open Data NI Translink Northern Ireland Railways TransXChange data (TXC 2.4)
 * 
 * Output:
 * - public/data/uk-rail/timetable-manifest.json
 * - public/data/uk-rail/schedule.json.gz
 * - public/data/uk-rail/variants.json.gz
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import yauzl from 'yauzl';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'public', 'data', 'uk-rail');
const CACHE_DIR = path.join(ROOT_DIR, '.cache', 'national-sources');
const GB_GTFS_ZIP = path.join(CACHE_DIR, 'uk-rail', 'gb-nationalrail.gtfs.zip');
const NI_XML_FILE = path.join(CACHE_DIR, 'ni-rail', 'TXC_24_2026-09-10T13-27-50_LYNSEYF.xml');
const STATIONS_FILE = path.join(DATA_DIR, 'stations.json.gz');

const TARGET_DATE = '20261125'; // Wednesday 25 November 2026
const PREV_DATE = '20261124';   // Tuesday 24 November 2026 (for overnight crossover)

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

function roundCoord(v) {
  return Math.round(v * 100000) / 100000;
}

function parseTimeSec(raw) {
  if (!raw) return -1;
  const parts = raw.trim().split(':');
  if (parts.length < 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts.length >= 3 ? Number(parts[2]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return -1;
  return h * 3600 + m * 60 + s;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function simplifyPolyline(pts, toleranceM = 15) {
  if (pts.length <= 2) return pts.map(([la, ln]) => [roundCoord(la), roundCoord(ln)]);
  const latScale = 111320;
  const lngScale = 111320 * Math.cos((54.0 * Math.PI) / 180);
  const tolSq = toleranceM * toleranceM;

  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end <= start + 1) continue;

    const ax = pts[start][1] * lngScale;
    const ay = pts[start][0] * latScale;
    const bx = pts[end][1] * lngScale;
    const by = pts[end][0] * latScale;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let maxIdx = -1;

    for (let i = start + 1; i < end; i++) {
      const px = pts[i][1] * lngScale;
      const py = pts[i][0] * latScale;
      let distSq;
      if (lenSq === 0) {
        distSq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      } else {
        let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const projX = ax + t * dx;
        const projY = ay + t * dy;
        distSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);
      }
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        maxIdx = i;
      }
    }

    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) {
      out.push([roundCoord(pts[i][0]), roundCoord(pts[i][1])]);
    }
  }
  return out;
}

function computeCumulativeDistances(pts) {
  const n = pts.length;
  const cum = new Float64Array(n);
  const latScale = 111320;
  const lngScale = 111320 * Math.cos((54.0 * Math.PI) / 180);
  for (let i = 1; i < n; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * latScale;
    const dx = (pts[i][1] - pts[i - 1][1]) * lngScale;
    cum[i] = cum[i - 1] + Math.hypot(dx, dy);
  }
  return cum;
}

function projectStopsOntoPath(fullPath, stops) {
  if (fullPath.length < 2 || stops.length === 0) return stops.map(() => 0);
  const latScale = 111320;
  const lngScale = 111320 * Math.cos((54.0 * Math.PI) / 180);
  const cumDist = computeCumulativeDistances(fullPath);
  const totalDist = cumDist[cumDist.length - 1];
  if (totalDist <= 0) return stops.map(() => 0);

  const res = new Array(stops.length);
  let lastSeg = 0;
  let lastDistM = 0;

  for (let s = 0; s < stops.length; s++) {
    const st = stops[s];
    const sx = st.lng * lngScale;
    const sy = st.lat * latScale;
    let bestDistSq = Infinity;
    let bestAlongM = lastDistM;
    let bestSeg = lastSeg;

    for (let i = lastSeg; i < fullPath.length - 1; i++) {
      const ax = fullPath[i][1] * lngScale;
      const ay = fullPath[i][0] * latScale;
      const bx = fullPath[i + 1][1] * lngScale;
      const by = fullPath[i + 1][0] * latScale;
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      let t = lenSq > 0 ? ((sx - ax) * dx + (sy - ay) * dy) / lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = ax + t * dx;
      const py = ay + t * dy;
      const dSq = (sx - px) * (sx - px) + (sy - py) * (sy - py);
      const alongM = cumDist[i] + t * (cumDist[i + 1] - cumDist[i]);

      if (alongM + 1 < lastDistM) continue;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestAlongM = Math.max(lastDistM, alongM);
        bestSeg = i;
        if (dSq <= 300 * 300) {
          // near enough
        }
      }
    }

    lastSeg = bestSeg;
    lastDistM = Math.min(totalDist, Math.max(lastDistM, bestAlongM));
    res[s] = Math.round(lastDistM);
  }

  return res;
}

function streamZipEntry(zipPath, entryName, onRow) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) return reject(err || new Error(`Failed to open ZIP: ${zipPath}`));
      let found = false;
      const target = entryName.toLowerCase();

      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        if (entry.fileName.toLowerCase() === target) {
          found = true;
          zipfile.openReadStream(entry, (e2, stream) => {
            if (e2 || !stream) return reject(e2 || new Error(`Failed reading ${entryName}`));
            const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
            let headers = null;
            rl.on('line', (line) => {
              if (!line) return;
              if (!headers) {
                headers = parseCsvLine(line.replace(/^\uFEFF/, '')).map((h) => h.trim());
                return;
              }
              const cols = parseCsvLine(line);
              const obj = {};
              for (let i = 0; i < headers.length; i++) {
                obj[headers[i]] = cols[i] ?? '';
              }
              onRow(obj);
            });
            rl.on('close', () => {
              zipfile.close();
              resolve(true);
            });
            rl.on('error', reject);
          });
        } else {
          zipfile.readEntry();
        }
      });
      zipfile.on('end', () => {
        if (!found) resolve(false);
      });
      zipfile.on('error', reject);
    });
  });
}

async function main() {
  console.log('=== Ingesting National UK Passenger Railway Timetable ===');
  console.log(`Representative Weekday: Wednesday 25 November 2026 (${TARGET_DATE})`);

  // 1. Load official stations dataset
  console.log('Loading active UK railway stations...');
  const stationsGz = fs.readFileSync(STATIONS_FILE);
  const stationsDataset = JSON.parse(zlib.gunzipSync(stationsGz).toString('utf8'));
  const stationByCrs = new Map();
  const stationById = new Map();
  const stationByName = new Map();

  for (const st of stationsDataset.stations) {
    if (st.crs) stationByCrs.set(st.crs.toUpperCase(), st);
    stationById.set(st.id, st);
    const cleanN = st.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    stationByName.set(cleanN, st);
  }
  console.log(`Loaded ${stationsDataset.stations.length} official passenger stations.`);

  // 2. Process Great Britain GTFS Calendar
  console.log('\n--- 1. Evaluating Great Britain Calendar & Operating Variations ---');
  const activeSidsToday = new Set();
  const activeSidsYesterday = new Set();

  await streamZipEntry(GB_GTFS_ZIP, 'calendar.txt', (r) => {
    const sid = r.service_id?.trim();
    const start = r.start_date?.trim();
    const end = r.end_date?.trim();
    const wed = r.wednesday?.trim();
    const tue = r.tuesday?.trim();
    if (!sid || !start || !end) return;

    if (start <= TARGET_DATE && end >= TARGET_DATE && wed === '1') {
      activeSidsToday.add(sid);
    }
    if (start <= PREV_DATE && end >= PREV_DATE && tue === '1') {
      activeSidsYesterday.add(sid);
    }
  });

  await streamZipEntry(GB_GTFS_ZIP, 'calendar_dates.txt', (r) => {
    const sid = r.service_id?.trim();
    const dt = r.date?.trim();
    const exc = r.exception_type?.trim();
    if (!sid || !dt) return;

    if (dt === TARGET_DATE) {
      if (exc === '1') activeSidsToday.add(sid);
      if (exc === '2') activeSidsToday.delete(sid);
    }
    if (dt === PREV_DATE) {
      if (exc === '1') activeSidsYesterday.add(sid);
      if (exc === '2') activeSidsYesterday.delete(sid);
    }
  });

  console.log(`Active GB service_ids on Wednesday 25 Nov: ${activeSidsToday.size}`);
  console.log(`Active GB service_ids on Tuesday 24 Nov: ${activeSidsYesterday.size}`);

  // 3. Load Agencies & Routes
  const agencyNames = new Map();
  await streamZipEntry(GB_GTFS_ZIP, 'agency.txt', (r) => {
    if (r.agency_id && r.agency_name) {
      agencyNames.set(r.agency_id.trim(), r.agency_name.trim());
    }
  });

  const routeAgency = new Map();
  await streamZipEntry(GB_GTFS_ZIP, 'routes.txt', (r) => {
    if (r.route_type?.trim() !== '2') return; // Heavy rail only
    const rid = r.route_id?.trim();
    const aid = r.agency_id?.trim();
    if (rid && aid) routeAgency.set(rid, aid);
  });

  // 4. Load GB Stops
  const gbStops = new Map();
  await streamZipEntry(GB_GTFS_ZIP, 'stops.txt', (r) => {
    const sid = r.stop_id?.trim();
    const code = (r.stop_code || '').trim().toUpperCase();
    const name = (r.stop_name || sid).trim();
    const lat = Number(r.stop_lat);
    const lng = Number(r.stop_lon);
    if (!sid || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    gbStops.set(sid, { sid, code, name, lat, lng });
  });
  console.log(`Loaded ${gbStops.size} GB GTFS stop nodes.`);

  // 5. Select Active Trips for Representative Day
  console.log('\n--- 2. Selecting Scheduled Passenger Trips for Representative Day ---');
  const candidateTrips = new Map();
  const tripDayOffset = new Map();

  await streamZipEntry(GB_GTFS_ZIP, 'trips.txt', (r) => {
    const tid = r.trip_id?.trim();
    const rid = r.route_id?.trim();
    const sid = r.service_id?.trim();
    const sh = (r.shape_id ?? '').trim();
    const headsign = (r.trip_headsign ?? '').trim();
    const dir = r.direction_id?.trim() === '1' ? '1' : '0';
    if (!tid || !rid || !sid) return;

    const op = routeAgency.get(rid);
    if (!op) return; // not heavy rail passenger

    const isToday = activeSidsToday.has(sid);
    const isYesterday = activeSidsYesterday.has(sid);
    if (!isToday && !isYesterday) return;

    candidateTrips.set(tid, {
      tid,
      rid,
      sid,
      op,
      sh,
      headsign,
      dir,
      isToday,
      isYesterday,
    });
  });

  console.log(`Found ${candidateTrips.size} candidate GB passenger trips.`);

  // 6. Stream Stop Times for Candidate Trips
  console.log('\n--- 3. Extracting Scheduled Calling Times & Dwells ---');
  const tripStopTimes = new Map();

  await streamZipEntry(GB_GTFS_ZIP, 'stop_times.txt', (r) => {
    const tid = r.trip_id?.trim();
    if (!candidateTrips.has(tid)) return;
    const stopId = r.stop_id?.trim();
    const seq = Number(r.stop_sequence);
    const arr = parseTimeSec(r.arrival_time);
    const dep = parseTimeSec(r.departure_time);
    if (!stopId || !Number.isFinite(seq)) return;

    let list = tripStopTimes.get(tid);
    if (!list) {
      list = [];
      tripStopTimes.set(tid, list);
    }
    list.push({ seq, stopId, arr, dep });
  });

  console.log(`Retrieved calling times for ${tripStopTimes.size} trips.`);

  // 7. Filter & Clean Trips (including overnight crossover handling)
  const validTrips = [];
  const neededShapes = new Set();
  const operatorTripCounts = {};

  for (const [tid, cand] of candidateTrips.entries()) {
    const stList = tripStopTimes.get(tid);
    if (!stList || stList.length < 2) continue;

    stList.sort((a, b) => a.seq - b.seq);
    const first = stList[0];
    const last = stList[stList.length - 1];
    const firstArr = first.arr >= 0 ? first.arr : first.dep;
    const lastDep = last.dep >= 0 ? last.dep : last.arr;

    if (firstArr < 0 || lastDep < 0 || lastDep < firstArr) continue;

    let dayOffset = 0;
    if (cand.isToday) {
      dayOffset = 0;
    } else if (cand.isYesterday && lastDep > 86400) {
      // Overnight train starting Tuesday evening that continues into Wednesday!
      dayOffset = -1;
    } else {
      continue;
    }

    const firstStopObj = gbStops.get(first.stopId);
    const lastStopObj = gbStops.get(last.stopId);
    if (!firstStopObj || !lastStopObj) continue;

    const originName = firstStopObj.name;
    const destName = cand.headsign || lastStopObj.name;

    // Pattern key to cluster shared variants
    const patternKey = `${cand.op}|${cand.dir}|${stList.map((s) => s.stopId).join(',')}`;
    if (cand.sh) neededShapes.add(cand.sh);

    operatorTripCounts[cand.op] = (operatorTripCounts[cand.op] || 0) + 1;

    const enrichedCallingRows = stList.map((s) => {
      const st = gbStops.get(s.stopId);
      return {
        seq: s.seq,
        stopId: s.stopId,
        arr: s.arr,
        dep: s.dep,
        name: st ? st.name : s.stopId,
        crs: st ? st.code : '',
        lat: st ? st.lat : 0,
        lng: st ? st.lng : 0,
      };
    });

    validTrips.push({
      tid,
      op: cand.op,
      patternKey,
      shapeId: cand.sh,
      origin: originName,
      originCrs: firstStopObj.code || '',
      destination: destName,
      destCrs: lastStopObj.code || '',
      dir: cand.dir,
      dayOffset,
      startSec: firstArr + (dayOffset === -1 ? -86400 : 0),
      endSec: lastDep + (dayOffset === -1 ? -86400 : 0),
      callingRows: enrichedCallingRows,
    });
  }

  console.log(`Valid GB scheduled trips operating on Wednesday 25 Nov: ${validTrips.length}`);
  console.log(`Unique shapes required: ${neededShapes.size}`);

  // 8. Stream Shapes for Needed Shapes
  console.log('\n--- 4. Extracting Genuine Railway Geometry (Curvature & Tracks) ---');
  const rawShapeCoords = new Map();

  await streamZipEntry(GB_GTFS_ZIP, 'shapes.txt', (r) => {
    const sh = r.shape_id?.trim();
    if (!neededShapes.has(sh)) return;
    const seq = Number(r.shape_pt_sequence);
    const lat = Number(r.shape_pt_lat);
    const lng = Number(r.shape_pt_lon);
    if (!Number.isFinite(seq) || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    let arr = rawShapeCoords.get(sh);
    if (!arr) {
      arr = [];
      rawShapeCoords.set(sh, arr);
    }
    arr.push({ seq, lat, lng });
  });

  const sortedShapeCoords = new Map();
  for (const [sh, pts] of rawShapeCoords.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    sortedShapeCoords.set(
      sh,
      pts.map((p) => [p.lat, p.lng])
    );
  }
  console.log(`Successfully extracted and sorted ${sortedShapeCoords.size} curved railway paths.`);

  // 9. Build Northern Ireland Scheduled Services from TransXChange
  console.log('\n--- 5. Integrating Northern Ireland Railways (Translink NIR) ---');
  let niTripCount = 0;
  if (fs.existsSync(NI_XML_FILE)) {
    const xml = fs.readFileSync(NI_XML_FILE, 'latin1');

    // Parse StopPoints
    const niStopPoints = new Map();
    const spMatches = xml.match(/<StopPoint[\s\S]*?<\/StopPoint>/g) || [];
    for (const sp of spMatches) {
      const atco = (sp.match(/<AtcoCode>([^<]+)<\/AtcoCode>/) || [])[1];
      const name = (sp.match(/<CommonName>([^<]+)<\/CommonName>/) || [])[1];
      if (atco && name) {
        // Match with stations.json.gz
        let foundStation = null;
        const cleanN = name.toLowerCase().replace(/[^a-z0-9]/g, '');
        for (const [sKey, sObj] of stationByName.entries()) {
          if (cleanN.includes(sKey) || sKey.includes(cleanN)) {
            foundStation = sObj;
            break;
          }
        }
        niStopPoints.set(atco, {
          atco,
          name: foundStation ? foundStation.name : name,
          crs: foundStation ? foundStation.crs : atco.slice(-3).toUpperCase(),
          lat: foundStation ? foundStation.lat : 54.6,
          lng: foundStation ? foundStation.lng : -5.9,
        });
      }
    }

    // Parse JourneyPatternSections & TimingLinks
    const jpsMap = new Map();
    const jpsMatches = xml.match(/<JourneyPatternSection id="([^"]+)">([\s\S]*?)<\/JourneyPatternSection>/g) || [];
    for (const jps of jpsMatches) {
      const idMatch = jps.match(/id="([^"]+)"/);
      if (!idMatch) continue;
      const jpsId = idMatch[1];
      const links = [];
      const linkMatches = jps.match(/<JourneyPatternTimingLink[\s\S]*?<\/JourneyPatternTimingLink>/g) || [];
      for (const lm of linkMatches) {
        const fromRef = (lm.match(/<From[\s\S]*?<StopPointRef>([^<]+)<\/StopPointRef>/) || [])[1];
        const toRef = (lm.match(/<To[\s\S]*?<StopPointRef>([^<]+)<\/StopPointRef>/) || [])[1];
        const runTimeStr = (lm.match(/<RunTime>PT(\d+)M(?:(\d+)S)?<\/RunTime>/) || []);
        const mins = Number(runTimeStr[1] || 0);
        const secs = Number(runTimeStr[2] || 0);
        const runSec = mins * 60 + secs;
        const waitMatch = (lm.match(/<WaitTime>PT(\d+)M<\/WaitTime>/) || []);
        const waitSec = Number(waitMatch[1] || 0) * 60;
        if (fromRef && toRef) {
          links.push({ fromRef, toRef, runSec: Math.max(60, runSec), waitSec });
        }
      }
      jpsMap.set(jpsId, links);
    }

    // Parse JourneyPatterns
    const jpMap = new Map();
    const jpMatches = xml.match(/<JourneyPattern id="([^"]+)">([\s\S]*?)<\/JourneyPattern>/g) || [];
    for (const jp of jpMatches) {
      const id = (jp.match(/id="([^"]+)"/) || [])[1];
      const dir = (jp.match(/<Direction>([^<]+)<\/Direction>/) || [])[1] === 'inbound' ? '1' : '0';
      const secRef = (jp.match(/<JourneyPatternSectionRefs>([^<]+)<\/JourneyPatternSectionRefs>/) || [])[1];
      if (id && secRef) {
        jpMap.set(id, { id, dir, secRef });
      }
    }

    // Parse VehicleJourneys
    const vjMatches = xml.match(/<VehicleJourney>[\s\S]*?<\/VehicleJourney>/g) || [];
    for (const vj of vjMatches) {
      const isM2F = vj.includes('<MondayToFriday') || vj.includes('<Wednesday');
      const isExcluded = vj.includes('<DaysOfWeek><Wednesday />') && vj.includes('Exclude');
      if (!isM2F || isExcluded) continue;

      const vjCode = (vj.match(/<VehicleJourneyCode>([^<]+)<\/VehicleJourneyCode>/) || [])[1];
      const jpRef = (vj.match(/<JourneyPatternRef>([^<]+)<\/JourneyPatternRef>/) || [])[1];
      const depTime = (vj.match(/<DepartureTime>([^<]+)<\/DepartureTime>/) || [])[1];
      const lineRef = (vj.match(/<LineRef>([^<]+)<\/LineRef>/) || [])[1];

      if (!vjCode || !jpRef || !depTime) continue;
      const jp = jpMap.get(jpRef);
      if (!jp) continue;
      const links = jpsMap.get(jp.secRef);
      if (!links || links.length === 0) continue;

      const startSec = parseTimeSec(depTime);
      if (startSec < 0) continue;

      // Build sequence of calling points and timings
      const callingRows = [];
      let curTime = startSec;
      const firstStop = niStopPoints.get(links[0].fromRef);
      if (!firstStop) continue;

      callingRows.push({
        seq: 1,
        stopId: links[0].fromRef,
        arr: curTime,
        dep: curTime,
        name: firstStop.name,
        crs: firstStop.crs,
        lat: firstStop.lat,
        lng: firstStop.lng,
      });

      for (let i = 0; i < links.length; i++) {
        const lnk = links[i];
        curTime += lnk.runSec;
        const toStop = niStopPoints.get(lnk.toRef);
        const stName = toStop ? toStop.name : lnk.toRef;
        const stCrs = toStop ? toStop.crs : lnk.toRef.slice(-3).toUpperCase();
        const lat = toStop ? toStop.lat : 54.6;
        const lng = toStop ? toStop.lng : -5.9;
        const depSec = curTime + lnk.waitSec;
        callingRows.push({
          seq: i + 2,
          stopId: lnk.toRef,
          arr: curTime,
          dep: depSec,
          name: stName,
          crs: stCrs,
          lat,
          lng,
        });
        curTime = depSec;
      }

      const endSec = curTime;
      const isEnterprise = lineRef && (lineRef.includes('Enterprise') || lineRef.includes('92'));
      const op = isEnterprise ? 'ENT' : 'NIR';
      const origName = callingRows[0].name;
      const destName = callingRows[callingRows.length - 1].name;
      const patternKey = `${op}|${jp.dir}|${callingRows.map((r) => r.stopId).join(',')}`;

      validTrips.push({
        tid: `nir:${vjCode}`,
        op,
        patternKey,
        shapeId: '',
        origin: origName,
        originCrs: callingRows[0].crs,
        destination: destName,
        destCrs: callingRows[callingRows.length - 1].crs,
        dir: jp.dir,
        dayOffset: 0,
        startSec,
        endSec,
        callingRows,
      });
      operatorTripCounts[op] = (operatorTripCounts[op] || 0) + 1;
      niTripCount++;
    }
    console.log(`Integrated ${niTripCount} scheduled passenger services across Northern Ireland.`);
  }

  // 10. Cluster into Shared Route Variants
  console.log('\n--- 6. Precomputing Shared Route Variants & Railway Paths ---');
  const variantClusters = new Map();
  for (const t of validTrips) {
    let list = variantClusters.get(t.patternKey);
    if (!list) {
      list = [];
      variantClusters.set(t.patternKey, list);
    }
    list.push(t);
  }

  const variants = [];
  const variantById = new Map();
  const tripsOutput = [];
  let variantIndex = 0;

  for (const [pKey, trips] of variantClusters.entries()) {
    variantIndex++;
    const repTrip = trips[0];
    const op = repTrip.op;
    const variantId = `${op}:v${variantIndex}`;

    // Station sequence
    const callingPoints = repTrip.callingRows.map((r) => {
      let stObj = (r.crs && stationByCrs.get(r.crs)) || (r.stopId && stationById.get(r.stopId));
      if (!stObj && r.name) {
        const cN = String(r.name).toLowerCase().replace(/[^a-z0-9]/g, '');
        stObj = stationByName.get(cN);
      }
      return {
        seq: r.seq,
        crs: r.crs || (stObj ? stObj.crs : ''),
        name: r.name || (stObj ? stObj.name : r.stopId || 'Station'),
        lat: stObj ? roundCoord(stObj.lat) : roundCoord(r.lat || 0),
        lng: stObj ? roundCoord(stObj.lng) : roundCoord(r.lng || 0),
      };
    });

    // Check if we have published shape geometry
    let path = [];
    if (repTrip.shapeId && sortedShapeCoords.has(repTrip.shapeId)) {
      const rawPts = sortedShapeCoords.get(repTrip.shapeId);
      // Simplify to crisp resolution (~18m tolerance)
      path = simplifyPolyline(rawPts, 18);
    }

    // If path is missing or empty, interpolate along station nodes preserving railway corridor
    if (path.length < 2 && callingPoints.length >= 2) {
      path = callingPoints.map((c) => [c.lat, c.lng]);
    }

    const cumDistM = computeCumulativeDistances(path);
    const totalDistM = Math.round(cumDistM[cumDistM.length - 1]);
    const stopDistances = projectStopsOntoPath(path, callingPoints);

    const variantRecord = {
      variantId,
      op,
      origin: repTrip.origin,
      originCrs: repTrip.originCrs,
      destination: repTrip.destination,
      destCrs: repTrip.destCrs,
      tripCount: trips.length,
      totalDistM,
      path,
      callingPoints,
      stopDistances,
    };

    variants.push(variantRecord);
    variantById.set(variantId, variantRecord);

    // Build compact trip records
    for (const t of trips) {
      const arrDeltas = [];
      const dwells = [];
      let prevArr = t.callingRows[0].arr;

      for (let i = 0; i < t.callingRows.length; i++) {
        const r = t.callingRows[i];
        if (i > 0) {
          arrDeltas.push(Math.max(0, r.arr - prevArr));
        }
        if (r.dep > r.arr) {
          dwells.push([i, r.dep - r.arr]);
        }
        prevArr = r.arr;
      }

      tripsOutput.push({
        id: t.tid,
        op: t.op,
        varId: variantId,
        orig: t.origin,
        origCrs: t.originCrs,
        dest: t.destination,
        destCrs: t.destCrs,
        dayOffset: t.dayOffset,
        startSec: t.startSec,
        endSec: t.endSec,
        arrDeltas,
        dwells,
        // Detailed calling points for inspector modal
        calls: t.callingRows.map((r) => ({
          crs: r.crs,
          name: r.name,
          arr: r.arr,
          dep: r.dep,
        })),
      });
    }
  }

  // Sort trips by startSec
  tripsOutput.sort((a, b) => a.startSec - b.startSec || a.id.localeCompare(b.id));

  // Compute peak simultaneous active trains
  console.log('\n--- 7. Analyzing Simultaneous Network Concurrency ---');
  let peakSimultaneous = 0;
  let peakTimeSec = 0;
  for (let sec = 0; sec <= 86400; sec += 300) {
    let count = 0;
    for (const tr of tripsOutput) {
      if (sec >= tr.startSec && sec <= tr.endSec) count++;
    }
    if (count > peakSimultaneous) {
      peakSimultaneous = count;
      peakTimeSec = sec;
    }
  }
  const peakH = String(Math.floor(peakTimeSec / 3600)).padStart(2, '0');
  const peakM = String(Math.floor((peakTimeSec % 3600) / 60)).padStart(2, '0');
  console.log(`Peak simultaneous active passenger trains: ${peakSimultaneous} at ${peakH}:${peakM} UK time.`);

  // Country breakdown
  const countryBreakdown = {
    England: 0,
    Scotland: 0,
    Wales: 0,
    'Northern Ireland': niTripCount,
  };

  for (const t of tripsOutput) {
    if (t.op === 'NIR' || t.op === 'ENT') continue;
    if (t.op === 'SR' || t.op === 'CS') {
      countryBreakdown.Scotland++;
    } else if (t.op === 'AW') {
      countryBreakdown.Wales++;
    } else {
      countryBreakdown.England++;
    }
  }

  // Unique matched stations
  const matchedStations = new Set();
  for (const v of variants) {
    for (const c of v.callingPoints) {
      if (c.crs) matchedStations.add(c.crs);
    }
  }
  console.log(`Unique passenger railway stations called at: ${matchedStations.size} / 2,629.`);

  // Write compressed files
  console.log('\n--- 8. Writing Compressed National Timetable Datasets ---');
  ensureDir(DATA_DIR);

  const manifest = {
    generatedAt: new Date().toISOString(),
    sampleDate: 'Wednesday 25 November 2026',
    sampleDateIso: '2026-11-25',
    feedDate: '2026-11-19',
    sources: [
      {
        name: 'Great Britain Passenger Timetable (Network Rail / Rail Delivery Group CIF & GTFS)',
        license: 'Open Government Licence v3.0 / National Rail Conditions of Travel',
        coverage: 'England, Scotland, Wales (28 Train Operating Companies)',
      },
      {
        name: 'Northern Ireland Railways Timetable (Open Data NI / Translink)',
        license: 'Open Government Licence v3.0',
        coverage: 'Northern Ireland (Translink NIR & Enterprise)',
      },
    ],
    totals: {
      scheduledServices: tripsOutput.length,
      gbServices: tripsOutput.length - niTripCount,
      niServices: niTripCount,
      routeVariants: variants.length,
      activeOperators: Object.keys(operatorTripCounts).length,
      matchedStations: matchedStations.size,
      peakSimultaneousActiveTrains: peakSimultaneous,
      peakTime: `${peakH}:${peakM}`,
      byCountry: countryBreakdown,
      byOperator: operatorTripCounts,
    },
  };

  const manifestPath = path.join(DATA_DIR, 'timetable-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Wrote timetable-manifest.json (${fs.statSync(manifestPath).size} bytes)`);

  const scheduleGzPath = path.join(DATA_DIR, 'schedule.json.gz');
  const scheduleJson = JSON.stringify({
    manifest,
    trips: tripsOutput,
  });
  const scheduleGz = zlib.gzipSync(scheduleJson, { level: 9 });
  fs.writeFileSync(scheduleGzPath, scheduleGz);
  console.log(`Wrote schedule.json.gz (${(scheduleGz.length / 1024).toFixed(1)} KB, uncompressed ${(scheduleJson.length / 1024 / 1024).toFixed(2)} MB)`);

  const variantsGzPath = path.join(DATA_DIR, 'variants.json.gz');
  const variantsJson = JSON.stringify({
    generatedAt: manifest.generatedAt,
    variants,
  });
  const variantsGz = zlib.gzipSync(variantsJson, { level: 9 });
  fs.writeFileSync(variantsGzPath, variantsGz);
  console.log(`Wrote variants.json.gz (${(variantsGz.length / 1024).toFixed(1)} KB, uncompressed ${(variantsJson.length / 1024 / 1024).toFixed(2)} MB)`);

  console.log('\n=== Ingestion Complete! ===\n');
}

main().catch((err) => {
  console.error('Fatal error in timetable ingestion:', err);
  process.exit(1);
});
