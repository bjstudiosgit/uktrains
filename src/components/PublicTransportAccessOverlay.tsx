import React, { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import type {
  AccessHeatmapCell,
  AccessHeatmapResponse,
  AccessPlaceOption,
} from '../lib/transitAccessTypes';
import { ACCESS_BAND_BY_ID } from '../lib/transitAccessTypes';
import { MapOverlayMarker } from './MapOverlayMarker';

export interface PublicTransportAccessOverlayProps {
  visible: boolean;
  heatmap: AccessHeatmapResponse | null;
  place: AccessPlaceOption;
  hoveredCellId: number | null;
  onHoverCell: (cell: AccessHeatmapCell | null) => void;
  onPickMapPoint: (lat: number, lng: number) => void;
}

const HEATMAP_FILL_OPACITY = 0.6;

export const PublicTransportAccessOverlay: React.FC<PublicTransportAccessOverlayProps> = ({
  visible,
  heatmap,
  place,
  hoveredCellId,
  onHoverCell,
  onPickMapPoint,
}) => {
  const map = useMap();
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const heatmapRef = useRef(heatmap);
  heatmapRef.current = heatmap;
  const hoveredIdRef = useRef(hoveredCellId);
  hoveredIdRef.current = hoveredCellId;
  const onHoverRef = useRef(onHoverCell);
  onHoverRef.current = onHoverCell;
  const onPickRef = useRef(onPickMapPoint);
  onPickRef.current = onPickMapPoint;

  const findCellAtLatLng = (lat: number, lng: number): AccessHeatmapCell | null => {
    const hm = heatmapRef.current;
    if (!hm || hm.cells.length === 0) return null;
    const halfLat = hm.cellLatStep / 2;
    const halfLng = hm.cellLngStep / 2;
    for (let i = 0; i < hm.cells.length; i++) {
      const c = hm.cells[i];
      if (Math.abs(lat - c.lat) <= halfLat && Math.abs(lng - c.lng) <= halfLng) {
        return c;
      }
    }
    return null;
  };

  // Mount / unmount the lightweight Google Maps OverlayView canvas in overlayLayer
  useEffect(() => {
    if (!map || !visible || typeof google === 'undefined' || !google.maps?.OverlayView) {
      return;
    }

    let hatchPatternCache: CanvasPattern | null = null;
    let missingPatternCache: CanvasPattern | null = null;

    const getHatchPattern = (
      ctx: CanvasRenderingContext2D,
      kind: 'walkable' | 'missing'
    ): CanvasPattern | null => {
      if (kind === 'walkable' && hatchPatternCache) return hatchPatternCache;
      if (kind === 'missing' && missingPatternCache) return missingPatternCache;
      const tile = document.createElement('canvas');
      tile.width = 10;
      tile.height = 10;
      const tctx = tile.getContext('2d');
      if (!tctx) return null;
      if (kind === 'walkable') {
        tctx.fillStyle = 'rgba(22, 163, 74, 0.42)';
        tctx.fillRect(0, 0, 10, 10);
        tctx.strokeStyle = 'rgba(21, 128, 61, 0.55)';
        tctx.lineWidth = 1.4;
        tctx.beginPath();
        tctx.moveTo(-2, 10);
        tctx.lineTo(10, -2);
        tctx.moveTo(2, 12);
        tctx.lineTo(12, 2);
        tctx.stroke();
        hatchPatternCache = ctx.createPattern(tile, 'repeat');
        return hatchPatternCache;
      }
      tctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
      tctx.fillRect(0, 0, 10, 10);
      tctx.strokeStyle = 'rgba(71, 85, 105, 0.42)';
      tctx.lineWidth = 1.4;
      tctx.beginPath();
      tctx.moveTo(0, 0);
      tctx.lineTo(10, 10);
      tctx.moveTo(-5, 5);
      tctx.lineTo(5, 15);
      tctx.moveTo(5, -5);
      tctx.lineTo(15, 5);
      tctx.stroke();
      missingPatternCache = ctx.createPattern(tile, 'repeat');
      return missingPatternCache;
    };

    class AccessHeatmapCanvasOverlay extends google.maps.OverlayView {
      private canvas: HTMLCanvasElement | null = null;

      onAdd() {
        const canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.pointerEvents = 'none';
        this.canvas = canvas;
        canvasRef.current = canvas;
        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(canvas);
      }

      draw() {
        const canvas = this.canvas;
        const projection = this.getProjection();
        const hm = heatmapRef.current;
        if (!canvas || !projection) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (!hm || hm.cells.length === 0) {
          canvas.width = 1;
          canvas.height = 1;
          return;
        }

        const halfLat = hm.cellLatStep / 2;
        const halfLng = hm.cellLngStep / 2;
        let minLat = Infinity;
        let maxLat = -Infinity;
        let minLng = Infinity;
        let maxLng = -Infinity;
        for (const c of hm.cells) {
          if (c.lat - halfLat < minLat) minLat = c.lat - halfLat;
          if (c.lat + halfLat > maxLat) maxLat = c.lat + halfLat;
          if (c.lng - halfLng < minLng) minLng = c.lng - halfLng;
          if (c.lng + halfLng > maxLng) maxLng = c.lng + halfLng;
        }

        const sw = projection.fromLatLngToDivPixel(new google.maps.LatLng(minLat, minLng));
        const ne = projection.fromLatLngToDivPixel(new google.maps.LatLng(maxLat, maxLng));
        if (!sw || !ne) return;

        const left = Math.floor(Math.min(sw.x, ne.x)) - 4;
        const top = Math.floor(Math.min(ne.y, sw.y)) - 4;
        const width = Math.max(2, Math.ceil(Math.abs(ne.x - sw.x)) + 8);
        const height = Math.max(2, Math.ceil(Math.abs(sw.y - ne.y)) + 8);
        const dpr = Math.min(2, window.devicePixelRatio || 1);

        canvas.style.left = `${left}px`;
        canvas.style.top = `${top}px`;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const hovId = hoveredIdRef.current;
        let hovRect: { x: number; y: number; w: number; h: number } | null = null;

        const walkPat = getHatchPattern(ctx, 'walkable');
        const missPat = getHatchPattern(ctx, 'missing');

        for (let i = 0; i < hm.cells.length; i++) {
          const cell = hm.cells[i];
          const cSw = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(cell.lat - halfLat, cell.lng - halfLng)
          );
          const cNe = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(cell.lat + halfLat, cell.lng + halfLng)
          );
          if (!cSw || !cNe) continue;

          const rx = cSw.x - left;
          const ry = cNe.y - top;
          const rw = Math.max(1, cNe.x - cSw.x + 0.65);
          const rh = Math.max(1, cSw.y - cNe.y + 0.65);

          if (cell.band === 'walkable' && walkPat) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = walkPat;
            ctx.fillRect(rx, ry, rw, rh);
          } else if (cell.band === 'missing_data' && missPat) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = missPat;
            ctx.fillRect(rx, ry, rw, rh);
          } else {
            const style = ACCESS_BAND_BY_ID[cell.band];
            ctx.globalAlpha = HEATMAP_FILL_OPACITY;
            ctx.fillStyle = style.fillHex;
            ctx.fillRect(rx, ry, rw, rh);
          }

          if (hovId !== null && cell.id === hovId) {
            hovRect = { x: rx, y: ry, w: rw, h: rh };
          }
        }

        ctx.globalAlpha = 1;
        if (hovRect) {
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(hovRect.x + 0.5, hovRect.y + 0.5, hovRect.w - 1, hovRect.h - 1);
        }
      }

      onRemove() {
        if (this.canvas && this.canvas.parentNode) {
          this.canvas.parentNode.removeChild(this.canvas);
        }
        this.canvas = null;
        canvasRef.current = null;
      }
    }

    const overlay = new AccessHeatmapCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, visible]);

  // Redraw whenever heatmap or hover changes
  useEffect(() => {
    if (visible && overlayRef.current) {
      overlayRef.current.draw();
    }
  }, [visible, heatmap, hoveredCellId]);

  // Always allow clicking anywhere on the map to immediately update the heatmap target point
  useEffect(() => {
    if (!map || !visible || typeof google === 'undefined') return;

    map.setOptions({ draggableCursor: 'crosshair' });

    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      onPickRef.current(e.latLng.lat(), e.latLng.lng());
    });

    const moveListener = map.addListener('mousemove', (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      const cell = findCellAtLatLng(e.latLng.lat(), e.latLng.lng());
      if (cell?.id !== hoveredIdRef.current) {
        onHoverRef.current(cell);
      }
    });

    const outListener = map.addListener('mouseout', () => {
      if (hoveredIdRef.current !== null) {
        onHoverRef.current(null);
      }
    });

    return () => {
      google.maps.event.removeListener(clickListener);
      google.maps.event.removeListener(moveListener);
      google.maps.event.removeListener(outListener);
      map.setOptions({ draggableCursor: null });
    };
  }, [map, visible]);

  if (!visible) return null;

  return (
    <MapOverlayMarker
      position={{ lat: place.lat, lng: place.lng }}
      anchor="center"
      interactive={false}
      zIndex={74}
    >
      <div className="relative flex flex-col items-center">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-900 text-white shadow-lg ring-2 ring-teal-500/80"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-teal-300" />
        </span>
        <div className="mt-1 whitespace-nowrap rounded-md border border-slate-900/20 bg-slate-900/92 px-2 py-0.5 text-[10.5px] font-bold text-white shadow-md">
          {place.label}
        </div>
      </div>
    </MapOverlayMarker>
  );
};
