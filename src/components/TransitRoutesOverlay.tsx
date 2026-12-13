import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  getMetrolinkLineColor,
  getRailOperatorStyle,
  type TransitMode,
  type TransitRouteVariant,
  type TransitServiceRecord,
} from '../lib/transitTypes';

export interface TransitRoutesOverlayProps {
  busRoutesVisible: boolean;
  tramRoutesVisible: boolean;
  railRoutesVisible: boolean;
  filteredBusServices: readonly TransitServiceRecord[];
  filteredTramServices: readonly TransitServiceRecord[];
  filteredRailServices: readonly TransitServiceRecord[];
  selectedVariant: TransitRouteVariant | null;
  showFullRouteBeyondOldham: boolean;
  onSelectRouteVariant: (serviceId: string, variantId: string) => void;
}

const BUS_LINE_COLOR = '#0284c7'; // Transit Sky-Blue
const BUS_SELECTED_COLOR = '#0369a1';
const RAIL_TRACK_COLOR = '#334155'; // Classic dark rail steel

const MAX_CANVAS_CSS_PX = 2400;

interface RouteBbox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

interface DrawableRouteItem {
  serviceId: string;
  serviceCode: string;
  variantId: string;
  mode: TransitMode;
  segments: Array<Array<[number, number]>>;
  bbox: RouteBbox;
  isSelected: boolean;
}

function computeSegmentsBbox(segments: Array<Array<[number, number]>>): RouteBbox {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const seg of segments) {
    for (let i = 0; i < seg.length; i++) {
      const lat = seg[i][0];
      const lng = seg[i][1];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }
  return { minLat, maxLat, minLng, maxLng };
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

/**
 * Renders Oldham's published bus & Metrolink route networks smoothly on a Canvas 2D
 * Google Maps OverlayView (`overlayLayer`) — showing local Oldham sections by default,
 * highlighting the selected direction/variant with crisp white casing and directional
 * arrowheads, optionally extending beyond Oldham to the full destination, and supporting
 * direct map clicks on any drawn bus or tram route line.
 */
export const TransitRoutesOverlay: React.FC<TransitRoutesOverlayProps> = ({
  busRoutesVisible,
  tramRoutesVisible,
  railRoutesVisible,
  filteredBusServices,
  filteredTramServices,
  filteredRailServices,
  selectedVariant,
  showFullRouteBeyondOldham,
  onSelectRouteVariant,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const propsRef = useRef({
    busRoutesVisible,
    tramRoutesVisible,
    railRoutesVisible,
    filteredBusServices,
    filteredTramServices,
    filteredRailServices,
    selectedVariant,
    showFullRouteBeyondOldham,
    onSelectRouteVariant,
  });
  propsRef.current = {
    busRoutesVisible,
    tramRoutesVisible,
    railRoutesVisible,
    filteredBusServices,
    filteredTramServices,
    filteredRailServices,
    selectedVariant,
    showFullRouteBeyondOldham,
    onSelectRouteVariant,
  };

  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const drawablesRef = useRef<DrawableRouteItem[]>([]);

  useEffect(() => {
    if (!map || !mapsLib) return;

    let canvas: HTMLCanvasElement | null = null;
    let rafId: number | null = null;

    const buildDrawables = (): DrawableRouteItem[] => {
      const {
        busRoutesVisible: showBus,
        tramRoutesVisible: showTram,
        railRoutesVisible: showRail,
        filteredBusServices: busSvcs,
        filteredTramServices: tramSvcs,
        filteredRailServices: railSvcs,
        selectedVariant: selVar,
        showFullRouteBeyondOldham: showFull,
      } = propsRef.current;

      const items: DrawableRouteItem[] = [];

      // Background Greater Manchester Bee Network bus network:
      // draw the primary directional variants plus any significantly longer full-corridor variant per direction
      if (showBus) {
        for (const svc of busSvcs) {
          const pickedPrimaryDir = new Set<string>();
          const primaryStopCountByDir = new Map<string, number>();
          const pickedLongDir = new Set<string>();

          for (const v of svc.variants) {
            if (!v.hasPublishedGeometry) continue;
            const isSel = selVar?.variantId === v.variantId;
            const dir = v.directionId;
            if (!isSel) {
              if (!pickedPrimaryDir.has(dir)) {
                pickedPrimaryDir.add(dir);
                primaryStopCountByDir.set(dir, v.stops.length);
              } else if (
                !pickedLongDir.has(dir) &&
                v.stops.length >= Math.max(8, Math.round((primaryStopCountByDir.get(dir) ?? 0) * 1.25))
              ) {
                pickedLongDir.add(dir);
              } else {
                continue;
              }
            }
            const segs =
              showFull && v.fullPath.length >= 2
                ? [v.fullPath]
                : v.localSegments.length > 0
                  ? v.localSegments
                  : v.fullPath.length >= 2
                    ? [v.fullPath]
                    : [];
            if (segs.length === 0) continue;
            items.push({
              serviceId: svc.serviceId,
              serviceCode: svc.serviceCode,
              variantId: v.variantId,
              mode: 'bus',
              segments: segs,
              bbox: computeSegmentsBbox(segs),
              isSelected: isSel,
            });
          }
        }
      }

      // Background Greater Manchester National Rail corridors: cover every distinct station-to-station track edge
      // across all active TOCs without overdrawing hundreds of identical stopping-pattern variants
      if (showRail) {
        const coveredEdgesGlobal = new Set<string>();
        const singleOperatorMode = railSvcs.length === 1;
        for (const svc of railSvcs) {
          const coveredEdgesSvc = singleOperatorMode ? new Set<string>() : coveredEdgesGlobal;
          const withGeom = svc.variants.filter((v) => v.hasPublishedGeometry);
          const byCoverageDesc = [...withGeom].sort(
            (a, b) => b.stops.length - a.stops.length || b.tripCount - a.tripCount
          );

          for (const v of byCoverageDesc) {
            const isSel = selVar?.variantId === v.variantId;
            let addsNewTrackEdge = false;
            const edgeKeys: string[] = [];
            for (let i = 1; i < v.stops.length; i++) {
              const a = v.stops[i - 1].stopId;
              const b = v.stops[i].stopId;
              const key = a < b ? `${a}|${b}` : `${b}|${a}`;
              edgeKeys.push(key);
              if (!coveredEdgesSvc.has(key)) {
                addsNewTrackEdge = true;
              }
            }

            if (!isSel && !addsNewTrackEdge) continue;
            for (const key of edgeKeys) coveredEdgesSvc.add(key);

            const segs =
              (showFull || isSel) && v.fullPath.length >= 2
                ? [v.fullPath]
                : v.localSegments.length > 0
                  ? v.localSegments
                  : v.fullPath.length >= 2
                    ? [v.fullPath]
                    : [];
            if (segs.length === 0) continue;
            items.push({
              serviceId: svc.serviceId,
              serviceCode: svc.serviceCode,
              variantId: v.variantId,
              mode: 'train',
              segments: segs,
              bbox: computeSegmentsBbox(segs),
              isSelected: isSel,
            });
          }
        }
      }

      // Background Bee Network Metrolink lines: always draw the longest full-corridor variant per direction
      // plus any branch variant serving a terminus not yet covered on that line
      if (showTram) {
        for (const svc of tramSvcs) {
          const withGeom = svc.variants.filter((v) => v.hasPublishedGeometry);
          const byLengthDesc = [...withGeom].sort(
            (a, b) => b.stops.length - a.stops.length || b.tripCount - a.tripCount
          );
          const pickedDir = new Set<string>();
          const coveredTermini = new Set<string>();

          for (const v of byLengthDesc) {
            const isSel = selVar?.variantId === v.variantId;
            const origKey = v.stops[0]?.name ?? v.origin;
            const destKey = v.stops[v.stops.length - 1]?.name ?? v.destination;
            const coversNewTerminus =
              !coveredTermini.has(origKey) || !coveredTermini.has(destKey);

            if (!isSel && pickedDir.has(v.directionId) && !coversNewTerminus) continue;
            pickedDir.add(v.directionId);
            coveredTermini.add(origKey);
            coveredTermini.add(destKey);

            const segs =
              v.fullPath.length >= 2 ? [v.fullPath] : v.localSegments;
            if (segs.length === 0) continue;
            items.push({
              serviceId: svc.serviceId,
              serviceCode: svc.serviceCode,
              variantId: v.variantId,
              mode: 'tram',
              segments: segs,
              bbox: computeSegmentsBbox(segs),
              isSelected: isSel,
            });
          }
        }
      }

      // Always ensure the explicitly selected route variant renders even if its mode toggle was off or it's a secondary variant
      if (selVar && selVar.hasPublishedGeometry) {
        const alreadyIncluded = items.some((it) => it.variantId === selVar.variantId);
        if (!alreadyIncluded) {
          const segs =
            (selVar.mode === 'tram' || selVar.mode === 'train' || showFull) &&
            selVar.fullPath.length >= 2
              ? [selVar.fullPath]
              : selVar.localSegments.length > 0
                ? selVar.localSegments
                : selVar.fullPath.length >= 2
                  ? [selVar.fullPath]
                  : [];
          if (segs.length > 0) {
            items.push({
              serviceId: selVar.serviceId,
              serviceCode: selVar.serviceCode,
              variantId: selVar.variantId,
              mode: selVar.mode,
              segments: segs,
              bbox: computeSegmentsBbox(segs),
              isSelected: true,
            });
          }
        }
      }

      return items;
    };

    class RoutesCanvasOverlay extends google.maps.OverlayView {
      onAdd() {
        const el = document.createElement('canvas');
        el.style.position = 'absolute';
        el.style.pointerEvents = 'none';
        el.style.willChange = 'transform';
        el.setAttribute('aria-hidden', 'true');
        canvas = el;

        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(el);
      }

      draw() {
        if (!canvas) return;
        const drawables = buildDrawables();
        drawablesRef.current = drawables;

        if (drawables.length === 0) {
          canvas.style.display = 'none';
          return;
        }

        const projection = this.getProjection();
        const mapBounds = map.getBounds();
        const zoom = map.getZoom();
        if (!projection || !mapBounds || typeof zoom !== 'number') return;

        const ne = mapBounds.getNorthEast();
        const sw = mapBounds.getSouthWest();
        const padLat = (ne.lat() - sw.lat()) * 0.25;
        const padLng = (ne.lng() - sw.lng()) * 0.25;

        const north = Math.min(84, ne.lat() + padLat);
        const south = Math.max(-84, sw.lat() - padLat);
        const east = Math.min(179, ne.lng() + padLng);
        const west = Math.max(-179, sw.lng() - padLng);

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
          maxSide * dpr > MAX_CANVAS_CSS_PX * 1.5
            ? (MAX_CANVAS_CSS_PX * 1.5) / maxSide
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

        const hasSelection = Boolean(propsRef.current.selectedVariant);

        const drawSegments = (
          segments: Array<Array<[number, number]>>,
          strokeStyle: string,
          lineWidth: number,
          alpha: number,
          drawArrows = false,
          dashPattern?: number[]
        ) => {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          if (dashPattern && dashPattern.length > 0) {
            ctx.setLineDash(dashPattern);
            ctx.lineCap = 'butt';
          }

          for (const seg of segments) {
            if (seg.length < 2) continue;
            const projected: Array<{ x: number; y: number }> = [];
            ctx.beginPath();
            for (let i = 0; i < seg.length; i++) {
              const pt = projection.fromLatLngToDivPixel(
                new google.maps.LatLng(seg[i][0], seg[i][1])
              );
              if (!pt) continue;
              const lx = pt.x - topLeftPx.x;
              const ly = pt.y - topLeftPx.y;
              projected.push({ x: lx, y: ly });
              if (projected.length === 1) ctx.moveTo(lx, ly);
              else ctx.lineTo(lx, ly);
            }
            ctx.stroke();

            // Draw crisp white directional chevrons along the selected route so direction of travel is unmistakable
            if (drawArrows && projected.length >= 2) {
              let accum = 40;
              const spacing = 85;
              ctx.save();
              ctx.fillStyle = '#ffffff';
              ctx.strokeStyle = strokeStyle;
              ctx.lineWidth = 1.2;
              for (let i = 1; i < projected.length; i++) {
                const a = projected[i - 1];
                const b = projected[i];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.hypot(dx, dy);
                if (dist < 1) continue;
                accum += dist;
                if (accum >= spacing) {
                  accum = 0;
                  const mx = (a.x + b.x) / 2;
                  const my = (a.y + b.y) / 2;
                  const angle = Math.atan2(dy, dx);
                  ctx.save();
                  ctx.translate(mx, my);
                  ctx.rotate(angle);
                  ctx.beginPath();
                  ctx.moveTo(5.5, 0);
                  ctx.lineTo(-3.5, -4);
                  ctx.lineTo(-1.8, 0);
                  ctx.lineTo(-3.5, 4);
                  ctx.closePath();
                  ctx.fill();
                  ctx.stroke();
                  ctx.restore();
                }
              }
              ctx.restore();
            }
          }
          ctx.restore();
        };

        const itemInViewport = (item: DrawableRouteItem): boolean => {
          const b = item.bbox;
          return !(b.maxLat < south || b.minLat > north || b.maxLng < west || b.minLng > east);
        };

        // Pass 1: Background Greater Manchester Bee Network bus routes (zoom-adaptive weight & alpha)
        const busWidth = zoom >= 14.5 ? 2.6 : zoom >= 13 ? 2.15 : zoom >= 11.4 ? 1.75 : 1.25;
        const busAlpha = hasSelection
          ? zoom < 11.4
            ? 0.14
            : 0.22
          : zoom < 11.4
            ? 0.4
            : zoom < 13
              ? 0.52
              : 0.6;
        for (const item of drawables) {
          if (item.mode !== 'bus' || item.isSelected) continue;
          if (!itemInViewport(item)) continue;
          drawSegments(item.segments, BUS_LINE_COLOR, busWidth, busAlpha);
        }

        // Pass 1.5: Background National Rail corridors (classic steel-and-dash railway cartography,
        // or vivid operator colour when filtered to a single train operating company)
        const railWidth = zoom >= 14.5 ? 4.2 : zoom >= 12 ? 3.4 : 2.7;
        const singleRailOp = propsRef.current.filteredRailServices.length === 1;
        for (const item of drawables) {
          if (item.mode !== 'train' || item.isSelected) continue;
          if (!itemInViewport(item)) continue;
          const trackColor = singleRailOp
            ? getRailOperatorStyle(item.serviceCode).line
            : RAIL_TRACK_COLOR;
          drawSegments(item.segments, '#ffffff', railWidth + 2.2, hasSelection ? 0.3 : 0.84);
          drawSegments(item.segments, trackColor, railWidth, hasSelection ? 0.3 : 0.88);
          drawSegments(
            item.segments,
            '#ffffff',
            Math.max(1.1, railWidth * 0.42),
            hasSelection ? 0.25 : 0.82,
            false,
            [6, 6]
          );
        }

        // Pass 2: Background Bee Network Metrolink routes in official line colours with crisp white casing
        const tramWidth = zoom >= 14.5 ? 4.4 : zoom >= 12 ? 3.5 : 3.0;
        for (const item of drawables) {
          if (item.mode !== 'tram' || item.isSelected) continue;
          if (!itemInViewport(item)) continue;
          const palette = getMetrolinkLineColor(item.serviceCode);
          drawSegments(item.segments, '#ffffff', tramWidth + 2.4, hasSelection ? 0.35 : 0.88);
          drawSegments(item.segments, palette.line, tramWidth, hasSelection ? 0.35 : 0.92);
        }

        // Pass 3: Selected route variant on top with crisp casing + direction chevrons
        for (const item of drawables) {
          if (!item.isSelected) continue;
          if (!itemInViewport(item)) continue;
          const mainColor =
            item.mode === 'train'
              ? getRailOperatorStyle(item.serviceCode).selected
              : item.mode === 'tram'
                ? getMetrolinkLineColor(item.serviceCode).selected
                : BUS_SELECTED_COLOR;
          const selWidth = item.mode === 'train' ? 5.6 : item.mode === 'tram' ? 5.6 : 4.8;
          drawSegments(item.segments, '#ffffff', selWidth + 3.4, 0.96);
          drawSegments(item.segments, mainColor, selWidth, 1.0, true);
        }
      }

      onRemove() {
        if (canvas && canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        canvas = null;
      }
    }

    const overlay = new RoutesCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    const scheduleDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        overlay.draw();
      });
    };

    const idleListener = map.addListener('idle', scheduleDraw);
    const zoomListener = map.addListener('zoom_changed', scheduleDraw);

    // Hit-test clicks on the map against currently rendered bus, Metrolink & National Rail lines
    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      const {
        busRoutesVisible: showBus,
        tramRoutesVisible: showTram,
        railRoutesVisible: showRail,
      } = propsRef.current;
      if ((!showBus && !showTram && !showRail) || !e.latLng) return;
      const projection = overlay.getProjection();
      if (!projection) return;

      const clickPx = projection.fromLatLngToDivPixel(e.latLng);
      if (!clickPx) return;

      const clickLat = e.latLng.lat();
      const clickLng = e.latLng.lng();
      const zoom = map.getZoom() ?? 11;
      const degPad = Math.max(0.002, 0.08 / Math.pow(2, Math.max(0, zoom - 9)));

      const hitRadiusPx = 10;
      const hitRadiusSq = hitRadiusPx * hitRadiusPx;
      let bestItem: DrawableRouteItem | null = null;
      let bestDistSq = hitRadiusSq;

      // Prefer Metrolink slightly when overlapping at same pixel, else closest polyline segment
      for (const item of drawablesRef.current) {
        const b = item.bbox;
        if (
          clickLat < b.minLat - degPad ||
          clickLat > b.maxLat + degPad ||
          clickLng < b.minLng - degPad ||
          clickLng > b.maxLng + degPad
        ) {
          continue;
        }
        for (const seg of item.segments) {
          for (let i = 1; i < seg.length; i++) {
            const pA = projection.fromLatLngToDivPixel(
              new google.maps.LatLng(seg[i - 1][0], seg[i - 1][1])
            );
            const pB = projection.fromLatLngToDivPixel(
              new google.maps.LatLng(seg[i][0], seg[i][1])
            );
            if (!pA || !pB) continue;
            const dSq = pointToSegmentDistSq(clickPx.x, clickPx.y, pA.x, pA.y, pB.x, pB.y);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestItem = item;
            }
          }
        }
      }

      if (bestItem) {
        propsRef.current.onSelectRouteVariant(bestItem.serviceId, bestItem.variantId);
      }
    });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      idleListener.remove();
      zoomListener.remove();
      clickListener.remove();
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib]);

  useEffect(() => {
    overlayRef.current?.draw();
  }, [
    busRoutesVisible,
    tramRoutesVisible,
    railRoutesVisible,
    filteredBusServices,
    filteredTramServices,
    filteredRailServices,
    selectedVariant,
    showFullRouteBeyondOldham,
  ]);

  return null;
};
