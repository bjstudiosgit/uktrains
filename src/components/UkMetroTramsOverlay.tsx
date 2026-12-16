import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  addLayerInSlot,
  isMapStyleReady,
  markMapClickConsumed,
  safeRemoveLayersAndSources,
  upsertGeoJsonSource,
  useMapCanvasOverlay,
  useMapContext,
} from '../lib/mapContext';
import {
  evaluateUkMetroVehicleAtTime,
  fetchUkMetroTramsEngine,
  fetchUkMetroTramsNetwork,
  UK_METRO_SYSTEM_META_MAP,
  type PreparedUkMetroTramsEngine,
  type SimulatedUkMetroVehicle,
  type UkMetroLineRecord,
  type UkMetroNetworkDataset,
  type UkMetroStationRecord,
  type UkMetroSystemId,
} from '../lib/ukMetroTramsClient';

const DWELL_RING_COLOR = '#f59e0b';

const METRO_LINES_SRC = 'bj-uk-metro-lines-src';
const METRO_STATIONS_SRC = 'bj-uk-metro-stations-src';
const METRO_LINE_LAYERS = ['bj-uk-metro-lines-casing', 'bj-uk-metro-lines-core'] as const;
const METRO_STATION_LAYERS = [
  'bj-uk-metro-stations-halo',
  'bj-uk-metro-stations-dot',
  'bj-uk-metro-stations-labels',
] as const;

/* ============================================================================
 * 1. UK Metros & Trams Network Overlay (GPU-native Lines & Stations, 9 Cities)
 * ============================================================================ */

export interface UkMetroTramsNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterSystemId?: UkMetroSystemId | '';
  selectedStationId?: string | null;
  onSelectStation?: (station: UkMetroStationRecord | null) => void;
  onNetworkLoaded?: (network: UkMetroNetworkDataset) => void;
}

export const UkMetroTramsNetworkOverlay: React.FC<UkMetroTramsNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterSystemId = '',
  selectedStationId = null,
  onSelectStation,
  onNetworkLoaded,
}) => {
  const { map, styleVersion } = useMapContext();
  const [network, setNetwork] = useState<UkMetroNetworkDataset | null>(null);

  const onSelectStationRef = useRef(onSelectStation);
  onSelectStationRef.current = onSelectStation;

  const anyVisible = routesVisible || stopsVisible;

  useEffect(() => {
    if (!anyVisible || network) return;
    let cancelled = false;
    fetchUkMetroTramsNetwork()
      .then((data) => {
        if (cancelled) return;
        setNetwork(data);
        onNetworkLoaded?.(data);
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load UK Metros & Trams network:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [anyVisible, network, onNetworkLoaded]);

  const { linesById, stationById } = useMemo(() => {
    const lMap = new Map<string, UkMetroLineRecord>();
    const sMap = new Map<string, UkMetroStationRecord>();
    if (network) {
      for (const l of network.lines) lMap.set(l.id, l);
      for (const s of network.stations) sMap.set(s.id, s);
    }
    return { linesById: lMap, stationById: sMap };
  }, [network]);

  const stationByIdRef = useRef(stationById);
  stationByIdRef.current = stationById;

  const linesGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const features: GeoJSON.Feature[] = [];
    for (const v of network.variants) {
      if (filterSystemId && v.systemId !== filterSystemId) continue;
      if (v.id.endsWith(':in') || v.path.length < 2) continue;
      const line = linesById.get(v.lineId);
      const color = line?.color || UK_METRO_SYSTEM_META_MAP[v.systemId]?.color || '#0D9488';

      features.push({
        type: 'Feature',
        properties: {
          id: v.id,
          color,
        },
        geometry: {
          type: 'LineString',
          coordinates: v.path.map(([lat, lng]) => [lng, lat]),
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [network, linesById, filterSystemId]);

  const stationsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const features: GeoJSON.Feature[] = [];
    for (const st of network.stations) {
      if (filterSystemId && st.systemId !== filterSystemId) continue;
      const sysMeta = UK_METRO_SYSTEM_META_MAP[st.systemId];
      const firstLine = st.lines[0] ? linesById.get(st.lines[0]) : undefined;
      const color = firstLine?.color || sysMeta?.color || '#0F172A';
      const isSelected = st.id === selectedStationId;
      const isInterchange = st.lines.length > 1;

      features.push({
        type: 'Feature',
        properties: {
          id: st.id,
          name: st.name,
          color,
          isSelected: isSelected ? 1 : 0,
          isInterchange: isInterchange ? 1 : 0,
          sortKey: isSelected ? 0 : isInterchange ? 1 : 2,
        },
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [network, linesById, filterSystemId, selectedStationId]);

  // Mount GPU layers for UK metro/tram lines
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !routesVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, METRO_LINE_LAYERS, [METRO_LINES_SRC]);
      return;
    }

    upsertGeoJsonSource(map, METRO_LINES_SRC, linesGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-metro-lines-casing',
        type: 'line',
        source: METRO_LINES_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.88)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.0, 9, 5.2, 11, 6.0, 13, 6.8],
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-metro-lines-core',
        type: 'line',
        source: METRO_LINES_SRC,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.8, 9, 2.8, 11, 3.5, 13, 4.4],
        },
      },
      'slot-transit-routes'
    );

    return () => {
      safeRemoveLayersAndSources(map, METRO_LINE_LAYERS, [METRO_LINES_SRC]);
    };
  }, [map, styleVersion, routesVisible, network, linesGeoJson]);

  // Mount GPU layers for UK metro/tram stations & interactions
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !stopsVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, METRO_STATION_LAYERS, [METRO_STATIONS_SRC]);
      return;
    }

    upsertGeoJsonSource(map, METRO_STATIONS_SRC, stationsGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-metro-stations-halo',
        type: 'circle',
        source: METRO_STATIONS_SRC,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            ['case', ['==', ['get', 'isSelected'], 1], 5.8, 3.4],
            10,
            ['case', ['==', ['get', 'isSelected'], 1], 7.2, ['==', ['get', 'isInterchange'], 1], 5.6, 4.8],
            13,
            ['case', ['==', ['get', 'isSelected'], 1], 9.0, ['==', ['get', 'isInterchange'], 1], 7.4, 6.6],
          ],
          'circle-color': '#ffffff',
        },
      },
      'slot-stations'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-metro-stations-dot',
        type: 'circle',
        source: METRO_STATIONS_SRC,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            ['case', ['==', ['get', 'isSelected'], 1], 4.2, 2.1],
            10,
            ['case', ['==', ['get', 'isSelected'], 1], 5.6, ['==', ['get', 'isInterchange'], 1], 4.2, 3.4],
            13,
            ['case', ['==', ['get', 'isSelected'], 1], 7.4, ['==', ['get', 'isInterchange'], 1], 5.8, 5.0],
          ],
          'circle-color': ['case', ['==', ['get', 'isSelected'], 1], ['get', 'color'], '#ffffff'],
          'circle-stroke-width': ['case', ['==', ['get', 'isSelected'], 1], 2.2, 1.9],
          'circle-stroke-color': ['get', 'color'],
        },
      },
      'slot-stations'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-metro-stations-labels',
        type: 'symbol',
        source: METRO_STATIONS_SRC,
        minzoom: 11.6,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 10.5,
          'text-offset': [0.85, 0],
          'text-anchor': 'left',
          'text-max-width': 12,
          'symbol-sort-key': ['get', 'sortKey'],
          'text-optional': true,
        },
        paint: {
          'text-color': ['case', ['==', ['get', 'isSelected'], 1], '#0f172a', '#1e293b'],
          'text-halo-color': 'rgba(255, 255, 255, 0.94)',
          'text-halo-width': 1.6,
        },
      },
      'slot-stations'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-metro-stations-dot')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 10, e.point.y - 10],
        [e.point.x + 10, e.point.y + 10],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-uk-metro-stations-dot'],
      });
      if (!features || features.length === 0) return;
      const stId = String(features[0].properties?.id ?? '');
      const st = stationByIdRef.current.get(stId);
      if (st) {
        markMapClickConsumed(e.originalEvent);
        onSelectStationRef.current?.(st);
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-metro-stations-dot')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 8, e.point.y - 8],
        [e.point.x + 8, e.point.y + 8],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-uk-metro-stations-dot'],
      });
      map.getCanvas().style.cursor = features.length > 0 ? 'pointer' : '';
    };

    map.on('click', handleClick);
    map.on('mousemove', handleMove);

    return () => {
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      if (map.getCanvas()) map.getCanvas().style.cursor = '';
      safeRemoveLayersAndSources(map, METRO_STATION_LAYERS, [METRO_STATIONS_SRC]);
    };
  }, [map, styleVersion, stopsVisible, network, stationsGeoJson]);

  return null;
};

/* ============================================================================
 * 2. UK Metros & Trams Live Simulation Overlay (9 UK Urban Transit Systems)
 * ============================================================================ */

export interface UkMetroTramsSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  filterSystemId?: UkMetroSystemId | '';
  selectedTripId?: string | null;
  showStationFlash?: boolean;
  onSelectVehicle?: (vehicle: SimulatedUkMetroVehicle | null) => void;
  onEngineLoaded?: (engine: PreparedUkMetroTramsEngine) => void;
}

interface VehicleHitBox {
  vehicle: SimulatedUkMetroVehicle;
  cx: number;
  cy: number;
  r: number;
}

export const UkMetroTramsSimulationOverlay: React.FC<UkMetroTramsSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  filterSystemId = '',
  selectedTripId = null,
  showStationFlash = false,
  onSelectVehicle,
  onEngineLoaded,
}) => {
  const { map } = useMapContext();
  const { canvasRef, syncCanvasSize } = useMapCanvasOverlay(16, visible);

  const [engine, setEngine] = useState<PreparedUkMetroTramsEngine | null>(null);
  const hitBoxesRef = useRef<VehicleHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const drawRef = useRef<(() => void) | null>(null);

  const propsRef = useRef({
    visible,
    simTimeSec,
    filterSystemId,
    selectedTripId,
    showStationFlash,
    onSelectVehicle,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    filterSystemId,
    selectedTripId,
    showStationFlash,
    onSelectVehicle,
  };

  useEffect(() => {
    if (!visible || engine) return;
    let cancelled = false;
    fetchUkMetroTramsEngine()
      .then((eng) => {
        if (cancelled) return;
        setEngine(eng);
        onEngineLoaded?.(eng);
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load UK Metros & Trams simulation engine:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, engine, onEngineLoaded]);

  useEffect(() => {
    if (!map || !engine) return;

    let rafId: number | null = null;

    const draw = () => {
      const canvas = canvasRef.current;
      const {
        visible: isVis,
        simTimeSec: tSec,
        filterSystemId: activeFilter,
        selectedTripId: activeTripId,
      } = propsRef.current;

      if (!isVis || !canvas) {
        if (canvas) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
        hitBoxesRef.current = [];
        return;
      }

      const sized = syncCanvasSize();
      const bounds = map.getBounds();
      if (!sized || !bounds) return;

      const { width: cssW, height: cssH, dpr } = sized;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const zoom = map.getZoom();
      const minLat = bounds.getSouth() - 0.08;
      const maxLat = bounds.getNorth() + 0.08;
      const minLng = bounds.getWest() - 0.12;
      const maxLng = bounds.getEast() + 0.12;

      const useCapsules = zoom >= 10.2;
      const capLen = zoom >= 13 ? 17 : zoom >= 11.5 ? 14 : 11;
      const capWid = zoom >= 13 ? 7.5 : zoom >= 11.5 ? 6.4 : 5.2;
      const dotR = zoom >= 8.5 ? 4.4 : zoom >= 6.5 ? 3.5 : 2.8;

      const nextHitBoxes: VehicleHitBox[] = [];
      let hoveredVehicle: { v: SimulatedUkMetroVehicle; cx: number; cy: number } | null = null;

      for (const trip of engine.trips) {
        if (activeFilter && trip.systemId !== activeFilter) continue;
        const variant = engine.variantsById.get(trip.variantId);
        if (!variant) continue;

        const v = evaluateUkMetroVehicleAtTime(trip, variant, tSec);
        if (!v) continue;
        if (v.lat < minLat || v.lat > maxLat || v.lng < minLng || v.lng > maxLng) continue;

        const pt = map.project([v.lng, v.lat]);
        const cx = pt.x;
        const cy = pt.y;
        if (cx < -24 || cy < -24 || cx > cssW + 24 || cy > cssH + 24) continue;

        const isSelected = v.tripId === activeTripId;
        const isHovered = v.tripId === hoveredTripIdRef.current;

        if (isHovered || isSelected) {
          hoveredVehicle = { v, cx, cy };
        }

        if (propsRef.current.showStationFlash && v.status === 'at_stop' && zoom >= 9) {
          ctx.beginPath();
          ctx.arc(cx, cy, useCapsules ? capLen * 0.56 : dotR + 3, 0, Math.PI * 2);
          ctx.strokeStyle = DWELL_RING_COLOR;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        if (useCapsules) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(((v.bearingDeg - 90) * Math.PI) / 180);

          const halfL = (isSelected ? capLen + 3 : capLen) * 0.5;
          const halfW = (isSelected ? capWid + 1.5 : capWid) * 0.5;
          const r = halfW;

          ctx.beginPath();
          ctx.roundRect(-halfL, -halfW, halfL * 2, halfW * 2, r);
          ctx.fillStyle = v.color;
          ctx.fill();
          ctx.lineWidth = isSelected ? 2.4 : 1.5;
          ctx.strokeStyle = isSelected ? '#0F172A' : '#FFFFFF';
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(halfL - r * 0.65, 0, Math.max(1.4, halfW * 0.42), 0, Math.PI * 2);
          ctx.fillStyle = v.textColor === '#111827' ? '#111827' : '#FFFFFF';
          ctx.fill();

          ctx.restore();
          nextHitBoxes.push({ vehicle: v, cx, cy, r: Math.max(11, halfL + 4) });
        } else {
          const r = isSelected ? dotR + 2 : isHovered ? dotR + 1.2 : dotR;
          ctx.beginPath();
          ctx.arc(cx, cy, r + 1.2, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = v.color;
          ctx.fill();

          if (isSelected) {
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#0F172A';
            ctx.stroke();
          }

          nextHitBoxes.push({ vehicle: v, cx, cy, r: Math.max(9, r + 5) });
        }
      }

      if (hoveredVehicle) {
        const { v, cx, cy } = hoveredVehicle;
        const label = `${v.systemShortName} · ${v.lineShortName} → ${v.destinationName}`;
        ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const textW = ctx.measureText(label).width;
        const padX = 8;
        const boxW = textW + padX * 2;
        const boxH = 22;
        const bx = Math.max(6, Math.min(cssW - boxW - 6, cx - boxW / 2));
        const by = Math.max(6, cy - 32);

        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + padX, by + boxH / 2);
      }

      hitBoxesRef.current = nextHitBoxes;
    };

    drawRef.current = draw;

    const triggerDraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        draw();
      });
    };

    const handleClick = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const clickX = e.point.x;
      const clickY = e.point.y;

      let best: VehicleHitBox | null = null;
      let bestDist = Infinity;
      for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
        const b = hitBoxesRef.current[i];
        const d = Math.hypot(clickX - b.cx, clickY - b.cy);
        if (d <= b.r && d < bestDist) {
          bestDist = d;
          best = b;
        }
      }
      if (best) {
        markMapClickConsumed(e.originalEvent);
        propsRef.current.onSelectVehicle?.(best.vehicle);
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const mx = e.point.x;
      const my = e.point.y;
      let foundId: string | null = null;
      for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
        const b = hitBoxesRef.current[i];
        if (Math.hypot(mx - b.cx, my - b.cy) <= b.r) {
          foundId = b.vehicle.tripId;
          break;
        }
      }
      if (hoveredTripIdRef.current !== foundId) {
        hoveredTripIdRef.current = foundId;
        map.getCanvas().style.cursor = foundId ? 'pointer' : '';
        triggerDraw();
      }
    };

    map.on('move', triggerDraw);
    map.on('zoom', triggerDraw);
    map.on('resize', triggerDraw);
    map.on('click', handleClick);
    map.on('mousemove', handleMove);
    triggerDraw();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      map.off('move', triggerDraw);
      map.off('zoom', triggerDraw);
      map.off('resize', triggerDraw);
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      drawRef.current = null;
      hitBoxesRef.current = [];
    };
  }, [map, engine, canvasRef, syncCanvasSize]);

  useEffect(() => {
    drawRef.current?.();
  }, [visible, simTimeSec, filterSystemId, selectedTripId, showStationFlash]);

  return null;
};
