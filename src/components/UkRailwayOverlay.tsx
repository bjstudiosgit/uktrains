import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import type { BasemapMode } from '../lib/layerPreferences';
import {
  fetchUkRailManifest,
  fetchUkRailOverview,
  fetchUkRailTile,
  getCachedUkRailOverview,
  getCachedUkRailTile,
  UK_RAIL_LAYER_MAP,
  type UkRailLayerId,
  type UkRailManifest,
  type UkRailOverviewBundle,
  type UkRailSegmentRecord,
  type UkRailVisibilityState,
} from '../lib/ukRailClient';

export interface UkRailwayOverlayProps {
  visibility: UkRailVisibilityState;
  basemapMode: BasemapMode;
  selectedSegment: UkRailSegmentRecord | null;
  onSelectSegment: (segment: UkRailSegmentRecord | null) => void;
  onManifestLoaded?: (manifest: UkRailManifest) => void;
  onLoadingChange?: (loadingLayers: UkRailLayerId[]) => void;
}

const LAYER_DRAW_ORDER: readonly UkRailLayerId[] = [
  'sidings',
  'other',
  'freight',
  'heritage',
  'branch',
  'main',
];

const MAX_CANVAS_PIXEL_SIDE = 2400;
const STROKE_BATCH_SIZE = 2000;
const TILE_ZOOM_THRESHOLD = 9.0;

const PI_OVER_4 = 0.7853981633974483;
const DEG_TO_HALF_RAD = 0.008726646259971648;

function inlineMercY(lat: number): number {
  return Math.log(Math.tan(PI_OVER_4 + lat * DEG_TO_HALF_RAD));
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

function getStrokeWidth(cls: UkRailLayerId, zoom: number): number {
  if (zoom < 7) {
    if (cls === 'main') return 1.85;
    if (cls === 'branch') return 1.3;
    if (cls === 'sidings') return 0.85;
    return 1.25;
  }
  if (zoom < 10) {
    if (cls === 'main') return 2.4;
    if (cls === 'branch') return 1.75;
    if (cls === 'sidings') return 1.05;
    return 1.55;
  }
  if (zoom < 13) {
    if (cls === 'main') return 3.1;
    if (cls === 'branch') return 2.25;
    if (cls === 'heritage') return 2.2;
    if (cls === 'freight') return 2.1;
    if (cls === 'other') return 1.85;
    return 1.35;
  }
  if (cls === 'main') return 3.9;
  if (cls === 'branch') return 2.85;
  if (cls === 'heritage') return 2.75;
  if (cls === 'freight') return 2.65;
  if (cls === 'other') return 2.25;
  return 1.7;
}

export const UkRailwayOverlay: React.FC<UkRailwayOverlayProps> = ({
  visibility,
  basemapMode,
  selectedSegment,
  onSelectSegment,
  onManifestLoaded,
  onLoadingChange,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const propsRef = useRef({
    visibility,
    basemapMode,
    selectedSegment,
    onSelectSegment,
    onManifestLoaded,
    onLoadingChange,
  });
  propsRef.current = {
    visibility,
    basemapMode,
    selectedSegment,
    onSelectSegment,
    onManifestLoaded,
    onLoadingChange,
  };

  const manifestRef = useRef<UkRailManifest | null>(null);
  const overviewsRef = useRef<Partial<Record<UkRailLayerId, UkRailOverviewBundle>>>({});
  const inflightOverviewsRef = useRef<Set<UkRailLayerId>>(new Set());
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const renderedSegmentsRef = useRef<UkRailSegmentRecord[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const notifyLoading = () => {
    if (!mountedRef.current) return;
    propsRef.current.onLoadingChange?.(Array.from(inflightOverviewsRef.current));
  };

  // Always load lightweight manifest once so Coverage & subtitles reflect real UK counts
  useEffect(() => {
    fetchUkRailManifest()
      .then((m) => {
        if (!mountedRef.current) return;
        manifestRef.current = m;
        propsRef.current.onManifestLoaded?.(m);
        overlayRef.current?.draw();
      })
      .catch((err) => {
        console.warn('UK rail manifest fetch failed:', err);
      });
  }, []);

  // Fetch overview bundle ONLY for layers enabled by the user.
  // Never cancel in-flight fetches on subsequent toggle clicks so rapid toggling never discards results.
  const visMain = visibility.main;
  const visBranch = visibility.branch;
  const visFreight = visibility.freight;
  const visSidings = visibility.sidings;
  const visHeritage = visibility.heritage;
  const visOther = visibility.other;

  useEffect(() => {
    const activeFlags: Record<UkRailLayerId, boolean> = {
      main: visMain,
      branch: visBranch,
      freight: visFreight,
      sidings: visSidings,
      heritage: visHeritage,
      other: visOther,
    };

    for (const cls of LAYER_DRAW_ORDER) {
      if (!activeFlags[cls]) continue;
      if (overviewsRef.current[cls]) continue;

      const cached = getCachedUkRailOverview(cls);
      if (cached) {
        overviewsRef.current[cls] = cached;
        overlayRef.current?.draw();
        continue;
      }

      if (inflightOverviewsRef.current.has(cls)) continue;
      inflightOverviewsRef.current.add(cls);
      notifyLoading();

      fetchUkRailOverview(cls)
        .then((bundle) => {
          inflightOverviewsRef.current.delete(cls);
          if (!mountedRef.current) return;
          overviewsRef.current[cls] = bundle;
          notifyLoading();
          overlayRef.current?.draw();
        })
        .catch((err) => {
          inflightOverviewsRef.current.delete(cls);
          console.warn(`UK rail overview fetch failed (${cls}):`, err);
          notifyLoading();
        });
    }
  }, [visMain, visBranch, visFreight, visSidings, visHeritage, visOther]);

  // Mount Canvas 2D OverlayView once map & maps library are ready
  useEffect(() => {
    if (!map || !mapsLib) return;

    let canvas: HTMLCanvasElement | null = null;
    let rafId: number | null = null;
    const inflightTiles = new Set<string>();

    const triggerDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        overlay.draw();
      });
    };

    const OverlayBase = mapsLib.OverlayView ?? google.maps.OverlayView;

    class UkRailCanvasOverlay extends OverlayBase {
      onAdd() {
        const el = document.createElement('canvas');
        el.style.position = 'absolute';
        el.style.top = '0';
        el.style.left = '0';
        el.style.pointerEvents = 'none';
        el.style.zIndex = '10';
        el.setAttribute('aria-hidden', 'true');
        canvas = el;
        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(el);
        triggerDraw();
      }

      draw() {
        if (!canvas) return;

        const {
          visibility: vis,
          basemapMode: baseMode,
          selectedSegment: selSeg,
        } = propsRef.current;

        const enabledLayers = LAYER_DRAW_ORDER.filter((cls) => vis[cls]);
        if (enabledLayers.length === 0) {
          renderedSegmentsRef.current = [];
          const ctx = canvas.getContext('2d');
          if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.style.display = 'none';
          return;
        }

        const projection = this.getProjection();
        const mapBounds = map.getBounds();
        const zoom = map.getZoom();
        if (!projection || !mapBounds || typeof zoom !== 'number') return;

        const ne = mapBounds.getNorthEast();
        const sw = mapBounds.getSouthWest();
        const rawLatSpan = Math.max(0.01, ne.lat() - sw.lat());
        const rawLngSpan = ne.lng() > sw.lng() ? ne.lng() - sw.lng() : 358;
        const padLat = rawLatSpan * 0.2;
        const padLng = rawLngSpan * 0.2;

        const north = Math.min(84, ne.lat() + padLat);
        const south = Math.max(-84, sw.lat() - padLat);
        let east = ne.lng() > sw.lng() ? Math.min(179, ne.lng() + padLng) : 179;
        let west = ne.lng() > sw.lng() ? Math.max(-179, sw.lng() - padLng) : -179;
        if (east <= west) {
          west = -179;
          east = 179;
        }

        const topLeftPx = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(north, west)
        );
        const bottomRightPx = projection.fromLatLngToDivPixel(
          new google.maps.LatLng(south, east)
        );
        if (!topLeftPx || !bottomRightPx) return;

        const cssWidth = Math.ceil(bottomRightPx.x - topLeftPx.x);
        const cssHeight = Math.ceil(bottomRightPx.y - topLeftPx.y);
        if (cssWidth <= 2 || cssHeight <= 2) {
          canvas.style.display = 'none';
          return;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const maxSide = Math.max(cssWidth, cssHeight);
        const renderScale =
          maxSide * dpr > MAX_CANVAS_PIXEL_SIDE
            ? MAX_CANVAS_PIXEL_SIDE / maxSide
            : dpr;

        const pixelW = Math.max(1, Math.round(cssWidth * renderScale));
        const pixelH = Math.max(1, Math.round(cssHeight * renderScale));

        canvas.style.display = 'block';
        canvas.style.left = `${topLeftPx.x}px`;
        canvas.style.top = `${topLeftPx.y}px`;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        if (canvas.width !== pixelW || canvas.height !== pixelH) {
          canvas.width = pixelW;
          canvas.height = pixelH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.clearRect(0, 0, cssWidth, cssHeight);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Fast linear Web Mercator projection coefficients relative to topLeftPx
        const lngSpan = east - west || 1e-9;
        const scaleX = (bottomRightPx.x - topLeftPx.x) / lngSpan;
        const mercNorth = inlineMercY(north);
        const mercSouth = inlineMercY(south);
        const mercSpan = mercNorth - mercSouth || 1e-9;
        const scaleY = (bottomRightPx.y - topLeftPx.y) / mercSpan;

        const inViewport = (seg: UkRailSegmentRecord): boolean => {
          const b = seg.bounds;
          return !(
            b.maxLat < south ||
            b.minLat > north ||
            b.maxLng < west ||
            b.minLng > east
          );
        };

        // Gather segments by class without duplicate OSM IDs
        const byClass: Record<UkRailLayerId, UkRailSegmentRecord[]> = {
          main: [],
          branch: [],
          freight: [],
          sidings: [],
          heritage: [],
          other: [],
        };
        const seenIds = new Set<number>();

        const manifest = manifestRef.current;
        const useDetailedTiles = zoom >= TILE_ZOOM_THRESHOLD && manifest !== null;
        let allViewportTilesCached = true;

        if (useDetailedTiles && manifest) {
          const intersectingTiles = manifest.tiles.filter((t) => {
            const b = t.bounds;
            if (b.maxLat < south || b.minLat > north || b.maxLng < west || b.minLng > east) {
              return false;
            }
            return enabledLayers.some((cls) => (t.countsByClass[cls] ?? 0) > 0);
          });

          for (const tileMeta of intersectingTiles) {
            const cached = getCachedUkRailTile(tileMeta.key);
            if (cached) {
              for (const seg of cached.segments) {
                if (!vis[seg.cls]) continue;
                if (seenIds.has(seg.id)) continue;
                if (!inViewport(seg)) continue;
                seenIds.add(seg.id);
                byClass[seg.cls].push(seg);
              }
            } else {
              allViewportTilesCached = false;
              if (!inflightTiles.has(tileMeta.key)) {
                inflightTiles.add(tileMeta.key);
                fetchUkRailTile(tileMeta)
                  .then(() => {
                    inflightTiles.delete(tileMeta.key);
                    if (mountedRef.current) triggerDraw();
                  })
                  .catch(() => {
                    inflightTiles.delete(tileMeta.key);
                  });
              }
            }
          }
        }

        // Fill from cached overviews when zoom < threshold OR while full-res tiles load
        if (!useDetailedTiles || !allViewportTilesCached) {
          for (const cls of enabledLayers) {
            const ov = overviewsRef.current[cls] ?? getCachedUkRailOverview(cls);
            if (!ov) continue;
            if (!overviewsRef.current[cls]) {
              overviewsRef.current[cls] = ov;
            }
            for (const seg of ov.segments) {
              if (seenIds.has(seg.id)) continue;
              if (!inViewport(seg)) continue;
              seenIds.add(seg.id);
              byClass[cls].push(seg);
            }
          }
        }

        const drawnFlat: UkRailSegmentRecord[] = [];
        const isSatellite = baseMode === 'satellite';

        const strokeSegmentsBatched = (
          segs: UkRailSegmentRecord[],
          recordDrawn: boolean
        ) => {
          let batchCount = 0;
          ctx.beginPath();
          for (const seg of segs) {
            if (recordDrawn) drawnFlat.push(seg);
            const path = seg.path;
            if (path.length < 2) continue;
            for (let i = 0; i < path.length; i++) {
              const lx = (path[i][1] - west) * scaleX;
              const ly = (mercNorth - inlineMercY(path[i][0])) * scaleY;
              if (i === 0) ctx.moveTo(lx, ly);
              else ctx.lineTo(lx, ly);
            }
            batchCount += 1;
            if (batchCount >= STROKE_BATCH_SIZE) {
              ctx.stroke();
              ctx.beginPath();
              batchCount = 0;
            }
          }
          if (batchCount > 0) {
            ctx.stroke();
          }
        };

        for (const cls of enabledLayers) {
          const segs = byClass[cls];
          if (segs.length === 0) continue;

          const colour = UK_RAIL_LAYER_MAP[cls].colour;
          const width = getStrokeWidth(cls, zoom);
          const isHeritage = cls === 'heritage';

          // Subtle dark backing only on satellite imagery so dark lines remain legible without white outline clutter
          if (isSatellite) {
            ctx.save();
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.lineWidth = width + 1.6;
            ctx.globalAlpha = cls === 'sidings' ? 0.5 : 0.85;
            if (isHeritage) {
              ctx.setLineDash([7, 4.5]);
            } else {
              ctx.setLineDash([]);
            }
            strokeSegmentsBatched(segs, false);
            ctx.restore();
          }

          ctx.save();
          ctx.strokeStyle = colour;
          ctx.lineWidth = width;
          if (isHeritage) {
            ctx.setLineDash([7, 4.5]);
          } else {
            ctx.setLineDash([]);
          }
          ctx.globalAlpha =
            cls === 'sidings'
              ? zoom >= 11
                ? 0.85
                : 0.72
              : cls === 'other'
                ? 0.90
                : 0.96;
          strokeSegmentsBatched(segs, true);
          ctx.restore();
        }

        // Highlight selected segment cleanly on top without shifting map centre/zoom
        if (selSeg && vis[selSeg.cls]) {
          const activeSel = drawnFlat.find((s) => s.id === selSeg.id) ?? selSeg;
          if (inViewport(activeSel) && activeSel.path.length >= 2) {
            const clsColour = UK_RAIL_LAYER_MAP[activeSel.cls].colour;
            const selW = Math.max(4.8, getStrokeWidth(activeSel.cls, zoom) + 2.2);

            const traceSelected = () => {
              ctx.beginPath();
              for (let i = 0; i < activeSel.path.length; i++) {
                const lx = (activeSel.path[i][1] - west) * scaleX;
                const ly = (mercNorth - inlineMercY(activeSel.path[i][0])) * scaleY;
                if (i === 0) ctx.moveTo(lx, ly);
                else ctx.lineTo(lx, ly);
              }
            };

            ctx.save();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = selW + 3.4;
            ctx.globalAlpha = 0.98;
            traceSelected();
            ctx.stroke();

            ctx.strokeStyle = clsColour;
            ctx.lineWidth = selW;
            ctx.globalAlpha = 1;
            traceSelected();
            ctx.stroke();

            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 4]);
            traceSelected();
            ctx.stroke();
            ctx.restore();
          }
        }

        renderedSegmentsRef.current = drawnFlat;
      }

      onRemove() {
        if (canvas && canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        canvas = null;
      }
    }

    const overlay = new UkRailCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;
    (window as unknown as Record<string, unknown>).__SELECT_UK_RAIL_SEGMENT__ = (
      seg: UkRailSegmentRecord | null
    ) => {
      propsRef.current.onSelectSegment(seg);
    };

    const idleListener = map.addListener('idle', triggerDraw);
    const zoomListener = map.addListener('zoom_changed', triggerDraw);
    const boundsListener = map.addListener('bounds_changed', triggerDraw);
    const tilesListener = map.addListener('tilesloaded', triggerDraw);
    const dragListener = map.addListener('drag', triggerDraw);

    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      const { visibility: vis, onSelectSegment: onSel } = propsRef.current;
      const anyVisible = LAYER_DRAW_ORDER.some((c) => vis[c]);
      if (!anyVisible || !e.latLng) return;
      const projection = overlay.getProjection();
      if (!projection) return;

      const clickPx = projection.fromLatLngToDivPixel(e.latLng);
      if (!clickPx) return;

      const clickLat = e.latLng.lat();
      const clickLng = e.latLng.lng();
      const zoom = map.getZoom() ?? 6;
      const degPad = Math.max(0.002, 0.08 / Math.pow(2, Math.max(0, zoom - 8)));
      const hitRadiusSq = 100; // 10 px

      let bestSeg: UkRailSegmentRecord | null = null;
      let bestScore = hitRadiusSq;

      const segs = renderedSegmentsRef.current;
      for (let idx = segs.length - 1; idx >= 0; idx--) {
        const seg = segs[idx];
        if (!vis[seg.cls]) continue;
        const b = seg.bounds;
        if (
          clickLat < b.minLat - degPad ||
          clickLat > b.maxLat + degPad ||
          clickLng < b.minLng - degPad ||
          clickLng > b.maxLng + degPad
        ) {
          continue;
        }

        let minSegDistSq = hitRadiusSq;
        const p = seg.path;
        for (let i = 1; i < p.length; i++) {
          const pA = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(p[i - 1][0], p[i - 1][1])
          );
          const pB = projection.fromLatLngToDivPixel(
            new google.maps.LatLng(p[i][0], p[i][1])
          );
          if (!pA || !pB) continue;
          const dSq = pointToSegmentDistSq(clickPx.x, clickPx.y, pA.x, pA.y, pB.x, pB.y);
          if (dSq < minSegDistSq) minSegDistSq = dSq;
        }

        if (minSegDistSq < bestScore) {
          bestScore = minSegDistSq;
          bestSeg = seg;
        }
      }

      if (bestSeg) {
        onSel(bestSeg);
      }
    });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      idleListener.remove();
      zoomListener.remove();
      boundsListener.remove();
      tilesListener.remove();
      dragListener.remove();
      clickListener.remove();
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [visibility, basemapMode, selectedSegment]);

  return null;
};
