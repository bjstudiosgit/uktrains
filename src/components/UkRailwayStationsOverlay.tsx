import React, { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import type { BasemapMode } from '../lib/layerPreferences';
import {
  fetchUkRailwayStations,
  type UkRailwayStation,
  type UkStationsDataset,
} from '../lib/ukRailClient';

export interface UkRailwayStationsOverlayProps {
  visible: boolean;
  basemapMode: BasemapMode;
  selectedStation: UkRailwayStation | null;
  onSelectStation: (station: UkRailwayStation | null) => void;
  onDatasetLoaded?: (dataset: UkStationsDataset) => void;
}

export const UkRailwayStationsOverlay: React.FC<UkRailwayStationsOverlayProps> = ({
  visible,
  basemapMode,
  selectedStation,
  onSelectStation,
  onDatasetLoaded,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const propsRef = useRef({
    visible,
    basemapMode,
    selectedStation,
    onSelectStation,
    onDatasetLoaded,
  });
  propsRef.current = {
    visible,
    basemapMode,
    selectedStation,
    onSelectStation,
    onDatasetLoaded,
  };

  const stationsRef = useRef<UkRailwayStation[]>([]);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const mountedRef = useRef(true);

  // Load national railway stations dataset once
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    fetchUkRailwayStations()
      .then((data) => {
        if (cancelled || !mountedRef.current) return;
        stationsRef.current = data.stations;
        propsRef.current.onDatasetLoaded?.(data);
        if (overlayRef.current) {
          overlayRef.current.draw();
        }
      })
      .catch((err) => {
        console.error('Failed to load national railway stations:', err);
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, []);

  // Mount Canvas 2D OverlayView once map is ready
  useEffect(() => {
    if (!map || !mapsLib) return;

    let canvas: HTMLCanvasElement | null = null;
    let rafId: number | null = null;

    const triggerDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        overlay.draw();
      });
    };

    const OverlayBase = mapsLib.OverlayView ?? google.maps.OverlayView;

    class UkStationsCanvasOverlay extends OverlayBase {
      onAdd() {
        canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.pointerEvents = 'none';
        canvas.style.zIndex = '13'; // Cleanly above railway tracks (zIndex 10-12)
        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(canvas);
        triggerDraw();
      }

      draw() {
        if (!canvas) return;
        const { visible: isVisible, basemapMode: baseMode, selectedStation: selStation } =
          propsRef.current;

        const allStations = stationsRef.current;
        if (!isVisible || allStations.length === 0) {
          const ctx = canvas.getContext('2d');
          if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
          canvas.style.display = 'none';
          return;
        }

        const projection = this.getProjection();
        const mapBounds = map?.getBounds();
        if (!projection || !mapBounds) return;

        const ne = mapBounds.getNorthEast();
        const sw = mapBounds.getSouthWest();
        const north = ne.lat();
        const south = sw.lat();
        const east = ne.lng();
        const west = sw.lng();

        const topLeftPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(north, west));
        const bottomRightPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(south, east));
        if (!topLeftPx || !bottomRightPx) return;

        const cssLeft = topLeftPx.x;
        const cssTop = topLeftPx.y;
        const cssWidth = Math.max(1, Math.round(bottomRightPx.x - topLeftPx.x));
        const cssHeight = Math.max(1, Math.round(bottomRightPx.y - topLeftPx.y));

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const maxSide = Math.max(cssWidth, cssHeight);
        const renderScale =
          maxSide * dpr > 2400 ? 2400 / maxSide : dpr;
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

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.clearRect(0, 0, cssWidth, cssHeight);

        const zoom = map?.getZoom() ?? 6;
        const isSatellite = baseMode === 'satellite';

        // Filter stations in current viewport (with generous margin)
        const inViewport = allStations.filter((st) => {
          return st.lat >= south - 0.05 && st.lat <= north + 0.05 && st.lng >= west - 0.05 && st.lng <= east + 0.05;
        });

        // Sizing calibrated to reduce excessive marker size and overlap at UK overview
        const radius = zoom < 8 ? 3.0 : zoom < 10 ? 3.8 : zoom < 12 ? 4.8 : 6.0;
        const showLabels = zoom >= 9.2;
        const labelBoxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];

        // Sort stations: Selected station always first, then by passenger entries & exits desc
        const sortedForLabels = [...inViewport].sort((a, b) => {
          if (selStation?.crs === a.crs) return -1;
          if (selStation?.crs === b.crs) return 1;
          return (b.annualEntriesExits ?? 0) - (a.annualEntriesExits ?? 0);
        });

        const STATION_CRIMSON = '#9f1239'; // Consistent national railway crimson

        // Draw station pins
        for (const st of inViewport) {
          const pt = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
          if (!pt) continue;

          const lx = pt.x - topLeftPx.x;
          const ly = pt.y - topLeftPx.y;

          const isSelected = selStation && selStation.crs === st.crs;
          const r = isSelected ? radius + 2.0 : radius;

          // Outer casing halo
          ctx.beginPath();
          ctx.arc(lx, ly, r + (isSatellite ? 1.6 : 1.3), 0, Math.PI * 2);
          ctx.fillStyle = isSatellite ? '#0f172a' : '#ffffff';
          ctx.fill();

          // Crimson station roundel
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fillStyle = isSelected ? '#be123c' : STATION_CRIMSON;
          ctx.fill();

          // Distinct railway station symbol (white crossbar / rail track icon)
          if (r >= 4.5) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(lx - r * 0.55, ly - 0.75, r * 1.1, 1.5);
            ctx.fillRect(lx - r * 0.35, ly - r * 0.5, 1.3, r);
            ctx.fillRect(lx + r * 0.35 - 1.3, ly - r * 0.5, 1.3, r);
          } else if (r >= 3.5) {
            ctx.beginPath();
            ctx.arc(lx, ly, r * 0.38, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
          }

          // Active pulse & dual highlight on selected station
          if (isSelected) {
            ctx.save();
            // Cyan outer ring
            ctx.beginPath();
            ctx.arc(lx, ly, r + 4.5, 0, Math.PI * 2);
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 2.2;
            ctx.stroke();

            // Amber dashed beacon
            ctx.beginPath();
            ctx.arc(lx, ly, r + 7.5, 0, Math.PI * 2);
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Draw collision-checked labels when zoomed in
        if (showLabels) {
          ctx.font = '600 10px Inter, system-ui, sans-serif';
          ctx.textBaseline = 'middle';

          for (const st of sortedForLabels) {
            const pt = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
            if (!pt) continue;

            const lx = pt.x - topLeftPx.x;
            const ly = pt.y - topLeftPx.y;

            const isSelected = selStation && selStation.crs === st.crs;

            // At lower zoom levels, only show major hubs unless selected
            if (!isSelected) {
              if (zoom < 10.5 && (st.annualEntriesExits ?? 0) < 2500000) {
                continue;
              }
              if (zoom < 11.5 && (st.annualEntriesExits ?? 0) < 400000) {
                continue;
              }
            }

            const labelText = st.name;
            const metrics = ctx.measureText(labelText);
            const textW = metrics.width;
            const textH = 12;

            const r = isSelected ? radius + 2.0 : radius;
            const labelX = lx + r + 4;
            const labelY = ly;

            const box = {
              minX: labelX - 3,
              minY: labelY - textH / 2 - 2,
              maxX: labelX + textW + 5,
              maxY: labelY + textH / 2 + 2,
            };

            // Check collision with already placed labels (unless selected, which takes precedence)
            let overlaps = false;
            for (const b of labelBoxes) {
              if (
                !(
                  box.maxX < b.minX ||
                  box.minX > b.maxX ||
                  box.maxY < b.minY ||
                  box.minY > b.maxY
                )
              ) {
                overlaps = true;
                break;
              }
            }

            if (!overlaps || isSelected) {
              if (!overlaps) labelBoxes.push(box);

              // Background pill halo
              ctx.fillStyle = isSelected
                ? isSatellite
                  ? 'rgba(6, 182, 212, 0.95)'
                  : '#0891b2'
                : isSatellite
                  ? 'rgba(15, 23, 42, 0.90)'
                  : 'rgba(255, 255, 255, 0.96)';

              ctx.beginPath();
              ctx.roundRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY, 3);
              ctx.fill();

              // Border outline
              ctx.strokeStyle = isSelected
                ? '#ffffff'
                : isSatellite
                  ? 'rgba(255, 255, 255, 0.25)'
                  : 'rgba(203, 213, 225, 0.9)';
              ctx.lineWidth = isSelected ? 1.2 : 0.8;
              ctx.stroke();

              // Label text
              ctx.fillStyle = isSelected
                ? '#ffffff'
                : isSatellite
                  ? '#f8fafc'
                  : '#0f172a';
              ctx.fillText(labelText, labelX + 1, labelY);
            }
          }
        }
      }

      onRemove() {
        if (canvas && canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        canvas = null;
      }
    }

    const overlay = new UkStationsCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    const idleListener = map.addListener('idle', triggerDraw);
    const zoomListener = map.addListener('zoom_changed', triggerDraw);
    const boundsListener = map.addListener('bounds_changed', triggerDraw);
    const tilesListener = map.addListener('tilesloaded', triggerDraw);
    const dragListener = map.addListener('drag', triggerDraw);

    // Click hit testing
    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      const { visible: isVisible, onSelectStation: onSel } = propsRef.current;
      if (!isVisible || !e.latLng) return;

      const projection = overlay.getProjection();
      if (!projection) return;

      const clickPx = projection.fromLatLngToDivPixel(e.latLng);
      if (!clickPx) return;

      const clickLat = e.latLng.lat();
      const clickLng = e.latLng.lng();

      const allStations = stationsRef.current;
      let bestStation: UkRailwayStation | null = null;
      let bestDistSq = 256; // 16 px hit radius squared

      for (const st of allStations) {
        if (Math.abs(st.lat - clickLat) > 0.04 || Math.abs(st.lng - clickLng) > 0.06) continue;

        const stPx = projection.fromLatLngToDivPixel(new google.maps.LatLng(st.lat, st.lng));
        if (!stPx) continue;

        const dx = clickPx.x - stPx.x;
        const dy = clickPx.y - stPx.y;
        const distSq = dx * dx + dy * dy;

        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestStation = st;
        }
      }

      if (bestStation) {
        onSel(bestStation);
      }
    });

    return () => {
      google.maps.event.removeListener(idleListener);
      google.maps.event.removeListener(zoomListener);
      google.maps.event.removeListener(boundsListener);
      google.maps.event.removeListener(tilesListener);
      google.maps.event.removeListener(dragListener);
      google.maps.event.removeListener(clickListener);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, mapsLib]);

  // Re-draw when visibility, basemapMode, or selectedStation changes
  useEffect(() => {
    if (overlayRef.current) {
      overlayRef.current.draw();
    }
  }, [visible, basemapMode, selectedStation]);

  return null;
};
