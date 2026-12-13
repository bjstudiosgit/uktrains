import React, { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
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

const MAX_CANVAS_CSS_PX = 2800;
const DWELL_RING_COLOR = '#f59e0b';

/* ============================================================================
 * 1. London Buses Network Overlay (678 TfL Routes & 20,046 TfL Bus Stops)
 * ============================================================================ */

export interface LondonBusNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterRouteId?: string;
  selectedStopId?: string | null;
  onSelectStop?: (stop: LondonBusStopRecord | null) => void;
  onNetworkLoaded?: (network: LondonBusNetworkDataset) => void;
}

interface StopHitBox {
  stop: LondonBusStopRecord;
  cx: number;
  cy: number;
  r: number;
}

export const LondonBusNetworkOverlay: React.FC<LondonBusNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterRouteId = '',
  selectedStopId = null,
  onSelectStop,
  onNetworkLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [network, setNetwork] = useState<LondonBusNetworkDataset | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<StopHitBox[]>([]);
  const hoveredStopIdRef = useRef<string | null>(null);

  const propsRef = useRef({
    routesVisible,
    stopsVisible,
    filterRouteId,
    selectedStopId,
    onSelectStop,
  });
  propsRef.current = {
    routesVisible,
    stopsVisible,
    filterRouteId,
    selectedStopId,
    onSelectStop,
  };

  const anyVisible = routesVisible || stopsVisible;

  // Lazy-load London Bus network only when routes or stops are enabled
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

  useEffect(() => {
    if (!map || !mapsLib || !network) return;

    const routeColorById = new Map<string, string>();
    for (const r of network.routes) {
      routeColorById.set(r.id, r.color);
    }

    class LondonBusNetworkCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.setAttribute('aria-label', 'London Buses Network Canvas Overlay');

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

          const boxes = hitBoxesRef.current;
          let best: StopHitBox | null = null;
          let bestDist = Infinity;
          for (let i = boxes.length - 1; i >= 0; i--) {
            const b = boxes[i];
            const d = Math.hypot(clickX - b.cx, clickY - b.cy);
            if (d <= b.r && d < bestDist) {
              bestDist = d;
              best = b;
            }
          }
          if (best) {
            propsRef.current.onSelectStop?.(best.stop);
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
          const boxes = hitBoxesRef.current;
          for (let i = boxes.length - 1; i >= 0; i--) {
            const b = boxes[i];
            if (Math.hypot(mx - b.cx, my - b.cy) <= b.r) {
              foundId = b.stop.id;
              break;
            }
          }
          if (hoveredStopIdRef.current !== foundId) {
            hoveredStopIdRef.current = foundId;
            triggerDraw();
          }
        });

        const boundsListener = map.addListener('bounds_changed', triggerDraw);
        const dragListener = map.addListener('drag', triggerDraw);
        this.listeners.push(clickListener, moveListener, boundsListener, dragListener);
      }

      draw() {
        if (!this.canvas) return;
        const {
          routesVisible: showRoutes,
          stopsVisible: showStops,
          filterRouteId: activeRoute,
          selectedStopId: selStopId,
        } = propsRef.current;

        if (!showRoutes && !showStops) {
          this.canvas.style.display = 'none';
          hitBoxesRef.current = [];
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

        // Quick geographic cull outside Greater London
        if (neLat < 51.18 || swLat > 51.80 || neLng < -0.65 || swLng > 0.45) {
          this.canvas.style.display = 'none';
          hitBoxesRef.current = [];
          return;
        }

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

        const zoom = map.getZoom() ?? 11;
        const padLat = Math.max(0.015, (neLat - swLat) * 0.08);
        const padLng = Math.max(0.02, (neLng - swLng) * 0.08);
        const vSouth = swLat - padLat;
        const vNorth = neLat + padLat;
        const vWest = swLng - padLng;
        const vEast = neLng + padLng;

        // 1. Draw London Bus Routes (batch by colour for high performance across 1,348 variants)
        if (showRoutes) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          const step = zoom < 10.5 ? 3 : zoom < 12.2 ? 2 : 1;
          const variants = network.variants;

          if (activeRoute) {
            // Subtle background network context
            ctx.beginPath();
            for (let vIdx = 0; vIdx < variants.length; vIdx++) {
              const v = variants[vIdx];
              if (v.routeId === activeRoute || v.direction !== 'outbound') continue;
              const bb = v.bbox;
              if (bb[1] < vSouth || bb[0] > vNorth || bb[3] < vWest || bb[2] > vEast) continue;
              const pts = v.path;
              for (let i = 0; i < pts.length; i += step) {
                const divPt = projection.fromLatLngToDivPixel(
                  new google.maps.LatLng(pts[i][0], pts[i][1])
                );
                if (!divPt) continue;
                const x = divPt.x - topLeft.x;
                const y = divPt.y - topLeft.y;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
            }
            ctx.strokeStyle = 'rgba(220, 36, 31, 0.14)';
            ctx.lineWidth = zoom < 11 ? 1.0 : 1.3;
            ctx.stroke();

            // Highlighted selected route (outbound + inbound) with crisp white casing
            const color = routeColorById.get(activeRoute) ?? '#DC241F';
            const hlWidth = zoom < 11 ? 3.4 : zoom < 13 ? 4.2 : 5.2;
            ctx.beginPath();
            for (let vIdx = 0; vIdx < variants.length; vIdx++) {
              const v = variants[vIdx];
              if (v.routeId !== activeRoute) continue;
              const pts = v.path;
              for (let i = 0; i < pts.length; i++) {
                const divPt = projection.fromLatLngToDivPixel(
                  new google.maps.LatLng(pts[i][0], pts[i][1])
                );
                if (!divPt) continue;
                const x = divPt.x - topLeft.x;
                const y = divPt.y - topLeft.y;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
            }
            ctx.strokeStyle = 'rgba(255,255,255,0.92)';
            ctx.lineWidth = hlWidth + 2.4;
            ctx.stroke();

            ctx.strokeStyle = color;
            ctx.lineWidth = hlWidth;
            ctx.stroke();
          } else {
            // Draw outbound corridors batched by category colour (avoids doubling 1,348 lines)
            const pathsByColor = new Map<string, Array<Array<[number, number]>>>();
            for (let vIdx = 0; vIdx < variants.length; vIdx++) {
              const v = variants[vIdx];
              // At lower zooms, only render primary outbound corridor per route for crisp street clarity
              if (zoom < 13.5 && v.direction !== 'outbound') continue;
              const bb = v.bbox;
              if (bb[1] < vSouth || bb[0] > vNorth || bb[3] < vWest || bb[2] > vEast) continue;
              const color = routeColorById.get(v.routeId) ?? '#DC241F';
              let bucket = pathsByColor.get(color);
              if (!bucket) {
                bucket = [];
                pathsByColor.set(color, bucket);
              }
              bucket.push(v.path);
            }

            const baseLineW = zoom < 10.5 ? 1.15 : zoom < 12 ? 1.45 : zoom < 14 ? 2.0 : 2.6;
            const drawOrder = ['#1D2951', '#B91C1C', '#DC241F', '#007229'];
            for (const color of drawOrder) {
              const segs = pathsByColor.get(color);
              if (!segs || segs.length === 0) continue;
              ctx.beginPath();
              for (let s = 0; s < segs.length; s++) {
                const pts = segs[s];
                for (let i = 0; i < pts.length; i += step) {
                  const divPt = projection.fromLatLngToDivPixel(
                    new google.maps.LatLng(pts[i][0], pts[i][1])
                  );
                  if (!divPt) continue;
                  const x = divPt.x - topLeft.x;
                  const y = divPt.y - topLeft.y;
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
              }
              ctx.globalAlpha = color === '#007229' ? 0.78 : color === '#1D2951' ? 0.42 : 0.48;
              ctx.strokeStyle = color;
              ctx.lineWidth = color === '#007229' ? baseLineW + 0.8 : baseLineW;
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // 2. Draw TfL Bus Stops (20,046 stops with zoom-adaptive spatial grid culling)
        const newHitBoxes: StopHitBox[] = [];
        if (showStops) {
          const hovId = hoveredStopIdRef.current;
          const stops = network.stops;
          const cellSize = zoom < 11.5 ? 14 : zoom < 13 ? 10 : zoom < 14.5 ? 6 : 0;
          const occupied = cellSize > 0 ? new Set<number>() : null;
          const showDetailed = zoom >= 14;
          const showLabels = zoom >= 15.5;
          const placedLabels: Array<[number, number, number, number]> = [];

          // Draw regular stops first, selected/hovered on top
          let selectedStopObj: { stop: LondonBusStopRecord; cx: number; cy: number } | null = null;
          let hoveredStopObj: { stop: LondonBusStopRecord; cx: number; cy: number } | null = null;

          ctx.save();
          for (let i = 0; i < stops.length; i++) {
            const st = stops[i];
            if (st.lat < vSouth || st.lat > vNorth || st.lng < vWest || st.lng > vEast) continue;
            if (activeRoute && !st.routes.includes(activeRoute)) continue;

            const divPt = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
            if (!divPt) continue;
            const cx = divPt.x - topLeft.x;
            const cy = divPt.y - topLeft.y;
            if (cx < -16 || cx > width + 16 || cy < -16 || cy > height + 16) continue;

            if (st.id === selStopId) {
              selectedStopObj = { stop: st, cx, cy };
              continue;
            }
            if (st.id === hovId) {
              hoveredStopObj = { stop: st, cx, cy };
              continue;
            }

            if (occupied && cellSize > 0) {
              const gx = Math.floor(cx / cellSize);
              const gy = Math.floor(cy / cellSize);
              const key = (gx + 2048) * 8192 + (gy + 2048);
              if (occupied.has(key)) continue;
              occupied.add(key);
            }

            if (showDetailed) {
              // TfL Bus Stop miniature red roundel marker
              const r = zoom >= 15.5 ? 5.2 : 4.2;
              ctx.beginPath();
              ctx.arc(cx, cy, r + 1.2, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();

              ctx.beginPath();
              ctx.arc(cx, cy, r, 0, Math.PI * 2);
              ctx.fillStyle = '#DC241F';
              ctx.fill();

              ctx.beginPath();
              ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();

              ctx.fillStyle = '#DC241F';
              ctx.fillRect(cx - r * 1.15, cy - 1.1, r * 2.3, 2.2);

              if (showLabels) {
                ctx.font = '600 9.5px Inter, system-ui, sans-serif';
                const textW = ctx.measureText(st.name).width;
                const lx = cx + r + 4;
                const ly = cy + 3;
                const box: [number, number, number, number] = [lx - 2, ly - 10, lx + textW + 2, ly + 3];
                let collides = false;
                for (let k = 0; k < placedLabels.length; k++) {
                  const p = placedLabels[k];
                  if (box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1]) {
                    collides = true;
                    break;
                  }
                }
                if (!collides) {
                  placedLabels.push(box);
                  ctx.lineWidth = 2.6;
                  ctx.strokeStyle = 'rgba(255,255,255,0.94)';
                  ctx.strokeText(st.name, lx, ly);
                  ctx.fillStyle = '#1e293b';
                  ctx.fillText(st.name, lx, ly);
                }
              }

              newHitBoxes.push({ stop: st, cx, cy, r: 10 });
            } else {
              const r = zoom < 11.5 ? 2.0 : zoom < 13 ? 2.5 : 3.1;
              ctx.beginPath();
              ctx.arc(cx, cy, r, 0, Math.PI * 2);
              ctx.fillStyle = '#DC241F';
              ctx.fill();
              if (zoom >= 12.5) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 0.9;
                ctx.stroke();
                newHitBoxes.push({ stop: st, cx, cy, r: 8 });
              }
            }
          }

          // Render hovered and selected stops prominently on top
          const specials = [hoveredStopObj, selectedStopObj].filter(
            (x): x is { stop: LondonBusStopRecord; cx: number; cy: number } => Boolean(x)
          );
          for (const item of specials) {
            const { stop: st, cx, cy } = item;
            const isSel = st.id === selStopId;
            const r = isSel ? 7.2 : 6.2;

            if (isSel) {
              ctx.beginPath();
              ctx.arc(cx, cy, r + 4.2, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(6, 182, 212, 0.35)';
              ctx.fill();
            }

            ctx.beginPath();
            ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fillStyle = '#DC241F';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();

            ctx.fillStyle = '#DC241F';
            ctx.fillRect(cx - r * 1.2, cy - 1.4, r * 2.4, 2.8);

            ctx.font = '700 11px Inter, system-ui, sans-serif';
            const lx = cx + r + 6;
            const ly = cy + 3.5;
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.strokeText(st.name, lx, ly);
            ctx.fillStyle = isSel ? '#0e7490' : '#0f172a';
            ctx.fillText(st.name, lx, ly);

            newHitBoxes.push({ stop: st, cx, cy, r: 13 });
          }
          ctx.restore();
        }
        hitBoxesRef.current = newHitBoxes;
      }

      onRemove() {
        if (this.rafId !== null) {
          window.cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
        for (const l of this.listeners) google.maps.event.removeListener(l);
        this.listeners = [];
        if (this.canvas && this.canvas.parentNode) {
          this.canvas.parentNode.removeChild(this.canvas);
        }
        this.canvas = null;
      }
    }

    const overlay = new LondonBusNetworkCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, network]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [routesVisible, stopsVisible, filterRouteId, selectedStopId, network]);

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
    // Crisp upright route-numbered TfL bus badge at neighbourhood/street zoom or when selected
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

    // Directional heading pointer tick behind the badge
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

    // Bus badge body
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
    ctx.fillStyle = isSelected ? '#0891b2' : fillColor;
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#06b6d4' : '#ffffff';
    ctx.lineWidth = isSelected ? 2 : 1.3;
    ctx.stroke();

    // Route number text
    ctx.font = `800 ${Math.max(8, Math.round(9.2 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(routeName, 0, 0.5);
  } else {
    // Compact oriented TfL double-decker capsule at city-wide zoom (handles 5,300+ simultaneous buses effortlessly)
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

    // Front windscreen bar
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
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const workerRef = useRef<Worker | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const [workerMode, setWorkerMode] = useState<'idle' | 'worker' | 'fallback'>('idle');
  const workerBusyRef = useRef(false);
  const pendingEvalRef = useRef<LondonBusWorkerRequest | null>(null);
  const reqIdRef = useRef(0);
  const latestWorkerBusesRef = useRef<CompactWorkerLondonBus[]>([]);
  const [selectedBusFromWorker, setSelectedBusFromWorker] =
    useState<SimulatedLondonBusState | null>(null);

  // Main-thread fallback state (only used if Web Workers unavailable)
  const [fallbackNetwork, setFallbackNetwork] = useState<LondonBusNetworkDataset | null>(null);
  const [fallbackSchedule, setFallbackSchedule] = useState<LondonBusScheduleDataset | null>(null);
  const fallbackCumRef = useRef<Float64Array[]>([]);
  const fallbackRoutesByIdRef = useRef<Map<string, LondonBusRouteRecord>>(new Map());
  const fallbackStopsByIdRef = useRef<Map<string, LondonBusStopRecord>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);

  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<BusHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const lastCountsNotifyMsRef = useRef<number>(0);
  const lastNotifiedRef = useRef<{ total: number; vp: number; vis: boolean; filter: string }>({
    total: -1,
    vp: -1,
    vis: false,
    filter: '',
  });

  // Selected bus curved route highlight polylines
  const selCasingRef = useRef<google.maps.Polyline | null>(null);
  const selCompletedRef = useRef<google.maps.Polyline | null>(null);
  const selRemainingRef = useRef<google.maps.Polyline | null>(null);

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

  // Lazy-spawn dedicated London Bus worker ONLY when visible is enabled (StrictMode-safe)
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

        if (overlayRef.current) {
          overlayRef.current.draw();
        }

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
        const ne = b.getNorthEast();
        const sw = b.getSouthWest();
        const padLat = Math.max(0.015, (ne.lat() - sw.lat()) * 0.12);
        const padLng = Math.max(0.02, (ne.lng() - sw.lng()) * 0.12);
        boundsPayload = {
          south: sw.lat() - padLat,
          north: ne.lat() + padLat,
          west: sw.lng() - padLng,
          east: ne.lng() + padLng,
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

  // Highlight selected London Bus curved street route polyline
  useEffect(() => {
    const clearSelected = () => {
      selCasingRef.current?.setMap(null);
      selCasingRef.current = null;
      selCompletedRef.current?.setMap(null);
      selCompletedRef.current = null;
      selRemainingRef.current?.setMap(null);
      selRemainingRef.current = null;
    };

    if (!map || !mapsLib || !visible || !selectedTripId) {
      clearSelected();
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
      clearSelected();
      return;
    }

    const splitIdx = Math.max(
      0,
      Math.min(bus.path.length - 1, Math.round(bus.progress01 * (bus.path.length - 1)))
    );
    const busPt = { lat: bus.lat, lng: bus.lng };
    const fullCoords = bus.path.map(([lat, lng]) => ({ lat, lng }));
    const completedCoords = [
      ...bus.path.slice(0, splitIdx + 1).map(([lat, lng]) => ({ lat, lng })),
      busPt,
    ];
    const remainingCoords = [
      busPt,
      ...bus.path.slice(splitIdx).map(([lat, lng]) => ({ lat, lng })),
    ];

    if (!selCasingRef.current) {
      selCasingRef.current = new google.maps.Polyline({
        path: fullCoords,
        geodesic: false,
        strokeColor: '#ffffff',
        strokeOpacity: 0.9,
        strokeWeight: 7.2,
        zIndex: 9975,
        map,
      });
    } else {
      selCasingRef.current.setPath(fullCoords);
      selCasingRef.current.setMap(map);
    }

    if (!selCompletedRef.current) {
      selCompletedRef.current = new google.maps.Polyline({
        path: completedCoords,
        geodesic: false,
        strokeColor: '#64748b',
        strokeOpacity: 0.55,
        strokeWeight: 3.8,
        zIndex: 9976,
        map,
      });
    } else {
      selCompletedRef.current.setPath(completedCoords);
      selCompletedRef.current.setMap(map);
    }

    if (!selRemainingRef.current) {
      selRemainingRef.current = new google.maps.Polyline({
        path: remainingCoords,
        geodesic: false,
        strokeColor: bus.color,
        strokeOpacity: 1,
        strokeWeight: 4.8,
        zIndex: 9977,
        map,
      });
    } else {
      selRemainingRef.current.setOptions({ strokeColor: bus.color });
      selRemainingRef.current.setPath(remainingCoords);
      selRemainingRef.current.setMap(map);
    }
  }, [
    map,
    mapsLib,
    visible,
    selectedTripId,
    simTimeSec,
    workerMode,
    selectedBusFromWorker,
    fallbackNetwork,
    fallbackSchedule,
  ]);

  // Setup Google Maps Canvas OverlayView
  useEffect(() => {
    if (!map || !mapsLib) return;

    class LondonBusSimCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.style.zIndex = '15';
        this.canvas.setAttribute('aria-label', 'London Buses Timetable Simulation Overlay');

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
        });

        const moveListener = map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft) return;
          const projection = this.getProjection();
          if (!projection) return;
          const movePx = projection.fromLatLngToDivPixel(e.latLng);
          if (!movePx) return;
          const mx = movePx.x - this.lastTopLeft.x;
          const my = movePx.y - this.lastTopLeft.y;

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

      draw() {
        if (!this.canvas) return;
        const {
          visible: isVis,
          filterRouteId: routeFilter,
          workerMode: mode,
          workerReady: isReady,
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

        // Hide canvas when viewport is completely outside Greater London
        if (neLat < 51.18 || swLat > 51.80 || neLng < -0.65 || swLng > 0.45) {
          this.canvas.style.display = 'none';
          hitBoxesRef.current = [];
          return;
        }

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
        const zoom = map.getZoom() ?? 11;
        const scale = zoom < 10.5 ? 0.78 : zoom < 12.5 ? 0.9 : zoom > 14.5 ? 1.1 : 1.0;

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
            const divPt = projection.fromLatLngToDivPixel(
              new google.maps.LatLng(bus.lat, bus.lng)
            );
            if (!divPt) continue;
            const cx = divPt.x - topLeft.x;
            const cy = divPt.y - topLeft.y;
            if (cx < -32 || cx > width + 32 || cy < -32 || cy > height + 32) continue;

            const isSelected = bus.tripId === selId;
            const isHovered = bus.tripId === hovId;
            const showLabel =
              zoom >= 13.4 || Boolean(routeFilter) || isSelected || isHovered;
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

          const divPt = projection.fromLatLngToDivPixel(new google.maps.LatLng(pos.lat, pos.lng));
          if (!divPt) continue;
          const cx = divPt.x - topLeft.x;
          const cy = divPt.y - topLeft.y;
          if (cx < -32 || cx > width + 32 || cy < -32 || cy > height + 32) continue;

          const tripId = `lbus:${tr[0]}`;
          const isSelected = tripId === selId;
          const isHovered = tripId === hovId;
          const showLabel = zoom >= 13.4 || Boolean(routeFilter) || isSelected || isHovered;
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
      }

      onRemove() {
        if (this.rafId !== null) {
          window.cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
        for (const l of this.listeners) google.maps.event.removeListener(l);
        this.listeners = [];
        if (this.canvas && this.canvas.parentNode) {
          this.canvas.parentNode.removeChild(this.canvas);
        }
        this.canvas = null;
        selCasingRef.current?.setMap(null);
        selCasingRef.current = null;
        selCompletedRef.current?.setMap(null);
        selCompletedRef.current = null;
        selRemainingRef.current?.setMap(null);
        selRemainingRef.current = null;
      }
    }

    const overlay = new LondonBusSimCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, fallbackNetwork, fallbackSchedule]);

  // Request worker evaluation whenever clock, visibility, or filters change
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
    overlayRef.current?.draw();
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

  // Redraw immediately when toggling station/stop dwell flash
  useEffect(() => {
    overlayRef.current?.draw();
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
