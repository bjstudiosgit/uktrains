import React, { useCallback, useEffect, useRef } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  markMapClickConsumed,
  useMapCanvasOverlay,
  useMapContext,
} from '../lib/mapContext';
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
  const { map } = useMapContext();
  const { canvasRef, syncCanvasSize } = useMapCanvasOverlay(6, visible);

  const heatmapRef = useRef(heatmap);
  heatmapRef.current = heatmap;
  const hoveredIdRef = useRef(hoveredCellId);
  hoveredIdRef.current = hoveredCellId;
  const onHoverRef = useRef(onHoverCell);
  onHoverRef.current = onHoverCell;
  const onPickRef = useRef(onPickMapPoint);
  onPickRef.current = onPickMapPoint;

  const patternsRef = useRef<{
    walkable: CanvasPattern | null;
    missing: CanvasPattern | null;
  }>({ walkable: null, missing: null });

  const findCellAtLatLng = useCallback((lat: number, lng: number): AccessHeatmapCell | null => {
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
  }, []);

  const drawHeatmap = useCallback(() => {
    const canvas = canvasRef.current;
    if (!map || !canvas || !visible) return;
    const size = syncCanvasSize();
    if (!size) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const hm = heatmapRef.current;
    if (!hm || hm.cells.length === 0) return;

    if (!patternsRef.current.walkable) {
      const tile = document.createElement('canvas');
      tile.width = 10;
      tile.height = 10;
      const tctx = tile.getContext('2d');
      if (tctx) {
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
        patternsRef.current.walkable = ctx.createPattern(tile, 'repeat');
      }
    }
    if (!patternsRef.current.missing) {
      const tile = document.createElement('canvas');
      tile.width = 10;
      tile.height = 10;
      const tctx = tile.getContext('2d');
      if (tctx) {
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
        patternsRef.current.missing = ctx.createPattern(tile, 'repeat');
      }
    }

    const halfLat = hm.cellLatStep / 2;
    const halfLng = hm.cellLngStep / 2;
    const hovId = hoveredIdRef.current;
    let hovRect: { x: number; y: number; w: number; h: number } | null = null;
    const walkPat = patternsRef.current.walkable;
    const missPat = patternsRef.current.missing;

    for (let i = 0; i < hm.cells.length; i++) {
      const cell = hm.cells[i];
      const cSw = map.project([cell.lng - halfLng, cell.lat - halfLat]);
      const cNe = map.project([cell.lng + halfLng, cell.lat + halfLat]);

      const rx = cSw.x;
      const ry = cNe.y;
      const rw = Math.max(1, cNe.x - cSw.x + 0.65);
      const rh = Math.max(1, cSw.y - cNe.y + 0.65);

      if (rx + rw < -4 || rx > size.width + 4 || ry + rh < -4 || ry > size.height + 4) {
        continue;
      }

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
  }, [map, visible, canvasRef, syncCanvasSize]);

  // Subscribe to MapLibre camera movement & pointer interaction
  useEffect(() => {
    if (!map || !visible) return;

    const canvasEl = map.getCanvas();
    canvasEl.style.cursor = 'crosshair';

    drawHeatmap();

    const handleClick = (e: MapMouseEvent) => {
      markMapClickConsumed(e.originalEvent);
      onPickRef.current(e.lngLat.lat, e.lngLat.lng);
    };

    const handleMove = (e: MapMouseEvent) => {
      const cell = findCellAtLatLng(e.lngLat.lat, e.lngLat.lng);
      if (cell?.id !== hoveredIdRef.current) {
        onHoverRef.current(cell);
      }
    };

    const handleOut = () => {
      if (hoveredIdRef.current !== null) {
        onHoverRef.current(null);
      }
    };

    map.on('move', drawHeatmap);
    map.on('zoom', drawHeatmap);
    map.on('resize', drawHeatmap);
    map.on('click', handleClick);
    map.on('mousemove', handleMove);
    map.on('mouseout', handleOut);

    return () => {
      map.off('move', drawHeatmap);
      map.off('zoom', drawHeatmap);
      map.off('resize', drawHeatmap);
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      map.off('mouseout', handleOut);
      canvasEl.style.cursor = '';
    };
  }, [map, visible, drawHeatmap, findCellAtLatLng]);

  useEffect(() => {
    if (visible) drawHeatmap();
  }, [visible, heatmap, hoveredCellId, drawHeatmap]);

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
