import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  buildFullLondonBusState,
  evaluateLondonBusPosition,
  fetchLondonBusNetwork,
  fetchLondonBusSchedule,
  precomputeVariantCumDist,
  type LondonBusMeta,
  type LondonBusNetworkDataset,
  type LondonBusRouteRecord,
  type LondonBusScheduleDataset,
  type LondonBusStopRecord,
  type SimulatedLondonBusState,
} from '../lib/londonBusClient';
import type {
  CompactWorkerLondonBus,
  LondonBusWorkerRequest,
  LondonBusWorkerResponse,
} from '../workers/londonBusSimWorker';

const DWELL_RING_COLOR = '#f59e0b';

const LBUS_ROUTES_SRC = 'bj-lbus-routes-src';
const LBUS_STOPS_SRC = 'bj-lbus-stops-src';
const LBUS_ROUTE_LAYERS = [
  'bj-lbus-routes-bg',
  'bj-lbus-routes-active-casing',
  'bj-lbus-routes-active-core',
] as const;
const LBUS_STOP_LAYERS = [
  'bj-lbus-stops-dot',
  'bj-lbus-stops-sel-halo',
  'bj-lbus-stops-sel-core',
  'bj-lbus-stops-labels',
] as const;

const LBUS_SEL_ROUTE_SRC = 'bj-lbus-sel-route-src';
const LBUS_SEL_ROUTE_LAYERS = [
  'bj-lbus-sel-casing',
  'bj-lbus-sel-completed',
  'bj-lbus-sel-remaining',
] as const;

/* ============================================================================
 * 1. London Buses Network Overlay (GPU-native 678 TfL Routes & 20,046 Stops)
 * ============================================================================ */

export interface LondonBusNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterRouteId?: string;
  selectedStopId?: string | null;
  onSelectStop?: (stop: LondonBusStopRecord | null) => void;
  onNetworkLoaded?: (network: LondonBusNetworkDataset) => void;
}

export const LondonBusNetworkOverlay: React.FC<LondonBusNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterRouteId = '',
  selectedStopId = null,
  onSelectStop,
  onNetworkLoaded,
}) => {
  const { map, styleVersion } = useMapContext();
  const [network, setNetwork] = useState<LondonBusNetworkDataset | null>(null);

  const onSelectStopRef = useRef(onSelectStop);
  onSelectStopRef.current = onSelectStop;

  const anyVisible = routesVisible || stopsVisible;

  useEffect(() => {
    if (!anyVisible || network) return;
    let cancelled = false;
    fetchLondonBusNetwork()
      .then((data) => {
        if (cancelled) return;
        setNetwork(data);
        onNetworkLoaded?.(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load London Buses network dataset:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [anyVisible, network, onNetworkLoaded]);

  const stopById = useMemo(() => {
    const m = new Map<string, LondonBusStopRecord>();
    if (network) {
      for (const s of network.stops) m.set(s.id, s);
    }
    return m;
  }, [network]);

  const stopByIdRef = useRef(stopById);
  stopByIdRef.current = stopById;

  const routesGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const colorByRouteId = new Map<string, string>();
    for (const r of network.routes) colorByRouteId.set(r.id, r.color);

    const features: GeoJSON.Feature[] = [];
    for (const v of network.variants) {
      if (v.path.length < 2) continue;
      const isActive = Boolean(filterRouteId && v.routeId === filterRouteId);
      // Include outbound for all routes, and inbound for active route (or high zoom)
      if (!isActive && v.direction !== 'outbound') continue;

      const color = colorByRouteId.get(v.routeId) ?? '#DC241F';
      features.push({
        type: 'Feature',
        properties: {
          routeId: v.routeId,
          color,
          isActive: isActive ? 1 : 0,
          isSuperloop: color === '#007229' ? 1 : 0,
          isNight: color === '#1D2951' ? 1 : 0,
        },
        geometry: {
          type: 'LineString',
          coordinates: v.path.map(([lat, lng]) => [lng, lat]),
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [network, filterRouteId]);

  const stopsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const features: GeoJSON.Feature[] = [];
    for (const st of network.stops) {
      if (filterRouteId && !st.routes.includes(filterRouteId)) continue;
      features.push({
        type: 'Feature',
        properties: {
          id: st.id,
          name: st.name,
          isSelected: st.id === selectedStopId ? 1 : 0,
        },
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [network, filterRouteId, selectedStopId]);

  // Mount GPU-native London Bus Routes layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !routesVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, LBUS_ROUTE_LAYERS, [LBUS_ROUTES_SRC]);
      return;
    }

    const hasFilter = Boolean(filterRouteId);
    upsertGeoJsonSource(map, LBUS_ROUTES_SRC, routesGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-routes-bg',
        type: 'line',
        source: LBUS_ROUTES_SRC,
        filter: hasFilter ? ['==', ['get', 'isActive'], 0] : ['>=', ['get', 'isActive'], 0],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': hasFilter ? '#DC241F' : ['get', 'color'],
          'line-opacity': hasFilter
            ? 0.14
            : [
                'case',
                ['==', ['get', 'isSuperloop'], 1],
                0.78,
                ['==', ['get', 'isNight'], 1],
                0.42,
                0.48,
              ],
          'line-width': hasFilter
            ? ['interpolate', ['linear'], ['zoom'], 9, 1.0, 12, 1.3]
            : [
                'interpolate',
                ['linear'],
                ['zoom'],
                9,
                ['case', ['==', ['get', 'isSuperloop'], 1], 2.0, 1.2],
                11,
                ['case', ['==', ['get', 'isSuperloop'], 1], 2.4, 1.6],
                13.5,
                ['case', ['==', ['get', 'isSuperloop'], 1], 3.4, 2.5],
              ],
        },
      },
      'slot-transit-routes'
    );

    if (hasFilter) {
      addLayerInSlot(
        map,
        {
          id: 'bj-lbus-routes-active-casing',
          type: 'line',
          source: LBUS_ROUTES_SRC,
          filter: ['==', ['get', 'isActive'], 1],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': 'rgba(255, 255, 255, 0.92)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5.8, 12, 6.8, 14, 7.6],
          },
        },
        'slot-transit-routes'
      );

      addLayerInSlot(
        map,
        {
          id: 'bj-lbus-routes-active-core',
          type: 'line',
          source: LBUS_ROUTES_SRC,
          filter: ['==', ['get', 'isActive'], 1],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.4, 12, 4.4, 14, 5.2],
          },
        },
        'slot-transit-routes'
      );
    }

    return () => {
      safeRemoveLayersAndSources(map, LBUS_ROUTE_LAYERS, [LBUS_ROUTES_SRC]);
    };
  }, [map, styleVersion, routesVisible, network, filterRouteId, routesGeoJson]);

  // Mount GPU-native TfL Bus Stops layers (20,046 stops effortlessly rendered on GPU)
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !stopsVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, LBUS_STOP_LAYERS, [LBUS_STOPS_SRC]);
      return;
    }

    upsertGeoJsonSource(map, LBUS_STOPS_SRC, stopsGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-stops-dot',
        type: 'circle',
        source: LBUS_STOPS_SRC,
        minzoom: filterRouteId ? 8.5 : 9.8,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9.8, 1.8, 12, 2.8, 14, 4.4, 15.5, 5.4],
          'circle-color': '#DC241F',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11.2, 0, 12.2, 1.0, 14, 1.6],
          'circle-stroke-color': '#ffffff',
        },
      },
      'slot-stops'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-stops-sel-halo',
        type: 'circle',
        source: LBUS_STOPS_SRC,
        filter: ['==', ['get', 'isSelected'], 1],
        paint: {
          'circle-radius': 11.5,
          'circle-color': 'rgba(6, 182, 212, 0.35)',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#06b6d4',
        },
      },
      'slot-stops'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-stops-sel-core',
        type: 'circle',
        source: LBUS_STOPS_SRC,
        filter: ['==', ['get', 'isSelected'], 1],
        paint: {
          'circle-radius': 7.2,
          'circle-color': '#DC241F',
          'circle-stroke-width': 2.2,
          'circle-stroke-color': '#ffffff',
        },
      },
      'slot-stops'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-stops-labels',
        type: 'symbol',
        source: LBUS_STOPS_SRC,
        minzoom: 14.2,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['case', ['==', ['get', 'isSelected'], 1], 11, 9.5],
          'text-offset': [0.85, 0],
          'text-anchor': 'left',
          'text-max-width': 11,
          'text-optional': true,
        },
        paint: {
          'text-color': ['case', ['==', ['get', 'isSelected'], 1], '#0e7490', '#1e293b'],
          'text-halo-color': 'rgba(255, 255, 255, 0.94)',
          'text-halo-width': 1.5,
        },
      },
      'slot-stops'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-lbus-stops-dot')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 9, e.point.y - 9],
        [e.point.x + 9, e.point.y + 9],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-lbus-stops-dot'],
      });
      if (!features || features.length === 0) return;
      const stId = String(features[0].properties?.id ?? '');
      const st = stopByIdRef.current.get(stId);
      if (st) {
        markMapClickConsumed(e.originalEvent);
        onSelectStopRef.current?.(st);
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-lbus-stops-dot')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 7, e.point.y - 7],
        [e.point.x + 7, e.point.y + 7],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-lbus-stops-dot'],
      });
      map.getCanvas().style.cursor = features.length > 0 ? 'pointer' : '';
    };

    map.on('click', handleClick);
    map.on('mousemove', handleMove);

    return () => {
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      if (map.getCanvas()) map.getCanvas().style.cursor = '';
      safeRemoveLayersAndSources(map, LBUS_STOP_LAYERS, [LBUS_STOPS_SRC]);
    };
  }, [map, styleVersion, stopsVisible, network, filterRouteId, stopsGeoJson]);

  return null;
};

/* ============================================================================
 * 2. London Buses Timetable Simulation Overlay (Web Worker + 60fps Canvas)
 * ============================================================================ */

export interface LondonBusSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  isPlaying: boolean;
  speed: number;
  selectedTripId: string | null;
  filterRouteId?: string;
  showStationFlash?: boolean;
  onSelectBus: (bus: SimulatedLondonBusState | null) => void;
  onCountsUpdate?: (
    totalActiveLondon: number,
    viewportActive: number,
    dailyTrips: number,
    byRoute: Record<string, number>
  ) => void;
  onMetaLoaded?: (meta: LondonBusMeta, routes: LondonBusRouteRecord[]) => void;
}

interface BusHitBox {
  tripId: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  bus?: SimulatedLondonBusState;
}

function drawLondonBusSymbol(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  fillColor: string,
  routeName: string,
  isSelected: boolean,
  isHovered: boolean,
  isDwelling: boolean,
  showLabel: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);

  if (showLabel) {
    const w = Math.max(22, routeName.length >= 4 ? 30 * scale : 24 * scale);
    const h = Math.max(14, 15.5 * scale);
    const r = 4;

    if (isSelected || isHovered) {
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, r + 2);
      ctx.fillStyle = isSelected ? 'rgba(6, 182, 212, 0.42)' : 'rgba(220, 36, 31, 0.28)';
      ctx.fill();
    }

    if (isDwelling) {
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 2.2, -h / 2 - 2.2, w + 4.4, h + 4.4, r + 1.5);
      ctx.strokeStyle = DWELL_RING_COLOR;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const rad = ((bearingDeg - 90) * Math.PI) / 180;
    const tipDist = Math.max(w, h) * 0.52 + 4.5;
    const tipX = Math.cos(rad) * tipDist;
    const tipY = Math.sin(rad) * tipDist;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(Math.cos(rad + 0.35) * (tipDist - 5), Math.sin(rad + 0.35) * (tipDist - 5));
    ctx.lineTo(Math.cos(rad - 0.35) * (tipDist - 5), Math.sin(rad - 0.35) * (tipDist - 5));
    ctx.closePath();
    ctx.fillStyle = isSelected ? '#0891b2' : fillColor;
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
    ctx.fillStyle = isSelected ? '#0891b2' : fillColor;
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#06b6d4' : '#ffffff';
    ctx.lineWidth = isSelected ? 2 : 1.3;
    ctx.stroke();

    ctx.font = `800 ${Math.max(8, Math.round(9.2 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(routeName, 0, 0.5);
  } else {
    ctx.rotate((bearingDeg * Math.PI) / 180);
    const w = Math.max(5.2, 6.2 * scale);
    const len = Math.max(9.2, 11.4 * scale);

    if (isDwelling) {
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 1.8, -len / 2 - 1.8, w + 3.6, len + 3.6, 2.8);
      ctx.strokeStyle = DWELL_RING_COLOR;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.roundRect(-w / 2, -len / 2, w, len, 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-w * 0.34, -len / 2 + 1.2, w * 0.68, Math.max(1.6, len * 0.2));
  }

  ctx.restore();
}

export const LondonBusSimulationOverlay: React.FC<LondonBusSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  isPlaying,
  speed,
  selectedTripId,
  filterRouteId = '',
  showStationFlash = false,
  onSelectBus,
  onCountsUpdate,
  onMetaLoaded,
}) => {
  const { map, styleVersion } = useMapContext();
  const { canvasRef, syncCanvasSize } = useMapCanvasOverlay(15, visible);

  const workerRef = useRef<Worker | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerMode, setWorkerMode] = useState<'idle' | 'worker' | 'fallback'>('idle');
  const workerBusyRef = useRef(false);
  const pendingEvalRef = useRef<LondonBusWorkerRequest | null>(null);
  const reqIdRef = useRef(0);
  const latestWorkerBusesRef = useRef<CompactWorkerLondonBus[]>([]);
  const [selectedBusFromWorker, setSelectedBusFromWorker] =
    useState<SimulatedLondonBusState | null>(null);

  const [fallbackNetwork, setFallbackNetwork] = useState<LondonBusNetworkDataset | null>(null);
  const [fallbackSchedule, setFallbackSchedule] = useState<LondonBusScheduleDataset | null>(null);
  const fallbackCumRef = useRef<Float64Array[]>([]);
  const fallbackRoutesByIdRef = useRef<Map<string, LondonBusRouteRecord>>(new Map());
  const fallbackStopsByIdRef = useRef<Map<string, LondonBusStopRecord>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);

  const hitBoxesRef = useRef<BusHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const lastCountsNotifyMsRef = useRef<number>(0);
  const lastNotifiedRef = useRef<{ total: number; vp: number; vis: boolean; filter: string }>({
    total: -1,
    vp: -1,
    vis: false,
    filter: '',
  });
  const drawRef = useRef<(() => void) | null>(null);

  const propsRef = useRef({
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterRouteId,
    showStationFlash,
    onSelectBus,
    onCountsUpdate,
    onMetaLoaded,
    workerMode,
    workerReady,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterRouteId,
    showStationFlash,
    onSelectBus,
    onCountsUpdate,
    onMetaLoaded,
    workerMode,
    workerReady,
  };

  const lastSelectedNotifyMsRef = useRef<number>(0);

  // Lazy-spawn dedicated London Bus worker ONLY when visible is enabled
  useEffect(() => {
    if (!visible) return;
    if (workerMode === 'fallback') return;
    if (workerRef.current) return;

    if (typeof Worker === 'undefined') {
      setWorkerMode('fallback');
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL('../workers/londonBusSimWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      setWorkerMode('fallback');
      return;
    }

    workerRef.current = worker;
    workerBusyRef.current = false;
    pendingEvalRef.current = null;
    setWorkerMode('worker');

    worker.onmessage = (ev: MessageEvent<LondonBusWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;

      if (msg.type === 'ready') {
        setWorkerReady(true);
        setLoadError(null);
        propsRef.current.onMetaLoaded?.(msg.meta, msg.routes);
        return;
      }

      if (msg.type === 'error') {
        console.error('London Bus simulation worker error:', msg.message);
        setLoadError(msg.message);
        return;
      }

      if (msg.type === 'inspected') {
        if (msg.bus) {
          setSelectedBusFromWorker(msg.bus);
          propsRef.current.onSelectBus(msg.bus);
        }
        return;
      }

      if (msg.type === 'frame') {
        workerBusyRef.current = false;
        latestWorkerBusesRef.current = msg.buses;

        const now = performance.now();
        if (propsRef.current.selectedTripId) {
          setSelectedBusFromWorker(msg.selectedBus);
          if (msg.selectedBus && now - lastSelectedNotifyMsRef.current >= 250) {
            lastSelectedNotifyMsRef.current = now;
            propsRef.current.onSelectBus(msg.selectedBus);
          }
        }

        const { visible: isVis, filterRouteId: rFilter } = propsRef.current;
        const prev = lastNotifiedRef.current;
        const metaChanged = prev.vis !== isVis || prev.filter !== rFilter;
        const countsChanged =
          prev.total !== msg.totalActiveLondon || prev.vp !== msg.buses.length;
        if (metaChanged || (countsChanged && now - lastCountsNotifyMsRef.current >= 160)) {
          lastCountsNotifyMsRef.current = now;
          lastNotifiedRef.current = {
            total: msg.totalActiveLondon,
            vp: msg.buses.length,
            vis: isVis,
            filter: rFilter,
          };
          propsRef.current.onCountsUpdate?.(
            msg.totalActiveLondon,
            msg.buses.length,
            msg.dailyTrips,
            msg.byRoute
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
      workerBusyRef.current = false;
      pendingEvalRef.current = null;
      setWorkerReady(false);
      setWorkerMode('fallback');
    };

    worker.postMessage({ type: 'init' } satisfies LondonBusWorkerRequest);
  }, [visible, workerMode]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
        workerBusyRef.current = false;
        pendingEvalRef.current = null;
      }
    };
  }, []);

  // Main-thread fallback loader
  useEffect(() => {
    if (workerMode !== 'fallback' || !visible || fallbackNetwork) return;
    let cancelled = false;
    Promise.all([fetchLondonBusNetwork(), fetchLondonBusSchedule()])
      .then(([net, sched]) => {
        if (cancelled) return;
        const rMap = new Map<string, LondonBusRouteRecord>();
        for (const r of net.routes) rMap.set(r.id, r);
        const sMap = new Map<string, LondonBusStopRecord>();
        for (const s of net.stops) sMap.set(s.id, s);
        fallbackRoutesByIdRef.current = rMap;
        fallbackStopsByIdRef.current = sMap;
        fallbackCumRef.current = net.variants.map((v) => precomputeVariantCumDist(v.path));
        setFallbackNetwork(net);
        setFallbackSchedule(sched);
        propsRef.current.onMetaLoaded?.(net.meta, net.routes);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [workerMode, visible, fallbackNetwork]);

  useEffect(() => {
    if (!selectedTripId) {
      setSelectedBusFromWorker(null);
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
        const padLat = Math.max(0.015, (neLat - swLat) * 0.12);
        const padLng = Math.max(0.02, (neLng - swLng) * 0.12);
        boundsPayload = {
          south: swLat - padLat,
          north: neLat + padLat,
          west: swLng - padLng,
          east: neLng + padLng,
        };
      }
    }

    const req: LondonBusWorkerRequest = {
      type: 'evaluate',
      reqId: ++reqIdRef.current,
      simTimeSec: propsRef.current.simTimeSec,
      visible: propsRef.current.visible,
      filterRouteId: propsRef.current.filterRouteId,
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

  // Highlight selected London Bus curved street route using native GPU MapLibre layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !visible || !selectedTripId) {
      if (map) safeRemoveLayersAndSources(map, LBUS_SEL_ROUTE_LAYERS, [LBUS_SEL_ROUTE_SRC]);
      return;
    }

    let bus: SimulatedLondonBusState | null = null;
    if (workerMode === 'worker') {
      bus =
        selectedBusFromWorker && selectedBusFromWorker.tripId === selectedTripId
          ? selectedBusFromWorker
          : null;
    } else if (fallbackNetwork && fallbackSchedule) {
      const idx = selectedTripId.startsWith('lbus:') ? Number(selectedTripId.slice(5)) : -1;
      const trip = fallbackSchedule.trips[idx];
      if (trip) {
        const variant = fallbackNetwork.variants[trip[2]];
        const route = fallbackRoutesByIdRef.current.get(trip[1]);
        const cum = fallbackCumRef.current[trip[2]];
        if (variant && route && cum) {
          bus = buildFullLondonBusState(
            trip,
            variant,
            route,
            fallbackStopsByIdRef.current,
            cum,
            simTimeSec
          );
        }
      }
    }

    if (!bus || bus.path.length < 2) {
      safeRemoveLayersAndSources(map, LBUS_SEL_ROUTE_LAYERS, [LBUS_SEL_ROUTE_SRC]);
      return;
    }

    const splitIdx = Math.max(
      0,
      Math.min(bus.path.length - 1, Math.round(bus.progress01 * (bus.path.length - 1)))
    );
    const busPt: [number, number] = [bus.lng, bus.lat];
    const fullCoords = bus.path.map(([lat, lng]) => [lng, lat]);
    const completedCoords = [
      ...bus.path.slice(0, splitIdx + 1).map(([lat, lng]) => [lng, lat]),
      busPt,
    ];
    const remainingCoords = [
      busPt,
      ...bus.path.slice(splitIdx).map(([lat, lng]) => [lng, lat]),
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
          properties: { kind: 'remaining', color: bus.color },
          geometry: { type: 'LineString', coordinates: remainingCoords },
        },
      ],
    };

    upsertGeoJsonSource(map, LBUS_SEL_ROUTE_SRC, routeFc);

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-sel-casing',
        type: 'line',
        source: LBUS_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'casing'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.9, 'line-width': 7.2 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-sel-completed',
        type: 'line',
        source: LBUS_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'completed'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#64748b', 'line-opacity': 0.55, 'line-width': 3.8 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-lbus-sel-remaining',
        type: 'line',
        source: LBUS_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'remaining'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 1, 'line-width': 4.8 },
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
    selectedBusFromWorker,
    fallbackNetwork,
    fallbackSchedule,
  ]);

  useEffect(() => {
    return () => {
      if (map) safeRemoveLayersAndSources(map, LBUS_SEL_ROUTE_LAYERS, [LBUS_SEL_ROUTE_SRC]);
    };
  }, [map]);

  // Setup MapLibre 60fps Canvas 2D bus simulation overlay
  useEffect(() => {
    if (!map) return;

    let rafId: number | null = null;

    const draw = () => {
      const canvas = canvasRef.current;
      const {
        visible: isVis,
        filterRouteId: routeFilter,
        workerMode: mode,
        workerReady: isReady,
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
      const neLat = bounds.getNorth();
      const neLng = bounds.getEast();
      const swLat = bounds.getSouth();
      const swLng = bounds.getWest();

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Cull when viewport is completely outside Greater London
      if (neLat < 51.18 || swLat > 51.80 || neLng < -0.65 || swLng > 0.45) {
        hitBoxesRef.current = [];
        return;
      }

      const selId = propsRef.current.selectedTripId;
      const hovId = hoveredTripIdRef.current;
      const zoom = map.getZoom();
      const scale = zoom < 9.5 ? 0.78 : zoom < 11.5 ? 0.9 : zoom > 13.5 ? 1.1 : 1.0;

      if (mode === 'worker') {
        if (!isReady) {
          hitBoxesRef.current = [];
          return;
        }

        const buses = latestWorkerBusesRef.current;
        const ordered = [...buses].sort((a, b) => {
          const ra = a.tripId === selId ? 3 : a.tripId === hovId ? 2 : 1;
          const rb = b.tripId === selId ? 3 : b.tripId === hovId ? 2 : 1;
          return ra - rb;
        });

        const newHitBoxes: BusHitBox[] = [];
        for (let i = 0; i < ordered.length; i++) {
          const bus = ordered[i];
          const pt = map.project([bus.lng, bus.lat]);
          const cx = pt.x;
          const cy = pt.y;
          if (cx < -32 || cx > width + 32 || cy < -32 || cy > height + 32) continue;

          const isSelected = bus.tripId === selId;
          const isHovered = bus.tripId === hovId;
          const showLabel = zoom >= 12.4 || Boolean(routeFilter) || isSelected || isHovered;
          const busScale = scale * (isSelected ? 1.2 : isHovered ? 1.1 : 1.0);

          drawLondonBusSymbol(
            ctx,
            cx,
            cy,
            bus.bearingDeg,
            busScale,
            bus.color,
            bus.routeName,
            isSelected,
            isHovered,
            propsRef.current.showStationFlash && bus.isDwelling,
            showLabel
          );

          const hitR = showLabel ? Math.max(14, 15 * busScale) : Math.max(8, 8 * busScale);
          newHitBoxes.push({
            tripId: bus.tripId,
            cx,
            cy,
            halfW: hitR,
            halfH: hitR,
          });
        }

        hitBoxesRef.current = newHitBoxes;
        return;
      }

      // Main-thread fallback path
      if (!fallbackNetwork || !fallbackSchedule) {
        hitBoxesRef.current = [];
        return;
      }

      const tSec = propsRef.current.simTimeSec;
      const padLat = Math.max(0.015, (neLat - swLat) * 0.12);
      const padLng = Math.max(0.02, (neLng - swLng) * 0.12);
      const vSouth = swLat - padLat;
      const vNorth = neLat + padLat;
      const vWest = swLng - padLng;
      const vEast = neLng + padLng;

      const byRoute: Record<string, number> = {};
      let totalActiveLondon = 0;
      const newHitBoxes: BusHitBox[] = [];

      const trips = fallbackSchedule.trips;
      const variants = fallbackNetwork.variants;
      const rMap = fallbackRoutesByIdRef.current;
      const sMap = fallbackStopsByIdRef.current;
      const cums = fallbackCumRef.current;

      for (let i = 0; i < trips.length; i++) {
        const tr = trips[i];
        if (tSec < tr[3] || tSec > tr[4]) continue;
        const rId = tr[1];
        byRoute[rId] = (byRoute[rId] || 0) + 1;
        if (routeFilter && rId !== routeFilter) continue;
        totalActiveLondon++;

        const variant = variants[tr[2]];
        const route = rMap.get(rId);
        const cum = cums[tr[2]];
        if (!variant || !route || !cum) continue;

        const bb = variant.bbox;
        if (bb[1] < vSouth || bb[0] > vNorth || bb[3] < vWest || bb[2] > vEast) continue;

        const pos = evaluateLondonBusPosition(tr, variant, route, cum, tSec);
        if (!pos) continue;
        if (pos.lat < vSouth || pos.lat > vNorth || pos.lng < vWest || pos.lng > vEast) continue;

        const pt = map.project([pos.lng, pos.lat]);
        const cx = pt.x;
        const cy = pt.y;
        if (cx < -32 || cx > width + 32 || cy < -32 || cy > height + 32) continue;

        const tripId = `lbus:${tr[0]}`;
        const isSelected = tripId === selId;
        const isHovered = tripId === hovId;
        const showLabel = zoom >= 12.4 || Boolean(routeFilter) || isSelected || isHovered;
        const busScale = scale * (isSelected ? 1.2 : isHovered ? 1.1 : 1.0);

        drawLondonBusSymbol(
          ctx,
          cx,
          cy,
          pos.bearingDeg,
          busScale,
          route.color,
          route.name,
          isSelected,
          isHovered,
          propsRef.current.showStationFlash && pos.isDwelling,
          showLabel
        );

        const fullBus = buildFullLondonBusState(tr, variant, route, sMap, cum, tSec);
        const hitR = showLabel ? Math.max(14, 15 * busScale) : Math.max(8, 8 * busScale);
        newHitBoxes.push({
          tripId,
          cx,
          cy,
          halfW: hitR,
          halfH: hitR,
          bus: fullBus ?? undefined,
        });
      }

      hitBoxesRef.current = newHitBoxes;
      const now = performance.now();
      if (now - lastCountsNotifyMsRef.current >= 180) {
        lastCountsNotifyMsRef.current = now;
        propsRef.current.onCountsUpdate?.(
          totalActiveLondon,
          newHitBoxes.length,
          trips.length,
          byRoute
        );
      }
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
      let clicked: BusHitBox | null = null;
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (
          clickX >= b.cx - b.halfW &&
          clickX <= b.cx + b.halfW &&
          clickY >= b.cy - b.halfH &&
          clickY <= b.cy + b.halfH
        ) {
          clicked = b;
          break;
        }
      }
      if (!clicked) return;

      markMapClickConsumed(e.originalEvent);
      if (clicked.bus) {
        propsRef.current.onSelectBus(clicked.bus);
      } else if (workerRef.current && propsRef.current.workerReady) {
        workerRef.current.postMessage({
          type: 'inspect',
          reqId: ++reqIdRef.current,
          tripId: clicked.tripId,
          simTimeSec: propsRef.current.simTimeSec,
        } satisfies LondonBusWorkerRequest);
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const mx = e.point.x;
      const my = e.point.y;

      let foundId: string | null = null;
      const boxes = hitBoxesRef.current;
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (
          mx >= b.cx - b.halfW &&
          mx <= b.cx + b.halfW &&
          my >= b.cy - b.halfH &&
          my <= b.cy + b.halfH
        ) {
          foundId = b.tripId;
          break;
        }
      }
      if (hoveredTripIdRef.current !== foundId) {
        hoveredTripIdRef.current = foundId;
        map.getCanvas().style.cursor = foundId ? 'pointer' : '';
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
  }, [map, fallbackNetwork, fallbackSchedule, canvasRef, syncCanvasSize]);

  // Request worker evaluation whenever clock, visibility, or filters change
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
    filterRouteId,
    selectedTripId,
    workerMode,
    workerReady,
    fallbackNetwork,
    fallbackSchedule,
  ]);

  useEffect(() => {
    drawRef.current?.();
  }, [showStationFlash]);

  if (!visible) return null;

  if (loadError) {
    return (
      <div className="fixed top-20 right-4 z-30 max-w-sm rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 shadow">
        Unable to load London Buses simulation dataset: {loadError}
      </div>
    );
  }

  const isLoadingDataset =
    (workerMode === 'worker' && !workerReady) ||
    (workerMode === 'fallback' && (!fallbackNetwork || !fallbackSchedule));

  if (isLoadingDataset) {
    return (
      <div
        role="status"
        className="pointer-events-none fixed bottom-20 left-1/2 z-30 -translate-x-1/2 flex items-center gap-2 rounded-lg border border-red-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-sm md:bottom-5"
      >
        <span className="h-2 w-2 rounded-full bg-[#DC241F] animate-pulse" aria-hidden="true" />
        <span>Loading London Buses (678 TfL routes)…</span>
      </div>
    );
  }

  return null;
};
