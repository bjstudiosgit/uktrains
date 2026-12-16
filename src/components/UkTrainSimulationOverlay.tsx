import React, { useEffect, useRef, useState } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  addLayerInSlot,
  isMapStyleReady,
  markMapClickConsumed,
  safeRemoveLayersAndSources,
  upsertGeoJsonSource,
  useMapCanvasOverlay,
  useMapContext,
} from '../lib/mapContext';
import {
  evaluateTrainAtTime,
  fetchUkRailSchedule,
  fetchUkRailVariants,
  type SimulatedTrainState,
  type UkRailScheduleDataset,
  type UkRailVariant,
} from '../lib/ukRailClient';
import type {
  CompactWorkerTrain,
  UkRailWorkerRequest,
  UkRailWorkerResponse,
} from '../workers/ukRailSimWorker';

export interface UkTrainSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  isPlaying: boolean;
  speed: number;
  selectedTripId: string | null;
  onSelectTrain: (train: SimulatedTrainState | null) => void;
  filterOperatorCode?: string;
  filterOperatorCodes?: readonly string[];
  showStationFlash?: boolean;
  onCountsUpdate?: (
    ukTotalActive: number,
    viewportActive: number,
    scheduledTotal: number,
    byOperator?: Record<string, number>
  ) => void;
}

const DWELL_RING_COLOR = '#f59e0b';

const UK_TRAIN_SEL_ROUTE_SRC = 'bj-uk-train-sel-route-src';
const UK_TRAIN_SEL_CALLS_SRC = 'bj-uk-train-sel-calls-src';
const UK_TRAIN_SEL_LAYERS = [
  'bj-uk-train-sel-casing',
  'bj-uk-train-sel-completed',
  'bj-uk-train-sel-remaining',
  'bj-uk-train-sel-calls',
] as const;

interface HitBox {
  tripId: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  train?: SimulatedTrainState;
}

function drawRailwayVehicleSymbol(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  fillColor: string,
  operatorCode: string,
  isSelected: boolean,
  isHovered: boolean,
  isDwelling: boolean,
  showLabel: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((bearingDeg * Math.PI) / 180);

  const isEurostar = operatorCode === 'ES';
  const esNavy = '#0B1F4B';
  const esYellow = '#FACC15';

  const w = showLabel
    ? Math.max(15, (isEurostar ? 17.5 : 16.5) * scale)
    : Math.max(isEurostar ? 7.5 : 6.5, (isEurostar ? 8.5 : 7.5) * scale);
  const len = showLabel
    ? Math.max(26, (isEurostar ? 32 : 30) * scale)
    : Math.max(isEurostar ? 15 : 13, (isEurostar ? 16.5 : 14.5) * scale);
  const noseLen = showLabel ? (isEurostar ? 8.5 : 7.5) * scale : (isEurostar ? 5.2 : 4.5) * scale;

  if (isSelected || isHovered) {
    const pad = isSelected ? 4.5 : 2.5;
    const gw = w + pad * 2;
    const gl = len + pad * 2;
    const gn = noseLen + pad;

    ctx.beginPath();
    ctx.moveTo(0, -gl / 2);
    ctx.lineTo(gw / 2, -gl / 2 + gn);
    ctx.lineTo(gw / 2, gl / 2);
    ctx.lineTo(-gw / 2, gl / 2);
    ctx.lineTo(-gw / 2, -gl / 2 + gn);
    ctx.closePath();
    ctx.fillStyle = isSelected ? (isEurostar ? esYellow : '#06b6d4') : isEurostar ? esYellow : fillColor;
    ctx.globalAlpha = isSelected ? 0.5 : 0.28;
    ctx.fill();
    ctx.globalAlpha = 1.0;
  }

  if (isDwelling) {
    const dw = w + 5;
    const dl = len + 5;
    const dn = noseLen + 2.5;

    ctx.beginPath();
    ctx.moveTo(0, -dl / 2);
    ctx.lineTo(dw / 2, -dl / 2 + dn);
    ctx.lineTo(dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, -dl / 2 + dn);
    ctx.closePath();
    ctx.strokeStyle = DWELL_RING_COLOR;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.quadraticCurveTo(w / 2, -len / 2 + noseLen * 0.4, w / 2, -len / 2 + noseLen);
  ctx.lineTo(w / 2, len / 2 - 2);
  ctx.quadraticCurveTo(w / 2, len / 2, w / 2 - 2, len / 2);
  ctx.lineTo(-w / 2 + 2, len / 2);
  ctx.quadraticCurveTo(-w / 2, len / 2, -w / 2, len / 2 - 2);
  ctx.lineTo(-w / 2, -len / 2 + noseLen);
  ctx.quadraticCurveTo(-w / 2, -len / 2 + noseLen * 0.4, 0, -len / 2);
  ctx.closePath();

  if (isEurostar) {
    // Distinctive Eurostar navy body with bright yellow nose cone, side accents & border
    ctx.fillStyle = esNavy;
    ctx.fill();

    // Yellow nose chevron & twin flank stripes clipped cleanly to the train hull
    ctx.save();
    ctx.clip();
    ctx.fillStyle = esYellow;
    ctx.beginPath();
    ctx.moveTo(0, -len / 2);
    ctx.lineTo(w / 2, -len / 2 + noseLen * 0.92);
    ctx.lineTo(0, -len / 2 + noseLen * 0.55);
    ctx.lineTo(-w / 2, -len / 2 + noseLen * 0.92);
    ctx.closePath();
    ctx.fill();

    // Subtle yellow longitudinal racing trim along both flanks
    const stripeW = Math.max(1.3, w * 0.11);
    ctx.fillRect(-w / 2, -len / 2 + noseLen * 0.85, stripeW, len - noseLen * 0.85);
    ctx.fillRect(w / 2 - stripeW, -len / 2 + noseLen * 0.85, stripeW, len - noseLen * 0.85);
    ctx.restore();

    ctx.strokeStyle = isSelected ? '#ffffff' : esYellow;
    ctx.lineWidth = isSelected ? 2.4 : 1.5;
    ctx.stroke();

    // Dark navy cab visor inside yellow nose cone
    ctx.beginPath();
    const vW = w * 0.54;
    const vY = -len / 2 + noseLen * 0.52;
    ctx.moveTo(0, -len / 2 + noseLen * 0.2);
    ctx.lineTo(vW / 2, vY);
    ctx.lineTo(-vW / 2, vY);
    ctx.closePath();
    ctx.fillStyle = esNavy;
    ctx.fill();
  } else {
    ctx.fillStyle = isSelected ? '#0891b2' : fillColor;
    ctx.fill();

    ctx.strokeStyle = isSelected ? '#06b6d4' : '#ffffff';
    ctx.lineWidth = isSelected ? 2.2 : 1.3;
    ctx.stroke();

    ctx.beginPath();
    const vW = w * 0.62;
    const vY = -len / 2 + noseLen * 0.55;
    ctx.moveTo(0, -len / 2 + noseLen * 0.2);
    ctx.lineTo(vW / 2, vY);
    ctx.lineTo(-vW / 2, vY);
    ctx.closePath();
    ctx.fillStyle = isSelected ? '#ffffff' : '#0f172a';
    ctx.fill();
  }

  if (showLabel) {
    ctx.rotate(-((bearingDeg * Math.PI) / 180));
    ctx.font = `800 ${Math.max(8, Math.round(9.5 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = isEurostar ? esYellow : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(operatorCode, 0, isEurostar ? 1.5 : 1);
  }

  ctx.restore();
}

export const UkTrainSimulationOverlay: React.FC<UkTrainSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  isPlaying,
  speed,
  selectedTripId,
  onSelectTrain,
  filterOperatorCode = '',
  filterOperatorCodes,
  showStationFlash = false,
  onCountsUpdate,
}) => {
  const { map, styleVersion } = useMapContext();
  const { canvasRef, syncCanvasSize } = useMapCanvasOverlay(14, visible);

  const workerRef = useRef<Worker | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerMode, setWorkerMode] = useState<'idle' | 'worker' | 'fallback'>('idle');
  const workerBusyRef = useRef(false);
  const pendingEvalRef = useRef<UkRailWorkerRequest | null>(null);
  const reqIdRef = useRef(0);
  const latestWorkerTrainsRef = useRef<CompactWorkerTrain[]>([]);
  const [selectedTrainFromWorker, setSelectedTrainFromWorker] =
    useState<SimulatedTrainState | null>(null);

  const [scheduleData, setScheduleData] = useState<UkRailScheduleDataset | null>(null);
  const [variantsData, setVariantsData] = useState<Record<string, UkRailVariant> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const hitBoxesRef = useRef<HitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const variantBoundsRef = useRef<Map<string, [number, number, number, number]>>(new Map());
  const lastCountsNotifyMsRef = useRef<number>(0);
  const lastNotifiedTotalsRef = useRef<{ uk: number; vp: number; vis: boolean; filterKey: string }>({
    uk: -1,
    vp: -1,
    vis: false,
    filterKey: '',
  });
  const drawRef = useRef<(() => void) | null>(null);

  const propsRef = useRef({
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterOperatorCode,
    filterOperatorCodes,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
    workerMode,
    workerReady,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterOperatorCode,
    filterOperatorCodes,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
    workerMode,
    workerReady,
  };

  // Lazily initialize the dedicated simulation worker ONLY when visible is first enabled
  useEffect(() => {
    if (!visible) return;
    if (workerMode !== 'idle') return;

    if (typeof Worker === 'undefined') {
      setWorkerMode('fallback');
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/ukRailSimWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      setWorkerMode('fallback');
      return;
    }

    workerRef.current = worker;
    setWorkerMode('worker');

    worker.onmessage = (ev: MessageEvent<UkRailWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;

      if (msg.type === 'ready') {
        setWorkerReady(true);
        return;
      }

      if (msg.type === 'error') {
        console.error('UK Rail simulation worker error:', msg.message);
        setLoadError(msg.message);
        return;
      }

      if (msg.type === 'inspected') {
        if (msg.train) {
          setSelectedTrainFromWorker(msg.train);
          propsRef.current.onSelectTrain(msg.train);
        }
        return;
      }

      if (msg.type === 'frame') {
        workerBusyRef.current = false;
        latestWorkerTrainsRef.current = msg.trains;

        if (propsRef.current.selectedTripId) {
          setSelectedTrainFromWorker(msg.selectedTrain);
        }

        const now = performance.now();
        const { visible: isVis, filterOperatorCode: opFilter, filterOperatorCodes: opFilters } =
          propsRef.current;
        const filterKey = `${opFilter}|${opFilters ? opFilters.join(',') : ''}`;
        const prev = lastNotifiedTotalsRef.current;
        const metaChanged = prev.vis !== isVis || prev.filterKey !== filterKey;
        const countsChanged = prev.uk !== msg.totalActiveUk || prev.vp !== msg.trains.length;
        if (metaChanged || (countsChanged && now - lastCountsNotifyMsRef.current >= 160)) {
          lastCountsNotifyMsRef.current = now;
          lastNotifiedTotalsRef.current = {
            uk: msg.totalActiveUk,
            vp: msg.trains.length,
            vis: isVis,
            filterKey,
          };
          propsRef.current.onCountsUpdate?.(
            msg.totalActiveUk,
            msg.trains.length,
            msg.scheduledTotal,
            msg.byOperator
          );
        }

        drawRef.current?.();

        if (pendingEvalRef.current) {
          const nextReq = pendingEvalRef.current;
          pendingEvalRef.current = null;
          workerBusyRef.current = true;
          worker.postMessage(nextReq);
        }
      }
    };

    worker.onerror = () => {
      worker.terminate();
      workerRef.current = null;
      setWorkerReady(false);
      setWorkerMode('fallback');
    };

    worker.postMessage({ type: 'init' } satisfies UkRailWorkerRequest);
  }, [visible, workerMode]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  // Main-thread fallback loader (only runs if Worker API failed)
  useEffect(() => {
    if (workerMode !== 'fallback' || !visible || scheduleData) return;
    let cancelled = false;

    Promise.all([fetchUkRailSchedule(), fetchUkRailVariants()])
      .then(([sched, vars]) => {
        if (cancelled) return;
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
        variantBoundsRef.current = bMap;
        setScheduleData(sched);
        setVariantsData(vars);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load UK rail schedule or variants:', err);
        setLoadError(String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [workerMode, visible, scheduleData]);

  useEffect(() => {
    if (!selectedTripId) {
      setSelectedTrainFromWorker(null);
    }
  }, [selectedTripId]);

  const requestWorkerEvaluate = useRef<() => void>(() => {});
  requestWorkerEvaluate.current = () => {
    const worker = workerRef.current;
    if (!worker || !propsRef.current.workerReady) return;

    let boundsPayload: { south: number; north: number; west: number; east: number } | null = null;
    if (map && propsRef.current.visible) {
      const b = map.getBounds();
      if (b) {
        const neLat = b.getNorth();
        const neLng = b.getEast();
        const swLat = b.getSouth();
        const swLng = b.getWest();
        const padLat = Math.max(0.04, (neLat - swLat) * 0.14);
        const padLng = Math.max(0.06, (neLng - swLng) * 0.14);
        boundsPayload = {
          south: swLat - padLat,
          north: neLat + padLat,
          west: swLng - padLng,
          east: neLng + padLng,
        };
      }
    }

    const req: UkRailWorkerRequest = {
      type: 'evaluate',
      reqId: ++reqIdRef.current,
      simTimeSec: propsRef.current.simTimeSec,
      visible: propsRef.current.visible,
      filterOperatorCode: propsRef.current.filterOperatorCode,
      filterOperatorCodes: propsRef.current.filterOperatorCodes
        ? [...propsRef.current.filterOperatorCodes]
        : null,
      selectedTripId: propsRef.current.selectedTripId,
      hoveredTripId: hoveredTripIdRef.current,
      bounds: boundsPayload,
    };

    if (workerBusyRef.current) {
      pendingEvalRef.current = req;
    } else {
      workerBusyRef.current = true;
      worker.postMessage(req);
    }
  };

  // Selected train curved route & calling points rendered as native GPU MapLibre layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !visible || !selectedTripId) {
      if (map) {
        safeRemoveLayersAndSources(map, UK_TRAIN_SEL_LAYERS, [
          UK_TRAIN_SEL_ROUTE_SRC,
          UK_TRAIN_SEL_CALLS_SRC,
        ]);
      }
      return;
    }

    let evaluated: SimulatedTrainState | null = null;
    if (workerMode === 'worker') {
      evaluated =
        selectedTrainFromWorker && selectedTrainFromWorker.tripId === selectedTripId
          ? selectedTrainFromWorker
          : null;
    } else if (scheduleData && variantsData) {
      const trip = scheduleData.trips.find((t) => t.id === selectedTripId);
      const variant = trip ? variantsData[trip.varId] : null;
      if (trip && variant) {
        evaluated = evaluateTrainAtTime(trip, variant, simTimeSec);
      }
    }

    if (!evaluated || !evaluated.variant.path || evaluated.variant.path.length < 2) {
      safeRemoveLayersAndSources(map, UK_TRAIN_SEL_LAYERS, [
        UK_TRAIN_SEL_ROUTE_SRC,
        UK_TRAIN_SEL_CALLS_SRC,
      ]);
      return;
    }

    const trip = evaluated.scheduledTrip;
    const variant = evaluated.variant;
    const progress01 = evaluated.progress01;
    const splitIdx = Math.max(
      0,
      Math.min(variant.path.length - 1, Math.round(progress01 * (variant.path.length - 1)))
    );

    const trainPt: [number, number] = [evaluated.lng, evaluated.lat];
    const fullCoords = variant.path.map((pt) => [pt[1], pt[0]]);
    const completedCoords = [
      ...variant.path.slice(0, splitIdx + 1).map((pt) => [pt[1], pt[0]]),
      trainPt,
    ];
    const remainingCoords = [
      trainPt,
      ...variant.path.slice(splitIdx).map((pt) => [pt[1], pt[0]]),
    ];

    const routeFc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'casing' },
          geometry: { type: 'LineString', coordinates: fullCoords },
        },
        {
          type: 'Feature',
          properties: { kind: 'completed' },
          geometry: { type: 'LineString', coordinates: completedCoords },
        },
        {
          type: 'Feature',
          properties: { kind: 'remaining' },
          geometry: { type: 'LineString', coordinates: remainingCoords },
        },
      ],
    };

    const callFeatures: GeoJSON.Feature[] = [];
    const calls = trip.calls || [];
    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const cp = variant.callingPoints?.find((p) => p.crs === call.crs);
      const pos: [number, number] | null = cp
        ? [cp.lng, cp.lat]
        : i === 0
          ? (fullCoords[0] as [number, number])
          : i === calls.length - 1
            ? (fullCoords[fullCoords.length - 1] as [number, number])
            : null;
      if (!pos) continue;

      const isOrigin = i === 0;
      const isDest = i === calls.length - 1;
      const isNext = call.name === evaluated.nextStationName;
      const hasPassed = simTimeSec > call.dep;

      callFeatures.push({
        type: 'Feature',
        properties: {
          radius: isOrigin || isDest ? 6.5 : isNext ? 5.5 : 4.0,
          fill: isOrigin
            ? '#06b6d4'
            : isDest
              ? '#0891b2'
              : isNext
                ? '#f59e0b'
                : hasPassed
                  ? '#94a3b8'
                  : '#ffffff',
          stroke: isOrigin || isDest ? '#ffffff' : '#06b6d4',
          strokeWidth: isOrigin || isDest ? 2.2 : 2.0,
        },
        geometry: { type: 'Point', coordinates: pos },
      });
    }

    const callsFc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: callFeatures,
    };

    upsertGeoJsonSource(map, UK_TRAIN_SEL_ROUTE_SRC, routeFc);
    upsertGeoJsonSource(map, UK_TRAIN_SEL_CALLS_SRC, callsFc);

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-train-sel-casing',
        type: 'line',
        source: UK_TRAIN_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'casing'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.88, 'line-width': 7.2 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-train-sel-completed',
        type: 'line',
        source: UK_TRAIN_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'completed'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0e7490', 'line-opacity': 0.55, 'line-width': 3.8 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-train-sel-remaining',
        type: 'line',
        source: UK_TRAIN_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'remaining'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#06b6d4', 'line-opacity': 0.98, 'line-width': 5.2 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-train-sel-calls',
        type: 'circle',
        source: UK_TRAIN_SEL_CALLS_SRC,
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'fill'],
          'circle-stroke-width': ['get', 'strokeWidth'],
          'circle-stroke-color': ['get', 'stroke'],
        },
      },
      'slot-selected-routes'
    );
  }, [
    map,
    styleVersion,
    visible,
    selectedTripId,
    simTimeSec,
    workerMode,
    selectedTrainFromWorker,
    scheduleData,
    variantsData,
  ]);

  useEffect(() => {
    return () => {
      if (map) {
        safeRemoveLayersAndSources(map, UK_TRAIN_SEL_LAYERS, [
          UK_TRAIN_SEL_ROUTE_SRC,
          UK_TRAIN_SEL_CALLS_SRC,
        ]);
      }
    };
  }, [map]);

  // Setup MapLibre 60fps Canvas 2D simulation overlay
  useEffect(() => {
    if (!map) return;

    let rafId: number | null = null;

    const maybeNotifyCounts = (
      totalActiveUk: number,
      totalActiveViewport: number,
      scheduledTotal: number,
      byOperatorCounts: Record<string, number>,
      isVis: boolean,
      filterKey: string
    ) => {
      const now = performance.now();
      const prev = lastNotifiedTotalsRef.current;
      const metaChanged = prev.vis !== isVis || prev.filterKey !== filterKey;
      const countsChanged = prev.uk !== totalActiveUk || prev.vp !== totalActiveViewport;

      if (!metaChanged && !countsChanged) return;
      if (!metaChanged && now - lastCountsNotifyMsRef.current < 180) return;

      lastCountsNotifyMsRef.current = now;
      lastNotifiedTotalsRef.current = {
        uk: totalActiveUk,
        vp: totalActiveViewport,
        vis: isVis,
        filterKey,
      };
      propsRef.current.onCountsUpdate?.(
        totalActiveUk,
        totalActiveViewport,
        scheduledTotal,
        byOperatorCounts
      );
    };

    const draw = () => {
      const canvas = canvasRef.current;
      const {
        visible: isVis,
        filterOperatorCode: opFilter,
        filterOperatorCodes: opFilters,
        workerMode: mode,
        workerReady: isWorkerReady,
      } = propsRef.current;

      if (!isVis || !canvas) {
        if (canvas) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
        hitBoxesRef.current = [];
        return;
      }

      const sized = syncCanvasSize();
      const bounds = map.getBounds();
      if (!sized || !bounds) return;

      const { width, height, dpr } = sized;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const selId = propsRef.current.selectedTripId;
      const hovId = hoveredTripIdRef.current;
      const zoom = map.getZoom();
      const scale = zoom < 7.5 ? 0.75 : zoom < 9.5 ? 0.88 : zoom > 12.5 ? 1.15 : 1.0;

      // Primary path: compact pre-evaluated trains from dedicated Web Worker
      if (mode === 'worker') {
        if (!isWorkerReady) {
          hitBoxesRef.current = [];
          return;
        }

        const workerTrains = latestWorkerTrainsRef.current;
        const ordered = [...workerTrains].sort((a, b) => {
          const rankA = a.tripId === selId ? 3 : a.tripId === hovId ? 2 : 1;
          const rankB = b.tripId === selId ? 3 : b.tripId === hovId ? 2 : 1;
          return rankA - rankB;
        });

        const newHitBoxes: HitBox[] = [];
        for (let i = 0; i < ordered.length; i++) {
          const train = ordered[i];
          const pt = map.project([train.lng, train.lat]);
          const cx = pt.x;
          const cy = pt.y;
          if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) continue;

          const isSelected = train.tripId === selId;
          const isHovered = train.tripId === hovId;
          const showLabel = zoom >= 8.2 || isSelected || isHovered;
          const trainScale = scale * (isSelected ? 1.25 : isHovered ? 1.12 : 1.0);

          drawRailwayVehicleSymbol(
            ctx,
            cx,
            cy,
            train.bearingDeg,
            trainScale,
            train.color,
            train.op,
            isSelected,
            isHovered,
            propsRef.current.showStationFlash && train.isDwelling,
            showLabel
          );

          const hitRadius = showLabel
            ? Math.max(16, 18 * trainScale)
            : Math.max(12, 10 * trainScale);
          newHitBoxes.push({
            tripId: train.tripId,
            cx,
            cy,
            halfW: hitRadius,
            halfH: hitRadius,
          });
        }

        hitBoxesRef.current = newHitBoxes;
        return;
      }

      // Main-thread fallback path
      if (!scheduleData || !variantsData) {
        hitBoxesRef.current = [];
        return;
      }

      const neLat = bounds.getNorth();
      const neLng = bounds.getEast();
      const swLat = bounds.getSouth();
      const swLng = bounds.getWest();

      const filterKey = `${opFilter}|${opFilters ? opFilters.join(',') : ''}`;
      const curSimTime = propsRef.current.simTimeSec;
      const trips = scheduleData.trips;
      const multiOpSet =
        !opFilter && opFilters && opFilters.length > 0 && !opFilters.includes('ALL')
          ? new Set(opFilters)
          : null;

      const padLat = Math.max(0.04, (neLat - swLat) * 0.14);
      const padLng = Math.max(0.06, (neLng - swLng) * 0.14);
      const vSouth = swLat - padLat;
      const vNorth = neLat + padLat;
      const vWest = swLng - padLng;
      const vEast = neLng + padLng;

      const variants = variantsData;
      const vBoundsMap = variantBoundsRef.current;

      let totalActiveUk = 0;
      let totalActiveViewport = 0;
      const byOperatorCounts: Record<string, number> = {};
      const activeTrains: SimulatedTrainState[] = [];

      for (let i = 0; i < trips.length; i++) {
        const trip = trips[i];
        if (curSimTime < trip.startSec || curSimTime > trip.endSec) continue;

        byOperatorCounts[trip.op] = (byOperatorCounts[trip.op] || 0) + 1;
        if (opFilter && trip.op !== opFilter) continue;
        if (multiOpSet && !multiOpSet.has(trip.op)) continue;

        totalActiveUk++;

        if (trip.id !== selId && trip.id !== hovId) {
          const vb = vBoundsMap.get(trip.varId);
          if (vb && (vb[1] < vSouth || vb[0] > vNorth || vb[3] < vWest || vb[2] > vEast)) {
            continue;
          }
        }

        const v = variants[trip.varId];
        if (!v) continue;

        const evaluated = evaluateTrainAtTime(trip, v, curSimTime);
        if (!evaluated) continue;

        if (
          evaluated.tripId !== selId &&
          evaluated.tripId !== hovId &&
          (evaluated.lat < vSouth ||
            evaluated.lat > vNorth ||
            evaluated.lng < vWest ||
            evaluated.lng > vEast)
        ) {
          continue;
        }

        activeTrains.push(evaluated);
      }

      activeTrains.sort((a, b) => {
        const rankA = a.tripId === selId ? 3 : a.tripId === hovId ? 2 : 1;
        const rankB = b.tripId === selId ? 3 : b.tripId === hovId ? 2 : 1;
        return rankA - rankB;
      });

      const newHitBoxes: HitBox[] = [];
      for (let i = 0; i < activeTrains.length; i++) {
        const train = activeTrains[i];
        const pt = map.project([train.lng, train.lat]);
        const cx = pt.x;
        const cy = pt.y;
        if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) continue;

        totalActiveViewport++;

        const isSelected = train.tripId === selId;
        const isHovered = train.tripId === hovId;
        const showLabel = zoom >= 8.2 || isSelected || isHovered;
        const trainScale = scale * (isSelected ? 1.25 : isHovered ? 1.12 : 1.0);

        drawRailwayVehicleSymbol(
          ctx,
          cx,
          cy,
          train.bearingDeg,
          trainScale,
          train.color,
          train.operatorCode,
          isSelected,
          isHovered,
          propsRef.current.showStationFlash && train.isDwelling,
          showLabel
        );

        const hitRadius = showLabel
          ? Math.max(16, 18 * trainScale)
          : Math.max(12, 10 * trainScale);
        newHitBoxes.push({
          tripId: train.tripId,
          cx,
          cy,
          halfW: hitRadius,
          halfH: hitRadius,
          train,
        });
      }

      hitBoxesRef.current = newHitBoxes;

      maybeNotifyCounts(
        totalActiveUk,
        totalActiveViewport,
        scheduleData.manifest.totals.scheduledServices,
        byOperatorCounts,
        isVis,
        filterKey
      );
    };

    drawRef.current = draw;

    const triggerDrawAndEval = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        draw();
        if (propsRef.current.workerMode === 'worker' && propsRef.current.workerReady) {
          requestWorkerEvaluate.current();
        }
      });
    };

    const handleClick = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const clickX = e.point.x;
      const clickY = e.point.y;

      const boxes = hitBoxesRef.current;
      let clickedBox: HitBox | null = null;
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (
          clickX >= b.cx - b.halfW &&
          clickX <= b.cx + b.halfW &&
          clickY >= b.cy - b.halfH &&
          clickY <= b.cy + b.halfH
        ) {
          clickedBox = b;
          break;
        }
      }

      if (!clickedBox) return;

      markMapClickConsumed(e.originalEvent);
      if (clickedBox.train) {
        propsRef.current.onSelectTrain(clickedBox.train);
      } else if (workerRef.current && propsRef.current.workerReady) {
        workerRef.current.postMessage({
          type: 'inspect',
          reqId: ++reqIdRef.current,
          tripId: clickedBox.tripId,
          simTimeSec: propsRef.current.simTimeSec,
        } satisfies UkRailWorkerRequest);
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const clickX = e.point.x;
      const clickY = e.point.y;

      const boxes = hitBoxesRef.current;
      let foundTripId: string | null = null;
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (
          clickX >= b.cx - b.halfW &&
          clickX <= b.cx + b.halfW &&
          clickY >= b.cy - b.halfH &&
          clickY <= b.cy + b.halfH
        ) {
          foundTripId = b.tripId;
          break;
        }
      }

      if (hoveredTripIdRef.current !== foundTripId) {
        hoveredTripIdRef.current = foundTripId;
        map.getCanvas().style.cursor = foundTripId ? 'pointer' : '';
      }
    };

    map.on('move', triggerDrawAndEval);
    map.on('zoom', triggerDrawAndEval);
    map.on('moveend', triggerDrawAndEval);
    map.on('resize', triggerDrawAndEval);
    map.on('click', handleClick);
    map.on('mousemove', handleMove);
    triggerDrawAndEval();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      map.off('move', triggerDrawAndEval);
      map.off('zoom', triggerDrawAndEval);
      map.off('moveend', triggerDrawAndEval);
      map.off('resize', triggerDrawAndEval);
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      drawRef.current = null;
      hitBoxesRef.current = [];
    };
  }, [map, scheduleData, variantsData, canvasRef, syncCanvasSize]);

  // Request worker evaluation (or fallback draw) when simulation time, visibility, or filters change
  useEffect(() => {
    if (workerMode === 'worker') {
      if (workerReady) {
        requestWorkerEvaluate.current();
      }
      if (!visible) {
        drawRef.current?.();
      }
      return;
    }

    drawRef.current?.();
  }, [
    visible,
    simTimeSec,
    isPlaying,
    filterOperatorCode,
    filterOperatorCodes,
    selectedTripId,
    workerMode,
    workerReady,
    scheduleData,
    variantsData,
  ]);

  useEffect(() => {
    drawRef.current?.();
  }, [showStationFlash]);

  if (!visible) return null;

  if (loadError) {
    return (
      <div className="fixed top-20 right-4 z-30 max-w-sm rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 shadow">
        Unable to load National Railway Timetable dataset: {loadError}
      </div>
    );
  }

  return null;
};
