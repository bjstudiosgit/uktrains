import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  getMetrolinkLineColor,
  getRailOperatorStyle,
  type SimulatedVehicleState,
} from '../lib/transitTypes';

export interface TimetableSimulationOverlayProps {
  visible: boolean;
  vehicles: readonly SimulatedVehicleState[];
  selectedTripId: string;
  hoveredTripId: string | null;
  showStationFlash?: boolean;
  onSelectTrip: (tripId: string) => void;
  onHoverTrip: (tripId: string | null) => void;
}

const MAX_CANVAS_CSS_PX = 2400;
const BUS_BG = '#0284c7';
const BUS_SELECTED_BG = '#0c4a6e';
const DWELL_RING_COLOR = '#f59e0b';

interface HitBox {
  tripId: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawHexagon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawDirectionPointer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  offsetPx: number,
  fill: string
) {
  const rad = ((bearingDeg - 90) * Math.PI) / 180;
  const tipX = cx + Math.cos(rad) * (offsetPx + 5.5);
  const tipY = cy + Math.sin(rad) * (offsetPx + 5.5);
  const leftX = cx + Math.cos(rad + 0.34) * offsetPx;
  const leftY = cy + Math.sin(rad + 0.34) * offsetPx;
  const rightX = cx + Math.cos(rad - 0.34) * offsetPx;
  const rightY = cy + Math.sin(rad - 0.34) * offsetPx;

  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(leftX, leftY);
  ctx.lineTo(rightX, rightY);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

/**
 * High-performance Canvas 2D Google Maps OverlayView rendering one smoothly moving marker
 * per active scheduled trip:
 * - Buses: Sky-Blue numbered badge showing the service number + travel heading pointer
 * - Trams: Distinct Metrolink Pink hexagonal tram icon + travel heading pointer
 * - Dwell indicator: Amber outer ring whenever a vehicle is holding at a stop during scheduled dwell
 */
export const TimetableSimulationOverlay: React.FC<TimetableSimulationOverlayProps> = ({
  visible,
  vehicles,
  selectedTripId,
  hoveredTripId,
  showStationFlash = false,
  onSelectTrip,
  onHoverTrip,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const propsRef = useRef({
    visible,
    vehicles,
    selectedTripId,
    hoveredTripId,
    showStationFlash,
    onSelectTrip,
    onHoverTrip,
  });
  propsRef.current = {
    visible,
    vehicles,
    selectedTripId,
    hoveredTripId,
    showStationFlash,
    onSelectTrip,
    onHoverTrip,
  };

  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;

    let canvas: HTMLCanvasElement | null = null;
    let hitBoxes: HitBox[] = [];
    let listeners: google.maps.MapsEventListener[] = [];

    const drawVehicles = () => {
      const overlay = overlayRef.current;
      if (!overlay || !canvas) return;
      const projection = overlay.getProjection();
      const mapDiv = map.getDiv();
      if (!projection || !mapDiv) return;

      const {
        visible: isVisible,
        vehicles: list,
        selectedTripId: selId,
        hoveredTripId: hovId,
        showStationFlash: showFlash,
      } = propsRef.current;

      const width = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, mapDiv.clientWidth));
      const height = Math.min(MAX_CANVAS_CSS_PX, Math.max(1, mapDiv.clientHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const bounds = map.getBounds();
      if (!bounds) return;
      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();
      const topLeft = projection.fromLatLngToDivPixel(
        new google.maps.LatLng(ne.lat(), sw.lng())
      );
      if (!topLeft) return;

      canvas.style.left = `${Math.round(topLeft.x)}px`;
      canvas.style.top = `${Math.round(topLeft.y)}px`;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      hitBoxes = [];

      if (!isVisible || list.length === 0) return;

      // Sort so buses draw first, then trams, then trains, then hovered, then selected on top
      const ordered = [...list].sort((a, b) => {
        const rank = (v: SimulatedVehicleState) =>
          v.tripId === selId
            ? 5
            : v.tripId === hovId
              ? 4
              : v.mode === 'train'
                ? 3
                : v.mode === 'tram'
                  ? 2
                  : 1;
        return rank(a) - rank(b);
      });

      const zoom = map.getZoom() ?? 12;
      const compactScale = zoom < 11.6 ? 0.88 : zoom > 14.5 ? 1.08 : 1;

      for (const v of ordered) {
        const divPt = projection.fromLatLngToDivPixel(new google.maps.LatLng(v.lat, v.lng));
        if (!divPt) continue;
        const cx = divPt.x - topLeft.x;
        const cy = divPt.y - topLeft.y;
        if (cx < -40 || cx > width + 40 || cy < -40 || cy > height + 40) continue;

        const isSelected = v.tripId === selId;
        const isHovered = v.tripId === hovId;
        const scale = compactScale * (isSelected ? 1.2 : isHovered ? 1.1 : 1);

        ctx.save();
        ctx.shadowColor = isSelected ? 'rgba(15, 23, 42, 0.45)' : 'rgba(15, 23, 42, 0.30)';
        ctx.shadowBlur = isSelected ? 8 : 4;
        ctx.shadowOffsetY = 1.5;

        if (v.mode === 'tram') {
          const baseTramRadius = zoom < 11.0 ? 8.8 : zoom < 12.2 ? 10.2 : zoom > 14.5 ? 12.6 : 11.5;
          const radius = baseTramRadius * (isSelected ? 1.24 : isHovered ? 1.12 : 1);
          const g = radius / 11.8;
          const tramPalette = getMetrolinkLineColor(v.serviceCode);
          const tramFill = isSelected ? tramPalette.selected : tramPalette.line;

          // Subtle line-coloured aura halo on selected/hovered trams (and faint glow on moving trams)
          ctx.shadowBlur = 0;
          if (isSelected || isHovered) {
            drawHexagon(ctx, cx, cy, radius + (isSelected ? 6.2 : 4.2));
            ctx.fillStyle = tramPalette.line;
            ctx.globalAlpha = isSelected ? 0.28 : 0.18;
            ctx.fill();
            ctx.globalAlpha = 1;
          } else if (!v.isDwelling) {
            drawHexagon(ctx, cx, cy, radius + 2.6);
            ctx.fillStyle = tramPalette.line;
            ctx.globalAlpha = 0.15;
            ctx.fill();
            ctx.globalAlpha = 1;
          }

          // Heading pointer when moving
          if (!v.isDwelling) {
            drawDirectionPointer(
              ctx,
              cx,
              cy,
              v.bearingDeg,
              radius + 0.8,
              tramFill
            );
          }

          // Optional amber dwell indicator ring when holding at a platform
          if (showFlash && v.isDwelling) {
            drawHexagon(ctx, cx, cy, radius + 3.0);
            ctx.strokeStyle = DWELL_RING_COLOR;
            ctx.lineWidth = zoom < 11.5 ? 1.9 : 2.3;
            ctx.stroke();
          }

          // Main Bee Network Metrolink line-coloured Hexagon
          ctx.shadowBlur = isSelected ? 9 : 4.5;
          drawHexagon(ctx, cx, cy, radius);
          ctx.fillStyle = tramFill;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isSelected ? '#0f172a' : '#ffffff';
          ctx.lineWidth = isSelected ? 2.3 : zoom < 11.5 ? 1.5 : 1.8;
          ctx.stroke();

          // Crisp white tram glyph inside hexagon
          ctx.fillStyle = '#ffffff';
          drawRoundedRect(ctx, cx - 4.4 * g, cy - 4.4 * g, 8.8 * g, 7.8 * g, 1.8 * g);
          ctx.fill();
          // Windshield
          ctx.fillStyle = tramFill;
          drawRoundedRect(ctx, cx - 3.2 * g, cy - 3.1 * g, 6.4 * g, 3.2 * g, 0.8 * g);
          ctx.fill();
          // Headlights
          ctx.beginPath();
          ctx.arc(cx - 2.1 * g, cy + 1.8 * g, 0.9 * g, 0, Math.PI * 2);
          ctx.arc(cx + 2.1 * g, cy + 1.8 * g, 0.9 * g, 0, Math.PI * 2);
          ctx.fill();
          // Pantograph top bar
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.0, 1.3 * g);
          ctx.beginPath();
          ctx.moveTo(cx - 2.6 * g, cy - 6.1 * g);
          ctx.lineTo(cx + 2.6 * g, cy - 6.1 * g);
          ctx.moveTo(cx, cy - 6.1 * g);
          ctx.lineTo(cx, cy - 4.4 * g);
          ctx.stroke();

          hitBoxes.push({
            tripId: v.tripId,
            cx,
            cy,
            halfW: radius + 4,
            halfH: radius + 4,
          });
        } else if (v.mode === 'train') {
          // Distinct National Rail operator-coloured stadium rail capsule (TOC code + locomotive dot + heading nose)
          const opStyle = getRailOperatorStyle(v.serviceCode);
          const railFill = isSelected ? opStyle.selected : opStyle.line;
          const label = opStyle.code;
          const railScale =
            (zoom < 10.6 ? 0.84 : zoom < 12.0 ? 0.94 : zoom > 14.5 ? 1.12 : 1.02) *
            (isSelected ? 1.22 : isHovered ? 1.1 : 1);
          const fontSize = Math.round(10 * railScale);
          ctx.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          const textW = ctx.measureText(label).width;
          const capsuleH = 18 * railScale;
          const capsuleW = Math.max(32 * railScale, textW + 17 * railScale);
          const capsuleR = capsuleH / 2;
          const x = cx - capsuleW / 2;
          const y = cy - capsuleH / 2;

          // Subtle operator aura halo
          ctx.shadowBlur = 0;
          if (isSelected || isHovered) {
            drawRoundedRect(
              ctx,
              x - (isSelected ? 4.5 : 3),
              y - (isSelected ? 4.5 : 3),
              capsuleW + (isSelected ? 9 : 6),
              capsuleH + (isSelected ? 9 : 6),
              capsuleR + 4.5
            );
            ctx.fillStyle = opStyle.line;
            ctx.globalAlpha = isSelected ? 0.28 : 0.18;
            ctx.fill();
            ctx.globalAlpha = 1;
          } else if (!v.isDwelling) {
            drawRoundedRect(ctx, x - 2.2, y - 2.2, capsuleW + 4.4, capsuleH + 4.4, capsuleR + 2.2);
            ctx.fillStyle = opStyle.line;
            ctx.globalAlpha = 0.15;
            ctx.fill();
            ctx.globalAlpha = 1;
          }

          // Directional heading pointer when moving along rail corridor
          if (!v.isDwelling) {
            const rad = ((v.bearingDeg - 90) * Math.PI) / 180;
            const halfRx = capsuleW / 2;
            const halfRy = capsuleH / 2;
            const edgeOffset =
              1 / Math.hypot(Math.cos(rad) / halfRx, Math.sin(rad) / halfRy);
            drawDirectionPointer(ctx, cx, cy, v.bearingDeg, edgeOffset + 0.6, railFill);
          }

          // Optional amber dwell stadium ring when stopped at a station platform
          if (showFlash && v.isDwelling) {
            drawRoundedRect(ctx, x - 3.0, y - 3.0, capsuleW + 6.0, capsuleH + 6.0, capsuleR + 3.0);
            ctx.strokeStyle = DWELL_RING_COLOR;
            ctx.lineWidth = zoom < 11.2 ? 1.9 : 2.3;
            ctx.stroke();
          }

          // Main operator-coloured rail capsule
          ctx.shadowBlur = isSelected ? 9 : 4.5;
          drawRoundedRect(ctx, x, y, capsuleW, capsuleH, capsuleR);
          ctx.fillStyle = railFill;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isSelected ? '#0f172a' : '#ffffff';
          ctx.lineWidth = isSelected ? 2.3 : zoom < 11.2 ? 1.6 : 1.9;
          ctx.stroke();

          // Tiny white locomotive headlight dot on left + bold white TOC code
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(x + 6.8 * railScale, cy, 2.0 * railScale, 0, Math.PI * 2);
          ctx.fill();

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, cx + 2.8 * railScale, cy + 0.5);

          hitBoxes.push({
            tripId: v.tripId,
            cx,
            cy,
            halfW: capsuleW / 2 + 4,
            halfH: capsuleH / 2 + 4,
          });
        } else {
          // Bus badge displaying service number cleanly
          const label = v.serviceCode;
          const fontSize = Math.round(10.5 * scale);
          ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          const textW = ctx.measureText(label).width;
          const badgeW = Math.max(24 * scale, textW + 10 * scale);
          const badgeH = 18 * scale;
          const x = cx - badgeW / 2;
          const y = cy - badgeH / 2;

          // Heading pointer when moving
          if (!v.isDwelling) {
            ctx.shadowBlur = 0;
            const ptrRadius = Math.max(badgeW, badgeH) / 2;
            drawDirectionPointer(
              ctx,
              cx,
              cy,
              v.bearingDeg,
              ptrRadius - 0.5,
              isSelected ? BUS_SELECTED_BG : BUS_BG
            );
            ctx.shadowBlur = isSelected ? 8 : 4;
          }

          // Optional dwell indicator ring when holding at stop during scheduled dwell
          if (showFlash && v.isDwelling) {
            ctx.shadowBlur = 0;
            drawRoundedRect(ctx, x - 2.8, y - 2.8, badgeW + 5.6, badgeH + 5.6, 7.5 * scale);
            ctx.strokeStyle = DWELL_RING_COLOR;
            ctx.lineWidth = 2.2;
            ctx.stroke();
            ctx.shadowBlur = isSelected ? 8 : 4;
          }

          drawRoundedRect(ctx, x, y, badgeW, badgeH, 5.5 * scale);
          ctx.fillStyle = isSelected ? BUS_SELECTED_BG : BUS_BG;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = isSelected ? '#0f172a' : '#ffffff';
          ctx.lineWidth = isSelected ? 2.2 : 1.7;
          ctx.stroke();

          // Service number text
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, cx, cy + 0.5);

          hitBoxes.push({
            tripId: v.tripId,
            cx,
            cy,
            halfW: badgeW / 2 + 4,
            halfH: badgeH / 2 + 4,
          });
        }

        ctx.restore();
      }
    };

    const findHitAtLatLng = (latLng: google.maps.LatLng): string | null => {
      const overlay = overlayRef.current;
      if (!overlay || hitBoxes.length === 0) return null;
      const projection = overlay.getProjection();
      const bounds = map.getBounds();
      if (!projection || !bounds) return null;

      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();
      const topLeft = projection.fromLatLngToDivPixel(
        new google.maps.LatLng(ne.lat(), sw.lng())
      );
      const clickPx = projection.fromLatLngToDivPixel(latLng);
      if (!topLeft || !clickPx) return null;

      const px = clickPx.x - topLeft.x;
      const py = clickPx.y - topLeft.y;

      // Walk backwards so top-most drawn vehicle wins
      for (let i = hitBoxes.length - 1; i >= 0; i--) {
        const hb = hitBoxes[i];
        if (Math.abs(px - hb.cx) <= hb.halfW && Math.abs(py - hb.cy) <= hb.halfH) {
          return hb.tripId;
        }
      }
      return null;
    };

    class VehicleOverlay extends mapsLib.OverlayView {
      onAdd() {
        canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.pointerEvents = 'none';
        canvas.style.zIndex = '55';
        const panes = this.getPanes();
        panes?.overlayMouseTarget.appendChild(canvas);
        window.requestAnimationFrame(() => drawVehicles());
      }

      draw() {
        drawVehicles();
      }

      onRemove() {
        if (canvas && canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        canvas = null;
        hitBoxes = [];
      }
    }

    const overlay = new VehicleOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;
    redrawRef.current = drawVehicles;

    listeners = [
      map.addListener('idle', drawVehicles),
      map.addListener('bounds_changed', drawVehicles),
      map.addListener('zoom_changed', drawVehicles),
      map.addListener('projection_changed', drawVehicles),
      map.addListener('click', (e: google.maps.MapMouseEvent) => {
        if (!propsRef.current.visible || !e.latLng) return;
        const hit = findHitAtLatLng(e.latLng);
        if (hit) {
          propsRef.current.onSelectTrip(hit);
        }
      }),
      map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
        if (!propsRef.current.visible || !e.latLng) {
          if (propsRef.current.hoveredTripId !== null) {
            propsRef.current.onHoverTrip(null);
          }
          return;
        }
        const hit = findHitAtLatLng(e.latLng);
        if (hit !== propsRef.current.hoveredTripId) {
          propsRef.current.onHoverTrip(hit);
          map.setOptions({ draggableCursor: hit ? 'pointer' : null });
        }
      }),
    ];

    return () => {
      for (const l of listeners) l.remove();
      map.setOptions({ draggableCursor: null });
      overlay.setMap(null);
      overlayRef.current = null;
      redrawRef.current = null;
    };
  }, [map, mapsLib]);

  // Redraw immediately on every simulation frame / filter / selection update
  useEffect(() => {
    redrawRef.current?.();
  }, [visible, vehicles, selectedTripId, hoveredTripId, showStationFlash]);

  return null;
};
