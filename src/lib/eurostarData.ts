/**
 * Eurostar International Passenger Rail Data Module.
 *
 * Combines:
 * - Authentic OpenStreetMap curved high-speed railway geometry (HS1, Channel Tunnel,
 *   LGV Nord, HSL 1, HSL 4 & HSL-Zuid — OSM Relations 2905896 & 8214799, ODbL 1.0)
 * - Accurate international terminal station metadata (Lille Europe, Paris Gare du Nord,
 *   Brussels-Midi, Rotterdam Centraal, Amsterdam Centraal; London St Pancras International
 *   is linked from the existing UK National Rail station dataset)
 * - Representative weekday bidirectional timetable based on published Eurostar 2025/2026
 *   service patterns (all times normalised to UK simulation clock GMT/UTC seconds;
 *   clearly identified as timetable-modelled services rather than live GPS telemetry)
 */

import {
  EUROSTAR_SEG_CHANNEL_TUNNEL,
  EUROSTAR_SEG_HS1_UK,
  EUROSTAR_SEG_HSL1_BRUSSELS,
  EUROSTAR_SEG_HSL4_ROTTERDAM,
  EUROSTAR_SEG_HSL_ZUID_AMSTERDAM,
  EUROSTAR_SEG_LGV_NORD_NORTH,
  EUROSTAR_SEG_LGV_NORD_SOUTH,
  type LatLngTuple,
} from './eurostarGeometry';
import type {
  UkRailCallingPointRef,
  UkRailCallingStopDetail,
  UkRailScheduledTrip,
  UkRailSegmentRecord,
  UkRailVariant,
  UkRailwayStation,
} from './ukRailClient';

export const EUROSTAR_OPERATOR_CODE = 'ES' as const;

export const EUROSTAR_STATION_CRS_SET: ReadonlySet<string> = new Set([
  'STP',
  'XLE',
  'PNO',
  'BMI',
  'RTD',
  'AMS',
]);

export const EUROSTAR_CONTINENTAL_CRS_SET: ReadonlySet<string> = new Set([
  'XLE',
  'PNO',
  'BMI',
  'RTD',
  'AMS',
]);

export const EUROSTAR_SCHEDULE_DISCLOSURE =
  'Modelled from published Eurostar 2025/2026 weekday timetables (UK clock / GMT) on OpenStreetMap high-speed rail geometry — not live GPS telemetry.';

interface EurostarStationDef {
  readonly crs: string;
  readonly name: string;
  readonly lat: number;
  readonly lng: number;
}

const STP_DEF: EurostarStationDef = {
  crs: 'STP',
  name: 'London St Pancras International',
  lat: EUROSTAR_SEG_HS1_UK[0][0],
  lng: EUROSTAR_SEG_HS1_UK[0][1],
};

const XLE_DEF: EurostarStationDef = {
  crs: 'XLE',
  name: 'Lille Europe',
  lat: EUROSTAR_SEG_LGV_NORD_NORTH[EUROSTAR_SEG_LGV_NORD_NORTH.length - 1][0],
  lng: EUROSTAR_SEG_LGV_NORD_NORTH[EUROSTAR_SEG_LGV_NORD_NORTH.length - 1][1],
};

const PNO_DEF: EurostarStationDef = {
  crs: 'PNO',
  name: 'Paris Gare du Nord',
  lat: EUROSTAR_SEG_LGV_NORD_SOUTH[EUROSTAR_SEG_LGV_NORD_SOUTH.length - 1][0],
  lng: EUROSTAR_SEG_LGV_NORD_SOUTH[EUROSTAR_SEG_LGV_NORD_SOUTH.length - 1][1],
};

const BMI_DEF: EurostarStationDef = {
  crs: 'BMI',
  name: 'Brussels-Midi',
  lat: EUROSTAR_SEG_HSL1_BRUSSELS[EUROSTAR_SEG_HSL1_BRUSSELS.length - 1][0],
  lng: EUROSTAR_SEG_HSL1_BRUSSELS[EUROSTAR_SEG_HSL1_BRUSSELS.length - 1][1],
};

const RTD_DEF: EurostarStationDef = {
  crs: 'RTD',
  name: 'Rotterdam Centraal',
  lat: EUROSTAR_SEG_HSL4_ROTTERDAM[EUROSTAR_SEG_HSL4_ROTTERDAM.length - 1][0],
  lng: EUROSTAR_SEG_HSL4_ROTTERDAM[EUROSTAR_SEG_HSL4_ROTTERDAM.length - 1][1],
};

const AMS_DEF: EurostarStationDef = {
  crs: 'AMS',
  name: 'Amsterdam Centraal',
  lat: EUROSTAR_SEG_HSL_ZUID_AMSTERDAM[EUROSTAR_SEG_HSL_ZUID_AMSTERDAM.length - 1][0],
  lng: EUROSTAR_SEG_HSL_ZUID_AMSTERDAM[EUROSTAR_SEG_HSL_ZUID_AMSTERDAM.length - 1][1],
};

function haversineMeters(a: LatLngTuple, b: LatLngTuple): number {
  const R = 6371000;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function segmentLengthMeters(pts: readonly LatLngTuple[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += haversineMeters(pts[i - 1], pts[i]);
  }
  return total;
}

function concatSegments(segments: ReadonlyArray<readonly LatLngTuple[]>): [number, number][] {
  const out: [number, number][] = [];
  for (const seg of segments) {
    for (let i = 0; i < seg.length; i++) {
      const pt = seg[i];
      if (out.length > 0 && out[out.length - 1][0] === pt[0] && out[out.length - 1][1] === pt[1]) {
        continue;
      }
      out.push([pt[0], pt[1]]);
    }
  }
  return out;
}

function reversePath(path: ReadonlyArray<readonly [number, number]>): [number, number][] {
  const out: [number, number][] = new Array(path.length);
  for (let i = 0; i < path.length; i++) {
    const src = path[path.length - 1 - i];
    out[i] = [src[0], src[1]];
  }
  return out;
}

function computeBounds(path: readonly LatLngTuple[]): {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
} {
  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  for (let i = 0; i < path.length; i++) {
    const [lat, lng] = path[i];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return { minLat, maxLat, minLng, maxLng };
}

function toSec(hh: number, mm: number): number {
  return hh * 3600 + mm * 60;
}

function toCallingPoints(defs: readonly EurostarStationDef[]): UkRailCallingPointRef[] {
  return defs.map((d, idx) => ({
    seq: idx,
    crs: d.crs,
    name: d.name,
    lat: d.lat,
    lng: d.lng,
  }));
}

function makeScheduledTrip(
  id: string,
  varId: string,
  calls: UkRailCallingStopDetail[]
): UkRailScheduledTrip {
  const first = calls[0];
  const last = calls[calls.length - 1];
  const startSec = first.dep;
  const endSec = last.arr;
  const arrDeltas = calls.map((c) => c.arr - startSec);
  const dwells: Array<[number, number]> = calls.map((c) => [c.arr - startSec, c.dep - startSec]);
  return {
    id,
    op: EUROSTAR_OPERATOR_CODE,
    varId,
    orig: first.name,
    origCrs: first.crs,
    dest: last.name,
    destCrs: last.crs,
    dayOffset: 0,
    startSec,
    endSec,
    arrDeltas,
    dwells,
    calls,
  };
}

// ============================================================================
// 1. Continental Eurostar Terminal Stations
//    (London St Pancras International [STP] is already in stations.json.gz)
// ============================================================================

export const EUROSTAR_CONTINENTAL_STATIONS: readonly UkRailwayStation[] = [
  {
    id: 'XLE',
    name: 'Lille Europe',
    crs: 'XLE',
    tiploc: 'LILLEEU',
    atcoCode: null,
    nlc: '8722326',
    operator: 'SNCF Gares & Connexions (Eurostar International)',
    country: 'France',
    localAuthority: 'Lille · Hauts-de-France',
    lat: XLE_DEF.lat,
    lng: XLE_DEF.lng,
    annualEntriesExits: 7900000,
    stationRank: null,
    interchanges: null,
    accessibility: {
      category: 'Step-free international terminal',
      summary: 'Level-access lifts, escalators & assisted boarding between concourse and Eurostar platforms',
    },
    dataSource: 'OpenStreetMap (ODbL 1.0) · Published Eurostar International Hub Metadata',
    connectedTrack: {
      wayId: 2905896,
      layerClass: 'main',
      lineName: 'LGV Nord / HSL 1 (Eurostar International Corridor)',
      distanceMeters: 1.0,
      nearestTrackPoint: [XLE_DEF.lat, XLE_DEF.lng],
    },
  },
  {
    id: 'PNO',
    name: 'Paris Gare du Nord',
    crs: 'PNO',
    tiploc: 'PARISGN',
    atcoCode: null,
    nlc: '8727100',
    operator: 'SNCF Gares & Connexions (Eurostar International)',
    country: 'France',
    localAuthority: 'Paris · Île-de-France',
    lat: PNO_DEF.lat,
    lng: PNO_DEF.lng,
    annualEntriesExits: 226000000,
    stationRank: null,
    interchanges: null,
    accessibility: {
      category: 'Step-free international terminal',
      summary: 'Dedicated Eurostar Channel Terminal mezzanine with lift access to platforms 3–6',
    },
    dataSource: 'OpenStreetMap (ODbL 1.0) · Published Eurostar International Hub Metadata',
    connectedTrack: {
      wayId: 2905896,
      layerClass: 'main',
      lineName: 'LGV Nord (Eurostar Paris Terminus)',
      distanceMeters: 1.0,
      nearestTrackPoint: [PNO_DEF.lat, PNO_DEF.lng],
    },
  },
  {
    id: 'BMI',
    name: 'Brussels-Midi',
    crs: 'BMI',
    tiploc: 'BRUSMID',
    atcoCode: null,
    nlc: '8814001',
    operator: 'SNCB / NMBS (Eurostar International)',
    country: 'Belgium',
    localAuthority: 'Brussels-Capital Region',
    lat: BMI_DEF.lat,
    lng: BMI_DEF.lng,
    annualEntriesExits: 35000000,
    stationRank: null,
    interchanges: null,
    accessibility: {
      category: 'Step-free international terminal',
      summary: 'Dedicated Eurostar UK-bound terminal & lift access to high-speed platforms 1–2',
    },
    dataSource: 'OpenStreetMap (ODbL 1.0) · Published Eurostar International Hub Metadata',
    connectedTrack: {
      wayId: 8214799,
      layerClass: 'main',
      lineName: 'HSL 1 / Belgian Mainline (Eurostar Brussels Hub)',
      distanceMeters: 1.0,
      nearestTrackPoint: [BMI_DEF.lat, BMI_DEF.lng],
    },
  },
  {
    id: 'RTD',
    name: 'Rotterdam Centraal',
    crs: 'RTD',
    tiploc: 'ROTTDAM',
    atcoCode: null,
    nlc: '8400530',
    operator: 'NS / ProRail (Eurostar International)',
    country: 'Netherlands',
    localAuthority: 'Rotterdam · South Holland',
    lat: RTD_DEF.lat,
    lng: RTD_DEF.lng,
    annualEntriesExits: 36500000,
    stationRank: null,
    interchanges: null,
    accessibility: {
      category: 'Step-free international terminal',
      summary: 'Step-free lifts and escalators to the dedicated Eurostar UK-bound border terminal on platform 2',
    },
    dataSource: 'OpenStreetMap (ODbL 1.0) · Published Eurostar International Hub Metadata',
    connectedTrack: {
      wayId: 8214799,
      layerClass: 'main',
      lineName: 'HSL-Zuid (Eurostar Netherlands Corridor)',
      distanceMeters: 1.0,
      nearestTrackPoint: [RTD_DEF.lat, RTD_DEF.lng],
    },
  },
  {
    id: 'AMS',
    name: 'Amsterdam Centraal',
    crs: 'AMS',
    tiploc: 'AMSTRDM',
    atcoCode: null,
    nlc: '8400058',
    operator: 'NS / ProRail (Eurostar International)',
    country: 'Netherlands',
    localAuthority: 'Amsterdam · North Holland',
    lat: AMS_DEF.lat,
    lng: AMS_DEF.lng,
    annualEntriesExits: 72000000,
    stationRank: null,
    interchanges: null,
    accessibility: {
      category: 'Step-free international terminal',
      summary: 'Expanded UK-bound Eurostar terminal at platform 15b with step-free lift and ramp access',
    },
    dataSource: 'OpenStreetMap (ODbL 1.0) · Published Eurostar International Hub Metadata',
    connectedTrack: {
      wayId: 8214799,
      layerClass: 'main',
      lineName: 'HSL-Zuid / Schiphol Corridor (Eurostar Amsterdam Terminus)',
      distanceMeters: 1.0,
      nearestTrackPoint: [AMS_DEF.lat, AMS_DEF.lng],
    },
  },
];

// ============================================================================
// 2. Infrastructure Track Segments for Main Railway Lines Overlay
//    (UK HS1 is already provided by the existing OSM UK railway dataset;
//     these segments extend Main Railway Lines seamlessly through the
//     Channel Tunnel and along the Eurostar high-speed corridor only.)
// ============================================================================

export const EUROSTAR_CONTINENTAL_RAIL_SEGMENTS: readonly UkRailSegmentRecord[] = [
  {
    id: 9900001,
    cls: 'main',
    country: 'International',
    name: 'Channel Tunnel (UK – France)',
    ref: 'Eurotunnel / HS1–LGV Nord',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '160 km/h (100 mph)',
    tracks: '2',
    bridge: null,
    tunnel: 'yes',
    operator: 'Getlink / Eurostar',
    owner: 'Getlink',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_CHANNEL_TUNNEL.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_CHANNEL_TUNNEL)),
    bounds: computeBounds(EUROSTAR_SEG_CHANNEL_TUNNEL),
    path: EUROSTAR_SEG_CHANNEL_TUNNEL.map(([lat, lng]) => [lat, lng]),
  },
  {
    id: 9900002,
    cls: 'main',
    country: 'France',
    name: 'LGV Nord (Calais-Fréthun – Lille Europe)',
    ref: 'LGV Nord',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '300 km/h (186 mph)',
    tracks: '2',
    bridge: null,
    tunnel: null,
    operator: 'SNCF Réseau / Eurostar',
    owner: 'SNCF Réseau',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_LGV_NORD_NORTH.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_LGV_NORD_NORTH)),
    bounds: computeBounds(EUROSTAR_SEG_LGV_NORD_NORTH),
    path: EUROSTAR_SEG_LGV_NORD_NORTH.map(([lat, lng]) => [lat, lng]),
  },
  {
    id: 9900003,
    cls: 'main',
    country: 'France',
    name: 'LGV Nord (Lille Europe – Paris Gare du Nord)',
    ref: 'LGV Nord',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '300 km/h (186 mph)',
    tracks: '2',
    bridge: null,
    tunnel: null,
    operator: 'SNCF Réseau / Eurostar',
    owner: 'SNCF Réseau',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_LGV_NORD_SOUTH.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_LGV_NORD_SOUTH)),
    bounds: computeBounds(EUROSTAR_SEG_LGV_NORD_SOUTH),
    path: EUROSTAR_SEG_LGV_NORD_SOUTH.map(([lat, lng]) => [lat, lng]),
  },
  {
    id: 9900004,
    cls: 'main',
    country: 'Belgium',
    name: 'HSL 1 (Lille Europe – Brussels-Midi)',
    ref: 'HSL 1 / LGV 1',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '300 km/h (186 mph)',
    tracks: '2',
    bridge: null,
    tunnel: null,
    operator: 'Infrabel / SNCF Réseau / Eurostar',
    owner: 'Infrabel',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_HSL1_BRUSSELS.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_HSL1_BRUSSELS)),
    bounds: computeBounds(EUROSTAR_SEG_HSL1_BRUSSELS),
    path: EUROSTAR_SEG_HSL1_BRUSSELS.map(([lat, lng]) => [lat, lng]),
  },
  {
    id: 9900005,
    cls: 'main',
    country: 'Netherlands',
    name: 'HSL 4 & HSL-Zuid (Brussels-Midi – Rotterdam Centraal)',
    ref: 'HSL 4 / HSL-Zuid',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '300 km/h (186 mph)',
    tracks: '2',
    bridge: null,
    tunnel: null,
    operator: 'Infrabel / ProRail / Eurostar',
    owner: 'ProRail / Infrabel',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_HSL4_ROTTERDAM.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_HSL4_ROTTERDAM)),
    bounds: computeBounds(EUROSTAR_SEG_HSL4_ROTTERDAM),
    path: EUROSTAR_SEG_HSL4_ROTTERDAM.map(([lat, lng]) => [lat, lng]),
  },
  {
    id: 9900006,
    cls: 'main',
    country: 'Netherlands',
    name: 'HSL-Zuid & Schiphol Corridor (Rotterdam Centraal – Amsterdam Centraal)',
    ref: 'HSL-Zuid',
    railway: 'rail',
    usage: 'main',
    service: null,
    gauge: '1435',
    electrified: 'contact_line',
    voltage: '25000',
    frequency: '50',
    maxspeed: '300 km/h (186 mph)',
    tracks: '2',
    bridge: null,
    tunnel: null,
    operator: 'ProRail / Eurostar',
    owner: 'ProRail',
    network: 'Eurostar International Corridor',
    highspeed: 'yes',
    nodeCount: EUROSTAR_SEG_HSL_ZUID_AMSTERDAM.length,
    lengthM: Math.round(segmentLengthMeters(EUROSTAR_SEG_HSL_ZUID_AMSTERDAM)),
    bounds: computeBounds(EUROSTAR_SEG_HSL_ZUID_AMSTERDAM),
    path: EUROSTAR_SEG_HSL_ZUID_AMSTERDAM.map(([lat, lng]) => [lat, lng]),
  },
];

// ============================================================================
// 3. Stitched Bidirectional Eurostar Route Variants & Timetable Trips
// ============================================================================

const LEN_HS1_UK = segmentLengthMeters(EUROSTAR_SEG_HS1_UK);
const LEN_TUNNEL = segmentLengthMeters(EUROSTAR_SEG_CHANNEL_TUNNEL);
const LEN_LGV_N = segmentLengthMeters(EUROSTAR_SEG_LGV_NORD_NORTH);
const LEN_LGV_S = segmentLengthMeters(EUROSTAR_SEG_LGV_NORD_SOUTH);
const LEN_HSL1 = segmentLengthMeters(EUROSTAR_SEG_HSL1_BRUSSELS);
const LEN_HSL4_RTD = segmentLengthMeters(EUROSTAR_SEG_HSL4_ROTTERDAM);
const LEN_ZUID_AMS = segmentLengthMeters(EUROSTAR_SEG_HSL_ZUID_AMSTERDAM);

const DIST_STP_TO_XLE = LEN_HS1_UK + LEN_TUNNEL + LEN_LGV_N;
const DIST_STP_TO_PNO = DIST_STP_TO_XLE + LEN_LGV_S;
const DIST_STP_TO_BMI = DIST_STP_TO_XLE + LEN_HSL1;
const DIST_STP_TO_RTD = DIST_STP_TO_BMI + LEN_HSL4_RTD;
const DIST_STP_TO_AMS = DIST_STP_TO_RTD + LEN_ZUID_AMS;

/** Total unique Eurostar corridor track length (HS1 + Channel Tunnel + LGV Nord + HSL 1 + HSL 4 + HSL-Zuid) */
export const EUROSTAR_UNIQUE_CORRIDOR_KM = Math.round(
  (LEN_HS1_UK + LEN_TUNNEL + LEN_LGV_N + LEN_LGV_S + LEN_HSL1 + LEN_HSL4_RTD + LEN_ZUID_AMS) / 1000
);

const PATH_LON_PAR = concatSegments([
  EUROSTAR_SEG_HS1_UK,
  EUROSTAR_SEG_CHANNEL_TUNNEL,
  EUROSTAR_SEG_LGV_NORD_NORTH,
  EUROSTAR_SEG_LGV_NORD_SOUTH,
]);
const PATH_PAR_LON = reversePath(PATH_LON_PAR);

const PATH_LON_BRU = concatSegments([
  EUROSTAR_SEG_HS1_UK,
  EUROSTAR_SEG_CHANNEL_TUNNEL,
  EUROSTAR_SEG_LGV_NORD_NORTH,
  EUROSTAR_SEG_HSL1_BRUSSELS,
]);
const PATH_BRU_LON = reversePath(PATH_LON_BRU);

const PATH_LON_AMS = concatSegments([
  EUROSTAR_SEG_HS1_UK,
  EUROSTAR_SEG_CHANNEL_TUNNEL,
  EUROSTAR_SEG_LGV_NORD_NORTH,
  EUROSTAR_SEG_HSL1_BRUSSELS,
  EUROSTAR_SEG_HSL4_ROTTERDAM,
  EUROSTAR_SEG_HSL_ZUID_AMSTERDAM,
]);
const PATH_AMS_LON = reversePath(PATH_LON_AMS);

// Published weekday departure times (all in UK GMT/UTC hours & minutes so they sync
// seamlessly with the UK simulation clock; CET departures are shifted by -1h to UK time).

interface ParisTripSpec {
  readonly headcode: string;
  readonly depH: number;
  readonly depM: number;
  readonly callLille?: boolean;
}

const LON_TO_PAR_SCHEDULE: readonly ParisTripSpec[] = [
  { headcode: '9002', depH: 6, depM: 1 },
  { headcode: '9004', depH: 7, depM: 1 },
  { headcode: '9008', depH: 8, depM: 1 },
  { headcode: '9014', depH: 9, depM: 31, callLille: true },
  { headcode: '9018', depH: 10, depM: 31 },
  { headcode: '9022', depH: 11, depM: 31 },
  { headcode: '9024', depH: 12, depM: 31 },
  { headcode: '9028', depH: 13, depM: 31 },
  { headcode: '9032', depH: 14, depM: 31 },
  { headcode: '9036', depH: 15, depM: 31 },
  { headcode: '9040', depH: 16, depM: 31, callLille: true },
  { headcode: '9044', depH: 17, depM: 31 },
  { headcode: '9046', depH: 18, depM: 1 },
  { headcode: '9050', depH: 19, depM: 1 },
  { headcode: '9054', depH: 19, depM: 31 },
  { headcode: '9058', depH: 20, depM: 1 },
];

// Paris departures converted from CET to UK simulation clock (GMT = CET - 1h)
const PAR_TO_LON_SCHEDULE: readonly ParisTripSpec[] = [
  { headcode: '9007', depH: 6, depM: 13 }, // 07:13 CET
  { headcode: '9011', depH: 7, depM: 13 }, // 08:13 CET
  { headcode: '9015', depH: 8, depM: 13, callLille: true }, // 09:13 CET
  { headcode: '9019', depH: 9, depM: 13 }, // 10:13 CET
  { headcode: '9023', depH: 10, depM: 13 }, // 11:13 CET
  { headcode: '9027', depH: 11, depM: 13 }, // 12:13 CET
  { headcode: '9031', depH: 12, depM: 13 }, // 13:13 CET
  { headcode: '9035', depH: 13, depM: 13 }, // 14:13 CET
  { headcode: '9039', depH: 14, depM: 13 }, // 15:13 CET
  { headcode: '9043', depH: 15, depM: 13 }, // 16:13 CET
  { headcode: '9047', depH: 16, depM: 13, callLille: true }, // 17:13 CET
  { headcode: '9051', depH: 17, depM: 13 }, // 18:13 CET
  { headcode: '9055', depH: 18, depM: 13 }, // 19:13 CET
  { headcode: '9059', depH: 19, depM: 13 }, // 20:13 CET
  { headcode: '9063', depH: 20, depM: 13 }, // 21:13 CET
  { headcode: '9067', depH: 20, depM: 43 }, // 21:43 CET
];

interface BrusselsTripSpec {
  readonly headcode: string;
  readonly depH: number;
  readonly depM: number;
}

const LON_TO_BRU_SCHEDULE: readonly BrusselsTripSpec[] = [
  { headcode: '9116', depH: 9, depM: 4 },
  { headcode: '9132', depH: 13, depM: 4 },
  { headcode: '9148', depH: 17, depM: 4 },
  { headcode: '9156', depH: 19, depM: 34 },
];

// Brussels-Midi departures converted from CET to UK simulation clock (GMT = CET - 1h)
const BRU_TO_LON_SCHEDULE: readonly BrusselsTripSpec[] = [
  { headcode: '9113', depH: 6, depM: 56 }, // 07:56 CET
  { headcode: '9125', depH: 9, depM: 56 }, // 10:56 CET
  { headcode: '9141', depH: 13, depM: 56 }, // 14:56 CET
  { headcode: '9157', depH: 17, depM: 56 }, // 18:56 CET
];

interface AmsterdamTripSpec {
  readonly headcode: string;
  readonly depH: number;
  readonly depM: number;
}

const LON_TO_AMS_SCHEDULE: readonly AmsterdamTripSpec[] = [
  { headcode: '9108', depH: 6, depM: 16 },
  { headcode: '9114', depH: 8, depM: 16 },
  { headcode: '9126', depH: 11, depM: 4 },
  { headcode: '9142', depH: 15, depM: 4 },
  { headcode: '9152', depH: 18, depM: 4 },
];

// Amsterdam Centraal departures converted from CET to UK simulation clock (GMT = CET - 1h)
const AMS_TO_LON_SCHEDULE: readonly AmsterdamTripSpec[] = [
  { headcode: '9109', depH: 6, depM: 47 }, // 07:47 CET
  { headcode: '9117', depH: 8, depM: 47 }, // 09:47 CET
  { headcode: '9133', depH: 12, depM: 47 }, // 13:47 CET
  { headcode: '9149', depH: 15, depM: 47 }, // 16:47 CET
  { headcode: '9161', depH: 17, depM: 47 }, // 18:47 CET
];

function buildEurostarData(): {
  variants: Record<string, UkRailVariant>;
  trips: UkRailScheduledTrip[];
} {
  const lonParDirectCount = LON_TO_PAR_SCHEDULE.filter((s) => !s.callLille).length;
  const lonParLilleCount = LON_TO_PAR_SCHEDULE.filter((s) => s.callLille).length;
  const parLonDirectCount = PAR_TO_LON_SCHEDULE.filter((s) => !s.callLille).length;
  const parLonLilleCount = PAR_TO_LON_SCHEDULE.filter((s) => s.callLille).length;

  const variants: Record<string, UkRailVariant> = {
    'ES:lon-par-direct': {
      variantId: 'ES:lon-par-direct',
      op: EUROSTAR_OPERATOR_CODE,
      origin: STP_DEF.name,
      originCrs: STP_DEF.crs,
      destination: PNO_DEF.name,
      destCrs: PNO_DEF.crs,
      tripCount: lonParDirectCount,
      totalDistM: Math.round(DIST_STP_TO_PNO),
      path: PATH_LON_PAR,
      callingPoints: toCallingPoints([STP_DEF, PNO_DEF]),
      stopDistances: [0, Math.round(DIST_STP_TO_PNO)],
    },
    'ES:lon-par-lille': {
      variantId: 'ES:lon-par-lille',
      op: EUROSTAR_OPERATOR_CODE,
      origin: STP_DEF.name,
      originCrs: STP_DEF.crs,
      destination: PNO_DEF.name,
      destCrs: PNO_DEF.crs,
      tripCount: lonParLilleCount,
      totalDistM: Math.round(DIST_STP_TO_PNO),
      path: PATH_LON_PAR,
      callingPoints: toCallingPoints([STP_DEF, XLE_DEF, PNO_DEF]),
      stopDistances: [0, Math.round(DIST_STP_TO_XLE), Math.round(DIST_STP_TO_PNO)],
    },
    'ES:par-lon-direct': {
      variantId: 'ES:par-lon-direct',
      op: EUROSTAR_OPERATOR_CODE,
      origin: PNO_DEF.name,
      originCrs: PNO_DEF.crs,
      destination: STP_DEF.name,
      destCrs: STP_DEF.crs,
      tripCount: parLonDirectCount,
      totalDistM: Math.round(DIST_STP_TO_PNO),
      path: PATH_PAR_LON,
      callingPoints: toCallingPoints([PNO_DEF, STP_DEF]),
      stopDistances: [0, Math.round(DIST_STP_TO_PNO)],
    },
    'ES:par-lon-lille': {
      variantId: 'ES:par-lon-lille',
      op: EUROSTAR_OPERATOR_CODE,
      origin: PNO_DEF.name,
      originCrs: PNO_DEF.crs,
      destination: STP_DEF.name,
      destCrs: STP_DEF.crs,
      tripCount: parLonLilleCount,
      totalDistM: Math.round(DIST_STP_TO_PNO),
      path: PATH_PAR_LON,
      callingPoints: toCallingPoints([PNO_DEF, XLE_DEF, STP_DEF]),
      stopDistances: [0, Math.round(LEN_LGV_S), Math.round(DIST_STP_TO_PNO)],
    },
    'ES:lon-bru-lille': {
      variantId: 'ES:lon-bru-lille',
      op: EUROSTAR_OPERATOR_CODE,
      origin: STP_DEF.name,
      originCrs: STP_DEF.crs,
      destination: BMI_DEF.name,
      destCrs: BMI_DEF.crs,
      tripCount: LON_TO_BRU_SCHEDULE.length,
      totalDistM: Math.round(DIST_STP_TO_BMI),
      path: PATH_LON_BRU,
      callingPoints: toCallingPoints([STP_DEF, XLE_DEF, BMI_DEF]),
      stopDistances: [0, Math.round(DIST_STP_TO_XLE), Math.round(DIST_STP_TO_BMI)],
    },
    'ES:bru-lon-lille': {
      variantId: 'ES:bru-lon-lille',
      op: EUROSTAR_OPERATOR_CODE,
      origin: BMI_DEF.name,
      originCrs: BMI_DEF.crs,
      destination: STP_DEF.name,
      destCrs: STP_DEF.crs,
      tripCount: BRU_TO_LON_SCHEDULE.length,
      totalDistM: Math.round(DIST_STP_TO_BMI),
      path: PATH_BRU_LON,
      callingPoints: toCallingPoints([BMI_DEF, XLE_DEF, STP_DEF]),
      stopDistances: [0, Math.round(LEN_HSL1), Math.round(DIST_STP_TO_BMI)],
    },
    'ES:lon-ams': {
      variantId: 'ES:lon-ams',
      op: EUROSTAR_OPERATOR_CODE,
      origin: STP_DEF.name,
      originCrs: STP_DEF.crs,
      destination: AMS_DEF.name,
      destCrs: AMS_DEF.crs,
      tripCount: LON_TO_AMS_SCHEDULE.length,
      totalDistM: Math.round(DIST_STP_TO_AMS),
      path: PATH_LON_AMS,
      callingPoints: toCallingPoints([STP_DEF, BMI_DEF, RTD_DEF, AMS_DEF]),
      stopDistances: [
        0,
        Math.round(DIST_STP_TO_BMI),
        Math.round(DIST_STP_TO_RTD),
        Math.round(DIST_STP_TO_AMS),
      ],
    },
    'ES:ams-lon': {
      variantId: 'ES:ams-lon',
      op: EUROSTAR_OPERATOR_CODE,
      origin: AMS_DEF.name,
      originCrs: AMS_DEF.crs,
      destination: STP_DEF.name,
      destCrs: STP_DEF.crs,
      tripCount: AMS_TO_LON_SCHEDULE.length,
      totalDistM: Math.round(DIST_STP_TO_AMS),
      path: PATH_AMS_LON,
      callingPoints: toCallingPoints([AMS_DEF, RTD_DEF, BMI_DEF, STP_DEF]),
      stopDistances: [
        0,
        Math.round(LEN_ZUID_AMS),
        Math.round(LEN_ZUID_AMS + LEN_HSL4_RTD),
        Math.round(DIST_STP_TO_AMS),
      ],
    },
  };

  const trips: UkRailScheduledTrip[] = [];

  // 1. London -> Paris (16 southbound services)
  for (const spec of LON_TO_PAR_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    if (spec.callLille) {
      const lilleArr = dep + 82 * 60; // 1h22m
      const lilleDep = lilleArr + 4 * 60; // 4m station dwell
      const parArr = lilleDep + 60 * 60; // 1h00m Lille -> Paris
      trips.push(
        makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:lon-par-lille', [
          { crs: STP_DEF.crs, name: STP_DEF.name, arr: dep, dep },
          { crs: XLE_DEF.crs, name: XLE_DEF.name, arr: lilleArr, dep: lilleDep },
          { crs: PNO_DEF.crs, name: PNO_DEF.name, arr: parArr, dep: parArr },
        ])
      );
    } else {
      const parArr = dep + 136 * 60; // 2h16m direct
      trips.push(
        makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:lon-par-direct', [
          { crs: STP_DEF.crs, name: STP_DEF.name, arr: dep, dep },
          { crs: PNO_DEF.crs, name: PNO_DEF.name, arr: parArr, dep: parArr },
        ])
      );
    }
  }

  // 2. Paris -> London (16 northbound services)
  for (const spec of PAR_TO_LON_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    if (spec.callLille) {
      const lilleArr = dep + 60 * 60; // 1h00m Paris -> Lille
      const lilleDep = lilleArr + 4 * 60; // 4m dwell
      const lonArr = lilleDep + 83 * 60; // 1h23m Lille -> London
      trips.push(
        makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:par-lon-lille', [
          { crs: PNO_DEF.crs, name: PNO_DEF.name, arr: dep, dep },
          { crs: XLE_DEF.crs, name: XLE_DEF.name, arr: lilleArr, dep: lilleDep },
          { crs: STP_DEF.crs, name: STP_DEF.name, arr: lonArr, dep: lonArr },
        ])
      );
    } else {
      const lonArr = dep + 137 * 60; // 2h17m direct
      trips.push(
        makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:par-lon-direct', [
          { crs: PNO_DEF.crs, name: PNO_DEF.name, arr: dep, dep },
          { crs: STP_DEF.crs, name: STP_DEF.name, arr: lonArr, dep: lonArr },
        ])
      );
    }
  }

  // 3. London -> Lille Europe -> Brussels-Midi (4 eastbound services)
  for (const spec of LON_TO_BRU_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    const lilleArr = dep + 82 * 60; // 1h22m
    const lilleDep = lilleArr + 4 * 60; // 4m dwell
    const bruArr = lilleDep + 35 * 60; // 35m Lille -> Brussels-Midi (total 2h01m)
    trips.push(
      makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:lon-bru-lille', [
        { crs: STP_DEF.crs, name: STP_DEF.name, arr: dep, dep },
        { crs: XLE_DEF.crs, name: XLE_DEF.name, arr: lilleArr, dep: lilleDep },
        { crs: BMI_DEF.crs, name: BMI_DEF.name, arr: bruArr, dep: bruArr },
      ])
    );
  }

  // 4. Brussels-Midi -> Lille Europe -> London (4 westbound services)
  for (const spec of BRU_TO_LON_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    const lilleArr = dep + 35 * 60; // 35m
    const lilleDep = lilleArr + 4 * 60; // 4m dwell
    const lonArr = lilleDep + 82 * 60; // 1h22m (total 2h01m)
    trips.push(
      makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:bru-lon-lille', [
        { crs: BMI_DEF.crs, name: BMI_DEF.name, arr: dep, dep },
        { crs: XLE_DEF.crs, name: XLE_DEF.name, arr: lilleArr, dep: lilleDep },
        { crs: STP_DEF.crs, name: STP_DEF.name, arr: lonArr, dep: lonArr },
      ])
    );
  }

  // 5. London -> Brussels-Midi -> Rotterdam Centraal -> Amsterdam Centraal (5 eastbound services)
  for (const spec of LON_TO_AMS_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    const bruArr = dep + 116 * 60; // 1h56m non-stop to Brussels-Midi
    const bruDep = bruArr + 9 * 60; // 9m dwell at Brussels-Midi
    const rtdArr = bruDep + 70 * 60; // 1h10m Brussels-Midi -> Rotterdam Centraal
    const rtdDep = rtdArr + 3 * 60; // 3m dwell
    const amsArr = rtdDep + 41 * 60; // 41m Rotterdam -> Amsterdam Centraal (total 3h59m)
    trips.push(
      makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:lon-ams', [
        { crs: STP_DEF.crs, name: STP_DEF.name, arr: dep, dep },
        { crs: BMI_DEF.crs, name: BMI_DEF.name, arr: bruArr, dep: bruDep },
        { crs: RTD_DEF.crs, name: RTD_DEF.name, arr: rtdArr, dep: rtdDep },
        { crs: AMS_DEF.crs, name: AMS_DEF.name, arr: amsArr, dep: amsArr },
      ])
    );
  }

  // 6. Amsterdam Centraal -> Rotterdam Centraal -> Brussels-Midi -> London (5 westbound services)
  for (const spec of AMS_TO_LON_SCHEDULE) {
    const dep = toSec(spec.depH, spec.depM);
    const rtdArr = dep + 41 * 60; // 41m Amsterdam -> Rotterdam
    const rtdDep = rtdArr + 4 * 60; // 4m dwell
    const bruArr = rtdDep + 70 * 60; // 1h10m Rotterdam -> Brussels-Midi
    const bruDep = bruArr + 12 * 60; // 12m operational dwell at Brussels-Midi
    const lonArr = bruDep + 116 * 60; // 1h56m Brussels-Midi -> London St Pancras (total 4h03m)
    trips.push(
      makeScheduledTrip(`INT_ES${spec.headcode}`, 'ES:ams-lon', [
        { crs: AMS_DEF.crs, name: AMS_DEF.name, arr: dep, dep },
        { crs: RTD_DEF.crs, name: RTD_DEF.name, arr: rtdArr, dep: rtdDep },
        { crs: BMI_DEF.crs, name: BMI_DEF.name, arr: bruArr, dep: bruDep },
        { crs: STP_DEF.crs, name: STP_DEF.name, arr: lonArr, dep: lonArr },
      ])
    );
  }

  return { variants, trips };
}

const builtEurostar = buildEurostarData();

export const EUROSTAR_VARIANTS: Readonly<Record<string, UkRailVariant>> = builtEurostar.variants;
export const EUROSTAR_TRIPS: readonly UkRailScheduledTrip[] = builtEurostar.trips;
export const EUROSTAR_DAILY_SERVICE_COUNT = EUROSTAR_TRIPS.length;
export const EUROSTAR_VARIANT_COUNT = Object.keys(EUROSTAR_VARIANTS).length;
