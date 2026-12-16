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
  evaluateTubeTrainAtTime,
  fetchLondonTubeEngine,
  fetchLondonTubeNetwork,
  LONDON_TUBE_LINE_META_MAP,
  type PreparedLondonTubeEngine,
  type SimulatedTubeTrainState,
  type TubeLineId,
  type TubeNetworkDataset,
  type TubeStationRecord,
} from '../lib/londonTubeClient';

const DWELL_RING_COLOR = '#f59e0b';

const TUBE_LINES_SRC = 'bj-tube-lines-src';
const TUBE_STATIONS_SRC = 'bj-tube-stations-src';
const TUBE_LINE_LAYERS = ['bj-tube-lines-casing', 'bj-tube-lines-core'] as const;
const TUBE_STATION_LAYERS = [
  'bj-tube-stations-sel-halo',
  'bj-tube-stations-outer',
  'bj-tube-stations-inner',
  'bj-tube-stations-labels',
] as const;

const TUBE_SEL_ROUTE_SRC = 'bj-tube-sel-route-src';
const TUBE_SEL_STOPS_SRC = 'bj-tube-sel-stops-src';
const TUBE_SEL_LAYERS = [
  'bj-tube-sel-casing',
  'bj-tube-sel-completed',
  'bj-tube-sel-remaining',
  'bj-tube-sel-stops',
] as const;

/* ============================================================================
 * 1. London Underground Network Overlay (GPU-native Tube Lines & Stations)
 * ============================================================================ */

export interface LondonTubeNetworkOverlayProps {
  routesVisible: boolean;
  stopsVisible: boolean;
  filterLineId?: TubeLineId | '';
  selectedStationId?: string | null;
  onSelectStation?: (station: TubeStationRecord | null) => void;
  onSelectLine?: (lineId: TubeLineId | '') => void;
  onNetworkLoaded?: (network: TubeNetworkDataset) => void;
}

export const LondonTubeNetworkOverlay: React.FC<LondonTubeNetworkOverlayProps> = ({
  routesVisible,
  stopsVisible,
  filterLineId = '',
  selectedStationId = null,
  onSelectStation,
  onNetworkLoaded,
}) => {
  const { map, styleVersion } = useMapContext();
  const [network, setNetwork] = useState<TubeNetworkDataset | null>(null);

  const onSelectStationRef = useRef(onSelectStation);
  onSelectStationRef.current = onSelectStation;

  const anyVisible = routesVisible || stopsVisible;

  useEffect(() => {
    if (!anyVisible || network) return;
    let cancelled = false;
    fetchLondonTubeNetwork()
      .then((data) => {
        if (cancelled) return;
        setNetwork(data);
        onNetworkLoaded?.(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load London Underground network:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [anyVisible, network, onNetworkLoaded]);

  const stationById = useMemo(() => {
    const m = new Map<string, TubeStationRecord>();
    if (network) {
      for (const st of network.stations) m.set(st.id, st);
    }
    return m;
  }, [network]);

  const stationByIdRef = useRef(stationById);
  stationByIdRef.current = stationById;

  const linesGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const orderedLines = [...network.lines].sort((a, b) => {
      const aMatch = filterLineId && a.id === filterLineId ? 1 : 0;
      const bMatch = filterLineId && b.id === filterLineId ? 1 : 0;
      return aMatch - bMatch;
    });

    const features: GeoJSON.Feature[] = [];
    for (const line of orderedLines) {
      const isDimmed = Boolean(filterLineId && line.id !== filterLineId);
      const isHighlighted = Boolean(filterLineId && line.id === filterLineId);
      const casingColor =
        line.id === 'circle' || line.id === 'hammersmith-city' ? '#1e293b' : '#ffffff';

      const multiCoords = line.segments
        .filter((seg) => seg.length >= 2)
        .map((seg) => seg.map(([lat, lng]) => [lng, lat]));
      if (multiCoords.length === 0) continue;

      features.push({
        type: 'Feature',
        properties: {
          id: line.id,
          color: line.color,
          casingColor,
          isDimmed: isDimmed ? 1 : 0,
          isHighlighted: isHighlighted ? 1 : 0,
        },
        geometry: {
          type: 'MultiLineString',
          coordinates: multiCoords,
        },
      });
    }

    return { type: 'FeatureCollection', features };
  }, [network, filterLineId]);

  const stationsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!network) return { type: 'FeatureCollection', features: [] };

    const features: GeoJSON.Feature[] = network.stations.map((st) => {
      const matchesLine = !filterLineId || st.lines.includes(filterLineId);
      const isSelected = st.id === selectedStationId;
      const primaryColor =
        filterLineId && st.lines.includes(filterLineId)
          ? LONDON_TUBE_LINE_META_MAP[filterLineId]?.color ?? '#DC241F'
          : st.lines.length === 1
            ? LONDON_TUBE_LINE_META_MAP[st.lines[0]]?.color ?? '#DC241F'
            : '#0F172A';

      return {
        type: 'Feature',
        properties: {
          id: st.id,
          name: st.name,
          primaryColor,
          isInterchange: st.isInterchange ? 1 : 0,
          isSelected: isSelected ? 1 : 0,
          opacity: matchesLine || isSelected ? 1 : 0.22,
          sortKey: isSelected ? 0 : st.isInterchange ? 1 : 2,
        },
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat],
        },
      };
    });

    return { type: 'FeatureCollection', features };
  }, [network, filterLineId, selectedStationId]);

  // Mount / update Tube lines GPU layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !routesVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, TUBE_LINE_LAYERS, [TUBE_LINES_SRC]);
      return;
    }

    upsertGeoJsonSource(map, TUBE_LINES_SRC, linesGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-lines-casing',
        type: 'line',
        source: TUBE_LINES_SRC,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'casingColor'],
          'line-opacity': ['case', ['==', ['get', 'isDimmed'], 1], 0.16, 0.88],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            ['case', ['==', ['get', 'isHighlighted'], 1], 5.8, 4.4],
            11,
            ['case', ['==', ['get', 'isHighlighted'], 1], 7.0, 5.4],
            14,
            ['case', ['==', ['get', 'isHighlighted'], 1], 9.0, 7.4],
          ],
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-lines-core',
        type: 'line',
        source: TUBE_LINES_SRC,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-opacity': ['case', ['==', ['get', 'isDimmed'], 1], 0.2, 0.96],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8,
            ['case', ['==', ['get', 'isHighlighted'], 1], 3.7, 2.3],
            11,
            ['case', ['==', ['get', 'isHighlighted'], 1], 4.8, 3.3],
            14,
            ['case', ['==', ['get', 'isHighlighted'], 1], 6.7, 5.2],
          ],
        },
      },
      'slot-transit-routes'
    );

    return () => {
      safeRemoveLayersAndSources(map, TUBE_LINE_LAYERS, [TUBE_LINES_SRC]);
    };
  }, [map, styleVersion, routesVisible, network, linesGeoJson]);

  // Mount / update Tube stations GPU layers & interactions
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !stopsVisible || !network) {
      if (map) safeRemoveLayersAndSources(map, TUBE_STATION_LAYERS, [TUBE_STATIONS_SRC]);
      return;
    }

    upsertGeoJsonSource(map, TUBE_STATIONS_SRC, stationsGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-stations-sel-halo',
        type: 'circle',
        source: TUBE_STATIONS_SRC,
        filter: ['==', ['get', 'isSelected'], 1],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 10.5, 13, 13.5],
          'circle-color': 'rgba(6, 182, 212, 0.35)',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#06b6d4',
        },
      },
      'slot-stations'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-stations-outer',
        type: 'circle',
        source: TUBE_STATIONS_SRC,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            8.5,
            ['case', ['==', ['get', 'isSelected'], 1], 6.5, ['==', ['get', 'isInterchange'], 1], 3.8, 2.7],
            11.5,
            ['case', ['==', ['get', 'isSelected'], 1], 7.8, ['==', ['get', 'isInterchange'], 1], 5.6, 4.4],
            14,
            ['case', ['==', ['get', 'isSelected'], 1], 8.6, ['==', ['get', 'isInterchange'], 1], 6.8, 5.6],
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            '#DC241F',
            ['==', ['get', 'isInterchange'], 1],
            '#ffffff',
            ['get', 'primaryColor'],
          ],
          'circle-opacity': ['get', 'opacity'],
          'circle-stroke-width': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            2.2,
            ['==', ['get', 'isInterchange'], 1],
            2.1,
            1.4,
          ],
          'circle-stroke-color': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            '#ffffff',
            ['==', ['get', 'isInterchange'], 1],
            '#0F172A',
            '#ffffff',
          ],
          'circle-stroke-opacity': ['get', 'opacity'],
        },
      },
      'slot-stations'
    );

    // Classic TfL red/blue bullseye centre accent at street zoom
    addLayerInSlot(
      map,
      {
        id: 'bj-tube-stations-inner',
        type: 'circle',
        source: TUBE_STATIONS_SRC,
        minzoom: 11.8,
        paint: {
          'circle-radius': ['case', ['==', ['get', 'isSelected'], 1], 3.4, 2.2],
          'circle-color': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            '#0019A8',
            ['==', ['get', 'isInterchange'], 1],
            '#DC241F',
            '#ffffff',
          ],
          'circle-opacity': ['get', 'opacity'],
        },
      },
      'slot-stations'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-stations-labels',
        type: 'symbol',
        source: TUBE_STATIONS_SRC,
        minzoom: 11.2,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': [
            'case',
            ['==', ['get', 'isSelected'], 1],
            11.5,
            ['==', ['get', 'isInterchange'], 1],
            10.5,
            9.8,
          ],
          'text-offset': [0.9, 0],
          'text-anchor': 'left',
          'text-max-width': 12,
          'symbol-sort-key': ['get', 'sortKey'],
          'text-optional': true,
        },
        paint: {
          'text-color': ['case', ['==', ['get', 'isSelected'], 1], '#0e7490', '#0f172a'],
          'text-halo-color': 'rgba(255, 255, 255, 0.94)',
          'text-halo-width': 1.6,
          'text-opacity': ['get', 'opacity'],
        },
      },
      'slot-stations'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-tube-stations-outer')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 10, e.point.y - 10],
        [e.point.x + 10, e.point.y + 10],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-tube-stations-outer'],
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
      if (!map.getLayer('bj-tube-stations-outer')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 8, e.point.y - 8],
        [e.point.x + 8, e.point.y + 8],
      ];
      const features = map.queryRenderedFeatures(bbox, {
        layers: ['bj-tube-stations-outer'],
      });
      map.getCanvas().style.cursor = features.length > 0 ? 'pointer' : '';
    };

    map.on('click', handleClick);
    map.on('mousemove', handleMove);

    return () => {
      map.off('click', handleClick);
      map.off('mousemove', handleMove);
      if (map.getCanvas()) map.getCanvas().style.cursor = '';
      safeRemoveLayersAndSources(map, TUBE_STATION_LAYERS, [TUBE_STATIONS_SRC]);
    };
  }, [map, styleVersion, stopsVisible, network, stationsGeoJson]);

  return null;
};

/* ============================================================================
 * 2. London Underground Timetable Simulation Overlay (60fps Canvas Trains)
 * ============================================================================ */

export interface LondonTubeSimulationOverlayProps {
  visible: boolean;
  simTimeSec: number;
  isPlaying: boolean;
  speed: number;
  selectedTripId: string | null;
  filterLineId?: TubeLineId | '';
  showStationFlash?: boolean;
  onSelectTrain: (train: SimulatedTubeTrainState | null) => void;
  onCountsUpdate?: (
    totalActive: number,
    byLine: Record<string, number>,
    dailyTrips: number
  ) => void;
  onEngineLoaded?: (engine: PreparedLondonTubeEngine) => void;
}

interface TubeTrainHitBox {
  tripId: string;
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  train: SimulatedTubeTrainState;
}

function drawTubeTrainSymbol(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bearingDeg: number,
  scale: number,
  fillColor: string,
  textColor: string,
  shortName: string,
  isSelected: boolean,
  isHovered: boolean,
  isDwelling: boolean,
  showLabel: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((bearingDeg * Math.PI) / 180);

  const w = showLabel ? Math.max(15.5, 17 * scale) : Math.max(6.8, 7.8 * scale);
  const len = showLabel ? Math.max(25, 29 * scale) : Math.max(12.5, 14.5 * scale);
  const noseLen = showLabel ? 6.5 * scale : 4.2 * scale;

  if (isSelected || isHovered) {
    const pad = isSelected ? 4.5 : 2.5;
    const gw = w + pad * 2;
    const gl = len + pad * 2;
    const gn = noseLen + pad;
    ctx.beginPath();
    ctx.moveTo(0, -gl / 2);
    ctx.lineTo(gw / 2, -gl / 2 + gn);
    ctx.lineTo(gw / 2, gl / 2);
    ctx.lineTo(-gw / 2, gl / 2);
    ctx.lineTo(-gw / 2, -gl / 2 + gn);
    ctx.closePath();
    ctx.fillStyle = isSelected ? '#06b6d4' : fillColor;
    ctx.globalAlpha = isSelected ? 0.45 : 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (isDwelling) {
    const dw = w + 4.8;
    const dl = len + 4.8;
    const dn = noseLen + 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -dl / 2);
    ctx.lineTo(dw / 2, -dl / 2 + dn);
    ctx.lineTo(dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, dl / 2);
    ctx.lineTo(-dw / 2, -dl / 2 + dn);
    ctx.closePath();
    ctx.strokeStyle = DWELL_RING_COLOR;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.quadraticCurveTo(w / 2, -len / 2 + noseLen * 0.45, w / 2, -len / 2 + noseLen);
  ctx.lineTo(w / 2, len / 2 - 2.2);
  ctx.quadraticCurveTo(w / 2, len / 2, w / 2 - 2.2, len / 2);
  ctx.lineTo(-w / 2 + 2.2, len / 2);
  ctx.quadraticCurveTo(-w / 2, len / 2, -w / 2, len / 2 - 2.2);
  ctx.lineTo(-w / 2, -len / 2 + noseLen);
  ctx.quadraticCurveTo(-w / 2, -len / 2 + noseLen * 0.45, 0, -len / 2);
  ctx.closePath();

  ctx.fillStyle = fillColor;
  ctx.fill();

  ctx.strokeStyle = isSelected
    ? '#06b6d4'
    : fillColor === '#FFD300' || fillColor === '#F3A9BB'
      ? '#1e293b'
      : '#ffffff';
  ctx.lineWidth = isSelected ? 2.4 : 1.3;
  ctx.stroke();

  ctx.beginPath();
  const vW = w * 0.58;
  const vY = -len / 2 + noseLen * 0.62;
  ctx.moveTo(0, -len / 2 + noseLen * 0.22);
  ctx.lineTo(vW / 2, vY);
  ctx.lineTo(-vW / 2, vY);
  ctx.closePath();
  ctx.fillStyle = fillColor === '#000000' ? '#e2e8f0' : '#0f172a';
  ctx.fill();

  if (showLabel) {
    ctx.rotate(-((bearingDeg * Math.PI) / 180));
    ctx.font = `800 ${Math.max(7.5, Math.round(8.8 * scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName, 0, 1);
  }

  ctx.restore();
}

export const LondonTubeSimulationOverlay: React.FC<LondonTubeSimulationOverlayProps> = ({
  visible,
  simTimeSec,
  isPlaying,
  speed,
  selectedTripId,
  filterLineId = '',
  showStationFlash = false,
  onSelectTrain,
  onCountsUpdate,
  onEngineLoaded,
}) => {
  const { map, styleVersion } = useMapContext();
  const { canvasRef, syncCanvasSize } = useMapCanvasOverlay(16, visible);

  const [engine, setEngine] = useState<PreparedLondonTubeEngine | null>(null);
  const hitBoxesRef = useRef<TubeTrainHitBox[]>([]);
  const hoveredTripIdRef = useRef<string | null>(null);
  const lastCountsNotifyMsRef = useRef<number>(0);
  const lastNotifiedRef = useRef<{ total: number; vis: boolean; filter: string }>({
    total: -1,
    vis: false,
    filter: '',
  });
  const drawRef = useRef<(() => void) | null>(null);

  const propsRef = useRef({
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterLineId,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
  });
  propsRef.current = {
    visible,
    simTimeSec,
    isPlaying,
    speed,
    selectedTripId,
    filterLineId,
    showStationFlash,
    onSelectTrain,
    onCountsUpdate,
  };

  useEffect(() => {
    if (!visible || engine) return;
    let cancelled = false;
    fetchLondonTubeEngine()
      .then((loaded) => {
        if (cancelled) return;
        setEngine(loaded);
        onEngineLoaded?.(loaded);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load London Underground simulation engine:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, engine, onEngineLoaded]);

  // Highlight selected Tube train's full route & calling stations using native GPU MapLibre layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !visible || !selectedTripId || !engine) {
      if (map) {
        safeRemoveLayersAndSources(map, TUBE_SEL_LAYERS, [TUBE_SEL_ROUTE_SRC, TUBE_SEL_STOPS_SRC]);
      }
      return;
    }

    const trip = engine.trips.find((t) => t.id === selectedTripId);
    if (!trip) {
      safeRemoveLayersAndSources(map, TUBE_SEL_LAYERS, [TUBE_SEL_ROUTE_SRC, TUBE_SEL_STOPS_SRC]);
      return;
    }
    const variant = engine.variantById.get(trip.variantId);
    const line = engine.lineById.get(trip.lineId);
    if (!variant || !line || variant.path.length < 2) {
      safeRemoveLayersAndSources(map, TUBE_SEL_LAYERS, [TUBE_SEL_ROUTE_SRC, TUBE_SEL_STOPS_SRC]);
      return;
    }

    const evaluated = evaluateTubeTrainAtTime(
      trip,
      variant,
      line,
      engine.stationById,
      simTimeSec,
      true
    );
    if (!evaluated) {
      safeRemoveLayersAndSources(map, TUBE_SEL_LAYERS, [TUBE_SEL_ROUTE_SRC, TUBE_SEL_STOPS_SRC]);
      return;
    }

    const splitIdx = Math.max(
      0,
      Math.min(variant.path.length - 1, Math.round(evaluated.progress01 * (variant.path.length - 1)))
    );
    const trainPt: [number, number] = [evaluated.lng, evaluated.lat];
    const fullCoords = variant.path.map(([lat, lng]) => [lng, lat]);
    const completedCoords = [
      ...variant.path.slice(0, splitIdx + 1).map(([lat, lng]) => [lng, lat]),
      trainPt,
    ];
    const remainingCoords = [
      trainPt,
      ...variant.path.slice(splitIdx).map(([lat, lng]) => [lng, lat]),
    ];

    const routeFc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'casing' },
          geometry: { type: 'LineString', coordinates: fullCoords },
        },
        {
          type: 'Feature',
          properties: { kind: 'completed' },
          geometry: { type: 'LineString', coordinates: completedCoords },
        },
        {
          type: 'Feature',
          properties: { kind: 'remaining', color: line.color },
          geometry: { type: 'LineString', coordinates: remainingCoords },
        },
      ],
    };

    const stopsFc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: evaluated.callingPoints.map((cp, idx) => {
        const isOrigin = idx === 0;
        const isDest = idx === evaluated.callingPoints.length - 1;
        const isNext = cp.stationName === evaluated.nextStationName;
        return {
          type: 'Feature',
          properties: {
            radius: isOrigin || isDest ? 6.2 : isNext ? 5.2 : 3.6,
            fill: isOrigin
              ? line.color
              : isDest
                ? '#0f172a'
                : isNext
                  ? '#f59e0b'
                  : cp.hasPassed
                    ? '#94a3b8'
                    : '#ffffff',
            stroke: isOrigin || isDest ? '#ffffff' : line.color,
          },
          geometry: { type: 'Point', coordinates: [cp.lng, cp.lat] },
        };
      }),
    };

    upsertGeoJsonSource(map, TUBE_SEL_ROUTE_SRC, routeFc);
    upsertGeoJsonSource(map, TUBE_SEL_STOPS_SRC, stopsFc);

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-sel-casing',
        type: 'line',
        source: TUBE_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'casing'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.9, 'line-width': 7.5 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-sel-completed',
        type: 'line',
        source: TUBE_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'completed'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#64748b', 'line-opacity': 0.55, 'line-width': 4 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-sel-remaining',
        type: 'line',
        source: TUBE_SEL_ROUTE_SRC,
        filter: ['==', ['get', 'kind'], 'remaining'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 1, 'line-width': 5.2 },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-tube-sel-stops',
        type: 'circle',
        source: TUBE_SEL_STOPS_SRC,
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'fill'],
          'circle-stroke-width': 2,
          'circle-stroke-color': ['get', 'stroke'],
        },
      },
      'slot-selected-routes'
    );
  }, [map, styleVersion, visible, selectedTripId, simTimeSec, engine]);

  useEffect(() => {
    return () => {
      if (map) {
        safeRemoveLayersAndSources(map, TUBE_SEL_LAYERS, [TUBE_SEL_ROUTE_SRC, TUBE_SEL_STOPS_SRC]);
      }
    };
  }, [map]);

  // 60fps Canvas 2D train simulation overlay bound directly to MapLibre projection
  useEffect(() => {
    if (!map) return;

    let rafId: number | null = null;

    const maybeNotifyCounts = (
      totalActive: number,
      byLine: Record<string, number>,
      dailyTrips: number,
      isVis: boolean,
      filter: string
    ) => {
      const now = performance.now();
      const prev = lastNotifiedRef.current;
      const metaChanged = prev.vis !== isVis || prev.filter !== filter;
      const countChanged = prev.total !== totalActive;
      if (!metaChanged && !countChanged) return;
      if (!metaChanged && now - lastCountsNotifyMsRef.current < 180) return;

      lastCountsNotifyMsRef.current = now;
      lastNotifiedRef.current = { total: totalActive, vis: isVis, filter };
      propsRef.current.onCountsUpdate?.(totalActive, byLine, dailyTrips);
    };

    const draw = () => {
      const { visible: isVis, simTimeSec: tSec, selectedTripId: selId, filterLineId: lineFilter } =
        propsRef.current;

      const canvas = canvasRef.current;
      if (!engine || !isVis || !canvas) {
        hitBoxesRef.current = [];
        if (canvas) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
        if (!isVis) {
          maybeNotifyCounts(0, {}, engine?.schedule.meta.dailyTrips ?? 0, false, lineFilter);
        }
        return;
      }

      const sized = syncCanvasSize();
      const bounds = map.getBounds();
      if (!sized || !bounds) return;

      const { width, height, dpr } = sized;
      const neLat = bounds.getNorth();
      const neLng = bounds.getEast();
      const swLat = bounds.getSouth();
      const swLng = bounds.getWest();

      const padLat = Math.max(0.03, (neLat - swLat) * 0.14);
      const padLng = Math.max(0.04, (neLng - swLng) * 0.14);
      const vSouth = swLat - padLat;
      const vNorth = neLat + padLat;
      const vWest = swLng - padLng;
      const vEast = neLng + padLng;

      const byLine: Record<string, number> = {};
      let totalActive = 0;
      const activeTrains: SimulatedTubeTrainState[] = [];
      const hovId = hoveredTripIdRef.current;

      for (let i = 0; i < engine.trips.length; i++) {
        const trip = engine.trips[i];
        if (tSec < trip.depSec || tSec > trip.arrSec) continue;

        byLine[trip.lineId] = (byLine[trip.lineId] || 0) + 1;
        if (lineFilter && trip.lineId !== lineFilter) continue;
        totalActive++;

        const variant = engine.variantById.get(trip.variantId);
        const line = engine.lineById.get(trip.lineId);
        if (!variant || !line) continue;

        if (trip.id !== selId && trip.id !== hovId) {
          const vb = variant.bounds;
          if (vb[1] < vSouth || vb[0] > vNorth || vb[3] < vWest || vb[2] > vEast) {
            continue;
          }
        }

        const state = evaluateTubeTrainAtTime(
          trip,
          variant,
          line,
          engine.stationById,
          tSec,
          false
        );
        if (!state) continue;
        if (
          state.tripId !== selId &&
          state.tripId !== hovId &&
          (state.lat < vSouth || state.lat > vNorth || state.lng < vWest || state.lng > vEast)
        ) {
          continue;
        }
        activeTrains.push(state);
      }

      maybeNotifyCounts(
        totalActive,
        byLine,
        engine.schedule.meta.dailyTrips,
        isVis,
        lineFilter
      );

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const zoom = map.getZoom();
      const scale = zoom < 8.5 ? 0.72 : zoom < 10.5 ? 0.88 : zoom > 12.5 ? 1.15 : 1.0;

      activeTrains.sort((a, b) => {
        const ra = a.tripId === selId ? 3 : a.tripId === hovId ? 2 : 1;
        const rb = b.tripId === selId ? 3 : b.tripId === hovId ? 2 : 1;
        return ra - rb;
      });

      const newHitBoxes: TubeTrainHitBox[] = [];
      for (let i = 0; i < activeTrains.length; i++) {
        const train = activeTrains[i];
        const pt = map.project([train.lng, train.lat]);
        const cx = pt.x;
        const cy = pt.y;
        if (cx < -36 || cx > width + 36 || cy < -36 || cy > height + 36) continue;

        const isSelected = train.tripId === selId;
        const isHovered = train.tripId === hovId;
        const showLabel = zoom >= 9.8 || isSelected || isHovered;
        const trainScale = scale * (isSelected ? 1.25 : isHovered ? 1.12 : 1.0);

        drawTubeTrainSymbol(
          ctx,
          cx,
          cy,
          train.bearingDeg,
          trainScale,
          train.color,
          train.textColor,
          train.shortName,
          isSelected,
          isHovered,
          propsRef.current.showStationFlash && train.isDwelling,
          showLabel
        );

        const hitR = showLabel ? Math.max(15, 17 * trainScale) : Math.max(11, 10 * trainScale);
        newHitBoxes.push({
          tripId: train.tripId,
          cx,
          cy,
          halfW: hitR,
          halfH: hitR,
          train,
        });
      }

      hitBoxesRef.current = newHitBoxes;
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
      if (!propsRef.current.visible || !engine) return;
      const clickX = e.point.x;
      const clickY = e.point.y;

      const boxes = hitBoxesRef.current;
      for (let i = boxes.length - 1; i >= 0; i--) {
        const b = boxes[i];
        if (
          clickX >= b.cx - b.halfW &&
          clickX <= b.cx + b.halfW &&
          clickY >= b.cy - b.halfH &&
          clickY <= b.cy + b.halfH
        ) {
          markMapClickConsumed(e.originalEvent);
          const trip = engine.trips.find((t) => t.id === b.tripId);
          const variant = trip ? engine.variantById.get(trip.variantId) : null;
          const line = trip ? engine.lineById.get(trip.lineId) : null;
          if (trip && variant && line) {
            const detailed = evaluateTubeTrainAtTime(
              trip,
              variant,
              line,
              engine.stationById,
              propsRef.current.simTimeSec,
              true
            );
            propsRef.current.onSelectTrain(detailed ?? b.train);
          } else {
            propsRef.current.onSelectTrain(b.train);
          }
          return;
        }
      }
    };

    const handleMove = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const mx = e.point.x;
      const my = e.point.y;

      let foundId: string | null = null;
      for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
        const b = hitBoxesRef.current[i];
        if (
          mx >= b.cx - b.halfW &&
          mx <= b.cx + b.halfW &&
          my >= b.cy - b.halfH &&
          my <= b.cy + b.halfH
        ) {
          foundId = b.tripId;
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
  }, [visible, simTimeSec, isPlaying, selectedTripId, filterLineId, showStationFlash, engine]);

  return null;
};
