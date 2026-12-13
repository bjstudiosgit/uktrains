import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA_DIR, REGISTERED_COUNTY_MANIFEST, readCountyGeoBundle } from './registry.mjs';

function pointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lng;
    const yi = ring[i].lat;
    const xj = ring[j].lng;
    const yj = ring[j].lat;
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function extractRings(paths) {
  const rings = [];
  if (!Array.isArray(paths)) return rings;
  for (const item of paths) {
    if (!Array.isArray(item) || item.length === 0) continue;
    if (typeof item[0]?.lat === 'number') {
      rings.push(item);
    } else if (Array.isArray(item[0])) {
      for (const sub of item) {
        if (Array.isArray(sub) && sub.length > 0 && typeof sub[0]?.lat === 'number') {
          rings.push(sub);
        }
      }
    }
  }
  return rings;
}

function buildCountyPolygons() {
  const map = new Map();
  for (const county of REGISTERED_COUNTY_MANIFEST) {
    const geo = readCountyGeoBundle(county.id);
    const wardPolys = [];
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const w of geo.wards || []) {
      const rings = extractRings(w.paths);
      if (rings.length === 0) continue;
      let wMinLat = Infinity, wMaxLat = -Infinity, wMinLng = Infinity, wMaxLng = -Infinity;
      for (const ring of rings) {
        for (const p of ring) {
          if (p.lat < wMinLat) wMinLat = p.lat;
          if (p.lat > wMaxLat) wMaxLat = p.lat;
          if (p.lng < wMinLng) wMinLng = p.lng;
          if (p.lng > wMaxLng) wMaxLng = p.lng;
        }
      }
      if (wMinLat < minLat) minLat = wMinLat;
      if (wMaxLat > maxLat) maxLat = wMaxLat;
      if (wMinLng < minLng) minLng = wMinLng;
      if (wMaxLng > maxLng) maxLng = wMaxLng;
      wardPolys.push({
        bounds: { south: wMinLat, north: wMaxLat, west: wMinLng, east: wMaxLng },
        paths: rings,
      });
    }
    map.set(county.id, {
      id: county.id,
      name: county.name,
      bounds: { south: minLat, north: maxLat, west: minLng, east: maxLng },
      wardPolys,
    });
  }
  return map;
}

function findCountyForPoint(lat, lng, countyPolys) {
  for (const [countyId, c] of countyPolys.entries()) {
    const b = c.bounds;
    if (lat < b.south || lat > b.north || lng < b.west || lng > b.east) continue;
    for (const wp of c.wardPolys) {
      const wb = wp.bounds;
      if (wb && (lat < wb.south || lat > wb.north || lng < wb.west || lng > wb.east)) continue;
      for (const ring of wp.paths) {
        if (pointInRing(lat, lng, ring)) return countyId;
      }
    }
  }
  return null;
}

export function runTransportAudit() {
  console.log('\n=== Stage 3: Transport Coverage Audit Across All 5 North West Counties ===');
  const countyPolys = buildCountyPolygons();

  const transitPath = path.join(DATA_DIR, 'oldham-transit.json.gz');
  const railPath = path.join(DATA_DIR, 'gm-rail.json');

  const transit = JSON.parse(zlib.gunzipSync(fs.readFileSync(transitPath)).toString('utf8'));
  const rail = JSON.parse(fs.readFileSync(railPath, 'utf8'));

  const byCounty = {};
  for (const c of REGISTERED_COUNTY_MANIFEST) {
    byCounty[c.id] = {
      countyId: c.id,
      countyName: c.name,
      busStops: 0,
      busServices: new Set(),
      tramStops: 0,
      tramLines: new Set(),
      railStations: 0,
      railOperators: new Set(),
      busRouteSegmentsEntering: 0,
      railRouteSegmentsEntering: 0,
      hasTimetableSimulation: false,
      hasLiveGpsTracking: false,
      busStatus: 'unavailable',
      railStatus: 'unavailable',
      tramStatus: 'unavailable',
      notes: '',
    };
  }

  let outsideNwBusStops = 0;
  let outsideNwRailStations = 0;

  // Audit stops from TfGM bus + Metrolink
  for (const s of transit.stops || []) {
    const cid = findCountyForPoint(s.lat, s.lng, countyPolys);
    if (!cid) {
      if (s.mode === 'bus') outsideNwBusStops++;
      continue;
    }
    const rec = byCounty[cid];
    if (s.mode === 'bus') {
      rec.busStops++;
      for (const svc of s.services || []) rec.busServices.add(svc.serviceId);
    } else if (s.mode === 'tram') {
      rec.tramStops++;
      for (const svc of s.services || []) rec.tramLines.add(svc.serviceId);
    }
  }

  // Audit rail stations
  for (const s of rail.stops || []) {
    const cid = findCountyForPoint(s.lat, s.lng, countyPolys);
    if (!cid) {
      outsideNwRailStations++;
      continue;
    }
    const rec = byCounty[cid];
    rec.railStations++;
    for (const svc of s.services || []) rec.railOperators.add(svc.serviceId);
  }

  // Audit route geometry penetration into each county (sample vertices for speed & accuracy)
  const extractLatLng = (pt) => (Array.isArray(pt) ? { lat: pt[0], lng: pt[1] } : pt);

  for (const svc of transit.services || []) {
    if (svc.mode !== 'bus') continue;
    const touchedCounties = new Set();
    for (const v of svc.variants || []) {
      const pts = v.fullPath || [];
      const step = Math.max(1, Math.floor(pts.length / 25));
      for (let i = 0; i < pts.length; i += step) {
        const ll = extractLatLng(pts[i]);
        if (!ll || typeof ll.lat !== 'number') continue;
        const cid = findCountyForPoint(ll.lat, ll.lng, countyPolys);
        if (cid) touchedCounties.add(cid);
      }
    }
    for (const cid of touchedCounties) {
      byCounty[cid].busRouteSegmentsEntering++;
    }
  }

  for (const svc of rail.services || []) {
    const touchedCounties = new Set();
    for (const v of svc.variants || []) {
      const pts = v.fullPath || [];
      const step = Math.max(1, Math.floor(pts.length / 40));
      for (let i = 0; i < pts.length; i += step) {
        const ll = extractLatLng(pts[i]);
        if (!ll || typeof ll.lat !== 'number') continue;
        const cid = findCountyForPoint(ll.lat, ll.lng, countyPolys);
        if (cid) touchedCounties.add(cid);
      }
    }
    for (const cid of touchedCounties) {
      byCounty[cid].railRouteSegmentsEntering++;
    }
  }

  const serializedByCounty = {};
  for (const c of REGISTERED_COUNTY_MANIFEST) {
    const rec = byCounty[c.id];
    const busServicesCount = rec.busServices.size;
    const tramLinesCount = rec.tramLines.size;
    const railOperatorsCount = rec.railOperators.size;

    const busStatus =
      c.id === 'greater_manchester'
        ? rec.busStops > 10000
          ? 'complete'
          : 'partial'
        : rec.busStops > 0 || rec.busRouteSegmentsEntering > 0
          ? 'partial'
          : 'unavailable';

    const railStatus =
      c.id === 'greater_manchester'
        ? rec.railStations >= 90
          ? 'complete'
          : 'partial'
        : rec.railStations > 0 || rec.railRouteSegmentsEntering > 0
          ? 'partial'
          : 'unavailable';

    const tramStatus =
      c.id === 'greater_manchester'
        ? rec.tramStops >= 90
          ? 'complete'
          : 'partial'
        : 'unavailable';

    const hasTimetableSimulation =
      c.id === 'greater_manchester' ||
      rec.busRouteSegmentsEntering > 0 ||
      rec.railRouteSegmentsEntering > 0;

    let note = '';
    if (c.id === 'greater_manchester') {
      note = `Full TfGM Bee Network (${rec.busStops.toLocaleString('en-GB')} bus stops, ${tramLinesCount} Metrolink lines / ${rec.tramStops} platforms) + ${rec.railStations} National Rail stations. Animated vehicles use scheduled timetables (not live GPS).`;
    } else if (busStatus === 'partial' || railStatus === 'partial') {
      const parts = [];
      if (rec.busStops > 0 || rec.busRouteSegmentsEntering > 0) {
        parts.push(`${rec.busStops} cross-boundary GM bus stops / ${rec.busRouteSegmentsEntering} routes entering`);
      } else {
        parts.push('no local bus feed imported');
      }
      if (rec.railRouteSegmentsEntering > 0 || rec.railStations > 0) {
        parts.push(`${rec.railStations} loaded rail stations / ${rec.railRouteSegmentsEntering} regional rail operators traversing`);
      } else {
        parts.push('no local rail feed imported');
      }
      note = `Cross-boundary corridors only (${parts.join('; ')}). Local county BODS / Merseyrail / Cumbria rail feeds not yet imported; no services fabricated.`;
    } else {
      note = 'No local bus, tram, or rail timetable feed imported yet; no services fabricated.';
    }

    serializedByCounty[c.id] = {
      countyId: c.id,
      countyName: c.name,
      busStops: rec.busStops,
      busServices: busServicesCount,
      busRouteCorridors: rec.busRouteSegmentsEntering,
      tramStops: rec.tramStops,
      tramLines: tramLinesCount,
      railStations: rec.railStations,
      railOperators: railOperatorsCount,
      railRouteCorridors: rec.railRouteSegmentsEntering,
      hasTimetableSimulation,
      hasLiveGpsTracking: false,
      busStatus,
      railStatus,
      tramStatus,
      note,
    };

    console.log(
      `  [${c.name}] Bus stops=${rec.busStops} (routes entering=${rec.busRouteSegmentsEntering}, ${busStatus}) | Tram stops=${rec.tramStops} (${tramStatus}) | Rail stations=${rec.railStations} (corridors=${rec.railRouteSegmentsEntering}, ${railStatus})`
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    simulationMode: 'scheduled_timetable_only',
    liveGpsConnected: false,
    sources: {
      tfgmGtfs: {
        publisher: transit.meta?.feedPublisherName || 'Transport for Greater Manchester',
        feedDate: transit.meta?.feedDate || null,
        timetableRange: `${transit.meta?.timetableStartDate || ''}..${transit.meta?.timetableEndDate || ''}`,
        url: transit.meta?.gtfsSourceUrl || null,
      },
      nationalRailGtfs: {
        publisher: rail.meta?.feedPublisherName || 'National Rail',
        feedDate: rail.meta?.feedDate || null,
        timetableRange: `${rail.meta?.timetableStartDate || ''}..${rail.meta?.timetableEndDate || ''}`,
        url: rail.meta?.sourceUrl || null,
      },
    },
    totals: {
      busStopsLoaded: transit.meta?.counts?.busStopsTotal ?? 0,
      busServicesLoaded: transit.meta?.counts?.busServices ?? 0,
      tramStopsLoaded: transit.meta?.counts?.tramStopsTotal ?? 0,
      tramLinesLoaded: transit.meta?.counts?.tramServices ?? 0,
      railStationsLoaded: rail.meta?.counts?.railStopsTotal ?? 0,
      railOperatorsLoaded: rail.meta?.counts?.railServices ?? 0,
      outsideNorthWestBusStops: outsideNwBusStops,
      outsideNorthWestRailStations: outsideNwRailStations,
    },
    byCounty: serializedByCounty,
  };

  const outPath = path.join(DATA_DIR, 'transport-audit.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`Transport audit saved to ${outPath}`);
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runTransportAudit();
}
