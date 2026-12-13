import React, { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import type { BasemapMode } from '../lib/layerPreferences';
import {
  fetchUkRailVariants,
  type UkRailVariant,
} from '../lib/ukRailClient';
import {
  getOrBuildUkCorridorGraph,
  findNearestCorridor,
  getUkRailOperator,
  type UkCorridorGraph,
  type UkCorridorChain,
  type UkRailCorridorSelection,
} from '../lib/ukRailOperators';

export interface UkRailwayOperatorsOverlayProps {
  visible: boolean;
  basemapMode: BasemapMode;
  selectedOperatorCodes: readonly string[]; // ['ALL'] or ['VT', 'GR', ...]
  selectedCorridorId?: string | null;
  onSelectCorridor?: (corridor: UkRailCorridorSelection) => void;
  onSelectOperator?: (opCode: string) => void;
}

const MAX_CANVAS_CSS_PX = 2400;

interface ScreenChain {
  chain: UkCorridorChain;
  pts: Array<[number, number]>;
  normals: Array<[number, number]>;
  activeOps: readonly string[];
  isSelected: boolean;
}

/**
 * Computes smooth mitered unit normals at each vertex of a 2D screen polyline
 * so parallel offset strands stay continuous and uniform around bends.
 */
function computePolylineVertexNormals(pts: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  const n = pts.length;
  if (n < 2) return [[0, 0]];

  const segNormals: Array<[number, number]> = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) {
      segNormals[i] = i > 0 ? segNormals[i - 1] : [0, -1];
    } else {
      segNormals[i] = [-dy / len, dx / len];
    }
  }

  const vertexNormals: Array<[number, number]> = new Array(n);
  vertexNormals[0] = segNormals[0];
  vertexNormals[n - 1] = segNormals[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const n0 = segNormals[i - 1];
    const n1 = segNormals[i];
    let mx = n0[0] + n1[0];
    let my = n0[1] + n1[1];
    const mLen = Math.hypot(mx, my);
    if (mLen < 1e-3) {
      vertexNormals[i] = n1;
    } else {
      mx /= mLen;
      my /= mLen;
      const dot = mx * n1[0] + my * n1[1];
      const miterScale = dot > 0.35 ? Math.min(1.45, 1 / dot) : 1.0;
      vertexNormals[i] = [mx * miterScale, my * miterScale];
    }
  }

  return vertexNormals;
}

export const UkRailwayOperatorsOverlay: React.FC<UkRailwayOperatorsOverlayProps> = ({
  visible,
  basemapMode,
  selectedOperatorCodes,
  selectedCorridorId,
  onSelectCorridor,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const [graph, setGraph] = useState<UkCorridorGraph | null>(null);
  const [variantsMap, setVariantsMap] = useState<Record<string, UkRailVariant> | null>(null);

  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    visible,
    basemapMode,
    selectedOperatorCodes,
    selectedCorridorId,
    onSelectCorridor,
  });
  propsRef.current = {
    visible,
    basemapMode,
    selectedOperatorCodes,
    selectedCorridorId,
    onSelectCorridor,
  };

  // Load graph and variants when needed
  useEffect(() => {
    if (!visible && graph) return;
    let cancelled = false;

    Promise.all([getOrBuildUkCorridorGraph(), fetchUkRailVariants()])
      .then(([g, v]) => {
        if (cancelled) return;
        setGraph(g);
        setVariantsMap(v);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load UK railway operator corridor graph:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, graph]);

  // Click listener on Google Maps for corridor hit-testing
  useEffect(() => {
    if (!map || !visible || !graph || !variantsMap) return;

    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (!propsRef.current.visible || !e.latLng) return;
      const lat = e.latLng.lat();
      const lng = e.latLng.lng();

      const { selectedOperatorCodes: opCodes, onSelectCorridor: cb } = propsRef.current;
      const zoom = map.getZoom() ?? 7;
      const maxSearchDeg = zoom >= 13 ? 0.0025 : zoom >= 10 ? 0.006 : 0.014;
      const corridor = findNearestCorridor(graph, variantsMap, lat, lng, opCodes, maxSearchDeg);
      if (corridor && cb) {
        cb(corridor);
      }
    });

    return () => {
      google.maps.event.removeListener(listener);
    };
  }, [map, visible, graph, variantsMap]);

  // Mount Canvas OverlayView once map is ready
  useEffect(() => {
    if (!map || !mapsLib || !graph) return;

    let canvas: HTMLCanvasElement | null = null;
    let rafId: number | null = null;

    const triggerDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        overlay.draw();
      });
    };

    class UkOperatorsCanvasOverlay extends google.maps.OverlayView {
      private listeners: google.maps.MapsEventListener[] = [];

      onAdd() {
        canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.pointerEvents = 'none';
        canvas.style.willChange = 'transform';
        // Layer order: above physical railway tracks (zIndex 10), below stations (13) and trains (14)
        canvas.style.zIndex = '11';
        canvas.setAttribute('aria-hidden', 'true');
        canvasRef.current = canvas;

        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(canvas);

        const zoomListener = map?.addListener('zoom_changed', triggerDraw);
        const dragListener = map?.addListener('drag', triggerDraw);
        const idleListener = map?.addListener('idle', triggerDraw);
        if (zoomListener) this.listeners.push(zoomListener);
        if (dragListener) this.listeners.push(dragListener);
        if (idleListener) this.listeners.push(idleListener);
      }

      draw() {
        if (!canvas) return;

        const {
          visible: isVis,
          basemapMode: baseMode,
          selectedOperatorCodes: opCodes,
          selectedCorridorId: selCorrId,
        } = propsRef.current;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (!isVis || !graph || !opCodes || opCodes.length === 0) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.style.display = 'none';
          return;
        }

        const projection = this.getProjection();
        const mapBounds = map?.getBounds();
        if (!projection || !mapBounds) return;

        const ne = mapBounds.getNorthEast();
        const sw = mapBounds.getSouthWest();
        const padLat = (ne.lat() - sw.lat()) * 0.18;
        const padLng = (ne.lng() - sw.lng()) * 0.18;

        const north = Math.min(84, ne.lat() + padLat);
        const south = Math.max(-84, sw.lat() - padLat);
        const east = Math.min(179, ne.lng() + padLng);
        const west = Math.max(-179, sw.lng() - padLng);

        const topLeftPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(north, west));
        const bottomRightPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(south, east));
        if (!topLeftPx || !bottomRightPx) return;

        const cssLeft = topLeftPx.x;
        const cssTop = topLeftPx.y;
        const cssWidth = Math.ceil(bottomRightPx.x - topLeftPx.x);
        const cssHeight = Math.ceil(bottomRightPx.y - topLeftPx.y);
        if (cssWidth <= 2 || cssHeight <= 2) {
          canvas.style.display = 'none';
          return;
        }

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const maxSide = Math.max(cssWidth, cssHeight);
        const renderScale =
          maxSide * dpr > MAX_CANVAS_CSS_PX * 1.5
            ? (MAX_CANVAS_CSS_PX * 1.5) / maxSide
            : dpr;

        const pixelW = Math.max(1, Math.round(cssWidth * renderScale));
        const pixelH = Math.max(1, Math.round(cssHeight * renderScale));

        canvas.style.display = 'block';
        canvas.style.left = `${cssLeft}px`;
        canvas.style.top = `${cssTop}px`;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        if (canvas.width !== pixelW || canvas.height !== pixelH) {
          canvas.width = pixelW;
          canvas.height = pixelH;
        }

        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.clearRect(0, 0, cssWidth, cssHeight);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const zoom = map?.getZoom() ?? 7;
        const isSatellite = baseMode === 'satellite';
        const isAllOperators = opCodes.includes('ALL');
        const activeOpSet = isAllOperators ? null : new Set(opCodes);

        // Calibrated line thickness and tight parallel strand spacing
        const singleLineWidth =
          zoom < 7 ? 2.1 : zoom < 9 ? 2.7 : zoom < 11 ? 3.3 : zoom < 13 ? 3.9 : 4.5;
        const multiStrandWidth =
          zoom < 7 ? 1.45 : zoom < 9 ? 1.85 : zoom < 11 ? 2.25 : zoom < 13 ? 2.7 : 3.2;
        const strandSpacing = multiStrandWidth + (zoom < 9 ? 0.35 : 0.5);

        const chains = graph.chains;
        const visibleChains: ScreenChain[] = [];
        const selectedChains: ScreenChain[] = [];

        // Project visible stitched chains into screen coordinates
        for (let i = 0; i < chains.length; i++) {
          const chain = chains[i];
          const b = chain.bounds;
          if (b.maxLat < south || b.minLat > north || b.maxLng < west || b.minLng > east) {
            continue;
          }

          let activeOnChain = chain.operators;
          if (activeOpSet) {
            activeOnChain = chain.operators.filter((op) => activeOpSet.has(op));
            if (activeOnChain.length === 0) continue;
          }

          const rawPath = chain.path;
          const pts: Array<[number, number]> = [];
          for (let k = 0; k < rawPath.length; k++) {
            const p = projection.fromLatLngToDivPixel(
              new google.maps.LatLng(rawPath[k][0], rawPath[k][1])
            );
            if (!p) continue;
            const sx = p.x - cssLeft;
            const sy = p.y - cssTop;
            if (pts.length > 0) {
              const prev = pts[pts.length - 1];
              if (Math.hypot(sx - prev[0], sy - prev[1]) < 0.45 && k < rawPath.length - 1) {
                continue;
              }
            }
            pts.push([sx, sy]);
          }

          if (pts.length < 2) continue;

          const isSelected = Boolean(selCorrId && chain.id === selCorrId);
          const normals =
            activeOnChain.length > 1 ? computePolylineVertexNormals(pts) : [];

          const sc: ScreenChain = {
            chain,
            pts,
            normals,
            activeOps: activeOnChain,
            isSelected,
          };
          visibleChains.push(sc);
          if (isSelected) {
            selectedChains.push(sc);
          }
        }

        // PASS 1: Subtle contrast backing ONLY on dark satellite imagery so dark brand colours remain legible
        if (isSatellite && visibleChains.length > 0) {
          ctx.save();
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
          for (let i = 0; i < visibleChains.length; i++) {
            const sc = visibleChains[i];
            const m = sc.activeOps.length;
            const totalW =
              m === 1
                ? singleLineWidth + 1.8
                : (m - 1) * strandSpacing + multiStrandWidth + 2.0;
            ctx.lineWidth = totalW;
            ctx.beginPath();
            const pts = sc.pts;
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let k = 1; k < pts.length; k++) {
              ctx.lineTo(pts[k][0], pts[k][1]);
            }
            ctx.stroke();
          }
          ctx.restore();
        }

        // PASS 2: Batch single-operator chains and multi-operator parallel offset strands by brand colour
        // Group paths by (colour + lineWidth) so each operator's network strokes cleanly in one batch
        const singleColorBatches = new Map<string, Array<Array<[number, number]>>>();
        const multiColorBatches = new Map<string, Array<Array<[number, number]>>>();

        for (let i = 0; i < visibleChains.length; i++) {
          const sc = visibleChains[i];
          const m = sc.activeOps.length;
          const pts = sc.pts;

          if (m === 1) {
            const colour = getUkRailOperator(sc.activeOps[0]).brandColour;
            let batch = singleColorBatches.get(colour);
            if (!batch) {
              batch = [];
              singleColorBatches.set(colour, batch);
            }
            batch.push(pts);
          } else {
            const normals = sc.normals;
            for (let j = 0; j < m; j++) {
              const colour = getUkRailOperator(sc.activeOps[j]).brandColour;
              const offset = (j - (m - 1) / 2) * strandSpacing;
              const offsetPts: Array<[number, number]> = new Array(pts.length);
              for (let k = 0; k < pts.length; k++) {
                offsetPts[k] = [
                  pts[k][0] + normals[k][0] * offset,
                  pts[k][1] + normals[k][1] * offset,
                ];
              }
              let batch = multiColorBatches.get(colour);
              if (!batch) {
                batch = [];
                multiColorBatches.set(colour, batch);
              }
              batch.push(offsetPts);
            }
          }
        }

        // Stroke single-operator corridors
        ctx.lineWidth = singleLineWidth;
        for (const [colour, polylines] of singleColorBatches.entries()) {
          ctx.strokeStyle = colour;
          ctx.beginPath();
          for (let p = 0; p < polylines.length; p++) {
            const pts = polylines[p];
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let k = 1; k < pts.length; k++) {
              ctx.lineTo(pts[k][0], pts[k][1]);
            }
          }
          ctx.stroke();
        }

        // Stroke shared multi-operator parallel corridors
        ctx.lineWidth = multiStrandWidth;
        for (const [colour, polylines] of multiColorBatches.entries()) {
          ctx.strokeStyle = colour;
          ctx.beginPath();
          for (let p = 0; p < polylines.length; p++) {
            const pts = polylines[p];
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let k = 1; k < pts.length; k++) {
              ctx.lineTo(pts[k][0], pts[k][1]);
            }
          }
          ctx.stroke();
        }

        // PASS 3: Selected corridor highlight
        if (selectedChains.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = singleLineWidth + 3.5;
          ctx.shadowColor = '#06b6d4';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          for (let i = 0; i < selectedChains.length; i++) {
            const pts = selectedChains[i].pts;
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let k = 1; k < pts.length; k++) {
              ctx.lineTo(pts[k][0], pts[k][1]);
            }
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      onRemove() {
        for (const l of this.listeners) {
          google.maps.event.removeListener(l);
        }
        this.listeners = [];
        if (canvas && canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        canvas = null;
        canvasRef.current = null;
      }
    }

    const overlay = new UkOperatorsCanvasOverlay();
    overlayRef.current = overlay;
    overlay.setMap(map);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib, graph, variantsMap]);

  // Request redraw when props change
  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.draw();
    }
  }, [visible, basemapMode, selectedOperatorCodes, selectedCorridorId]);

  return null;
};
