import React, { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  evaluateUkMetroVehicleAtTime,
  fetchUkMetroTramsEngine,
  fetchUkMetroTramsNetwork,
  UK_METRO_SYSTEM_META_MAP,
  type PreparedUkMetroTramsEngine,
  type SimulatedUkMetroVehicle,
  type UkMetroLineRecord,
  type UkMetroNetworkDataset,
  type UkMetroStationRecord,
  type UkMetroSystemId,
} from '../lib/ukMetroTramsClient';

const MAX_CANVAS_CSS_PX = 2800;
const DWELL_RING_COLOR = '#f59e0b';

/* ============================================================================
 * 1. UK Metros & Trams Network Overlay (Lines & Stations across 9 UK Cities)
 * ============================================================================ */

export interface UkMetroTramsNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterSystemId?: UkMetroSystemId | '';
  selectedStationId?: string | null;
  onSelectStation?: (station: UkMetroStationRecord | null) => void;
  onNetworkLoaded?: (network: UkMetroNetworkDataset) => void;
}

interface StationHitBox {
  station: UkMetroStationRecord;
  cx: number;
  cy: number;
  r: number;
}

export const UkMetroTramsNetworkOverlay: React.FC<UkMetroTramsNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterSystemId = '',
  selectedStationId = null,
  onSelectStation,
  onNetworkLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [network, setNetwork] = useState<UkMetroNetworkDataset | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<StationHitBox[]>([]);
  const hoveredStationIdRef = useRef<string | null>(null);

  const propsRef = useRef({
    routesVisible,
    stopsVisible,
    filterSystemId,
    selectedStationId,
    onSelectStation,
  });
  propsRef.current = {
    routesVisible,
    stopsVisible,
    filterSystemId,
    selectedStationId,
    onSelectStation,
  };

  const anyVisible = routesVisible || stopsVisible;

  useEffect(() => {
    if (!anyVisible || network) return;
    let cancelled = false;
    fetchUkMetroTramsNetwork()
      .then((data) => {
        if (cancelled) return;
        setNetwork(data);
        onNetworkLoaded?.(data);
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load UK Metros & Trams network:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [anyVisible, network, onNetworkLoaded]);

  useEffect(() => {
    if (!map || !mapsLib || !network) return;

    const linesById = new Map<string, UkMetroLineRecord>(
      network.lines.map((l): [string, UkMetroLineRecord] => [l.id, l])
    );

    class UkMetroNetworkCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.style.zIndex = '10';
        this.canvas.setAttribute('aria-label', 'UK Metros and Trams Network Canvas Overlay');

        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(this.canvas);

        const triggerDraw = () => {
          if (this.rafId !== null) return;
          this.rafId = window.requestAnimationFrame(() => {
            this.rafId = null;
            this.draw();
          });
        };

        const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.stopsVisible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const pt = projection.fromLatLngToDivPixel(e.latLng);
          if (!pt) return;
          const clickX = pt.x - this.lastTopLeft.x;
          const clickY = pt.y - this.lastTopLeft.y;

          let best: StationHitBox | null = null;
          let bestDist = Infinity;
          for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
            const b = hitBoxesRef.current[i];
            const d = Math.hypot(clickX - b.cx, clickY - b.cy);
            if (d <= b.r && d < bestDist) {
              bestDist = d;
              best = b;
            }
          }
          if (best) {
            propsRef.current.onSelectStation?.(best.station);
          }
        });

        const moveListener = map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.stopsVisible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const pt = projection.fromLatLngToDivPixel(e.latLng);
          if (!pt) return;
          const mx = pt.x - this.lastTopLeft.x;
          const my = pt.y - this.lastTopLeft.y;
          let foundId: string | null = null;
          for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
            const b = hitBoxesRef.current[i];
            if (Math.hypot(mx - b.cx, my - b.cy) <= b.r) {
              foundId = b.station.id;
              break;
            }
          }
          if (hoveredStationIdRef.current !== foundId) {
            hoveredStationIdRef.current = foundId;
            triggerDraw();
          }
        });

        const boundsListener = map.addListener('bounds_changed', triggerDraw);
        const dragListener = map.addListener('drag', triggerDraw);
        this.listeners.push(clickListener, moveListener, boundsListener, dragListener);
      }

      onRemove() {
        if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
        for (const l of this.listeners) l.remove();
        this.listeners = [];
        this.canvas?.remove();
        this.canvas = null;
        hitBoxesRef.current = [];
      }

      draw() {
        const canvas = this.canvas;
        const projection = this.getProjection();
        const bounds = map.getBounds();
        if (!canvas || !projection || !bounds) return;

        const {
          routesVisible: showRoutes,
          stopsVisible: showStops,
          filterSystemId: activeFilter,
          selectedStationId: activeStationId,
        } = propsRef.current;

        if (!showRoutes && !showStops) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
          hitBoxesRef.current = [];
          return;
        }

        const sw = bounds.getSouthWest();
        const ne = bounds.getNorthEast();
        const nwPt = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(ne.lat(), sw.lng())
        );
        const sePt = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(sw.lat(), ne.lng())
        );
        if (!nwPt || !sePt) return;

        const cssW = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, Math.ceil(sePt.x - nwPt.x)));
        const cssH = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, Math.ceil(sePt.y - nwPt.y)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.style.left = `${nwPt.x}px`;
        canvas.style.top = `${nwPt.y}px`;
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        this.lastTopLeft = { x: nwPt.x, y: nwPt.y };

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const zoom = map.getZoom() ?? 6;
        const minLat = sw.lat() - 0.08;
        const maxLat = ne.lat() + 0.08;
        const minLng = sw.lng() - 0.12;
        const maxLng = ne.lng() + 0.12;

        // 1. Draw curved track routes (white halo + authentic system/line colour)
        if (showRoutes) {
          const baseWidth =
            zoom >= 14 ? 4.4 : zoom >= 12 ? 3.5 : zoom >= 10 ? 2.8 : zoom >= 8 ? 2.2 : 1.8;

          // Deduplicate reverse directions for crisp rendering (only draw 1 direction per bidirectional line unless loop/TfL)
          const drawnVariants = network.variants.filter((v) => {
            if (activeFilter && v.systemId !== activeFilter) return false;
            if (v.id.endsWith(':in')) return false;
            return true;
          });

          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          // Pass 1: clean white casing
          for (const v of drawnVariants) {
            if (v.path.length < 2) continue;
            ctx.beginPath();
            let started = false;
            for (const [lat, lng] of v.path) {
              const p = projection.fromLatLngToDivPixel(new google.maps.LatLng(lat, lng));
              if (!p) continue;
              const x = p.x - nwPt.x;
              const y = p.y - nwPt.y;
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
            ctx.lineWidth = baseWidth + 2.4;
            ctx.stroke();
          }

          // Pass 2: authentic line colour
          for (const v of drawnVariants) {
            if (v.path.length < 2) continue;
            const line = linesById.get(v.lineId);
            ctx.beginPath();
            let started = false;
            for (const [lat, lng] of v.path) {
              const p = projection.fromLatLngToDivPixel(new google.maps.LatLng(lat, lng));
              if (!p) continue;
              const x = p.x - nwPt.x;
              const y = p.y - nwPt.y;
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.strokeStyle = line?.color || UK_METRO_SYSTEM_META_MAP[v.systemId]?.color || '#0D9488';
            ctx.lineWidth = baseWidth;
            ctx.stroke();
          }
        }

        // 2. Draw station markers & zoom-adaptive labels
        const newHitBoxes: StationHitBox[] = [];
        if (showStops) {
          const baseR =
            zoom >= 14 ? 5.2 : zoom >= 12 ? 4.2 : zoom >= 10 ? 3.4 : zoom >= 8 ? 2.6 : 2.1;
          const showLabels = zoom >= 12.6;

          ctx.font = '600 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
          ctx.textBaseline = 'middle';

          for (const st of network.stations) {
            if (activeFilter && st.systemId !== activeFilter) continue;
            if (st.lat < minLat || st.lat > maxLat || st.lng < minLng || st.lng > maxLng) continue;

            const pt = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
            if (!pt) continue;
            const cx = pt.x - nwPt.x;
            const cy = pt.y - nwPt.y;
            if (cx < -20 || cy < -20 || cx > cssW + 20 || cy > cssH + 20) continue;

            const sysMeta = UK_METRO_SYSTEM_META_MAP[st.systemId];
            const firstLine = st.lines[0] ? linesById.get(st.lines[0]) : undefined;
            const strokeColor = firstLine?.color || sysMeta?.color || '#0F172A';
            const isSelected = st.id === activeStationId;
            const isHovered = st.id === hoveredStationIdRef.current;
            const isInterchange = st.lines.length > 1;
            const r = isSelected ? baseR + 2.4 : isHovered ? baseR + 1.4 : isInterchange ? baseR + 0.8 : baseR;

            ctx.beginPath();
            ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fillStyle = isSelected ? strokeColor : '#FFFFFF';
            ctx.fill();
            ctx.lineWidth = isSelected ? 2.2 : 1.9;
            ctx.strokeStyle = strokeColor;
            ctx.stroke();

            newHitBoxes.push({ station: st, cx, cy, r: Math.max(9, r + 5) });

            if (showLabels || isSelected || isHovered) {
              const label = st.name;
              const lx = cx + r + 5;
              const ly = cy;
              ctx.lineWidth = 3;
              ctx.strokeStyle = 'rgba(255,255,255,0.94)';
              ctx.strokeText(label, lx, ly);
              ctx.fillStyle = isSelected ? '#0F172A' : '#1E293B';
              ctx.fillText(label, lx, ly);
            }
          }
        }
        hitBoxesRef.current = newHitBoxes;
      }
    }

    const overlay = new UkMetroNetworkCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, network]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [routesVisible, stopsVisible, filterSystemId, selectedStationId]);

  return null;
};

/* ============================================================================
 * 2. UK Metros & Trams Live Simulation Overlay (9 UK Urban Transit Systems)
 * ============================================================================ */

export interface UkMetroTramsSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  filterSystemId?: UkMetroSystemId | '';
  selectedTripId?: string | null;
  showStationFlash?: boolean;
  onSelectVehicle?: (vehicle: SimulatedUkMetroVehicle | null) => void;
  onEngineLoaded?: (engine: PreparedUkMetroTramsEngine) => void;
}

interface VehicleHitBox {
  vehicle: SimulatedUkMetroVehicle;
  cx: number;
  cy: number;
  r: number;
}

export const UkMetroTramsSimulationOverlay: React.FC<UkMetroTramsSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  filterSystemId = '',
  selectedTripId = null,
  showStationFlash = false,
  onSelectVehicle,
  onEngineLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [engine, setEngine] = useState<PreparedUkMetroTramsEngine | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<VehicleHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);

  const propsRef = useRef({
    visible,
    simTimeSec,
    filterSystemId,
    selectedTripId,
    showStationFlash,
    onSelectVehicle,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    filterSystemId,
    selectedTripId,
    showStationFlash,
    onSelectVehicle,
  };

  useEffect(() => {
    if (!visible || engine) return;
    let cancelled = false;
    fetchUkMetroTramsEngine()
      .then((eng) => {
        if (cancelled) return;
        setEngine(eng);
        onEngineLoaded?.(eng);
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load UK Metros & Trams simulation engine:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, engine, onEngineLoaded]);

  useEffect(() => {
    if (!map || !mapsLib || !engine) return;

    class UkMetroSimCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.style.zIndex = '16';
        this.canvas.setAttribute('aria-label', 'UK Metros and Trams Simulation Canvas Overlay');

        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(this.canvas);

        const triggerDraw = () => {
          if (this.rafId !== null) return;
          this.rafId = window.requestAnimationFrame(() => {
            this.rafId = null;
            this.draw();
          });
        };

        const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const pt = projection.fromLatLngToDivPixel(e.latLng);
          if (!pt) return;
          const clickX = pt.x - this.lastTopLeft.x;
          const clickY = pt.y - this.lastTopLeft.y;

          let best: VehicleHitBox | null = null;
          let bestDist = Infinity;
          for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
            const b = hitBoxesRef.current[i];
            const d = Math.hypot(clickX - b.cx, clickY - b.cy);
            if (d <= b.r && d < bestDist) {
              bestDist = d;
              best = b;
            }
          }
          if (best) {
            propsRef.current.onSelectVehicle?.(best.vehicle);
          }
        });

        const moveListener = map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const pt = projection.fromLatLngToDivPixel(e.latLng);
          if (!pt) return;
          const mx = pt.x - this.lastTopLeft.x;
          const my = pt.y - this.lastTopLeft.y;
          let foundId: string | null = null;
          for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
            const b = hitBoxesRef.current[i];
            if (Math.hypot(mx - b.cx, my - b.cy) <= b.r) {
              foundId = b.vehicle.tripId;
              break;
            }
          }
          if (hoveredTripIdRef.current !== foundId) {
            hoveredTripIdRef.current = foundId;
            triggerDraw();
          }
        });

        const boundsListener = map.addListener('bounds_changed', triggerDraw);
        const dragListener = map.addListener('drag', triggerDraw);
        this.listeners.push(clickListener, moveListener, boundsListener, dragListener);
      }

      onRemove() {
        if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
        for (const l of this.listeners) l.remove();
        this.listeners = [];
        this.canvas?.remove();
        this.canvas = null;
        hitBoxesRef.current = [];
      }

      draw() {
        const canvas = this.canvas;
        const projection = this.getProjection();
        const bounds = map.getBounds();
        if (!canvas || !projection || !bounds) return;

        const {
          visible: isVis,
          simTimeSec: tSec,
          filterSystemId: activeFilter,
          selectedTripId: activeTripId,
        } = propsRef.current;

        if (!isVis) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
          hitBoxesRef.current = [];
          return;
        }

        const sw = bounds.getSouthWest();
        const ne = bounds.getNorthEast();
        const nwPt = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(ne.lat(), sw.lng())
        );
        const sePt = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(sw.lat(), ne.lng())
        );
        if (!nwPt || !sePt) return;

        const cssW = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, Math.ceil(sePt.x - nwPt.x)));
        const cssH = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, Math.ceil(sePt.y - nwPt.y)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.style.left = `${nwPt.x}px`;
        canvas.style.top = `${nwPt.y}px`;
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        this.lastTopLeft = { x: nwPt.x, y: nwPt.y };

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const zoom = map.getZoom() ?? 6;
        const minLat = sw.lat() - 0.08;
        const maxLat = ne.lat() + 0.08;
        const minLng = sw.lng() - 0.12;
        const maxLng = ne.lng() + 0.12;

        const useCapsules = zoom >= 11.2;
        const capLen = zoom >= 14 ? 17 : zoom >= 12.5 ? 14 : 11;
        const capWid = zoom >= 14 ? 7.5 : zoom >= 12.5 ? 6.4 : 5.2;
        const dotR = zoom >= 9.5 ? 4.4 : zoom >= 7.5 ? 3.5 : 2.8;

        const nextHitBoxes: VehicleHitBox[] = [];
        let hoveredVehicle: { v: SimulatedUkMetroVehicle; cx: number; cy: number } | null = null;

        for (const trip of engine.trips) {
          if (activeFilter && trip.systemId !== activeFilter) continue;
          const variant = engine.variantsById.get(trip.variantId);
          if (!variant) continue;

          const v = evaluateUkMetroVehicleAtTime(trip, variant, tSec);
          if (!v) continue;
          if (v.lat < minLat || v.lat > maxLat || v.lng < minLng || v.lng > maxLng) continue;

          const pt = projection.fromLatLngToDivPixel(new google.maps.LatLng(v.lat, v.lng));
          if (!pt) continue;
          const cx = pt.x - nwPt.x;
          const cy = pt.y - nwPt.y;
          if (cx < -24 || cy < -24 || cx > cssW + 24 || cy > cssH + 24) continue;

          const isSelected = v.tripId === activeTripId;
          const isHovered = v.tripId === hoveredTripIdRef.current;

          if (isHovered || isSelected) {
            hoveredVehicle = { v, cx, cy };
          }

          // Optional amber dwell halo when stopped at a platform
          if (propsRef.current.showStationFlash && v.status === 'at_stop' && zoom >= 10) {
            ctx.beginPath();
            ctx.arc(cx, cy, (useCapsules ? capLen * 0.56 : dotR + 3), 0, Math.PI * 2);
            ctx.strokeStyle = DWELL_RING_COLOR;
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          if (useCapsules) {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(((v.bearingDeg - 90) * Math.PI) / 180);

            const halfL = (isSelected ? capLen + 3 : capLen) * 0.5;
            const halfW = (isSelected ? capWid + 1.5 : capWid) * 0.5;
            const r = halfW;

            ctx.beginPath();
            ctx.roundRect(-halfL, -halfW, halfL * 2, halfW * 2, r);
            ctx.fillStyle = v.color;
            ctx.fill();
            ctx.lineWidth = isSelected ? 2.4 : 1.5;
            ctx.strokeStyle = isSelected ? '#0F172A' : '#FFFFFF';
            ctx.stroke();

            // Bright forward directional nose chevron/dot
            ctx.beginPath();
            ctx.arc(halfL - r * 0.65, 0, Math.max(1.4, halfW * 0.42), 0, Math.PI * 2);
            ctx.fillStyle = v.textColor === '#111827' ? '#111827' : '#FFFFFF';
            ctx.fill();

            ctx.restore();
            nextHitBoxes.push({ vehicle: v, cx, cy, r: Math.max(11, halfL + 4) });
          } else {
            const r = isSelected ? dotR + 2 : isHovered ? dotR + 1.2 : dotR;
            ctx.beginPath();
            ctx.arc(cx, cy, r + 1.2, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fillStyle = v.color;
            ctx.fill();

            if (isSelected) {
              ctx.lineWidth = 2;
              ctx.strokeStyle = '#0F172A';
              ctx.stroke();
            }

            nextHitBoxes.push({ vehicle: v, cx, cy, r: Math.max(9, r + 5) });
          }
        }

        // Crisp hover tooltip pill
        if (hoveredVehicle) {
          const { v, cx, cy } = hoveredVehicle;
          const label = `${v.systemShortName} · ${v.lineShortName} → ${v.destinationName}`;
          ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
          const textW = ctx.measureText(label).width;
          const padX = 8;
          const boxW = textW + padX * 2;
          const boxH = 22;
          const bx = Math.max(6, Math.min(cssW - boxW - 6, cx - boxW / 2));
          const by = Math.max(6, cy - 32);

          ctx.beginPath();
          ctx.roundRect(bx, by, boxW, boxH, 6);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, bx + padX, by + boxH / 2);
        }

        hitBoxesRef.current = nextHitBoxes;
      }
    }

    const overlay = new UkMetroSimCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, engine]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [visible, simTimeSec, filterSystemId, selectedTripId, showStationFlash]);

  return null;
};
