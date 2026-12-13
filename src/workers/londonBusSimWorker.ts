/**
 * Dedicated Web Worker for London Buses (TfL) 24-hour timetable simulation.
 *
 * Offloads decompression, cumulative street-distance precomputation across 1,348
 * road-snapped London bus variants, and per-frame evaluation of 100,479 daily trips
 * (5,354 simultaneous peak buses) completely off the main UI thread.
 */

import {
  buildFullLondonBusState,
  evaluateLondonBusPosition,
  fetchLondonBusNetwork,
  fetchLondonBusSchedule,
  precomputeVariantCumDist,
  type CompactLondonBusTrip,
  type LondonBusCategory,
  type LondonBusMeta,
  type LondonBusNetworkDataset,
  type LondonBusRouteRecord,
  type LondonBusScheduleDataset,
  type LondonBusStopRecord,
  type SimulatedLondonBusState,
} from '../lib/londonBusClient';

export interface CompactWorkerLondonBus {
  tripId: string;
  routeId: string;
  routeName: string;
  category: LondonBusCategory;
  color: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
}

export type LondonBusWorkerRequest =
  | { type: 'init' }
  | {
      type: 'evaluate';
      reqId: number;
      simTimeSec: number;
      visible: boolean;
      filterRouteId: string;
      selectedTripId: string | null;
      hoveredTripId: string | null;
      bounds: { south: number; north: number; west: number; east: number } | null;
    }
  | {
      type: 'inspect';
      reqId: number;
      tripId: string;
      simTimeSec: number;
    };

export type LondonBusWorkerResponse =
  | {
      type: 'ready';
      meta: LondonBusMeta;
      routes: LondonBusRouteRecord[];
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'frame';
      reqId: number;
      simTimeSec: number;
      totalActiveLondon: number;
      dailyTrips: number;
      byRoute: Record<string, number>;
      buses: CompactWorkerLondonBus[];
      selectedBus: SimulatedLondonBusState | null;
    }
  | {
      type: 'inspected';
      reqId: number;
      bus: SimulatedLondonBusState | null;
    };

let networkData: LondonBusNetworkDataset | null = null;
let scheduleData: LondonBusScheduleDataset | null = null;
let routesById: Map<string, LondonBusRouteRecord> | null = null;
let stopsById: Map<string, LondonBusStopRecord> | null = null;
let cumDistByVarIdx: Float64Array[] | null = null;
let initPromise: Promise<void> | null = null;

async function ensureLoaded(): Promise<void> {
  if (networkData && scheduleData) return;
  if (!initPromise) {
    initPromise = Promise.all([fetchLondonBusNetwork(), fetchLondonBusSchedule()])
      .then(([net, sched]) => {
        const rMap = new Map<string, LondonBusRouteRecord>();
        for (const r of net.routes) rMap.set(r.id, r);
        const sMap = new Map<string, LondonBusStopRecord>();
        for (const s of net.stops) sMap.set(s.id, s);
        const cums = net.variants.map((v) => precomputeVariantCumDist(v.path));

        networkData = net;
        scheduleData = sched;
        routesById = rMap;
        stopsById = sMap;
        cumDistByVarIdx = cums;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<LondonBusWorkerRequest>) => void) | null;
  postMessage: (msg: LondonBusWorkerResponse) => void;
};

ctx.onmessage = (event: MessageEvent<LondonBusWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'init') {
    void ensureLoaded()
      .then(() => {
        if (!networkData) return;
        ctx.postMessage({
          type: 'ready',
          meta: networkData.meta,
          routes: networkData.routes,
        });
      })
      .catch((err) => {
        ctx.postMessage({
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      });
    return;
  }

  if (msg.type === 'inspect') {
    if (!networkData || !scheduleData || !routesById || !stopsById || !cumDistByVarIdx) {
      ctx.postMessage({ type: 'inspected', reqId: msg.reqId, bus: null });
      return;
    }
    const idxStr = msg.tripId.startsWith('lbus:') ? msg.tripId.slice(5) : msg.tripId;
    const tripIdx = Number(idxStr);
    const trip: CompactLondonBusTrip | undefined = Number.isInteger(tripIdx)
      ? scheduleData.trips[tripIdx]
      : undefined;
    if (!trip) {
      ctx.postMessage({ type: 'inspected', reqId: msg.reqId, bus: null });
      return;
    }
    const variant = networkData.variants[trip[2]];
    const route = routesById.get(trip[1]);
    const cum = cumDistByVarIdx[trip[2]];
    const bus =
      variant && route && cum
        ? buildFullLondonBusState(trip, variant, route, stopsById, cum, msg.simTimeSec)
        : null;
    ctx.postMessage({ type: 'inspected', reqId: msg.reqId, bus });
    return;
  }

  if (msg.type === 'evaluate') {
    if (!networkData || !scheduleData || !routesById || !stopsById || !cumDistByVarIdx) {
      return;
    }

    const {
      reqId,
      simTimeSec,
      visible,
      filterRouteId,
      selectedTripId: selId,
      hoveredTripId: hovId,
      bounds,
    } = msg;

    const trips = scheduleData.trips;
    const variants = networkData.variants;
    const byRoute: Record<string, number> = {};
    let totalActiveLondon = 0;
    const buses: CompactWorkerLondonBus[] = [];
    let selectedBus: SimulatedLondonBusState | null = null;

    if (!visible) {
      for (let i = 0; i < trips.length; i++) {
        const tr = trips[i];
        if (simTimeSec < tr[3] || simTimeSec > tr[4]) continue;
        byRoute[tr[1]] = (byRoute[tr[1]] || 0) + 1;
        if (filterRouteId && tr[1] !== filterRouteId) continue;
        totalActiveLondon++;
      }
      ctx.postMessage({
        type: 'frame',
        reqId,
        simTimeSec,
        totalActiveLondon,
        dailyTrips: trips.length,
        byRoute,
        buses,
        selectedBus: null,
      });
      return;
    }

    const vSouth = bounds ? bounds.south : -90;
    const vNorth = bounds ? bounds.north : 90;
    const vWest = bounds ? bounds.west : -180;
    const vEast = bounds ? bounds.east : 180;

    // Quick rejection if viewport is completely outside Greater London
    const viewportOverlapsLondon =
      !bounds ||
      !(vNorth < 51.18 || vSouth > 51.80 || vEast < -0.65 || vWest > 0.45);

    const selIdx = selId && selId.startsWith('lbus:') ? Number(selId.slice(5)) : -1;
    const hovIdx = hovId && hovId.startsWith('lbus:') ? Number(hovId.slice(5)) : -1;

    for (let i = 0; i < trips.length; i++) {
      const tr = trips[i];
      if (simTimeSec < tr[3] || simTimeSec > tr[4]) continue;

      const rId = tr[1];
      byRoute[rId] = (byRoute[rId] || 0) + 1;

      if (filterRouteId && rId !== filterRouteId) continue;
      totalActiveLondon++;

      const isSpecial = tr[0] === selIdx || tr[0] === hovIdx;
      if (!viewportOverlapsLondon && !isSpecial) continue;

      const varIdx = tr[2];
      const variant = variants[varIdx];
      if (!variant) continue;

      // Fast variant bbox cull
      if (!isSpecial && bounds) {
        const bb = variant.bbox;
        if (bb[1] < vSouth || bb[0] > vNorth || bb[3] < vWest || bb[2] > vEast) {
          continue;
        }
      }

      const route = routesById.get(rId);
      const cum = cumDistByVarIdx[varIdx];
      if (!route || !cum) continue;

      const pos = evaluateLondonBusPosition(tr, variant, route, cum, simTimeSec);
      if (!pos) continue;

      if (tr[0] === selIdx) {
        selectedBus = buildFullLondonBusState(tr, variant, route, stopsById, cum, simTimeSec);
      }

      if (
        !isSpecial &&
        bounds &&
        (pos.lat < vSouth || pos.lat > vNorth || pos.lng < vWest || pos.lng > vEast)
      ) {
        continue;
      }

      buses.push({
        tripId: `lbus:${tr[0]}`,
        routeId: rId,
        routeName: route.name,
        category: route.category,
        color: route.color,
        lat: pos.lat,
        lng: pos.lng,
        bearingDeg: pos.bearingDeg,
        isDwelling: pos.isDwelling,
      });
    }

    ctx.postMessage({
      type: 'frame',
      reqId,
      simTimeSec,
      totalActiveLondon,
      dailyTrips: trips.length,
      byRoute,
      buses,
      selectedBus,
    });
  }
};
