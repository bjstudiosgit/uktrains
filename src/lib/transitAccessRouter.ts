import {
  GREATER_MANCHESTER_BOUNDS,
  GREATER_MANCHESTER_TOWNS,
  findGreaterManchesterArea,
  isPointInGreaterManchester,
  type GmAreaMatch,
} from '../data/greaterManchesterBoundary.ts';
import {
  accessModeCodeToMode,
  type AccessModeCode,
  type GmAccessNetworkArchive,
} from './gmAccessNetworkBuilder.ts';
import type {
  DailySimulationTrip,
  OldhamTransitDataset,
  TransitMode,
} from './transitTypes.ts';
import {
  classifyTravelTimeBand,
  type AccessDirection,
  type AccessHeatmapCell,
  type AccessHeatmapResponse,
  type AccessJourneyBreakdownResponse,
  type AccessPlaceOption,
  type JourneyLeg,
} from './transitAccessTypes.ts';

const LAT_M_PER_DEG = 111320;
const LNG_M_PER_DEG = 111320 * Math.cos((53.5 * Math.PI) / 180);

// Grid spacing: ~500 m × 500 m across all of Greater Manchester (~5,100 cells across 10 boroughs)
const CELL_SIZE_M = 500;
const CELL_LAT_STEP = CELL_SIZE_M / LAT_M_PER_DEG;
const CELL_LNG_STEP = CELL_SIZE_M / LNG_M_PER_DEG;

// Walking model (straight-line distance × 1.25 street detour factor at 1.25 m/s = 4.5 km/h)
const WALK_DETOUR_FACTOR = 1.25;
const WALK_SPEED_MPS = 1.25;
const MAX_ACCESS_WALK_M = 1100; // ~18 min walk to/from boarding/alighting stop
const MAX_TRANSFER_WALK_M = 450; // ~7.5 min footpath transfer (bus↔bus, bus↔tram, bus↔train, tram↔train)
const MAX_DIRECT_WALK_SEC = 25 * 60; // 25 min (~1.5 km street walk) threshold for Walkable direct foot journey
const MIN_TRANSFER_SEC = 60; // 1 min minimum interchange buffer between transit legs
const MAX_JOURNEY_SEC = 90 * 60; // 90-minute travel-time horizon

const MAX_BUS_NEARBY_PER_CELL = 24;
const MAX_BUS_FOOTPATHS_PER_STOP = 16;

const WALKING_LABEL = 'Approximate walking times';
const WALKING_ASSUMPTIONS =
  'Walking legs use straight-line distance × 1.25 street detour at 4.5 km/h (max 1.1 km stop walk, 450 m interchange walk across bus, Metrolink and rail, 25 min direct walkable cap).';

interface RoutingStop {
  idx: number;
  stopId: string;
  name: string;
  indicator: string | null;
  lat: number;
  lng: number;
  modeCode: AccessModeCode;
  inGm: boolean;
}

interface FootpathEdge {
  toIdx: number;
  distM: number;
  walkSec: number;
}

interface NearbyStopRef {
  stopIdx: number;
  distM: number;
  walkSec: number;
}

interface GridCellMeta {
  id: number;
  lat: number;
  lng: number;
  wardCode: string;
  wardName: string;
  district: string;
  nearbyStops: NearbyStopRef[];
}

export interface TransitAccessGraph {
  stops: RoutingStop[];
  stopIdxById: Map<string, number>;
  footpaths: FootpathEdge[][];
  variantStopIndices: Map<string, number[]>;
  gridCells: GridCellMeta[];
  cellLatStep: number;
  cellLngStep: number;
  queryStopsWithin: (lat: number, lng: number, radiusM: number) => NearbyStopRef[];
  findNearestStop: (lat: number, lng: number) => { stop: RoutingStop; distM: number } | null;
}

export interface GmAccessNetworkIndex {
  archive: GmAccessNetworkArchive;
  exceptionsByDate: Map<string, Array<[number, 1 | 2]>>;
}

function approxDistM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dy = (lat2 - lat1) * LAT_M_PER_DEG;
  const dx = (lng2 - lng1) * LNG_M_PER_DEG;
  return Math.hypot(dx, dy);
}

function approxWalkSec(straightLineMeters: number): number {
  return Math.round((straightLineMeters * WALK_DETOUR_FACTOR) / WALK_SPEED_MPS);
}

function findGreaterManchesterWard(lat: number, lng: number): GmAreaMatch {
  const matched = findGreaterManchesterArea({ lat, lng });
  if (matched) return matched;
  let best = GREATER_MANCHESTER_TOWNS[0];
  let bestD = Infinity;
  for (let i = 0; i < GREATER_MANCHESTER_TOWNS.length; i++) {
    const t = GREATER_MANCHESTER_TOWNS[i];
    const d = approxDistM(lat, lng, t.center.lat, t.center.lng);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return {
    wardCode: best.code,
    wardName: best.name,
    district: best.name,
    center: best.center,
  };
}

/**
 * Selects a compact yet complete set of nearby stops: keeps ALL Metrolink tram & National Rail
 * stations within radius, plus up to `maxBus` closest bus stops.
 */
function selectBalancedNearbyStops(
  stops: readonly RoutingStop[],
  candidates: readonly NearbyStopRef[],
  maxBus: number,
  excludeStopIdx = -1
): NearbyStopRef[] {
  const out: NearbyStopRef[] = [];
  let busCount = 0;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    if (cand.stopIdx === excludeStopIdx) continue;
    const modeCode = stops[cand.stopIdx].modeCode;
    if (modeCode === 0) {
      if (busCount >= maxBus) continue;
      busCount += 1;
    }
    out.push(cand);
  }
  return out;
}

function finalizeAccessGraph(
  stops: RoutingStop[],
  stopIdxById: Map<string, number>,
  variantStopIndices: Map<string, number[]>
): TransitAccessGraph {
  // 1. Spatial bucket grid (~500 m buckets) for fast O(1) stop neighbor queries
  const BUCKET_M = 500;
  const BUCKET_LAT = BUCKET_M / LAT_M_PER_DEG;
  const BUCKET_LNG = BUCKET_M / LNG_M_PER_DEG;
  const buckets = new Map<string, number[]>();

  for (let i = 0; i < stops.length; i++) {
    const st = stops[i];
    const k = `${Math.floor(st.lat / BUCKET_LAT)},${Math.floor(st.lng / BUCKET_LNG)}`;
    let arr = buckets.get(k);
    if (!arr) {
      arr = [];
      buckets.set(k, arr);
    }
    arr.push(st.idx);
  }

  function queryStopsWithin(lat: number, lng: number, radiusM: number): NearbyStopRef[] {
    const by = Math.floor(lat / BUCKET_LAT);
    const bx = Math.floor(lng / BUCKET_LNG);
    const span = Math.ceil(radiusM / BUCKET_M);
    const out: NearbyStopRef[] = [];
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const arr = buckets.get(`${by + dy},${bx + dx}`);
        if (!arr) continue;
        for (let j = 0; j < arr.length; j++) {
          const sIdx = arr[j];
          const st = stops[sIdx];
          const d = approxDistM(lat, lng, st.lat, st.lng);
          if (d <= radiusM) {
            out.push({ stopIdx: sIdx, distM: Math.round(d), walkSec: approxWalkSec(d) });
          }
        }
      }
    }
    out.sort((a, b) => a.distM - b.distM);
    return out;
  }

  function findNearestStop(lat: number, lng: number): { stop: RoutingStop; distM: number } | null {
    // Expand outward in bucket rings first (fast O(1) in urban GM), fall back to scan only if very remote
    for (const radiusM of [1200, 3000, 8000]) {
      const near = queryStopsWithin(lat, lng, radiusM);
      if (near.length > 0) {
        return { stop: stops[near[0].stopIdx], distM: near[0].distM };
      }
    }
    let best: RoutingStop | null = null;
    let bestD = Infinity;
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      const d = approxDistM(lat, lng, st.lat, st.lng);
      if (d < bestD) {
        bestD = d;
        best = st;
      }
    }
    return best ? { stop: best, distM: Math.round(bestD) } : null;
  }

  // 2. Precompute multimodal footpath transfer edges (bus↔bus, bus↔tram, bus↔train, tram↔train)
  const footpaths: FootpathEdge[][] = new Array(stops.length);
  for (let i = 0; i < stops.length; i++) {
    const st = stops[i];
    const near = queryStopsWithin(st.lat, st.lng, MAX_TRANSFER_WALK_M);
    const selected = selectBalancedNearbyStops(stops, near, MAX_BUS_FOOTPATHS_PER_STOP, st.idx);
    const list: FootpathEdge[] = new Array(selected.length);
    for (let j = 0; j < selected.length; j++) {
      const n = selected[j];
      list[j] = { toIdx: n.stopIdx, distM: n.distM, walkSec: n.walkSec };
    }
    footpaths[i] = list;
  }

  // 3. Generate 500 m grid cells covering all of Greater Manchester (all 10 boroughs, 215 wards)
  const gridCells: GridCellMeta[] = [];
  let cellId = 0;
  for (
    let lat = GREATER_MANCHESTER_BOUNDS.south + CELL_LAT_STEP * 0.5;
    lat <= GREATER_MANCHESTER_BOUNDS.north;
    lat += CELL_LAT_STEP
  ) {
    for (
      let lng = GREATER_MANCHESTER_BOUNDS.west + CELL_LNG_STEP * 0.5;
      lng <= GREATER_MANCHESTER_BOUNDS.east;
      lng += CELL_LNG_STEP
    ) {
      if (!isPointInGreaterManchester({ lat, lng })) continue;
      const ward = findGreaterManchesterWard(lat, lng);
      const rawNear = queryStopsWithin(lat, lng, MAX_ACCESS_WALK_M);
      const nearbyStops = selectBalancedNearbyStops(stops, rawNear, MAX_BUS_NEARBY_PER_CELL);
      gridCells.push({
        id: cellId++,
        lat: Math.round(lat * 100000) / 100000,
        lng: Math.round(lng * 100000) / 100000,
        wardCode: ward.wardCode,
        wardName: ward.wardName,
        district: ward.district,
        nearbyStops,
      });
    }
  }

  return {
    stops,
    stopIdxById,
    footpaths,
    variantStopIndices,
    gridCells,
    cellLatStep: CELL_LAT_STEP,
    cellLngStep: CELL_LNG_STEP,
    queryStopsWithin,
    findNearestStop,
  };
}

/**
 * Builds the Greater Manchester-wide multimodal routing graph directly from the compact
 * `gm-access-network.json.gz` archive (ALL GM buses + Metrolink trams + National Rail trains).
 */
export function buildGmAccessGraph(archive: GmAccessNetworkArchive): TransitAccessGraph {
  const stops: RoutingStop[] = new Array(archive.stops.length);
  const stopIdxById = new Map<string, number>();

  for (let i = 0; i < archive.stops.length; i++) {
    const [stopId, name, indicator, lat, lng, modeCode, inGmFlag] = archive.stops[i];
    stopIdxById.set(stopId, i);
    stops[i] = {
      idx: i,
      stopId,
      name,
      indicator,
      lat,
      lng,
      modeCode,
      inGm: inGmFlag === 1,
    };
  }

  const variantStopIndices = new Map<string, number[]>();
  for (let pIdx = 0; pIdx < archive.patterns.length; pIdx++) {
    variantStopIndices.set(String(pIdx), archive.patterns[pIdx][3]);
  }

  return finalizeAccessGraph(stops, stopIdxById, variantStopIndices);
}

/**
 * Pre-indexes date exceptions on `GmAccessNetworkArchive` for fast daily schedule expansion.
 */
export function buildGmAccessNetworkIndex(
  archive: GmAccessNetworkArchive
): GmAccessNetworkIndex {
  const exceptionsByDate = new Map<string, Array<[number, 1 | 2]>>();
  for (let i = 0; i < archive.exceptions.length; i++) {
    const [calIdx, dateYmd, excType] = archive.exceptions[i];
    let list = exceptionsByDate.get(dateYmd);
    if (!list) {
      list = [];
      exceptionsByDate.set(dateYmd, list);
    }
    list.push([calIdx, excType]);
  }
  return { archive, exceptionsByDate };
}

/**
 * Expands scheduled Greater Manchester Bus + Metrolink + National Rail trips for `rawDate`
 * (`YYYY-MM-DD`), applying GTFS weekday calendars, date exceptions, and after-midnight continuations.
 */
export function expandGmAccessDailyTrips(
  index: GmAccessNetworkIndex,
  rawDate: string
): { weekdayName: string; trips: DailySimulationTrip[] } | null {
  const [y, m, d] = rawDate.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(utcDate.getTime())) return null;

  const prevUtcDate = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
  const toYyyymmdd = (dt: Date) =>
    `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`;
  const toMon0 = (dt: Date) => {
    const jsDay = dt.getUTCDay();
    return jsDay === 0 ? 6 : jsDay - 1;
  };

  const weekdayNames = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];
  const weekdayName = weekdayNames[toMon0(utcDate)];

  const { archive, exceptionsByDate } = index;
  const nCals = archive.calendars.length;

  const buildActiveCalFlags = (yyyymmdd: string, mon0: number): Uint8Array => {
    const flags = new Uint8Array(nCals);
    const dayBit = 1 << mon0;
    for (let i = 0; i < nCals; i++) {
      const cal = archive.calendars[i];
      if (yyyymmdd >= cal[2] && yyyymmdd <= cal[3] && (cal[1] & dayBit) !== 0) {
        flags[i] = 1;
      }
    }
    const excs = exceptionsByDate.get(yyyymmdd);
    if (excs) {
      for (let i = 0; i < excs.length; i++) {
        const [calIdx, excType] = excs[i];
        flags[calIdx] = excType === 1 ? 1 : 0;
      }
    }
    return flags;
  };

  const activeToday = buildActiveCalFlags(toYyyymmdd(utcDate), toMon0(utcDate));
  const activePrev = buildActiveCalFlags(toYyyymmdd(prevUtcDate), toMon0(prevUtcDate));

  const expandTuple = (
    t: GmAccessNetworkArchive['trips'][number],
    dayOffset: 0 | -1
  ): DailySimulationTrip => {
    const [tripId, , patIdx, arr0Sec, endSec, arrDeltas, dwells] = t;
    const shift = dayOffset === -1 ? -86400 : 0;
    const pat = archive.patterns[patIdx];
    const svc = archive.services[pat[0]];
    const nStops = arrDeltas.length + 1;
    const arrSec = new Array<number>(nStops);
    const depSec = new Array<number>(nStops);

    let curArr = arr0Sec;
    arrSec[0] = curArr + shift;
    depSec[0] = arrSec[0];
    for (let i = 1; i < nStops; i++) {
      curArr += arrDeltas[i - 1];
      arrSec[i] = curArr + shift;
      depSec[i] = arrSec[i];
    }
    for (let i = 0; i < dwells.length; i++) {
      const [idx, dwellSec] = dwells[i];
      if (idx >= 0 && idx < nStops) {
        depSec[idx] = arrSec[idx] + dwellSec;
      }
    }

    return {
      tripId: dayOffset === -1 ? `${tripId}@prev` : tripId,
      variantId: String(patIdx),
      serviceId: svc[0],
      serviceCode: svc[1],
      mode: accessModeCodeToMode(svc[2]),
      directionLabel: pat[1],
      destination: pat[2],
      dayOffset,
      startSec: arr0Sec + shift,
      endSec: endSec + shift,
      arrSec,
      depSec,
      hasValidTimings: true,
      hasPublishedGeometry: true,
    };
  };

  const trips: DailySimulationTrip[] = [];
  for (let i = 0; i < archive.trips.length; i++) {
    const t = archive.trips[i];
    const calIdx = t[1];
    if (t[4] > 86400 && activePrev[calIdx] === 1) {
      trips.push(expandTuple(t, -1));
    }
    if (activeToday[calIdx] === 1) {
      trips.push(expandTuple(t, 0));
    }
  }

  return { weekdayName, trips };
}

/**
 * Fallback graph builder from `OldhamTransitDataset` if `gm-access-network.json.gz` is absent.
 */
export function buildTransitAccessGraph(dataset: OldhamTransitDataset): TransitAccessGraph {
  const stops: RoutingStop[] = [];
  const stopIdxById = new Map<string, number>();
  const variantStopIndices = new Map<string, number[]>();

  const modeToCode = (mode: TransitMode): AccessModeCode =>
    mode === 'train' ? 2 : mode === 'tram' ? 1 : 0;

  for (const svc of dataset.services) {
    const mCode = modeToCode(svc.mode);
    for (const v of svc.variants) {
      const idxs: number[] = [];
      for (const st of v.stops) {
        let idx = stopIdxById.get(st.stopId);
        if (idx === undefined) {
          idx = stops.length;
          stopIdxById.set(st.stopId, idx);
          stops.push({
            idx,
            stopId: st.stopId,
            name: st.name,
            indicator: st.indicator,
            lat: st.lat,
            lng: st.lng,
            modeCode: mCode,
            inGm: isPointInGreaterManchester({ lat: st.lat, lng: st.lng }),
          });
        } else if (mCode > stops[idx].modeCode) {
          stops[idx].modeCode = mCode;
        }
        idxs.push(idx);
      }
      variantStopIndices.set(v.variantId, idxs);
    }
  }

  for (const st of dataset.stops) {
    if (!st.hasScheduledService) continue;
    const mCode = modeToCode(st.mode);
    if (!stopIdxById.has(st.id)) {
      const idx = stops.length;
      stopIdxById.set(st.id, idx);
      stops.push({
        idx,
        stopId: st.id,
        name: st.name,
        indicator: st.indicator,
        lat: st.lat,
        lng: st.lng,
        modeCode: mCode,
        inGm: isPointInGreaterManchester({ lat: st.lat, lng: st.lng }),
      });
    }
  }

  return finalizeAccessGraph(stops, stopIdxById, variantStopIndices);
}

/* =========================================================================
 * FORWARD MULTIMODAL RAPTOR ("Getting home": Place -> all GM stops & cells)
 * ========================================================================= */

interface ForwardLabel {
  arrSec: number;
  kind: 'walk_origin' | 'transit' | 'footpath';
  prevStopIdx: number;
  tripIdx: number;
  boardStopSeq: number;
  alightStopSeq: number;
  walkDistM: number;
  walkSec: number;
  round: number;
}

interface ForwardRaptorResult {
  bestArrAtStop: Int32Array;
  bestRoundAtStop: Int8Array;
  labelsByRound: Array<Array<ForwardLabel | null>>;
  activeTrips: DailySimulationTrip[];
  outsideGmStopsReached: number;
}

function runForwardRaptor(
  graph: TransitAccessGraph,
  dailyTrips: readonly DailySimulationTrip[],
  placeLat: number,
  placeLng: number,
  departureSec: number
): ForwardRaptorResult {
  const INF = 1e9;
  const maxArrSec = departureSec + MAX_JOURNEY_SEC;
  const nStops = graph.stops.length;
  const MAX_ROUNDS = 3; // up to 2 changes (3 transit legs across bus/tram/rail)

  // Filter trips overlapping [departureSec, maxArrSec]
  const activeTrips: DailySimulationTrip[] = [];
  const tripsByVariant = new Map<string, number[]>();
  for (let i = 0; i < dailyTrips.length; i++) {
    const t = dailyTrips[i];
    if (!t.hasValidTimings) continue;
    if (t.endSec < departureSec || t.startSec > maxArrSec) continue;
    if (!graph.variantStopIndices.has(t.variantId)) continue;
    const tIdx = activeTrips.length;
    activeTrips.push(t);
    let arr = tripsByVariant.get(t.variantId);
    if (!arr) {
      arr = [];
      tripsByVariant.set(t.variantId, arr);
    }
    arr.push(tIdx);
  }

  for (const arr of tripsByVariant.values()) {
    arr.sort((a, b) => activeTrips[a].startSec - activeTrips[b].startSec);
  }

  const bestArrAtStop = new Int32Array(nStops).fill(INF);
  const bestRoundAtStop = new Int8Array(nStops).fill(-1);
  const labelsByRound: Array<Array<ForwardLabel | null>> = Array.from(
    { length: MAX_ROUNDS + 1 },
    () => new Array<ForwardLabel | null>(nStops).fill(null)
  );

  // Round 0: walk from chosen place to stops within MAX_ACCESS_WALK_M
  let markedStops = new Set<number>();
  const originStops = graph.queryStopsWithin(placeLat, placeLng, MAX_ACCESS_WALK_M);
  for (let i = 0; i < originStops.length; i++) {
    const os = originStops[i];
    const arr = departureSec + os.walkSec;
    if (arr <= maxArrSec) {
      bestArrAtStop[os.stopIdx] = arr;
      bestRoundAtStop[os.stopIdx] = 0;
      labelsByRound[0][os.stopIdx] = {
        arrSec: arr,
        kind: 'walk_origin',
        prevStopIdx: -1,
        tripIdx: -1,
        boardStopSeq: -1,
        alightStopSeq: -1,
        walkDistM: os.distM,
        walkSec: os.walkSec,
        round: 0,
      };
      markedStops.add(os.stopIdx);
    }
  }

  // Pre-index which active variants visit each stop
  const variantsAtStop: Array<Array<{ variantId: string; seq: number }>> = Array.from(
    { length: nStops },
    () => []
  );
  for (const variantId of tripsByVariant.keys()) {
    const sIdxs = graph.variantStopIndices.get(variantId);
    if (!sIdxs) continue;
    for (let seq = 0; seq < sIdxs.length; seq++) {
      variantsAtStop[sIdxs[seq]].push({ variantId, seq });
    }
  }

  for (let round = 1; round <= MAX_ROUNDS && markedStops.size > 0; round++) {
    const prevLabels = labelsByRound[round - 1];
    const curLabels = labelsByRound[round];

    const variantEarliestSeq = new Map<string, number>();
    for (const sIdx of markedStops) {
      const refs = variantsAtStop[sIdx];
      for (let r = 0; r < refs.length; r++) {
        const ref = refs[r];
        const cur = variantEarliestSeq.get(ref.variantId);
        if (cur === undefined || ref.seq < cur) {
          variantEarliestSeq.set(ref.variantId, ref.seq);
        }
      }
    }

    const nextMarked = new Set<number>();
    const minTransferBuffer = round === 1 ? 0 : MIN_TRANSFER_SEC;

    for (const [variantId, startSeq] of variantEarliestSeq.entries()) {
      const stopIdxs = graph.variantStopIndices.get(variantId)!;
      const vTripIdxs = tripsByVariant.get(variantId)!;
      const nSeq = stopIdxs.length;

      let activeTripIdx = -1;
      let boardSeq = -1;

      for (let seq = startSeq; seq < nSeq; seq++) {
        const sIdx = stopIdxs[seq];

        if (activeTripIdx !== -1) {
          const trip = activeTrips[activeTripIdx];
          const arr = trip.arrSec[seq];
          if (arr >= 0 && arr <= maxArrSec && arr < bestArrAtStop[sIdx]) {
            bestArrAtStop[sIdx] = arr;
            bestRoundAtStop[sIdx] = round;
            curLabels[sIdx] = {
              arrSec: arr,
              kind: 'transit',
              prevStopIdx: stopIdxs[boardSeq],
              tripIdx: activeTripIdx,
              boardStopSeq: boardSeq,
              alightStopSeq: seq,
              walkDistM: 0,
              walkSec: 0,
              round,
            };
            nextMarked.add(sIdx);
          }
        }

        const prevLbl = prevLabels[sIdx];
        if (prevLbl && seq < nSeq - 1) {
          const readyAt = prevLbl.arrSec + minTransferBuffer;
          const curTripDep =
            activeTripIdx !== -1 ? activeTrips[activeTripIdx].depSec[seq] : INF;

          if (readyAt < curTripDep) {
            let bestCand = -1;
            let bestDep = curTripDep;
            for (let k = 0; k < vTripIdxs.length; k++) {
              const tIdx = vTripIdxs[k];
              const dep = activeTrips[tIdx].depSec[seq];
              if (dep >= readyAt && dep < bestDep && dep <= maxArrSec) {
                bestDep = dep;
                bestCand = tIdx;
              }
            }
            if (bestCand !== -1) {
              activeTripIdx = bestCand;
              boardSeq = seq;
            }
          }
        }
      }
    }

    // Relax multimodal footpath transfers from newly improved transit stops
    const footpathMarked: number[] = [];
    for (const sIdx of nextMarked) {
      const lbl = curLabels[sIdx];
      if (!lbl || lbl.kind !== 'transit') continue;
      const edges = graph.footpaths[sIdx];
      for (let e = 0; e < edges.length; e++) {
        const edge = edges[e];
        const candArr = lbl.arrSec + edge.walkSec;
        if (candArr <= maxArrSec && candArr < bestArrAtStop[edge.toIdx]) {
          bestArrAtStop[edge.toIdx] = candArr;
          bestRoundAtStop[edge.toIdx] = round;
          curLabels[edge.toIdx] = {
            arrSec: candArr,
            kind: 'footpath',
            prevStopIdx: sIdx,
            tripIdx: -1,
            boardStopSeq: -1,
            alightStopSeq: -1,
            walkDistM: edge.distM,
            walkSec: edge.walkSec,
            round,
          };
          footpathMarked.push(edge.toIdx);
        }
      }
    }
    for (let i = 0; i < footpathMarked.length; i++) {
      nextMarked.add(footpathMarked[i]);
    }

    markedStops = nextMarked;
  }

  let outsideGmStopsReached = 0;
  for (let i = 0; i < nStops; i++) {
    if (bestArrAtStop[i] < INF && !graph.stops[i].inGm) {
      outsideGmStopsReached += 1;
    }
  }

  return {
    bestArrAtStop,
    bestRoundAtStop,
    labelsByRound,
    activeTrips,
    outsideGmStopsReached,
  };
}

/* =========================================================================
 * BACKWARD PROFILE CONNECTION SCAN ("Getting there": all GM cells -> Place)
 * Computes EXACT earliest scheduled arrival at `place` for a fixed departure
 * time `departureSec` from EVERY 500 m grid cell in Greater Manchester.
 * ========================================================================= */

interface ElementaryConn {
  tripIdx: number;
  fromStopIdx: number;
  toStopIdx: number;
  fromSeq: number;
  toSeq: number;
  depSec: number;
  arrSec: number;
}

interface ProfileEntry {
  depSec: number;
  arrAtPlace: number;
  tripIdx: number;
  boardSeq: number;
  alightSeq: number;
  alightStopIdx: number;
  legsCount: number;
  usesOutsideStop: boolean;
  nextKind: 'walk_dest' | 'transfer_same_stop' | 'transfer_footpath';
  transferWalkStopIdx: number;
  transferWalkDistM: number;
  transferWalkSec: number;
  nextEntryIdx: number;
}

interface BackwardProfileResult {
  boardProfiles: ProfileEntry[][];
  activeTrips: DailySimulationTrip[];
  outsideGmStopsUsed: number;
  destWalkSecByStop: Int32Array;
  destWalkDistByStop: Int32Array;
}

function lookupProfileEarliest(
  profileDesc: ProfileEntry[],
  readyDepSec: number
): ProfileEntry | null {
  const n = profileDesc.length;
  if (n === 0 || profileDesc[0].depSec < readyDepSec) return null;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (profileDesc[mid].depSec >= readyDepSec) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return profileDesc[lo];
}

function lookupProfileEarliestIdx(
  profileDesc: ProfileEntry[],
  readyDepSec: number
): number {
  const n = profileDesc.length;
  if (n === 0 || profileDesc[0].depSec < readyDepSec) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (profileDesc[mid].depSec >= readyDepSec) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

function runBackwardProfileCsa(
  graph: TransitAccessGraph,
  dailyTrips: readonly DailySimulationTrip[],
  placeLat: number,
  placeLng: number,
  departureSec: number
): BackwardProfileResult {
  const INF = 1e9;
  const maxArrSec = departureSec + MAX_JOURNEY_SEC;
  const nStops = graph.stops.length;

  const destWalkSecByStop = new Int32Array(nStops).fill(INF);
  const destWalkDistByStop = new Int32Array(nStops).fill(0);
  const destStops = graph.queryStopsWithin(placeLat, placeLng, MAX_ACCESS_WALK_M);
  for (let i = 0; i < destStops.length; i++) {
    const ds = destStops[i];
    destWalkSecByStop[ds.stopIdx] = ds.walkSec;
    destWalkDistByStop[ds.stopIdx] = ds.distM;
  }

  const activeTrips: DailySimulationTrip[] = [];
  const conns: ElementaryConn[] = [];

  for (let i = 0; i < dailyTrips.length; i++) {
    const t = dailyTrips[i];
    if (!t.hasValidTimings) continue;
    if (t.endSec < departureSec || t.startSec > maxArrSec) continue;
    const stopIdxs = graph.variantStopIndices.get(t.variantId);
    if (!stopIdxs || stopIdxs.length !== t.arrSec.length) continue;

    const tripIdx = activeTrips.length;
    activeTrips.push(t);

    for (let seq = 0; seq < stopIdxs.length - 1; seq++) {
      const dep = t.depSec[seq];
      const arr = t.arrSec[seq + 1];
      if (dep < departureSec || arr > maxArrSec || dep < 0 || arr < dep) continue;
      conns.push({
        tripIdx,
        fromStopIdx: stopIdxs[seq],
        toStopIdx: stopIdxs[seq + 1],
        fromSeq: seq,
        toSeq: seq + 1,
        depSec: dep,
        arrSec: arr,
      });
    }
  }

  conns.sort((a, b) => b.depSec - a.depSec || b.fromSeq - a.fromSeq);

  const boardProfiles: ProfileEntry[][] = Array.from({ length: nStops }, () => []);

  interface TripBestState {
    arrAtPlace: number;
    alightSeq: number;
    alightStopIdx: number;
    legsCount: number;
    usesOutsideStop: boolean;
    nextKind: 'walk_dest' | 'transfer_same_stop' | 'transfer_footpath';
    transferWalkStopIdx: number;
    transferWalkDistM: number;
    transferWalkSec: number;
    nextEntryIdx: number;
  }
  const tripBest: Array<TripBestState | null> = new Array(activeTrips.length).fill(null);

  const insertIntoProfile = (stopIdx: number, entry: ProfileEntry) => {
    const prof = boardProfiles[stopIdx];
    const len = prof.length;
    if (len > 0) {
      const last = prof[len - 1];
      if (
        entry.arrAtPlace > last.arrAtPlace ||
        (entry.arrAtPlace === last.arrAtPlace && entry.legsCount >= last.legsCount)
      ) {
        return;
      }
      if (entry.depSec === last.depSec) {
        prof[len - 1] = entry;
        return;
      }
    }
    prof.push(entry);
  };

  for (let i = 0; i < conns.length; i++) {
    const c = conns[i];
    const v = c.toStopIdx;

    let bestArr = INF;
    let bestAlightSeq = c.toSeq;
    let bestAlightStopIdx = v;
    let bestLegs = 1;
    let bestOutside = !graph.stops[v].inGm || !graph.stops[c.fromStopIdx].inGm;
    let bestNextKind: 'walk_dest' | 'transfer_same_stop' | 'transfer_footpath' = 'walk_dest';
    let bestWalkStopIdx = -1;
    let bestWalkDistM = 0;
    let bestWalkSec = 0;
    let bestNextEntryIdx = -1;

    // Option A: Alight at v and walk directly to destination place
    const dw = destWalkSecByStop[v];
    if (dw < INF && c.arrSec + dw <= maxArrSec) {
      bestArr = c.arrSec + dw;
      bestAlightSeq = c.toSeq;
      bestAlightStopIdx = v;
      bestLegs = 1;
      bestOutside = !graph.stops[v].inGm || !graph.stops[c.fromStopIdx].inGm;
      bestNextKind = 'walk_dest';
    }

    // Option B: Stay on board trip c.tripIdx
    const tb = tripBest[c.tripIdx];
    if (
      tb &&
      (tb.arrAtPlace < bestArr ||
        (tb.arrAtPlace === bestArr && tb.legsCount < bestLegs))
    ) {
      bestArr = tb.arrAtPlace;
      bestAlightSeq = tb.alightSeq;
      bestAlightStopIdx = tb.alightStopIdx;
      bestLegs = tb.legsCount;
      bestOutside = tb.usesOutsideStop || !graph.stops[c.fromStopIdx].inGm;
      bestNextKind = tb.nextKind;
      bestWalkStopIdx = tb.transferWalkStopIdx;
      bestWalkDistM = tb.transferWalkDistM;
      bestWalkSec = tb.transferWalkSec;
      bestNextEntryIdx = tb.nextEntryIdx;
    }

    // Option C1: Transfer at same stop v
    const sameStopProf = boardProfiles[v];
    const sameIdx = lookupProfileEarliestIdx(sameStopProf, c.arrSec + MIN_TRANSFER_SEC);
    if (sameIdx !== -1) {
      const nextE = sameStopProf[sameIdx];
      if (nextE.legsCount < 3) {
        const candLegs = nextE.legsCount + 1;
        if (
          nextE.arrAtPlace < bestArr ||
          (nextE.arrAtPlace === bestArr && candLegs < bestLegs)
        ) {
          bestArr = nextE.arrAtPlace;
          bestAlightSeq = c.toSeq;
          bestAlightStopIdx = v;
          bestLegs = candLegs;
          bestOutside =
            nextE.usesOutsideStop || !graph.stops[v].inGm || !graph.stops[c.fromStopIdx].inGm;
          bestNextKind = 'transfer_same_stop';
          bestWalkStopIdx = v;
          bestWalkDistM = 0;
          bestWalkSec = 0;
          bestNextEntryIdx = sameIdx;
        }
      }
    }

    // Option C2: Alight at v, walk footpath to nearby stop w (bus↔bus, bus↔tram, bus↔train, tram↔train)
    const edges = graph.footpaths[v];
    for (let e = 0; e < edges.length; e++) {
      const edge = edges[e];
      const wProf = boardProfiles[edge.toIdx];
      if (wProf.length === 0) continue;
      const readyAtW = c.arrSec + edge.walkSec + MIN_TRANSFER_SEC;
      const wIdx = lookupProfileEarliestIdx(wProf, readyAtW);
      if (wIdx !== -1) {
        const nextE = wProf[wIdx];
        if (nextE.legsCount < 3) {
          const candLegs = nextE.legsCount + 1;
          if (
            nextE.arrAtPlace < bestArr ||
            (nextE.arrAtPlace === bestArr && candLegs < bestLegs)
          ) {
            bestArr = nextE.arrAtPlace;
            bestAlightSeq = c.toSeq;
            bestAlightStopIdx = v;
            bestLegs = candLegs;
            bestOutside =
              nextE.usesOutsideStop ||
              !graph.stops[v].inGm ||
              !graph.stops[edge.toIdx].inGm ||
              !graph.stops[c.fromStopIdx].inGm;
            bestNextKind = 'transfer_footpath';
            bestWalkStopIdx = edge.toIdx;
            bestWalkDistM = edge.distM;
            bestWalkSec = edge.walkSec;
            bestNextEntryIdx = wIdx;
          }
        }
      }
    }

    if (bestArr <= maxArrSec) {
      tripBest[c.tripIdx] = {
        arrAtPlace: bestArr,
        alightSeq: bestAlightSeq,
        alightStopIdx: bestAlightStopIdx,
        legsCount: bestLegs,
        usesOutsideStop: bestOutside,
        nextKind: bestNextKind,
        transferWalkStopIdx: bestWalkStopIdx,
        transferWalkDistM: bestWalkDistM,
        transferWalkSec: bestWalkSec,
        nextEntryIdx: bestNextEntryIdx,
      };

      insertIntoProfile(c.fromStopIdx, {
        depSec: c.depSec,
        arrAtPlace: bestArr,
        tripIdx: c.tripIdx,
        boardSeq: c.fromSeq,
        alightSeq: bestAlightSeq,
        alightStopIdx: bestAlightStopIdx,
        legsCount: bestLegs,
        usesOutsideStop: bestOutside,
        nextKind: bestNextKind,
        transferWalkStopIdx: bestWalkStopIdx,
        transferWalkDistM: bestWalkDistM,
        transferWalkSec: bestWalkSec,
        nextEntryIdx: bestNextEntryIdx,
      });
    }
  }

  let outsideGmStopsUsed = 0;
  for (let s = 0; s < nStops; s++) {
    if (boardProfiles[s].length > 0 && !graph.stops[s].inGm) {
      outsideGmStopsUsed += 1;
    }
  }

  return {
    boardProfiles,
    activeTrips,
    outsideGmStopsUsed,
    destWalkSecByStop,
    destWalkDistByStop,
  };
}

/* =========================================================================
 * PUBLIC API: HEAT MAP COMPUTATION & SINGLE-CELL JOURNEY BREAKDOWN
 * ========================================================================= */

export interface AccessTimetableMeta {
  feedDate: string | null;
  timetableStartDate: string | null;
  timetableEndDate: string | null;
}

export function computeAccessHeatmap(params: {
  graph: TransitAccessGraph;
  archive: AccessTimetableMeta;
  dailyTrips: readonly DailySimulationTrip[];
  place: AccessPlaceOption;
  direction: AccessDirection;
  date: string;
  weekdayName: string;
  departureTimeSec: number;
}): AccessHeatmapResponse {
  const tStart = performance.now();
  const {
    graph,
    archive,
    dailyTrips,
    place,
    direction,
    date,
    weekdayName,
    departureTimeSec,
  } = params;

  const INF = 1e9;

  if (dailyTrips.length === 0) {
    const cells: AccessHeatmapCell[] = graph.gridCells.map((cell) => ({
      id: cell.id,
      lat: cell.lat,
      lng: cell.lng,
      wardCode: cell.wardCode,
      wardName: cell.wardName,
      district: cell.district,
      totalSec: -1,
      band: 'missing_data',
      walkOnly: false,
      transitLegs: 0,
    }));

    return {
      place,
      direction,
      date,
      weekdayName,
      departureTimeSec,
      cellLatStep: graph.cellLatStep,
      cellLngStep: graph.cellLngStep,
      walkingModel: 'straight_line_approximate',
      walkingLabel: WALKING_LABEL,
      walkingAssumptions: WALKING_ASSUMPTIONS,
      dataStatus: 'no_timetable_for_date',
      dataStatusMessage: `No scheduled Greater Manchester bus, Metrolink or National Rail services are covered in the imported timetable for ${date}.`,
      feedDate: archive.feedDate,
      timetableStartDate: archive.timetableStartDate,
      timetableEndDate: archive.timetableEndDate,
      computeMs: Math.round(performance.now() - tStart),
      summary: {
        totalCells: cells.length,
        walkableCells: 0,
        within15Cells: 0,
        within30Cells: 0,
        within45Cells: 0,
        within60Cells: 0,
        within90Cells: 0,
        unreachableCells: 0,
        missingDataCells: cells.length,
        activeTripsInWindow: 0,
        activeStopsInWindow: 0,
        outsideOldhamStopsUsed: 0,
      },
      cells,
    };
  }

  let activeTripsInWindow = 0;
  let activeStopsInWindow = 0;
  let outsideGmStopsUsed = 0;
  const cells: AccessHeatmapCell[] = new Array(graph.gridCells.length);

  if (direction === 'getting_home') {
    const res = runForwardRaptor(graph, dailyTrips, place.lat, place.lng, departureTimeSec);
    activeTripsInWindow = res.activeTrips.length;
    outsideGmStopsUsed = res.outsideGmStopsReached;
    for (let i = 0; i < res.bestArrAtStop.length; i++) {
      if (res.bestArrAtStop[i] < INF) activeStopsInWindow += 1;
    }

    for (let cIdx = 0; cIdx < graph.gridCells.length; cIdx++) {
      const cell = graph.gridCells[cIdx];
      const directDist = approxDistM(place.lat, place.lng, cell.lat, cell.lng);
      const directWalk = approxWalkSec(directDist);

      let bestTransitSec = INF;
      let bestTransitLegs = 0;

      for (let k = 0; k < cell.nearbyStops.length; k++) {
        const ns = cell.nearbyStops[k];
        const stopArr = res.bestArrAtStop[ns.stopIdx];
        if (stopArr >= INF) continue;
        const round = res.bestRoundAtStop[ns.stopIdx];
        if (round <= 0) continue;
        const total = stopArr + ns.walkSec - departureTimeSec;
        if (total <= MAX_JOURNEY_SEC && total < bestTransitSec) {
          bestTransitSec = total;
          bestTransitLegs = round;
        }
      }

      const canDirectWalk = directWalk <= MAX_DIRECT_WALK_SEC;
      let finalSec = -1;
      let walkOnly = false;
      let transitLegs = 0;

      if (canDirectWalk && (bestTransitSec >= INF || directWalk <= bestTransitSec)) {
        finalSec = directWalk;
        walkOnly = true;
        transitLegs = 0;
      } else if (bestTransitSec <= MAX_JOURNEY_SEC) {
        finalSec = bestTransitSec;
        walkOnly = false;
        transitLegs = bestTransitLegs;
      }

      cells[cIdx] = {
        id: cell.id,
        lat: cell.lat,
        lng: cell.lng,
        wardCode: cell.wardCode,
        wardName: cell.wardName,
        district: cell.district,
        totalSec: finalSec,
        band: classifyTravelTimeBand(finalSec, walkOnly, false),
        walkOnly,
        transitLegs,
      };
    }
  } else {
    const res = runBackwardProfileCsa(graph, dailyTrips, place.lat, place.lng, departureTimeSec);
    activeTripsInWindow = res.activeTrips.length;
    outsideGmStopsUsed = res.outsideGmStopsUsed;
    for (let i = 0; i < res.boardProfiles.length; i++) {
      if (res.boardProfiles[i].length > 0) activeStopsInWindow += 1;
    }

    for (let cIdx = 0; cIdx < graph.gridCells.length; cIdx++) {
      const cell = graph.gridCells[cIdx];
      const directDist = approxDistM(cell.lat, cell.lng, place.lat, place.lng);
      const directWalk = approxWalkSec(directDist);

      let bestTransitSec = INF;
      let bestTransitLegs = 0;

      for (let k = 0; k < cell.nearbyStops.length; k++) {
        const ns = cell.nearbyStops[k];
        const prof = res.boardProfiles[ns.stopIdx];
        if (prof.length === 0) continue;
        const ready = departureTimeSec + ns.walkSec;
        const entry = lookupProfileEarliest(prof, ready);
        if (!entry) continue;
        const total = entry.arrAtPlace - departureTimeSec;
        if (total <= MAX_JOURNEY_SEC && total < bestTransitSec) {
          bestTransitSec = total;
          bestTransitLegs = entry.legsCount;
        }
      }

      const canDirectWalk = directWalk <= MAX_DIRECT_WALK_SEC;
      let finalSec = -1;
      let walkOnly = false;
      let transitLegs = 0;

      if (canDirectWalk && (bestTransitSec >= INF || directWalk <= bestTransitSec)) {
        finalSec = directWalk;
        walkOnly = true;
        transitLegs = 0;
      } else if (bestTransitSec <= MAX_JOURNEY_SEC) {
        finalSec = bestTransitSec;
        walkOnly = false;
        transitLegs = bestTransitLegs;
      }

      cells[cIdx] = {
        id: cell.id,
        lat: cell.lat,
        lng: cell.lng,
        wardCode: cell.wardCode,
        wardName: cell.wardName,
        district: cell.district,
        totalSec: finalSec,
        band: classifyTravelTimeBand(finalSec, walkOnly, false),
        walkOnly,
        transitLegs,
      };
    }
  }

  let walkableCells = 0;
  let within15Cells = 0;
  let within30Cells = 0;
  let within45Cells = 0;
  let within60Cells = 0;
  let within90Cells = 0;
  let unreachableCells = 0;

  for (let i = 0; i < cells.length; i++) {
    const band = cells[i].band;
    if (band === 'walkable') walkableCells += 1;
    else if (band === '0-15') within15Cells += 1;
    else if (band === '15-30') within30Cells += 1;
    else if (band === '30-45') within45Cells += 1;
    else if (band === '45-60') within60Cells += 1;
    else if (band === '60-90') within90Cells += 1;
    else unreachableCells += 1;
  }

  return {
    place,
    direction,
    date,
    weekdayName,
    departureTimeSec,
    cellLatStep: graph.cellLatStep,
    cellLngStep: graph.cellLngStep,
    walkingModel: 'straight_line_approximate',
    walkingLabel: WALKING_LABEL,
    walkingAssumptions: WALKING_ASSUMPTIONS,
    dataStatus: 'ok',
    dataStatusMessage: null,
    feedDate: archive.feedDate,
    timetableStartDate: archive.timetableStartDate,
    timetableEndDate: archive.timetableEndDate,
    computeMs: Math.round(performance.now() - tStart),
    summary: {
      totalCells: cells.length,
      walkableCells,
      within15Cells,
      within30Cells,
      within45Cells,
      within60Cells,
      within90Cells,
      unreachableCells,
      missingDataCells: 0,
      activeTripsInWindow,
      activeStopsInWindow,
      outsideOldhamStopsUsed: outsideGmStopsUsed,
    },
    cells,
  };
}

/**
 * Reconstructs the exact step-by-step multimodal journey breakdown for any clicked Greater
 * Manchester cell (walking, waits, bus / Metrolink / National Rail legs, transfers, and arrival).
 */
export function computeCellJourneyBreakdown(params: {
  graph: TransitAccessGraph;
  dailyTrips: readonly DailySimulationTrip[];
  place: AccessPlaceOption;
  direction: AccessDirection;
  date: string;
  weekdayName: string;
  departureTimeSec: number;
  cellLat: number;
  cellLng: number;
}): AccessJourneyBreakdownResponse {
  const {
    graph,
    dailyTrips,
    place,
    direction,
    date,
    weekdayName,
    departureTimeSec,
    cellLat,
    cellLng,
  } = params;

  const ward = findGreaterManchesterWard(cellLat, cellLng);
  const nearestStopInfo = graph.findNearestStop(cellLat, cellLng);
  const directDist = approxDistM(cellLat, cellLng, place.lat, place.lng);
  const directWalkSec = approxWalkSec(directDist);
  const cellLabel = `${ward.wardName} (${ward.district})`;

  if (dailyTrips.length === 0) {
    return {
      cell: {
        lat: cellLat,
        lng: cellLng,
        wardCode: ward.wardCode,
        wardName: ward.wardName,
        district: ward.district,
      },
      place,
      direction,
      date,
      weekdayName,
      departureTimeSec,
      band: 'missing_data',
      totalSec: -1,
      arrivalSec: null,
      walkOnly: false,
      changesCount: 0,
      usesOutsideOldhamTransfer: false,
      walkingLabel: WALKING_LABEL,
      legs: [],
      transitAlternativeSec: null,
      unreachableReason: `No scheduled timetable data available for ${date}.`,
      nearestStopName: nearestStopInfo?.stop.name ?? null,
      nearestStopDistanceM: nearestStopInfo?.distM ?? null,
    };
  }

  const INF = 1e9;
  const rawCellNear = graph.queryStopsWithin(cellLat, cellLng, MAX_ACCESS_WALK_M);
  const cellNearbyStops = selectBalancedNearbyStops(
    graph.stops,
    rawCellNear,
    MAX_BUS_NEARBY_PER_CELL
  );

  const transitLegs: JourneyLeg[] = [];
  let bestTransitTotalSec = INF;
  let bestTransitArrivalSec: number | null = null;
  let transitLegCount = 0;
  let usesOutsideGmTransfer = false;

  if (direction === 'getting_home') {
    const res = runForwardRaptor(graph, dailyTrips, place.lat, place.lng, departureTimeSec);

    let bestStopIdx = -1;
    let bestEgressDist = 0;
    let bestEgressWalk = 0;
    let bestRound = -1;

    for (const ns of cellNearbyStops) {
      const stopArr = res.bestArrAtStop[ns.stopIdx];
      const round = res.bestRoundAtStop[ns.stopIdx];
      if (stopArr >= INF || round <= 0) continue;
      const total = stopArr + ns.walkSec - departureTimeSec;
      if (total <= MAX_JOURNEY_SEC && total < bestTransitTotalSec) {
        bestTransitTotalSec = total;
        bestTransitArrivalSec = stopArr + ns.walkSec;
        bestStopIdx = ns.stopIdx;
        bestEgressDist = ns.distM;
        bestEgressWalk = ns.walkSec;
        bestRound = round;
      }
    }

    if (bestStopIdx !== -1 && bestRound > 0) {
      const chain: Array<{ stopIdx: number; label: ForwardLabel }> = [];
      let curRound = bestRound;
      let curStop = bestStopIdx;
      while (curRound >= 0 && curStop !== -1) {
        const lbl = res.labelsByRound[curRound][curStop];
        if (!lbl) break;
        chain.push({ stopIdx: curStop, label: lbl });
        if (lbl.kind === 'walk_origin') break;
        if (lbl.kind === 'footpath') {
          curStop = lbl.prevStopIdx;
        } else {
          curStop = lbl.prevStopIdx;
          curRound -= 1;
        }
      }
      chain.reverse();

      let cursorSec = departureTimeSec;
      for (const step of chain) {
        const lbl = step.label;
        const stop = graph.stops[step.stopIdx];
        if (lbl.kind === 'walk_origin') {
          transitLegs.push({
            kind: 'walk',
            label: 'Walk to boarding stop',
            fromName: place.label,
            toName: stop.indicator ? `${stop.name} (${stop.indicator})` : stop.name,
            distanceMeters: lbl.walkDistM,
            durationSec: lbl.walkSec,
            startSec: departureTimeSec,
            endSec: departureTimeSec + lbl.walkSec,
            approximate: true,
          });
          cursorSec = departureTimeSec + lbl.walkSec;
        } else if (lbl.kind === 'footpath') {
          const prevStop = graph.stops[lbl.prevStopIdx];
          if (!prevStop.inGm || !stop.inGm) {
            usesOutsideGmTransfer = true;
          }
          transitLegs.push({
            kind: 'walk',
            label: 'Transfer walk between stops',
            fromName: prevStop.indicator
              ? `${prevStop.name} (${prevStop.indicator})`
              : prevStop.name,
            toName: stop.indicator ? `${stop.name} (${stop.indicator})` : stop.name,
            distanceMeters: lbl.walkDistM,
            durationSec: lbl.walkSec,
            startSec: cursorSec,
            endSec: cursorSec + lbl.walkSec,
            approximate: true,
          });
          cursorSec += lbl.walkSec;
        } else if (lbl.kind === 'transit') {
          const trip = res.activeTrips[lbl.tripIdx];
          const boardStop = graph.stops[lbl.prevStopIdx];
          const alightStop = stop;
          const boardDepSec = trip.depSec[lbl.boardStopSeq];
          const alightArrSec = trip.arrSec[lbl.alightStopSeq];
          if (boardDepSec > cursorSec) {
            transitLegs.push({
              kind: 'wait',
              label: transitLegCount === 0 ? 'Wait for departure' : 'Transfer wait',
              stopName: boardStop.indicator
                ? `${boardStop.name} (${boardStop.indicator})`
                : boardStop.name,
              durationSec: boardDepSec - cursorSec,
              startSec: cursorSec,
              endSec: boardDepSec,
            });
          }
          if (transitLegCount > 0 && !boardStop.inGm) {
            usesOutsideGmTransfer = true;
          }
          transitLegs.push({
            kind: 'transit',
            mode: trip.mode as TransitMode,
            serviceId: trip.serviceId,
            serviceCode: trip.serviceCode,
            directionLabel: trip.directionLabel,
            destination: trip.destination,
            tripId: trip.tripId,
            variantId: trip.variantId,
            boardStopId: boardStop.stopId,
            boardStopName: boardStop.name,
            boardStopIndicator: boardStop.indicator,
            boardInOldham: boardStop.inGm,
            alightStopId: alightStop.stopId,
            alightStopName: alightStop.name,
            alightStopIndicator: alightStop.indicator,
            alightInOldham: alightStop.inGm,
            departureSec: boardDepSec,
            arrivalSec: alightArrSec,
            durationSec: Math.max(0, alightArrSec - boardDepSec),
            stopCount: Math.max(1, lbl.alightStopSeq - lbl.boardStopSeq),
          });
          transitLegCount += 1;
          cursorSec = alightArrSec;
        }
      }

      const finalStop = graph.stops[bestStopIdx];
      transitLegs.push({
        kind: 'walk',
        label: 'Final walk to destination area',
        fromName: finalStop.indicator
          ? `${finalStop.name} (${finalStop.indicator})`
          : finalStop.name,
        toName: cellLabel,
        distanceMeters: bestEgressDist,
        durationSec: bestEgressWalk,
        startSec: cursorSec,
        endSec: cursorSec + bestEgressWalk,
        approximate: true,
      });
    }
  } else {
    const res = runBackwardProfileCsa(graph, dailyTrips, place.lat, place.lng, departureTimeSec);

    let bestStartStopIdx = -1;
    let bestStartWalkDist = 0;
    let bestStartWalkSec = 0;
    let bestFirstEntry: ProfileEntry | null = null;

    for (const ns of cellNearbyStops) {
      const prof = res.boardProfiles[ns.stopIdx];
      if (prof.length === 0) continue;
      const ready = departureTimeSec + ns.walkSec;
      const entry = lookupProfileEarliest(prof, ready);
      if (!entry) continue;
      const total = entry.arrAtPlace - departureTimeSec;
      if (total <= MAX_JOURNEY_SEC && total < bestTransitTotalSec) {
        bestTransitTotalSec = total;
        bestTransitArrivalSec = entry.arrAtPlace;
        bestStartStopIdx = ns.stopIdx;
        bestStartWalkDist = ns.distM;
        bestStartWalkSec = ns.walkSec;
        bestFirstEntry = entry;
      }
    }

    if (bestStartStopIdx !== -1 && bestFirstEntry) {
      const startStop = graph.stops[bestStartStopIdx];
      transitLegs.push({
        kind: 'walk',
        label: 'Walk to boarding stop',
        fromName: cellLabel,
        toName: startStop.indicator
          ? `${startStop.name} (${startStop.indicator})`
          : startStop.name,
        distanceMeters: bestStartWalkDist,
        durationSec: bestStartWalkSec,
        startSec: departureTimeSec,
        endSec: departureTimeSec + bestStartWalkSec,
        approximate: true,
      });

      let cursorSec = departureTimeSec + bestStartWalkSec;
      let curStopIdx = bestStartStopIdx;
      let curEntry: ProfileEntry | null = bestFirstEntry;
      let guard = 0;

      while (curEntry && guard < 5) {
        guard += 1;
        const trip = res.activeTrips[curEntry.tripIdx];
        const boardStop = graph.stops[curStopIdx];
        const alightStop = graph.stops[curEntry.alightStopIdx];
        const boardDepSec = curEntry.depSec;
        const alightArrSec = trip.arrSec[curEntry.alightSeq];

        if (boardDepSec > cursorSec) {
          transitLegs.push({
            kind: 'wait',
            label: transitLegCount === 0 ? 'Wait for departure' : 'Transfer wait',
            stopName: boardStop.indicator
              ? `${boardStop.name} (${boardStop.indicator})`
              : boardStop.name,
            durationSec: boardDepSec - cursorSec,
            startSec: cursorSec,
            endSec: boardDepSec,
          });
        }

        if (transitLegCount > 0 && !boardStop.inGm) {
          usesOutsideGmTransfer = true;
        }

        transitLegs.push({
          kind: 'transit',
          mode: trip.mode as TransitMode,
          serviceId: trip.serviceId,
          serviceCode: trip.serviceCode,
          directionLabel: trip.directionLabel,
          destination: trip.destination,
          tripId: trip.tripId,
          variantId: trip.variantId,
          boardStopId: boardStop.stopId,
          boardStopName: boardStop.name,
          boardStopIndicator: boardStop.indicator,
          boardInOldham: boardStop.inGm,
          alightStopId: alightStop.stopId,
          alightStopName: alightStop.name,
          alightStopIndicator: alightStop.indicator,
          alightInOldham: alightStop.inGm,
          departureSec: boardDepSec,
          arrivalSec: alightArrSec,
          durationSec: Math.max(0, alightArrSec - boardDepSec),
          stopCount: Math.max(1, curEntry.alightSeq - curEntry.boardSeq),
        });
        transitLegCount += 1;
        cursorSec = alightArrSec;

        if (curEntry.nextKind === 'walk_dest') {
          const finalWalkSec = res.destWalkSecByStop[curEntry.alightStopIdx];
          const finalWalkDist = res.destWalkDistByStop[curEntry.alightStopIdx];
          transitLegs.push({
            kind: 'walk',
            label: 'Final walk to destination',
            fromName: alightStop.indicator
              ? `${alightStop.name} (${alightStop.indicator})`
              : alightStop.name,
            toName: place.label,
            distanceMeters: finalWalkDist,
            durationSec: finalWalkSec,
            startSec: cursorSec,
            endSec: cursorSec + finalWalkSec,
            approximate: true,
          });
          break;
        }

        if (curEntry.nextKind === 'transfer_footpath') {
          const nextBoardStop = graph.stops[curEntry.transferWalkStopIdx];
          if (!alightStop.inGm || !nextBoardStop.inGm) {
            usesOutsideGmTransfer = true;
          }
          transitLegs.push({
            kind: 'walk',
            label: 'Transfer walk between stops',
            fromName: alightStop.indicator
              ? `${alightStop.name} (${alightStop.indicator})`
              : alightStop.name,
            toName: nextBoardStop.indicator
              ? `${nextBoardStop.name} (${nextBoardStop.indicator})`
              : nextBoardStop.name,
            distanceMeters: curEntry.transferWalkDistM,
            durationSec: curEntry.transferWalkSec,
            startSec: cursorSec,
            endSec: cursorSec + curEntry.transferWalkSec,
            approximate: true,
          });
          cursorSec += curEntry.transferWalkSec;
          curStopIdx = curEntry.transferWalkStopIdx;
          curEntry = res.boardProfiles[curStopIdx][curEntry.nextEntryIdx] ?? null;
        } else {
          if (!alightStop.inGm) usesOutsideGmTransfer = true;
          curStopIdx = curEntry.alightStopIdx;
          curEntry = res.boardProfiles[curStopIdx][curEntry.nextEntryIdx] ?? null;
        }
      }
    }
  }

  const canDirectWalk = directWalkSec <= MAX_DIRECT_WALK_SEC;
  const hasTransit = bestTransitTotalSec <= MAX_JOURNEY_SEC;

  if (canDirectWalk && (!hasTransit || directWalkSec <= bestTransitTotalSec)) {
    return {
      cell: {
        lat: cellLat,
        lng: cellLng,
        wardCode: ward.wardCode,
        wardName: ward.wardName,
        district: ward.district,
      },
      place,
      direction,
      date,
      weekdayName,
      departureTimeSec,
      band: 'walkable',
      totalSec: directWalkSec,
      arrivalSec: departureTimeSec + directWalkSec,
      walkOnly: true,
      changesCount: 0,
      usesOutsideOldhamTransfer: false,
      walkingLabel: WALKING_LABEL,
      legs: [
        {
          kind: 'walk',
          label: 'Walk directly (quickest option)',
          fromName: direction === 'getting_home' ? place.label : cellLabel,
          toName: direction === 'getting_home' ? cellLabel : place.label,
          distanceMeters: Math.round(directDist),
          durationSec: directWalkSec,
          startSec: departureTimeSec,
          endSec: departureTimeSec + directWalkSec,
          approximate: true,
        },
      ],
      transitAlternativeSec: hasTransit ? bestTransitTotalSec : null,
      unreachableReason: null,
      nearestStopName: nearestStopInfo?.stop.name ?? null,
      nearestStopDistanceM: nearestStopInfo?.distM ?? null,
    };
  }

  if (hasTransit && bestTransitArrivalSec !== null) {
    return {
      cell: {
        lat: cellLat,
        lng: cellLng,
        wardCode: ward.wardCode,
        wardName: ward.wardName,
        district: ward.district,
      },
      place,
      direction,
      date,
      weekdayName,
      departureTimeSec,
      band: classifyTravelTimeBand(bestTransitTotalSec, false, false),
      totalSec: bestTransitTotalSec,
      arrivalSec: bestTransitArrivalSec,
      walkOnly: false,
      changesCount: Math.max(0, transitLegCount - 1),
      usesOutsideOldhamTransfer: usesOutsideGmTransfer,
      walkingLabel: WALKING_LABEL,
      legs: transitLegs,
      transitAlternativeSec: null,
      unreachableReason: null,
      nearestStopName: nearestStopInfo?.stop.name ?? null,
      nearestStopDistanceM: nearestStopInfo?.distM ?? null,
    };
  }

  let reason =
    'No scheduled bus, Metrolink or National Rail journey completes within 90 minutes at this departure time.';
  if (cellNearbyStops.length === 0 && nearestStopInfo) {
    reason = `Nearest scheduled stop (${nearestStopInfo.stop.name}) is ${(
      nearestStopInfo.distM / 1000
    ).toFixed(2)} km away (beyond the ${(MAX_ACCESS_WALK_M / 1000).toFixed(
      1
    )} km stop-walk threshold).`;
  }

  return {
    cell: {
      lat: cellLat,
      lng: cellLng,
      wardCode: ward.wardCode,
      wardName: ward.wardName,
      district: ward.district,
    },
    place,
    direction,
    date,
    weekdayName,
    departureTimeSec,
    band: 'unreachable',
    totalSec: -1,
    arrivalSec: null,
    walkOnly: false,
    changesCount: 0,
    usesOutsideOldhamTransfer: false,
    walkingLabel: WALKING_LABEL,
    legs: [],
    transitAlternativeSec: null,
    unreachableReason: reason,
    nearestStopName: nearestStopInfo?.stop.name ?? null,
    nearestStopDistanceM: nearestStopInfo?.distM ?? null,
  };
}
