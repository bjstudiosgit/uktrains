import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import type { BasemapMode } from '../lib/layerPreferences';
import {
  getCachedUkRoadsOverview,
  getUkRoadTileBounds,
  getUkRoadTileKeysForBounds,
  loadUkRoadsManifest,
  loadUkRoadsOverview,
  loadUkRoadsTile,
  UK_ROAD_CLASS_META,
  type UkRoadClassId,
  type UkRoadManifest,
  type UkRoadSegmentRecord,
} from '../lib/ukRoadsClient';

export type UkRoadVisibilityState = Record<UkRoadClassId, boolean>;

export interface UkRoadsOverlayProps {
  visibility: UkRoadVisibilityState;
  basemapMode: BasemapMode;
  selectedSegment: UkRoadSegmentRecord | null;
  onSelectSegment: (segment: UkRoadSegmentRecord | null) => void;
  onManifestLoaded?: (manifest: UkRoadManifest) => void;
  onLoadingChange?: (loadingLayers: UkRoadClassId[]) => void;
}

const LAYER_DRAW_ORDER: readonly UkRoadClassId[] = [
  'minor_roads',
  'b_roads',
  'a_roads',
  'motorways',
];

const MAX_CANVAS_PIXEL_SIDE = 2400;
const STROKE_BATCH_SIZE = 2000;
const MAX_CACHED_TILES = 64;

const DETAIL_TILE_MIN_ZOOM: Record<UkRoadClassId, number> = {
  motorways: 8.5,
  a_roads: 9.5,
  b_roads: 9.5,
  minor_roads: 11.5,
};

const MAX_VIEWPORT_TILES: Record<UkRoadClassId, number> = {
  motorways: 24,
  a_roads: 16,
  b_roads: 16,
  minor_roads: 20,
};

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

function getStrokeWidth(cls: UkRoadClassId, hw: string, zoom: number): number {
  const isLink = hw.endsWith('_link');
  if (zoom < 7) {
    if (cls === 'motorways') return isLink ? 1.4 : 2.1;
    if (cls === 'a_roads') return 1.35;
    if (cls === 'b_roads') return 1.05;
    return 0.75;
  }
  if (zoom < 10) {
    if (cls === 'motorways') return isLink ? 1.8 : 2.8;
    if (cls === 'a_roads') return isLink ? 1.4 : 1.95;
    if (cls === 'b_roads') return 1.45;
    return 0.95;
  }
  if (zoom < 13) {
    if (cls === 'motorways') return isLink ? 2.3 : 3.6;
    if (cls === 'a_roads') return isLink ? 1.9 : 2.65;
    if (cls === 'b_roads') return isLink ? 1.55 : 2.05;
    return hw === 'tertiary' ? 1.45 : 1.1;
  }
  if (cls === 'motorways') return isLink ? 3.0 : 4.6;
  if (cls === 'a_roads') return isLink ? 2.5 : 3.5;
  if (cls === 'b_roads') return isLink ? 2.1 : 2.75;
  return hw === 'tertiary' ? 2.1 : 1.6;
}

export const UkRoadsOverlay: React.FC<UkRoadsOverlayProps> = ({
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

  const manifestRef = useRef<UkRoadManifest | null>(null);
  const overviewsRef = useRef<Partial<Record<UkRoadClassId, UkRoadSegmentRecord[]>>>({});
  const inflightOverviewsRef = useRef<Set<UkRoadClassId>>(new Set());
  const tileDataCacheRef = useRef<Map<string, UkRoadSegmentRecord[]>>(new Map());
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const renderedSegmentsRef = useRef<UkRoadSegmentRecord[]>([]);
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

  // Load UK road manifest once on mount
  useEffect(() => {
    loadUkRoadsManifest()
      .then((m) => {
        if (!mountedRef.current) return;
        manifestRef.current = m;
        propsRef.current.onManifestLoaded?.(m);
        overlayRef.current?.draw();
      })
      .catch((err) => {
        console.warn('UK roads manifest fetch failed:', err);
      });
  }, []);

  // Load national overview bundle for each enabled road layer.
  // Uses primitive boolean dependencies and never cancels in-flight fetches on re-render.
  const visMotorways = visibility.motorways;
  const visARoads = visibility.a_roads;
  const visBRoads = visibility.b_roads;
  const visMinorRoads = visibility.minor_roads;

  useEffect(() => {
    const activeFlags: Record<UkRoadClassId, boolean> = {
      motorways: visMotorways,
      a_roads: visARoads,
      b_roads: visBRoads,
      minor_roads: visMinorRoads,
    };

    for (const cls of LAYER_DRAW_ORDER) {
      if (!activeFlags[cls]) continue;
      if (overviewsRef.current[cls]) continue;

      const cached = getCachedUkRoadsOverview(cls);
      if (cached) {
        overviewsRef.current[cls] = cached;
        overlayRef.current?.draw();
        continue;
      }

      if (inflightOverviewsRef.current.has(cls)) continue;
      inflightOverviewsRef.current.add(cls);
      notifyLoading();

      loadUkRoadsOverview(cls)
        .then((segs) => {
          inflightOverviewsRef.current.delete(cls);
          if (!mountedRef.current) return;
          overviewsRef.current[cls] = segs;
          notifyLoading();
          overlayRef.current?.draw();
        })
        .catch((err) => {
          inflightOverviewsRef.current.delete(cls);
          console.warn(`UK roads overview fetch failed (${cls}):`, err);
          notifyLoading();
        });
    }
  }, [visMotorways, visARoads, visBRoads, visMinorRoads]);

  // Mount HTML5 Canvas OverlayView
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

    class UkRoadsCanvasOverlay extends OverlayBase {
      onAdd() {
        const el = document.createElement('canvas');
        el.style.position = 'absolute';
        el.style.top = '0';
        el.style.left = '0';
        el.style.pointerEvents = 'none';
        el.style.zIndex = '9';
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
        const padLat = rawLatSpan * 0.18;
        const padLng = rawLngSpan * 0.18;

        const north = Math.min(84, ne.lat() + padLat);
        const south = Math.max(-84, sw.lat() - padLat);
        let east = ne.lng() > sw.lng() ? Math.min(179, ne.lng() + padLng) : 179;
        let west = ne.lng() > sw.lng() ? Math.max(-179, sw.lng() - padLng) : -179;
        if (east <= west) {
          west = -179;
          east = 179;
        }

        const topLeftPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(north, west));
        const bottomRightPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(south, east));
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

        const inViewport = (seg: UkRoadSegmentRecord): boolean => {
          const [minLat, minLng, maxLat, maxLng] = seg.bbox;
          return !(maxLat < south || minLat > north || maxLng < west || minLng > east);
        };

        const byClass: Record<UkRoadClassId, UkRoadSegmentRecord[]> = {
          motorways: [],
          a_roads: [],
          b_roads: [],
          minor_roads: [],
        };

        const viewportBox = {
          minLat: sw.lat(),
          maxLat: ne.lat(),
          minLng: sw.lng(),
          maxLng: ne.lng(),
        };

        for (const cls of enabledLayers) {
          const seenIds = new Set<number>();
          const minTileZoom = DETAIL_TILE_MIN_ZOOM[cls];
          const tileKeys =
            zoom >= minTileZoom ? getUkRoadTileKeysForBounds(cls, viewportBox) : [];
          const useTiles =
            zoom >= minTileZoom &&
            tileKeys.length > 0 &&
            tileKeys.length <= MAX_VIEWPORT_TILES[cls];

          const loadedTileBounds: [number, number, number, number][] = [];
          let allTilesLoaded = useTiles;

          if (useTiles) {
            for (const tk of tileKeys) {
              const cacheKey = `${cls}/${tk}`;
              const cachedSegs = tileDataCacheRef.current.get(cacheKey);
              if (cachedSegs) {
                loadedTileBounds.push(getUkRoadTileBounds(cls, tk));
                for (const seg of cachedSegs) {
                  if (seenIds.has(seg.id)) continue;
                  if (!inViewport(seg)) continue;
                  seenIds.add(seg.id);
                  byClass[cls].push(seg);
                }
              } else {
                allTilesLoaded = false;
                if (!inflightTiles.has(cacheKey)) {
                  inflightTiles.add(cacheKey);
                  loadUkRoadsTile(cls, tk)
                    .then((segs) => {
                      const cache = tileDataCacheRef.current;
                      cache.set(cacheKey, segs);
                      if (cache.size > MAX_CACHED_TILES) {
                        const oldestKey = cache.keys().next().value;
                        if (oldestKey !== undefined) cache.delete(oldestKey);
                      }
                      inflightTiles.delete(cacheKey);
                      if (mountedRef.current) triggerDraw();
                    })
                    .catch(() => {
                      inflightTiles.delete(cacheKey);
                    });
                }
              }
            }
          }

          // Always render overview segments when zoomed out OR for any viewport area whose detailed tile is still loading
          if (!useTiles || !allTilesLoaded) {
            const ov = overviewsRef.current[cls] ?? getCachedUkRoadsOverview(cls);
            if (ov) {
              if (!overviewsRef.current[cls]) {
                overviewsRef.current[cls] = ov;
              }
              for (const seg of ov) {
                if (seenIds.has(seg.id)) continue;
                if (!inViewport(seg)) continue;
                if (loadedTileBounds.length > 0) {
                  const mid = seg.coords[seg.coords.length >> 1];
                  if (mid) {
                    const [mLat, mLng] = mid;
                    const coveredByLoadedTile = loadedTileBounds.some(
                      ([bMinLat, bMinLng, bMaxLat, bMaxLng]) =>
                        mLat >= bMinLat && mLat <= bMaxLat && mLng >= bMinLng && mLng <= bMaxLng
                    );
                    if (coveredByLoadedTile) continue;
                  }
                }
                seenIds.add(seg.id);
                byClass[cls].push(seg);
              }
            }
          }
        }

        const drawnFlat: UkRoadSegmentRecord[] = [];
        const isSatellite = baseMode === 'satellite';

        const strokeRoadSegmentsBatched = (
          segs: UkRoadSegmentRecord[],
          recordDrawn: boolean
        ) => {
          let batchCount = 0;
          ctx.beginPath();
          for (const seg of segs) {
            if (recordDrawn) drawnFlat.push(seg);
            const pts = seg.coords;
            if (pts.length < 2) continue;
            for (let i = 0; i < pts.length; i++) {
              const lx = (pts[i][1] - west) * scaleX;
              const ly = (mercNorth - inlineMercY(pts[i][0])) * scaleY;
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

          const meta = UK_ROAD_CLASS_META[cls];
          const baseWidth = getStrokeWidth(cls, cls, zoom);

          if (isSatellite || cls === 'motorways' || cls === 'a_roads') {
            ctx.save();
            ctx.strokeStyle = isSatellite
              ? 'rgba(15, 23, 42, 0.78)'
              : cls === 'motorways'
                ? 'rgba(12, 74, 110, 0.35)'
                : 'rgba(5, 46, 22, 0.28)';
            ctx.lineWidth = baseWidth + (isSatellite ? 1.5 : 1.1);
            ctx.globalAlpha = cls === 'minor_roads' ? 0.55 : 0.85;
            strokeRoadSegmentsBatched(segs, false);
            ctx.restore();
          }

          ctx.save();
          ctx.strokeStyle = meta.colour;
          ctx.lineWidth = baseWidth;
          ctx.globalAlpha =
            cls === 'minor_roads'
              ? zoom >= 12
                ? 0.86
                : 0.72
              : cls === 'b_roads'
                ? 0.92
                : 0.97;
          strokeRoadSegmentsBatched(segs, true);
          ctx.restore();
        }

        // Highlight selected road segment on top without changing map camera position
        if (selSeg && vis[selSeg.cls]) {
          const activeSel = drawnFlat.find((s) => s.id === selSeg.id) ?? selSeg;
          if (inViewport(activeSel) && activeSel.coords.length >= 2) {
            const clsColour = UK_ROAD_CLASS_META[activeSel.cls].colour;
            const selW = Math.max(5.0, getStrokeWidth(activeSel.cls, activeSel.hw, zoom) + 2.4);

            const traceSelected = () => {
              ctx.beginPath();
              for (let i = 0; i < activeSel.coords.length; i++) {
                const lx = (activeSel.coords[i][1] - west) * scaleX;
                const ly = (mercNorth - inlineMercY(activeSel.coords[i][0])) * scaleY;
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

    const overlay = new UkRoadsCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;
    (window as unknown as Record<string, unknown>).__SELECT_UK_ROAD_SEGMENT__ = (
      seg: UkRoadSegmentRecord | null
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
      const degPad = Math.max(0.0015, 0.08 / Math.pow(2, Math.max(0, zoom - 8)));
      const hitRadiusSq = 121; // 11 px hit tolerance

      let bestSeg: UkRoadSegmentRecord | null = null;
      let bestScore = hitRadiusSq;

      const segs = renderedSegmentsRef.current;
      for (let idx = segs.length - 1; idx >= 0; idx--) {
        const seg = segs[idx];
        if (!vis[seg.cls]) continue;
        const [minLat, minLng, maxLat, maxLng] = seg.bbox;
        if (
          clickLat < minLat - degPad ||
          clickLat > maxLat + degPad ||
          clickLng < minLng - degPad ||
          clickLng > maxLng + degPad
        ) {
          continue;
        }

        let minSegDistSq = hitRadiusSq;
        const p = seg.coords;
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
