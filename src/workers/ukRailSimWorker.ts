/**
 * Dedicated Web Worker for UK National Railway Timetable Simulation.
 *
 * Offloads decompression, route-variant bounding box indexing, cumulative track
 * distance precomputation (4,345 curved OSM variants), and per-tick interpolation
 * across all 22,732 scheduled National Rail services off the browser main thread.
 */

import {
  evaluateTrainAtTime,
  fetchUkRailSchedule,
  fetchUkRailVariants,
  type SimulatedTrainState,
  type UkRailScheduleDataset,
  type UkRailScheduledTrip,
  type UkRailVariant,
} from '../lib/ukRailClient';

export interface CompactWorkerTrain {
  tripId: string;
  op: string;
  color: string;
  lat: number;
  lng: number;
  bearingDeg: number;
  isDwelling: boolean;
}

export type UkRailWorkerRequest =
  | { type: 'init' }
  | {
      type: 'evaluate';
      reqId: number;
      simTimeSec: number;
      visible: boolean;
      filterOperatorCode: string;
      filterOperatorCodes: string[] | null;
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

export type UkRailWorkerResponse =
  | {
      type: 'ready';
      scheduledTotal: number;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'frame';
      reqId: number;
      simTimeSec: number;
      totalActiveUk: number;
      scheduledTotal: number;
      byOperator: Record<string, number>;
      trains: CompactWorkerTrain[];
      selectedTrain: SimulatedTrainState | null;
    }
  | {
      type: 'inspected';
      reqId: number;
      train: SimulatedTrainState | null;
    };

let scheduleData: UkRailScheduleDataset | null = null;
let variantsData: Record<string, UkRailVariant> | null = null;
let tripsById: Map<string, UkRailScheduledTrip> | null = null;
let variantBounds: Map<string, [number, number, number, number]> | null = null;
let initPromise: Promise<void> | null = null;

async function ensureLoaded(): Promise<void> {
  if (scheduleData && variantsData) return;
  if (!initPromise) {
    initPromise = Promise.all([fetchUkRailSchedule(), fetchUkRailVariants()])
      .then(([sched, vars]) => {
        const bMap = new Map<string, [number, number, number, number]>();
        for (const [varId, v] of Object.entries(vars)) {
          const path = v.path;
          if (!path || path.length === 0) continue;
          let minLat = 90;
          let maxLat = -90;
          let minLng = 180;
          let maxLng = -180;
          for (let i = 0; i < path.length; i++) {
            const lat = path[i][0];
            const lng = path[i][1];
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
          }
          bMap.set(varId, [minLat, maxLat, minLng, maxLng]);
        }

        const tMap = new Map<string, UkRailScheduledTrip>();
        for (let i = 0; i < sched.trips.length; i++) {
          tMap.set(sched.trips[i].id, sched.trips[i]);
        }

        scheduleData = sched;
        variantsData = vars;
        variantBounds = bMap;
        tripsById = tMap;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<UkRailWorkerRequest>) => void) | null;
  postMessage: (msg: UkRailWorkerResponse) => void;
};

ctx.onmessage = (event: MessageEvent<UkRailWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'init') {
    void ensureLoaded()
      .then(() => {
        ctx.postMessage({
          type: 'ready',
          scheduledTotal: scheduleData?.manifest.totals.scheduledServices ?? 22732,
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
    if (!tripsById || !variantsData) {
      ctx.postMessage({ type: 'inspected', reqId: msg.reqId, train: null });
      return;
    }
    const trip = tripsById.get(msg.tripId);
    const variant = trip ? variantsData[trip.varId] : null;
    const train = trip && variant ? evaluateTrainAtTime(trip, variant, msg.simTimeSec) : null;
    ctx.postMessage({ type: 'inspected', reqId: msg.reqId, train });
    return;
  }

  if (msg.type === 'evaluate') {
    if (!scheduleData || !variantsData || !variantBounds) {
      return;
    }

    const {
      reqId,
      simTimeSec,
      visible,
      filterOperatorCode: opFilter,
      filterOperatorCodes: opFilters,
      selectedTripId: selId,
      hoveredTripId: hovId,
      bounds,
    } = msg;

    const trips = scheduleData.trips;
    const multiOpSet =
      !opFilter && opFilters && opFilters.length > 0 && !opFilters.includes('ALL')
        ? new Set(opFilters)
        : null;

    let totalActiveUk = 0;
    const byOperator: Record<string, number> = {};
    const trains: CompactWorkerTrain[] = [];
    let selectedTrain: SimulatedTrainState | null = null;

    if (!visible) {
      for (let i = 0; i < trips.length; i++) {
        const trip = trips[i];
        if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) continue;
        byOperator[trip.op] = (byOperator[trip.op] || 0) + 1;
        if (opFilter && trip.op !== opFilter) continue;
        if (multiOpSet && !multiOpSet.has(trip.op)) continue;
        totalActiveUk++;
      }

      ctx.postMessage({
        type: 'frame',
        reqId,
        simTimeSec,
        totalActiveUk,
        scheduledTotal: scheduleData.manifest.totals.scheduledServices,
        byOperator,
        trains,
        selectedTrain: null,
      });
      return;
    }

    const vSouth = bounds ? bounds.south : -90;
    const vNorth = bounds ? bounds.north : 90;
    const vWest = bounds ? bounds.west : -180;
    const vEast = bounds ? bounds.east : 180;

    for (let i = 0; i < trips.length; i++) {
      const trip = trips[i];
      if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) continue;

      byOperator[trip.op] = (byOperator[trip.op] || 0) + 1;

      if (opFilter && trip.op !== opFilter) continue;
      if (multiOpSet && !multiOpSet.has(trip.op)) continue;

      totalActiveUk++;

      const isSpecial = trip.id === selId || trip.id === hovId;
      if (!isSpecial && bounds) {
        const vb = variantBounds.get(trip.varId);
        if (vb && (vb[1] < vSouth || vb[0] > vNorth || vb[3] < vWest || vb[2] > vEast)) {
          continue;
        }
      }

      const v = variantsData[trip.varId];
      if (!v) continue;

      const evaluated = evaluateTrainAtTime(trip, v, simTimeSec);
      if (!evaluated) continue;

      if (trip.id === selId) {
        selectedTrain = evaluated;
      }

      if (
        !isSpecial &&
        bounds &&
        (evaluated.lat < vSouth ||
          evaluated.lat > vNorth ||
          evaluated.lng < vWest ||
          evaluated.lng > vEast)
      ) {
        continue;
      }

      trains.push({
        tripId: evaluated.tripId,
        op: evaluated.operatorCode,
        color: evaluated.color,
        lat: evaluated.lat,
        lng: evaluated.lng,
        bearingDeg: evaluated.bearingDeg,
        isDwelling: evaluated.isDwelling,
      });
    }

    ctx.postMessage({
      type: 'frame',
      reqId,
      simTimeSec,
      totalActiveUk,
      scheduledTotal: scheduleData.manifest.totals.scheduledServices,
      byOperator,
      trains,
      selectedTrain,
    });
  }
};
