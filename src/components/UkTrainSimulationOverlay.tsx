import React, { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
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
  filterOperatorCode?: string; // '' = all operators
  filterOperatorCodes?: readonly string[]; // Optional multi-operator filter when Railway Operators layer is active
  showStationFlash?: boolean;
  onCountsUpdate?: (
    ukTotalActive: number,
    viewportActive: number,
    scheduledTotal: number,
    byOperator?: Record<string, number>
  ) => void;
}

const MAX_CANVAS_CSS_PX = 2800;
const DWELL_RING_COLOR = '#f59e0b';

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

  const w = showLabel ? Math.max(15, 16.5 * scale) : Math.max(6.5, 7.5 * scale);
  const len = showLabel ? Math.max(26, 30 * scale) : Math.max(13, 14.5 * scale);
  const noseLen = showLabel ? 7.5 * scale : 4.5 * scale;

  // Selected Cyan Halo or Hover Aura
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
    ctx.fillStyle = isSelected ? '#06b6d4' : fillColor;
    ctx.globalAlpha = isSelected ? 0.45 : 0.22;
    ctx.fill();
    ctx.globalAlpha = 1.0;
  }

  // Amber dwell ring when stopped at scheduled station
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

  // Aerodynamic Vehicle Body (Streamlined Locomotive Nose)
  ctx.beginPath();
  ctx.moveTo(0, -len / 2); // Nose tip
  ctx.quadraticCurveTo(w / 2, -len / 2 + noseLen * 0.4, w / 2, -len / 2 + noseLen);
  ctx.lineTo(w / 2, len / 2 - 2);
  ctx.quadraticCurveTo(w / 2, len / 2, w / 2 - 2, len / 2);
  ctx.lineTo(-w / 2 + 2, len / 2);
  ctx.quadraticCurveTo(-w / 2, len / 2, -w / 2, len / 2 - 2);
  ctx.lineTo(-w / 2, -len / 2 + noseLen);
  ctx.quadraticCurveTo(-w / 2, -len / 2 + noseLen * 0.4, 0, -len / 2);
  ctx.closePath();

  ctx.fillStyle = isSelected ? '#0891b2' : fillColor;
  ctx.fill();

  // Clear contrasting outline: bright cyan when selected, crisp white otherwise
  ctx.strokeStyle = isSelected ? '#06b6d4' : '#ffffff';
  ctx.lineWidth = isSelected ? 2.2 : 1.3;
  ctx.stroke();

  // Directional Windscreen / Cab Visor
  ctx.beginPath();
  const vW = w * 0.62;
  const vY = -len / 2 + noseLen * 0.55;
  ctx.moveTo(0, -len / 2 + noseLen * 0.2);
  ctx.lineTo(vW / 2, vY);
  ctx.lineTo(-vW / 2, vY);
  ctx.closePath();
  ctx.fillStyle = isSelected ? '#ffffff' : '#0f172a';
  ctx.fill();

  // Operator abbreviation text inside vehicle (oriented upright for maximum legibility)
  if (showLabel) {
    ctx.rotate(-((bearingDeg * Math.PI) / 180));
    ctx.font = `800 ${Math.max(8, Math.round(9.5 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(operatorCode, 0, 1);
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
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  // Dedicated Web Worker state (primary fast path)
  const workerRef = useRef<Worker | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerMode, setWorkerMode] = useState<'idle' | 'worker' | 'fallback'>('idle');
  const workerBusyRef = useRef(false);
  const pendingEvalRef = useRef<UkRailWorkerRequest | null>(null);
  const reqIdRef = useRef(0);
  const latestWorkerTrainsRef = useRef<CompactWorkerTrain[]>([]);
  const [selectedTrainFromWorker, setSelectedTrainFromWorker] =
    useState<SimulatedTrainState | null>(null);

  // Main-thread fallback state (only populated if Web Workers are unavailable)
  const [scheduleData, setScheduleData] = useState<UkRailScheduleDataset | null>(null);
  const [variantsData, setVariantsData] = useState<Record<string, UkRailVariant> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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

  // Selected route polylines and calling point markers
  const selectedCasingRef = useRef<google.maps.Polyline | null>(null);
  const selectedCompletedRef = useRef<google.maps.Polyline | null>(null);
  const selectedRemainingRef = useRef<google.maps.Polyline | null>(null);
  const selectedMarkersRef = useRef<google.maps.Marker[]>([]);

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

        // Notify counts (throttled & deduplicated)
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

        // Redraw canvas immediately with fresh worker coordinates
        if (overlayRef.current) {
          overlayRef.current.draw();
        }

        // Dispatch coalesced pending request if newer state arrived while worker was busy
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

  // Terminate worker only on unmount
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

  // Clear selected train snapshot when selection is cleared
  useEffect(() => {
    if (!selectedTripId) {
      setSelectedTrainFromWorker(null);
    }
  }, [selectedTripId]);

  // Dispatch an evaluation job to the Web Worker (coalescing if already busy)
  const requestWorkerEvaluate = useRef<() => void>(() => {});
  requestWorkerEvaluate.current = () => {
    const worker = workerRef.current;
    if (!worker || !propsRef.current.workerReady) return;

    let boundsPayload: { south: number; north: number; west: number; east: number } | null = null;
    if (map && propsRef.current.visible) {
      const b = map.getBounds();
      if (b) {
        const ne = b.getNorthEast();
        const sw = b.getSouthWest();
        const padLat = Math.max(0.04, (ne.lat() - sw.lat()) * 0.14);
        const padLng = Math.max(0.06, (ne.lng() - sw.lng()) * 0.14);
        boundsPayload = {
          south: sw.lat() - padLat,
          north: ne.lat() + padLat,
          west: sw.lng() - padLng,
          east: ne.lng() + padLng,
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

  // Selected train curved route polyline and calling points management
  useEffect(() => {
    const clearSelectedRoute = () => {
      if (selectedCasingRef.current) {
        selectedCasingRef.current.setMap(null);
        selectedCasingRef.current = null;
      }
      if (selectedCompletedRef.current) {
        selectedCompletedRef.current.setMap(null);
        selectedCompletedRef.current = null;
      }
      if (selectedRemainingRef.current) {
        selectedRemainingRef.current.setMap(null);
        selectedRemainingRef.current = null;
      }
      for (const m of selectedMarkersRef.current) {
        m.setMap(null);
      }
      selectedMarkersRef.current = [];
    };

    if (!map || !mapsLib || !visible || !selectedTripId) {
      clearSelectedRoute();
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
      clearSelectedRoute();
      return;
    }

    const trip = evaluated.scheduledTrip;
    const variant = evaluated.variant;
    const progress01 = evaluated.progress01;
    const splitIdx = Math.max(
      0,
      Math.min(variant.path.length - 1, Math.round(progress01 * (variant.path.length - 1)))
    );

    const trainPt = { lat: evaluated.lat, lng: evaluated.lng };
    const fullPathCoords = variant.path.map((pt) => ({ lat: pt[0], lng: pt[1] }));
    const completedCoords = [
      ...variant.path.slice(0, splitIdx + 1).map((pt) => ({ lat: pt[0], lng: pt[1] })),
      trainPt,
    ];
    const remainingCoords = [
      trainPt,
      ...variant.path.slice(splitIdx).map((pt) => ({ lat: pt[0], lng: pt[1] })),
    ];

    if (!selectedCasingRef.current) {
      selectedCasingRef.current = new google.maps.Polyline({
        path: fullPathCoords,
        geodesic: false,
        strokeColor: '#ffffff',
        strokeOpacity: 0.88,
        strokeWeight: 7.2,
        zIndex: 9980,
        map,
      });
    } else {
      selectedCasingRef.current.setPath(fullPathCoords);
      selectedCasingRef.current.setMap(map);
    }

    if (!selectedCompletedRef.current) {
      selectedCompletedRef.current = new google.maps.Polyline({
        path: completedCoords,
        geodesic: false,
        strokeColor: '#0e7490',
        strokeOpacity: 0.55,
        strokeWeight: 3.8,
        zIndex: 9981,
        map,
      });
    } else {
      selectedCompletedRef.current.setPath(completedCoords);
      selectedCompletedRef.current.setMap(map);
    }

    if (!selectedRemainingRef.current) {
      selectedRemainingRef.current = new google.maps.Polyline({
        path: remainingCoords,
        geodesic: false,
        strokeColor: '#06b6d4',
        strokeOpacity: 0.98,
        strokeWeight: 5.2,
        zIndex: 9982,
        map,
      });
    } else {
      selectedRemainingRef.current.setPath(remainingCoords);
      selectedRemainingRef.current.setMap(map);
    }

    for (const m of selectedMarkersRef.current) {
      m.setMap(null);
    }
    selectedMarkersRef.current = [];

    const newMarkers: google.maps.Marker[] = [];
    const calls = trip.calls || [];

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const cp = variant.callingPoints?.find((p) => p.crs === call.crs);
      const pos = cp
        ? { lat: cp.lat, lng: cp.lng }
        : i === 0
          ? fullPathCoords[0]
          : i === calls.length - 1
            ? fullPathCoords[fullPathCoords.length - 1]
            : null;
      if (!pos) continue;

      const isOrigin = i === 0;
      const isDest = i === calls.length - 1;
      const isNext = call.name === evaluated.nextStationName;
      const hasPassed = simTimeSec > call.dep;

      const marker = new google.maps.Marker({
        position: pos,
        map,
        zIndex: isOrigin || isDest ? 9995 : isNext ? 9994 : 9990,
        title: isOrigin
          ? `Origin: ${call.name} (${call.crs})`
          : isDest
            ? `Destination: ${call.name} (${call.crs})`
            : isNext
              ? `Next Calling Point: ${call.name} (${call.crs})`
              : `${call.name} (${call.crs})`,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: isOrigin || isDest ? 6.5 : isNext ? 5.5 : 4.0,
          fillColor: isOrigin
            ? '#06b6d4'
            : isDest
              ? '#0891b2'
              : isNext
                ? '#f59e0b'
                : hasPassed
                  ? '#94a3b8'
                  : '#ffffff',
          fillOpacity: 1,
          strokeColor: isOrigin || isDest ? '#ffffff' : '#06b6d4',
          strokeWeight: isOrigin || isDest ? 2.2 : 2.0,
        },
      });

      newMarkers.push(marker);
    }

    selectedMarkersRef.current = newMarkers;
  }, [
    map,
    mapsLib,
    visible,
    selectedTripId,
    simTimeSec,
    workerMode,
    selectedTrainFromWorker,
    scheduleData,
    variantsData,
  ]);

  // Setup Google Maps OverlayView
  useEffect(() => {
    if (!map || !mapsLib) return;

    class UkRailCanvasOverlay extends google.maps.OverlayView {
      private canvas: HTMLCanvasElement | null = null;
      private listeners: google.maps.MapsEventListener[] = [];
      private lastTopLeft: { x: number; y: number } | null = null;
      private rafId: number | null = null;

      onAdd() {
        this.canvas = document.createElement('canvas');
        this.canvas.style.position = 'absolute';
        this.canvas.style.top = '0';
        this.canvas.style.left = '0';
        this.canvas.style.pointerEvents = 'none';
        this.canvas.style.willChange = 'transform';
        this.canvas.style.zIndex = '14';
        this.canvas.setAttribute('aria-label', 'UK National Train Simulation Canvas Overlay');

        canvasRef.current = this.canvas;

        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(this.canvas);

        const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const clickPx = projection.fromLatLngToDivPixel(e.latLng);
          if (!clickPx) return;

          const clickX = clickPx.x - this.lastTopLeft.x;
          const clickY = clickPx.y - this.lastTopLeft.y;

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
        });

        const moveListener = map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const movePx = projection.fromLatLngToDivPixel(e.latLng);
          if (!movePx) return;

          const clickX = movePx.x - this.lastTopLeft.x;
          const clickY = movePx.y - this.lastTopLeft.y;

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
          }
        });

        const triggerDraw = () => {
          if (this.rafId !== null) return;
          this.rafId = window.requestAnimationFrame(() => {
            this.rafId = null;
            this.draw();
            if (propsRef.current.workerMode === 'worker' && propsRef.current.workerReady) {
              requestWorkerEvaluate.current();
            }
          });
        };

        const boundsListener = map.addListener('bounds_changed', triggerDraw);
        const dragListener = map.addListener('drag', triggerDraw);
        this.listeners.push(clickListener, moveListener, boundsListener, dragListener);
      }

      private maybeNotifyCounts(
        totalActiveUk: number,
        totalActiveViewport: number,
        scheduledTotal: number,
        byOperatorCounts: Record<string, number>,
        isVis: boolean,
        filterKey: string
      ) {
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
      }

      draw() {
        if (!this.canvas) return;

        const {
          visible: isVis,
          filterOperatorCode: opFilter,
          filterOperatorCodes: opFilters,
          workerMode: mode,
          workerReady: isWorkerReady,
        } = propsRef.current;

        if (!isVis) {
          const ctx = this.canvas.getContext('2d');
          if (ctx) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          hitBoxesRef.current = [];
          this.canvas.style.display = 'none';
          return;
        }

        const projection = this.getProjection();
        const bounds = map.getBounds();
        if (!projection || !bounds) return;

        const ne = bounds.getNorthEast();
        const sw = bounds.getSouthWest();
        const neLat = ne.lat();
        const neLng = ne.lng();
        const swLat = sw.lat();
        const swLng = sw.lng();

        const topLeft = projection.fromLatLngToDivPixel(new google.maps.LatLng(neLat, swLng));
        const bottomRight = projection.fromLatLngToDivPixel(new google.maps.LatLng(swLat, neLng));
        if (!topLeft || !bottomRight) return;

        const width = Math.max(1, Math.round(bottomRight.x - topLeft.x));
        const height = Math.max(1, Math.round(bottomRight.y - topLeft.y));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const maxSide = Math.max(width, height);
        const renderScale =
          maxSide * dpr > MAX_CANVAS_CSS_PX * 1.5
            ? (MAX_CANVAS_CSS_PX * 1.5) / maxSide
            : dpr;

        this.lastTopLeft = { x: topLeft.x, y: topLeft.y };
        this.canvas.style.display = 'block';
        this.canvas.style.left = `${Math.round(topLeft.x)}px`;
        this.canvas.style.top = `${Math.round(topLeft.y)}px`;
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;

        const targetW = Math.max(1, Math.round(width * renderScale));
        const targetH = Math.max(1, Math.round(height * renderScale));
        if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
          this.canvas.width = targetW;
          this.canvas.height = targetH;
        }

        const ctx = this.canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const selId = propsRef.current.selectedTripId;
        const hovId = hoveredTripIdRef.current;
        const zoom = map.getZoom() ?? 10;
        const scale = zoom < 8.5 ? 0.75 : zoom < 10.5 ? 0.88 : zoom > 13.5 ? 1.15 : 1.0;

        // Primary path: render compact pre-evaluated trains from dedicated Web Worker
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
            const divPt = projection.fromLatLngToDivPixel(
              new google.maps.LatLng(train.lat, train.lng)
            );
            if (!divPt) continue;

            const cx = divPt.x - topLeft.x;
            const cy = divPt.y - topLeft.y;
            if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) {
              continue;
            }

            const isSelected = train.tripId === selId;
            const isHovered = train.tripId === hovId;
            const showLabel = zoom >= 9.2 || isSelected || isHovered;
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

        // Main-thread fallback path (only when Worker API is unavailable)
        if (!scheduleData || !variantsData) {
          hitBoxesRef.current = [];
          return;
        }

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
          const divPt = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(train.lat, train.lng)
          );
          if (!divPt) continue;

          const cx = divPt.x - topLeft.x;
          const cy = divPt.y - topLeft.y;
          if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) {
            continue;
          }

          totalActiveViewport++;

          const isSelected = train.tripId === selId;
          const isHovered = train.tripId === hovId;
          const showLabel = zoom >= 9.2 || isSelected || isHovered;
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

        this.maybeNotifyCounts(
          totalActiveUk,
          totalActiveViewport,
          scheduleData.manifest.totals.scheduledServices,
          byOperatorCounts,
          isVis,
          filterKey
        );
      }

      onRemove() {
        if (this.rafId !== null) {
          window.cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
        for (const l of this.listeners) {
          google.maps.event.removeListener(l);
        }
        this.listeners = [];
        if (this.canvas && this.canvas.parentNode) {
          this.canvas.parentNode.removeChild(this.canvas);
        }
        this.canvas = null;
        canvasRef.current = null;

        if (selectedCasingRef.current) {
          selectedCasingRef.current.setMap(null);
          selectedCasingRef.current = null;
        }
        if (selectedCompletedRef.current) {
          selectedCompletedRef.current.setMap(null);
          selectedCompletedRef.current = null;
        }
        if (selectedRemainingRef.current) {
          selectedRemainingRef.current.setMap(null);
          selectedRemainingRef.current = null;
        }
        for (const m of selectedMarkersRef.current) {
          m.setMap(null);
        }
        selectedMarkersRef.current = [];
      }
    }

    const overlay = new UkRailCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, scheduleData, variantsData]);

  // Request worker evaluation (or fallback draw) when simulation time, visibility, or filters change
  useEffect(() => {
    if (workerMode === 'worker') {
      if (workerReady) {
        requestWorkerEvaluate.current();
      }
      if (!visible && overlayRef.current) {
        overlayRef.current.draw();
      }
      return;
    }

    if (overlayRef.current) {
      overlayRef.current.draw();
    }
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

  // Redraw immediately when toggling station dwell flash without waiting for worker re-evaluation
  useEffect(() => {
    overlayRef.current?.draw();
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
