import React, { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  evaluateTubeTrainAtTime,
  fetchLondonTubeEngine,
  fetchLondonTubeNetwork,
  LONDON_TUBE_LINE_META_MAP,
  type PreparedLondonTubeEngine,
  type SimulatedTubeTrainState,
  type TubeLineId,
  type TubeNetworkDataset,
  type TubeStationRecord,
} from '../lib/londonTubeClient';

const MAX_CANVAS_CSS_PX = 2800;
const DWELL_RING_COLOR = '#f59e0b';

/* ============================================================================
 * 1. London Underground Network Overlay (Tube Lines & Tube Stations)
 * ============================================================================ */

export interface LondonTubeNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterLineId?: TubeLineId | '';
  selectedStationId?: string | null;
  onSelectStation?: (station: TubeStationRecord | null) => void;
  onSelectLine?: (lineId: TubeLineId | '') => void;
  onNetworkLoaded?: (network: TubeNetworkDataset) => void;
}

interface StationHitBox {
  station: TubeStationRecord;
  cx: number;
  cy: number;
  r: number;
}

export const LondonTubeNetworkOverlay: React.FC<LondonTubeNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterLineId = '',
  selectedStationId = null,
  onSelectStation,
  onNetworkLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [network, setNetwork] = useState<TubeNetworkDataset | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<StationHitBox[]>([]);
  const hoveredStationIdRef = useRef<string | null>(null);

  const propsRef = useRef({
    routesVisible,
    stopsVisible,
    filterLineId,
    selectedStationId,
    onSelectStation,
  });
  propsRef.current = {
    routesVisible,
    stopsVisible,
    filterLineId,
    selectedStationId,
    onSelectStation,
  };

  const anyVisible = routesVisible || stopsVisible;

  useEffect(() => {
    if (!anyVisible || network) return;
    let cancelled = false;
    fetchLondonTubeNetwork()
      .then((data) => {
        if (cancelled) return;
        setNetwork(data);
        onNetworkLoaded?.(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load London Underground network:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [anyVisible, network, onNetworkLoaded]);

  useEffect(() => {
    if (!map || !mapsLib || !network) return;

    class TubeNetworkCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.style.zIndex = '11';
        this.canvas.setAttribute('aria-label', 'London Underground Network Canvas Overlay');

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
          let best: StationHitBox | null = null;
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

      draw() {
        if (!this.canvas) return;
        const {
          routesVisible: showRoutes,
          stopsVisible: showStops,
          filterLineId: activeLine,
          selectedStationId: selStId,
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
        // Quick geographic cull if viewport is completely outside Greater London Tube footprint
        if (ne.lat() < 51.25 || sw.lat() > 51.85 || ne.lng() < -0.8 || sw.lng() > 0.45) {
          this.canvas.style.display = 'none';
          hitBoxesRef.current = [];
          return;
        }

        const topLeft = projection.fromLatLngToDivPixel(new google.maps.LatLng(ne.lat(), sw.lng()));
        const bottomRight = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(sw.lat(), ne.lng())
        );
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

        // 1. Draw Tube Lines
        if (showRoutes) {
          const baseWidth = zoom < 10 ? 2.2 : zoom < 12 ? 3.2 : zoom < 14 ? 4.2 : 5.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          // Draw non-selected lines first, then active/filtered line on top
          const orderedLines = [...network.lines].sort((a, b) => {
            const aMatch = activeLine && a.id === activeLine ? 1 : 0;
            const bMatch = activeLine && b.id === activeLine ? 1 : 0;
            return aMatch - bMatch;
          });

          for (const line of orderedLines) {
            const isDimmed = Boolean(activeLine && line.id !== activeLine);
            const isHighlighted = Boolean(activeLine && line.id === activeLine);
            const lineWidth = isHighlighted ? baseWidth + 1.5 : baseWidth;

            // Subtle white casing for contrast (especially Circle yellow, H&C pink, Northern black)
            ctx.save();
            ctx.globalAlpha = isDimmed ? 0.16 : 0.85;
            ctx.strokeStyle = line.id === 'circle' || line.id === 'hammersmith-city' ? '#1e293b' : '#ffffff';
            ctx.lineWidth = lineWidth + 2.2;
            ctx.beginPath();
            for (const seg of line.segments) {
              for (let i = 0; i < seg.length; i++) {
                const divPt = projection.fromLatLngToDivPixel(
                  new google.maps.LatLng(seg[i][0], seg[i][1])
                );
                if (!divPt) continue;
                const x = divPt.x - topLeft.x;
                const y = divPt.y - topLeft.y;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
            }
            ctx.stroke();

            // Official TfL line stroke
            ctx.globalAlpha = isDimmed ? 0.2 : 0.96;
            ctx.strokeStyle = line.color;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
            ctx.restore();
          }
        }

        // 2. Draw Tube Stations
        const newHitBoxes: StationHitBox[] = [];
        if (showStops) {
          const hovId = hoveredStationIdRef.current;
          const showLabels = zoom >= 12.2;
          const placedLabels: Array<[number, number, number, number]> = [];

          // Sort so interchanges and selected/hovered stations draw on top
          const orderedStations = [...network.stations].sort((a, b) => {
            const ra = a.id === selStId ? 4 : a.id === hovId ? 3 : a.isInterchange ? 2 : 1;
            const rb = b.id === selStId ? 4 : b.id === hovId ? 3 : b.isInterchange ? 2 : 1;
            return ra - rb;
          });

          for (const st of orderedStations) {
            const matchesLine = !activeLine || st.lines.includes(activeLine);
            const divPt = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
            if (!divPt) continue;
            const cx = divPt.x - topLeft.x;
            const cy = divPt.y - topLeft.y;
            if (cx < -30 || cx > width + 30 || cy < -30 || cy > height + 30) continue;

            const isSelected = st.id === selStId;
            const isHovered = st.id === hovId;
            const primaryColor =
              activeLine && st.lines.includes(activeLine)
                ? LONDON_TUBE_LINE_META_MAP[activeLine]?.color ?? '#DC241F'
                : st.lines.length === 1
                  ? LONDON_TUBE_LINE_META_MAP[st.lines[0]]?.color ?? '#DC241F'
                  : '#0F172A';

            ctx.save();
            ctx.globalAlpha = matchesLine || isSelected ? 1 : 0.22;

            if (zoom >= 13 || isSelected || isHovered) {
              // Official TfL Roundel pin at street/neighbourhood zoom!
              const r = isSelected ? 7.8 : isHovered ? 7.0 : st.isInterchange ? 6.2 : 5.2;

              if (isSelected) {
                ctx.beginPath();
                ctx.arc(cx, cy, r + 4.5, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(6, 182, 212, 0.35)';
                ctx.fill();
              }

              // Outer white halo
              ctx.beginPath();
              ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();

              // Red Tube roundel ring
              ctx.beginPath();
              ctx.arc(cx, cy, r, 0, Math.PI * 2);
              ctx.fillStyle = '#DC241F';
              ctx.fill();

              // White inner centre
              ctx.beginPath();
              ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();

              // Iconic blue horizontal bar
              const barW = r * 2.45;
              const barH = Math.max(2.2, r * 0.44);
              ctx.fillStyle = '#0019A8';
              ctx.fillRect(cx - barW / 2, cy - barH / 2, barW, barH);
            } else {
              // Classic crisp Tube map interchange bullseye / line dot at city zoom
              const r = st.isInterchange
                ? zoom < 10.5
                  ? 3.4
                  : 4.5
                : zoom < 10.5
                  ? 2.4
                  : 3.3;

              ctx.beginPath();
              ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();

              ctx.beginPath();
              ctx.arc(cx, cy, r, 0, Math.PI * 2);
              ctx.fillStyle = st.isInterchange ? '#ffffff' : primaryColor;
              ctx.fill();
              ctx.strokeStyle = st.isInterchange ? '#0F172A' : '#ffffff';
              ctx.lineWidth = st.isInterchange ? 1.8 : 1.0;
              ctx.stroke();
            }

            // Station label with collision avoidance
            if ((showLabels && matchesLine) || isSelected || isHovered) {
              const fontSize = isSelected || isHovered ? 11.5 : st.isInterchange ? 10.5 : 9.8;
              ctx.font = `${st.isInterchange || isSelected ? 700 : 600} ${fontSize}px Inter, system-ui, sans-serif`;
              const textW = ctx.measureText(st.name).width;
              const lx = cx + 9;
              const ly = cy + 3.5;
              const box: [number, number, number, number] = [lx - 2, ly - fontSize, lx + textW + 2, ly + 3];

              let collides = false;
              if (!isSelected && !isHovered) {
                for (let k = 0; k < placedLabels.length; k++) {
                  const p = placedLabels[k];
                  if (box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1]) {
                    collides = true;
                    break;
                  }
                }
              }

              if (!collides) {
                placedLabels.push(box);
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(255,255,255,0.92)';
                ctx.strokeText(st.name, lx, ly);
                ctx.fillStyle = isSelected ? '#0e7490' : '#0f172a';
                ctx.fillText(st.name, lx, ly);
              }
            }

            ctx.restore();

            newHitBoxes.push({
              station: st,
              cx,
              cy,
              r: Math.max(10, zoom >= 13 ? 13 : 10),
            });
          }
        }
        hitBoxesRef.current = newHitBoxes;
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
      }
    }

    const overlay = new TubeNetworkCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, network]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [routesVisible, stopsVisible, filterLineId, selectedStationId, network]);

  return null;
};

/* ============================================================================
 * 2. London Underground Timetable Simulation Overlay (60fps Canvas Trains)
 * ============================================================================ */

export interface LondonTubeSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  isPlaying: boolean;
  speed: number;
  selectedTripId: string | null;
  filterLineId?: TubeLineId | '';
  showStationFlash?: boolean;
  onSelectTrain: (train: SimulatedTubeTrainState | null) => void;
  onCountsUpdate?: (
    totalActive: number,
    byLine: Record<string, number>,
    dailyTrips: number
  ) => void;
  onEngineLoaded?: (engine: PreparedLondonTubeEngine) => void;
}

interface TubeTrainHitBox {
  tripId: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  train: SimulatedTubeTrainState;
}

function drawTubeTrainSymbol(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  fillColor: string,
  textColor: string,
  shortName: string,
  isSelected: boolean,
  isHovered: boolean,
  isDwelling: boolean,
  showLabel: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((bearingDeg * Math.PI) / 180);

  const w = showLabel ? Math.max(15.5, 17 * scale) : Math.max(6.8, 7.8 * scale);
  const len = showLabel ? Math.max(25, 29 * scale) : Math.max(12.5, 14.5 * scale);
  const noseLen = showLabel ? 6.5 * scale : 4.2 * scale;

  // Selection cyan halo or hover aura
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
    ctx.globalAlpha = isSelected ? 0.45 : 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Amber dwell ring when stopped at a Tube station platform
  if (isDwelling) {
    const dw = w + 4.8;
    const dl = len + 4.8;
    const dn = noseLen + 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -dl / 2);
    ctx.lineTo(dw / 2, -dl / 2 + dn);
    ctx.lineTo(dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, -dl / 2 + dn);
    ctx.closePath();
    ctx.strokeStyle = DWELL_RING_COLOR;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Streamlined Tube Stock body
  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.quadraticCurveTo(w / 2, -len / 2 + noseLen * 0.45, w / 2, -len / 2 + noseLen);
  ctx.lineTo(w / 2, len / 2 - 2.2);
  ctx.quadraticCurveTo(w / 2, len / 2, w / 2 - 2.2, len / 2);
  ctx.lineTo(-w / 2 + 2.2, len / 2);
  ctx.quadraticCurveTo(-w / 2, len / 2, -w / 2, len / 2 - 2.2);
  ctx.lineTo(-w / 2, -len / 2 + noseLen);
  ctx.quadraticCurveTo(-w / 2, -len / 2 + noseLen * 0.45, 0, -len / 2);
  ctx.closePath();

  ctx.fillStyle = fillColor;
  ctx.fill();

  ctx.strokeStyle = isSelected ? '#06b6d4' : fillColor === '#FFD300' || fillColor === '#F3A9BB' ? '#1e293b' : '#ffffff';
  ctx.lineWidth = isSelected ? 2.4 : 1.3;
  ctx.stroke();

  // Cab front visor
  ctx.beginPath();
  const vW = w * 0.58;
  const vY = -len / 2 + noseLen * 0.62;
  ctx.moveTo(0, -len / 2 + noseLen * 0.22);
  ctx.lineTo(vW / 2, vY);
  ctx.lineTo(-vW / 2, vY);
  ctx.closePath();
  ctx.fillStyle = fillColor === '#000000' ? '#e2e8f0' : '#0f172a';
  ctx.fill();

  // Upright 3-letter line badge inside train
  if (showLabel) {
    ctx.rotate(-((bearingDeg * Math.PI) / 180));
    ctx.font = `800 ${Math.max(7.5, Math.round(8.8 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName, 0, 1);
  }

  ctx.restore();
}

export const LondonTubeSimulationOverlay: React.FC<LondonTubeSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  isPlaying,
  speed,
  selectedTripId,
  filterLineId = '',
  showStationFlash = false,
  onSelectTrain,
  onCountsUpdate,
  onEngineLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [engine, setEngine] = useState<PreparedLondonTubeEngine | null>(null);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const hitBoxesRef = useRef<TubeTrainHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const lastCountsNotifyMsRef = useRef<number>(0);
  const lastNotifiedRef = useRef<{ total: number; vis: boolean; filter: string }>({
    total: -1,
    vis: false,
    filter: '',
  });

  // Selected Tube train route highlight polylines & calling point markers
  const selCasingRef = useRef<google.maps.Polyline | null>(null);
  const selCompletedRef = useRef<google.maps.Polyline | null>(null);
  const selRemainingRef = useRef<google.maps.Polyline | null>(null);
  const selMarkersRef = useRef<google.maps.Marker[]>([]);

  const propsRef = useRef({
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterLineId,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterLineId,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
  };

  useEffect(() => {
    if (!visible || engine) return;
    let cancelled = false;
    fetchLondonTubeEngine()
      .then((loaded) => {
        if (cancelled) return;
        setEngine(loaded);
        onEngineLoaded?.(loaded);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load London Underground simulation engine:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, engine, onEngineLoaded]);

  // Highlight selected Tube train's full route & calling stations
  useEffect(() => {
    const clearSelected = () => {
      selCasingRef.current?.setMap(null);
      selCasingRef.current = null;
      selCompletedRef.current?.setMap(null);
      selCompletedRef.current = null;
      selRemainingRef.current?.setMap(null);
      selRemainingRef.current = null;
      for (const m of selMarkersRef.current) m.setMap(null);
      selMarkersRef.current = [];
    };

    if (!map || !mapsLib || !visible || !selectedTripId || !engine) {
      clearSelected();
      return;
    }

    const trip = engine.trips.find((t) => t.id === selectedTripId);
    if (!trip) {
      clearSelected();
      return;
    }
    const variant = engine.variantById.get(trip.variantId);
    const line = engine.lineById.get(trip.lineId);
    if (!variant || !line || variant.path.length < 2) {
      clearSelected();
      return;
    }

    const evaluated = evaluateTubeTrainAtTime(
      trip,
      variant,
      line,
      engine.stationById,
      simTimeSec,
      true
    );
    if (!evaluated) {
      clearSelected();
      return;
    }

    const splitIdx = Math.max(
      0,
      Math.min(variant.path.length - 1, Math.round(evaluated.progress01 * (variant.path.length - 1)))
    );
    const trainPt = { lat: evaluated.lat, lng: evaluated.lng };
    const fullCoords = variant.path.map(([lat, lng]) => ({ lat, lng }));
    const completedCoords = [
      ...variant.path.slice(0, splitIdx + 1).map(([lat, lng]) => ({ lat, lng })),
      trainPt,
    ];
    const remainingCoords = [
      trainPt,
      ...variant.path.slice(splitIdx).map(([lat, lng]) => ({ lat, lng })),
    ];

    if (!selCasingRef.current) {
      selCasingRef.current = new google.maps.Polyline({
        path: fullCoords,
        geodesic: false,
        strokeColor: '#ffffff',
        strokeOpacity: 0.9,
        strokeWeight: 7.5,
        zIndex: 9980,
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
        strokeWeight: 4,
        zIndex: 9981,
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
        strokeColor: line.color,
        strokeOpacity: 1,
        strokeWeight: 5.2,
        zIndex: 9982,
        map,
      });
    } else {
      selRemainingRef.current.setOptions({ strokeColor: line.color });
      selRemainingRef.current.setPath(remainingCoords);
      selRemainingRef.current.setMap(map);
    }

    for (const m of selMarkersRef.current) m.setMap(null);
    selMarkersRef.current = evaluated.callingPoints.map((cp, idx) => {
      const isOrigin = idx === 0;
      const isDest = idx === evaluated.callingPoints.length - 1;
      const isNext = cp.stationName === evaluated.nextStationName;
      return new google.maps.Marker({
        position: { lat: cp.lat, lng: cp.lng },
        map,
        zIndex: isOrigin || isDest ? 9995 : isNext ? 9994 : 9990,
        title: `${cp.stationName}`,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: isOrigin || isDest ? 6.2 : isNext ? 5.2 : 3.6,
          fillColor: isOrigin
            ? line.color
            : isDest
              ? '#0f172a'
              : isNext
                ? '#f59e0b'
                : cp.hasPassed
                  ? '#94a3b8'
                  : '#ffffff',
          fillOpacity: 1,
          strokeColor: isOrigin || isDest ? '#ffffff' : line.color,
          strokeWeight: 2,
        },
      });
    });
  }, [map, mapsLib, visible, selectedTripId, simTimeSec, engine]);

  useEffect(() => {
    if (!map || !mapsLib) return;

    class TubeSimCanvasOverlay extends google.maps.OverlayView {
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
        this.canvas.style.zIndex = '16';
        this.canvas.setAttribute('aria-label', 'London Underground Train Simulation Overlay');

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
          if (!propsRef.current.visible || !e.latLng || !this.lastTopLeft || !engine) return;
          const projection = this.getProjection();
          if (!projection) return;
          const pt = projection.fromLatLngToDivPixel(e.latLng);
          if (!pt) return;
          const clickX = pt.x - this.lastTopLeft.x;
          const clickY = pt.y - this.lastTopLeft.y;

          const boxes = hitBoxesRef.current;
          for (let i = boxes.length - 1; i >= 0; i--) {
            const b = boxes[i];
            if (
              clickX >= b.cx - b.halfW &&
              clickX <= b.cx + b.halfW &&
              clickY >= b.cy - b.halfH &&
              clickY <= b.cy + b.halfH
            ) {
              // Re-evaluate with full callingPoints for inspector card
              const trip = engine.trips.find((t) => t.id === b.tripId);
              const variant = trip ? engine.variantById.get(trip.variantId) : null;
              const line = trip ? engine.lineById.get(trip.lineId) : null;
              if (trip && variant && line) {
                const detailed = evaluateTubeTrainAtTime(
                  trip,
                  variant,
                  line,
                  engine.stationById,
                  propsRef.current.simTimeSec,
                  true
                );
                propsRef.current.onSelectTrain(detailed ?? b.train);
              } else {
                propsRef.current.onSelectTrain(b.train);
              }
              return;
            }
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
            triggerDraw();
          }
        });

        const boundsListener = map.addListener('bounds_changed', triggerDraw);
        const dragListener = map.addListener('drag', triggerDraw);
        this.listeners.push(clickListener, moveListener, boundsListener, dragListener);
      }

      private maybeNotifyCounts(
        totalActive: number,
        byLine: Record<string, number>,
        dailyTrips: number,
        isVis: boolean,
        filter: string
      ) {
        const now = performance.now();
        const prev = lastNotifiedRef.current;
        const metaChanged = prev.vis !== isVis || prev.filter !== filter;
        const countChanged = prev.total !== totalActive;
        if (!metaChanged && !countChanged) return;
        if (!metaChanged && now - lastCountsNotifyMsRef.current < 180) return;

        lastCountsNotifyMsRef.current = now;
        lastNotifiedRef.current = { total: totalActive, vis: isVis, filter };
        propsRef.current.onCountsUpdate?.(totalActive, byLine, dailyTrips);
      }

      draw() {
        if (!this.canvas) return;
        const { visible: isVis, simTimeSec: tSec, selectedTripId: selId, filterLineId: lineFilter } =
          propsRef.current;

        if (!engine || !isVis) {
          this.canvas.style.display = 'none';
          hitBoxesRef.current = [];
          if (!isVis) {
            this.maybeNotifyCounts(0, {}, engine?.schedule.meta.dailyTrips ?? 0, false, lineFilter);
          }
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

        const padLat = Math.max(0.03, (neLat - swLat) * 0.14);
        const padLng = Math.max(0.04, (neLng - swLng) * 0.14);
        const vSouth = swLat - padLat;
        const vNorth = neLat + padLat;
        const vWest = swLng - padLng;
        const vEast = neLng + padLng;

        const byLine: Record<string, number> = {};
        let totalActive = 0;
        const activeTrains: SimulatedTubeTrainState[] = [];
        const hovId = hoveredTripIdRef.current;

        for (let i = 0; i < engine.trips.length; i++) {
          const trip = engine.trips[i];
          if (tSec < trip.depSec || tSec > trip.arrSec) continue;

          byLine[trip.lineId] = (byLine[trip.lineId] || 0) + 1;
          if (lineFilter && trip.lineId !== lineFilter) continue;
          totalActive++;

          const variant = engine.variantById.get(trip.variantId);
          const line = engine.lineById.get(trip.lineId);
          if (!variant || !line) continue;

          if (trip.id !== selId && trip.id !== hovId) {
            const vb = variant.bounds;
            if (vb[1] < vSouth || vb[0] > vNorth || vb[3] < vWest || vb[2] > vEast) {
              continue;
            }
          }

          const state = evaluateTubeTrainAtTime(
            trip,
            variant,
            line,
            engine.stationById,
            tSec,
            false
          );
          if (!state) continue;
          if (
            state.tripId !== selId &&
            state.tripId !== hovId &&
            (state.lat < vSouth || state.lat > vNorth || state.lng < vWest || state.lng > vEast)
          ) {
            continue;
          }
          activeTrains.push(state);
        }

        this.maybeNotifyCounts(
          totalActive,
          byLine,
          engine.schedule.meta.dailyTrips,
          isVis,
          lineFilter
        );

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
        const scale = zoom < 9.5 ? 0.72 : zoom < 11.5 ? 0.88 : zoom > 13.5 ? 1.15 : 1.0;

        activeTrains.sort((a, b) => {
          const ra = a.tripId === selId ? 3 : a.tripId === hovId ? 2 : 1;
          const rb = b.tripId === selId ? 3 : b.tripId === hovId ? 2 : 1;
          return ra - rb;
        });

        const newHitBoxes: TubeTrainHitBox[] = [];
        for (let i = 0; i < activeTrains.length; i++) {
          const train = activeTrains[i];
          const divPt = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(train.lat, train.lng)
          );
          if (!divPt) continue;
          const cx = divPt.x - topLeft.x;
          const cy = divPt.y - topLeft.y;
          if (cx < -36 || cx > width + 36 || cy < -36 || cy > height + 36) continue;

          const isSelected = train.tripId === selId;
          const isHovered = train.tripId === hovId;
          const showLabel = zoom >= 10.8 || isSelected || isHovered;
          const trainScale = scale * (isSelected ? 1.25 : isHovered ? 1.12 : 1.0);

          drawTubeTrainSymbol(
            ctx,
            cx,
            cy,
            train.bearingDeg,
            trainScale,
            train.color,
            train.textColor,
            train.shortName,
            isSelected,
            isHovered,
            propsRef.current.showStationFlash && train.isDwelling,
            showLabel
          );

          const hitR = showLabel ? Math.max(15, 17 * trainScale) : Math.max(11, 10 * trainScale);
          newHitBoxes.push({
            tripId: train.tripId,
            cx,
            cy,
            halfW: hitR,
            halfH: hitR,
            train,
          });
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
        selCasingRef.current?.setMap(null);
        selCasingRef.current = null;
        selCompletedRef.current?.setMap(null);
        selCompletedRef.current = null;
        selRemainingRef.current?.setMap(null);
        selRemainingRef.current = null;
        for (const m of selMarkersRef.current) m.setMap(null);
        selMarkersRef.current = [];
      }
    }

    const overlay = new TubeSimCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, engine]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [visible, simTimeSec, isPlaying, selectedTripId, filterLineId, showStationFlash, engine]);

  return null;
};
