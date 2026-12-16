import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  AttributionControl,
  FullscreenControl,
  Map as MapLibreMap,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type LayerSpecification,
  type MapMouseEvent as MapLibreMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadMapLibreStyle, type BasemapMode } from './mapStyles';

// Explicitly register the MapLibre v6 Web Worker bundle URL so Vite dev pre-bundling
// and production chunking always resolve the worker script cleanly.
setWorkerUrl(maplibreWorkerUrl);

export type MapLayerSlot =
  | 'slot-boundaries'
  | 'slot-rail'
  | 'slot-rail-ops'
  | 'slot-transit-routes'
  | 'slot-stops'
  | 'slot-stations'
  | 'slot-selected-routes';

const ORDERED_SLOTS: readonly MapLayerSlot[] = [
  'slot-boundaries',
  'slot-rail',
  'slot-rail-ops',
  'slot-transit-routes',
  'slot-stops',
  'slot-stations',
  'slot-selected-routes',
];

const SLOT_SOURCE_ID = '__bj_slot_anchor_src';

/**
 * Returns true only when the MapLibre style stylesheet is loaded and safe for
 * addSource / addLayer / getSource / getLayer mutations without throwing
 * "Style is not done loading."
 */
export function isMapStyleReady(map: MapLibreMap | null | undefined): boolean {
  if (!map) return false;
  try {
    return Boolean(map.getStyle());
  } catch {
    return false;
  }
}

/**
 * Ensures deterministic empty anchor layers exist on the current MapLibre style so
 * every overlay attaches in the exact visual stack above the basemap regardless of
 * toggle order or style reloads.
 */
export function ensureLayerSlots(map: MapLibreMap): boolean {
  if (!isMapStyleReady(map)) return false;
  try {
    if (!map.getSource(SLOT_SOURCE_ID)) {
      map.addSource(SLOT_SOURCE_ID, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    for (const slotId of ORDERED_SLOTS) {
      if (!map.getLayer(slotId)) {
        map.addLayer({
          id: slotId,
          type: 'line',
          source: SLOT_SOURCE_ID,
          paint: { 'line-opacity': 0 },
        });
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Adds a MapLibre layer cleanly right before its designated z-order slot above the basemap.
 * Guards against unready styles, missing slot anchors, and duplicate layer IDs.
 */
export function addLayerInSlot(
  map: MapLibreMap,
  layer: LayerSpecification,
  slot: MapLayerSlot
): boolean {
  if (!isMapStyleReady(map)) return false;
  try {
    if (map.getLayer(layer.id)) return true;
    if (!map.getLayer(slot)) {
      ensureLayerSlots(map);
    }
    const beforeId = map.getLayer(slot) ? slot : undefined;
    map.addLayer(layer, beforeId);
    return true;
  } catch (err) {
    console.warn(`MapLibre addLayerInSlot("${layer.id}") skipped:`, err);
    return false;
  }
}

/**
 * Safely removes MapLibre layers and sources without throwing if a style change already removed them.
 */
export function safeRemoveLayersAndSources(
  map: MapLibreMap | null | undefined,
  layerIds: readonly string[],
  sourceIds: readonly string[]
): void {
  if (!isMapStyleReady(map) || !map) return;
  try {
    for (const id of layerIds) {
      if (map.getLayer(id)) {
        map.removeLayer(id);
      }
    }
    for (const id of sourceIds) {
      if (map.getSource(id)) {
        map.removeSource(id);
      }
    }
  } catch {
    // Ignore errors when map instance or style is already being torn down
  }
}

/**
 * Creates or updates a MapLibre GeoJSON source safely once the style is loaded.
 */
export function upsertGeoJsonSource(
  map: MapLibreMap,
  sourceId: string,
  data: GeoJSON.FeatureCollection
): boolean {
  if (!isMapStyleReady(map)) return false;
  try {
    const existing = map.getSource(sourceId) as GeoJSONSource | undefined;
    if (existing && typeof existing.setData === 'function') {
      existing.setData(data);
      return true;
    }
    if (!existing) {
      map.addSource(sourceId, {
        type: 'geojson',
        data,
      });
      return true;
    }
    return false;
  } catch (err) {
    console.warn(`MapLibre upsertGeoJsonSource("${sourceId}") skipped:`, err);
    return false;
  }
}

// Click-consumption registry so feature/vehicle clicks don't also trigger the map background pin-drop
const consumedEvents = new WeakSet<Event>();

export function markMapClickConsumed(originalEvent?: Event | null): void {
  if (originalEvent) {
    consumedEvents.add(originalEvent);
  }
}

export function isMapClickConsumed(originalEvent?: Event | null): boolean {
  return originalEvent ? consumedEvents.has(originalEvent) : false;
}

export interface MapContextValue {
  map: MapLibreMap | null;
  /** 0 while a style is loading/switching; incremented monotonically on every completed style.load */
  styleVersion: number;
  /** The BasemapMode of the currently loaded MapLibre style */
  activeBasemapMode: BasemapMode;
  overlayRoot: HTMLDivElement | null;
}

const MapContext = createContext<MapContextValue>({
  map: null,
  styleVersion: 0,
  activeBasemapMode: 'standard',
  overlayRoot: null,
});

export function useMap(): MapLibreMap | null {
  return useContext(MapContext).map;
}

export function useMapContext(): MapContextValue {
  return useContext(MapContext);
}

export interface MapClickInfo {
  lat: number;
  lng: number;
  point: { x: number; y: number };
  originalEvent: MouseEvent;
}

interface MapLibreViewProps {
  defaultCenter: { lat: number; lng: number };
  defaultZoom: number;
  basemapMode: BasemapMode;
  maxBounds?: [[number, number], [number, number]];
  minZoom?: number;
  maxZoom?: number;
  onClick?: (info: MapClickInfo) => void;
  className?: string;
  children?: React.ReactNode;
}

const DEFAULT_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-11.0, 49.0],
  [3.0, 61.5],
];

export const MapLibreView: React.FC<MapLibreViewProps> = ({
  defaultCenter,
  defaultZoom,
  basemapMode,
  maxBounds = DEFAULT_MAX_BOUNDS,
  minZoom = 4,
  maxZoom = 19,
  onClick,
  className = 'h-full w-full',
  children,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const appliedStyleModeRef = useRef<BasemapMode | null>(null);
  const pendingStyleModeRef = useRef<BasemapMode>(basemapMode);
  const latestBasemapModeRef = useRef<BasemapMode>(basemapMode);
  latestBasemapModeRef.current = basemapMode;
  const styleSeqRef = useRef<number>(0);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;

  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null);
  const [overlayRootEl, setOverlayRootEl] = useState<HTMLDivElement | null>(null);
  const [styleVersion, setStyleVersion] = useState<number>(0);
  const [activeBasemapMode, setActiveBasemapMode] = useState<BasemapMode>(basemapMode);

  // Initialize MapLibre GL JS instance once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    let cancelled = false;
    setOverlayRootEl(overlayRootRef.current);

    const startMode = latestBasemapModeRef.current;
    pendingStyleModeRef.current = startMode;

    void loadMapLibreStyle(startMode).then((initialStyle) => {
      if (cancelled || !mapContainerRef.current) return;

      appliedStyleModeRef.current = startMode;
      pendingStyleModeRef.current = startMode;

      const map = new MapLibreMap({
        container: mapContainerRef.current,
        style: initialStyle,
        center: [defaultCenter.lng, defaultCenter.lat],
        zoom: defaultZoom,
        minZoom,
        maxZoom,
        maxBounds,
        attributionControl: false,
        pitchWithRotate: false,
        dragRotate: false,
        touchPitch: false,
        cooperativeGestures: false,
      });

      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      map.addControl(new FullscreenControl(), 'top-right');
      map.addControl(
        new AttributionControl({
          compact: false,
        }),
        'bottom-left'
      );

      const handleStyleReady = () => {
        if (cancelled || mapRef.current !== map) return;
        if (!ensureLayerSlots(map)) return;
        const nextSeq = ++styleSeqRef.current;
        setActiveBasemapMode(pendingStyleModeRef.current);
        setStyleVersion(nextSeq);
      };

      map.on('style.load', handleStyleReady);

      map.on('error', (ev) => {
        const err = ev?.error;
        if (!err) return;
        const msg = typeof err.message === 'string' ? err.message : String(err);
        // Suppress transient tile abort/network warnings while surfacing real style bugs
        if (msg.includes('AbortError') || msg.includes('Failed to fetch')) return;
        console.warn('MapLibre runtime warning:', msg);
      });

      map.on('click', (e: MapLibreMouseEvent) => {
        // Defer a microtask so interactive overlay click listeners registered on the same map run first
        const orig = e.originalEvent;
        const lat = e.lngLat.lat;
        const lng = e.lngLat.lng;
        const point = { x: e.point.x, y: e.point.y };
        queueMicrotask(() => {
          if (isMapClickConsumed(orig)) return;
          onClickRef.current?.({ lat, lng, point, originalEvent: orig });
        });
      });

      mapRef.current = map;
      setMapInstance(map);

      // If style loaded synchronously before listener registration, initialize slots immediately
      if (isMapStyleReady(map)) {
        handleStyleReady();
      }

      // If basemapMode changed while initialStyle was fetching, apply the latest requested style now
      if (latestBasemapModeRef.current !== startMode) {
        const nextMode = latestBasemapModeRef.current;
        appliedStyleModeRef.current = nextMode;
        pendingStyleModeRef.current = nextMode;
        setStyleVersion(0);
        void loadMapLibreStyle(nextMode).then((nextStyle) => {
          if (cancelled || mapRef.current !== map || appliedStyleModeRef.current !== nextMode) {
            return;
          }
          map.setStyle(nextStyle, { diff: false });
        });
      }
    });

    return () => {
      cancelled = true;
      setStyleVersion(0);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      appliedStyleModeRef.current = null;
      setMapInstance(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch basemap style cleanly when basemapMode changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyleModeRef.current === basemapMode) return;

    appliedStyleModeRef.current = basemapMode;
    pendingStyleModeRef.current = basemapMode;
    // Pause overlay registration while the new style is loading so no overlay touches an unloaded style
    setStyleVersion(0);

    let cancelled = false;
    void loadMapLibreStyle(basemapMode).then((nextStyle) => {
      if (cancelled || mapRef.current !== map || appliedStyleModeRef.current !== basemapMode) {
        return;
      }
      map.setStyle(nextStyle, { diff: false });
    });

    return () => {
      cancelled = true;
    };
  }, [basemapMode]);

  return (
    <MapContext.Provider
      value={{
        map: mapInstance,
        styleVersion,
        activeBasemapMode,
        overlayRoot: overlayRootEl,
      }}
    >
      <div className={`relative ${className}`}>
        <div ref={mapContainerRef} className="h-full w-full" />
        <div
          ref={overlayRootRef}
          className="pointer-events-none absolute inset-0 overflow-hidden z-[5]"
        />
        {children}
      </div>
    </MapContext.Provider>
  );
};

/**
 * Helper hook to mount a DPR-scaled viewport-locked HTML5 <canvas> synchronized with
 * MapLibre pan/zoom/resize events for high-frequency animated vehicle simulations (60fps).
 */
export function useMapCanvasOverlay(
  zIndex: number,
  active: boolean
): {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  syncCanvasSize: () => { width: number; height: number; dpr: number } | null;
} {
  const { map, overlayRoot } = useMapContext();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const syncCanvasSize = React.useCallback(() => {
    const canvas = canvasRef.current;
    const container = map?.getContainer();
    if (!canvas || !container) return null;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    return { width, height, dpr };
  }, [map]);

  useEffect(() => {
    if (!overlayRoot || !active) {
      if (canvasRef.current && canvasRef.current.parentNode) {
        canvasRef.current.parentNode.removeChild(canvasRef.current);
      }
      canvasRef.current = null;
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = String(zIndex);
    overlayRoot.appendChild(canvas);
    canvasRef.current = canvas;
    syncCanvasSize();

    return () => {
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      if (canvasRef.current === canvas) {
        canvasRef.current = null;
      }
    };
  }, [overlayRoot, active, zIndex, syncCanvasSize]);

  return { canvasRef, syncCanvasSize };
}
