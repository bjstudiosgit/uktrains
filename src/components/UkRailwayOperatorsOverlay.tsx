import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import type { BasemapMode } from '../lib/layerPreferences';
import { isDarkBasemapMode } from '../lib/mapStyles';
import {
  addLayerInSlot,
  isMapStyleReady,
  markMapClickConsumed,
  safeRemoveLayersAndSources,
  upsertGeoJsonSource,
  useMapContext,
} from '../lib/mapContext';
import { fetchUkRailVariants, type UkRailVariant } from '../lib/ukRailClient';
import {
  findNearestCorridor,
  getOrBuildUkCorridorGraph,
  getUkRailOperator,
  type UkCorridorGraph,
  type UkRailCorridorSelection,
} from '../lib/ukRailOperators';

export interface UkRailwayOperatorsOverlayProps {
  visible: boolean;
  basemapMode: BasemapMode;
  selectedOperatorCodes: readonly string[];
  selectedCorridorId?: string | null;
  onSelectCorridor?: (corridor: UkRailCorridorSelection) => void;
  onSelectOperator?: (opCode: string) => void;
}

const SRC_ID = 'bj-uk-rail-ops-src';
const LAYER_IDS = [
  'bj-uk-rail-ops-casing',
  'bj-uk-rail-ops-eurostar-casing',
  'bj-uk-rail-ops-single',
  'bj-uk-rail-ops-multi',
  'bj-uk-rail-ops-sel',
];

export const UkRailwayOperatorsOverlay: React.FC<UkRailwayOperatorsOverlayProps> = ({
  visible,
  basemapMode,
  selectedOperatorCodes,
  selectedCorridorId,
  onSelectCorridor,
}) => {
  const { map, styleVersion, activeBasemapMode } = useMapContext();
  const [graph, setGraph] = useState<UkCorridorGraph | null>(null);
  const [variantsMap, setVariantsMap] = useState<Record<string, UkRailVariant> | null>(null);

  const propsRef = useRef({
    visible,
    selectedOperatorCodes,
    selectedCorridorId,
    onSelectCorridor,
  });
  propsRef.current = {
    visible,
    selectedOperatorCodes,
    selectedCorridorId,
    onSelectCorridor,
  };

  // Lazy-load corridor graph & variants only when operator overlay is enabled
  useEffect(() => {
    if (!visible || (graph && variantsMap)) return;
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
  }, [visible, graph, variantsMap]);

  // Build GPU-ready GeoJSON FeatureCollection with per-strand offset index for parallel multi-operator lines
  const geojson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!visible || !graph || !selectedOperatorCodes || selectedOperatorCodes.length === 0) {
      return { type: 'FeatureCollection', features: [] };
    }

    const isAll = selectedOperatorCodes.includes('ALL');
    const opSet = isAll ? null : new Set(selectedOperatorCodes);
    const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

    for (let i = 0; i < graph.chains.length; i++) {
      const chain = graph.chains[i];
      if (chain.path.length < 2) continue;

      const activeOps = opSet
        ? chain.operators.filter((op) => opSet.has(op))
        : chain.operators;
      if (activeOps.length === 0) continue;

      const coords: [number, number][] = chain.path.map(([lat, lng]) => [lng, lat]);
      const m = activeOps.length;

      if (m === 1) {
        features.push({
          type: 'Feature',
          properties: {
            chainId: chain.id,
            op: activeOps[0],
            colour: getUkRailOperator(activeOps[0]).brandColour,
            isMulti: 0,
            offsetIdx: 0,
            strandCount: 1,
          },
          geometry: { type: 'LineString', coordinates: coords },
        });
      } else {
        for (let j = 0; j < m; j++) {
          features.push({
            type: 'Feature',
            properties: {
              chainId: chain.id,
              op: activeOps[j],
              colour: getUkRailOperator(activeOps[j]).brandColour,
              isMulti: 1,
              offsetIdx: j - (m - 1) / 2,
              strandCount: m,
            },
            geometry: { type: 'LineString', coordinates: coords },
          });
        }
      }
    }

    return { type: 'FeatureCollection', features };
  }, [visible, graph, selectedOperatorCodes]);

  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !visible || !graph || !variantsMap) {
      if (map) safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID]);
      return;
    }

    const isDark = isDarkBasemapMode(activeBasemapMode ?? basemapMode);
    const selId = selectedCorridorId ?? '__NONE__';

    upsertGeoJsonSource(map, SRC_ID, geojson);

    if (isDark) {
      addLayerInSlot(
        map,
        {
          id: 'bj-uk-rail-ops-casing',
          type: 'line',
          source: SRC_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': 'rgba(15, 23, 42, 0.72)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 4.2, 8, 5.4, 12, 7.0],
            'line-offset': [
              'interpolate',
              ['linear'],
              ['zoom'],
              4.5,
              ['*', ['get', 'offsetIdx'], 1.8],
              8,
              ['*', ['get', 'offsetIdx'], 2.4],
              11,
              ['*', ['get', 'offsetIdx'], 3.2],
              14,
              ['*', ['get', 'offsetIdx'], 4.0],
            ],
          },
        },
        'slot-rail-ops'
      );
    }

    // Distinctive Eurostar yellow outer trim behind the navy ES corridor strand
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-ops-eurostar-casing',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'op'], 'ES'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#FACC15',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 4.2, 7, 5.2, 10, 6.2, 13, 7.6],
          'line-opacity': 0.96,
          'line-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4.5,
            ['*', ['get', 'offsetIdx'], 1.8],
            8,
            ['*', ['get', 'offsetIdx'], 2.4],
            11,
            ['*', ['get', 'offsetIdx'], 3.2],
            14,
            ['*', ['get', 'offsetIdx'], 4.0],
          ],
        },
      },
      'slot-rail-ops'
    );

    // Single-operator corridors
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-ops-single',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'isMulti'], 0],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'colour'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 2.0, 7, 2.7, 10, 3.4, 13, 4.4],
          'line-opacity': 0.95,
        },
      },
      'slot-rail-ops'
    );

    // Parallel multi-operator offset strands rendered on GPU via line-offset
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-ops-multi',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'isMulti'], 1],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'colour'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 1.45, 7, 1.9, 10, 2.4, 13, 3.1],
          'line-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4.5,
            ['*', ['get', 'offsetIdx'], 1.8],
            8,
            ['*', ['get', 'offsetIdx'], 2.4],
            11,
            ['*', ['get', 'offsetIdx'], 3.2],
            14,
            ['*', ['get', 'offsetIdx'], 4.0],
          ],
          'line-opacity': 0.95,
        },
      },
      'slot-rail-ops'
    );

    // Selected corridor cyan highlight
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-ops-sel',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'chainId'], selId],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#06b6d4',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 5.5, 10, 7.5],
          'line-opacity': 0.85,
        },
      },
      'slot-selected-routes'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!propsRef.current.visible) return;
      const { selectedOperatorCodes: opCodes, onSelectCorridor: cb } = propsRef.current;
      const zoom = map.getZoom();
      const maxSearchDeg = zoom >= 12 ? 0.0025 : zoom >= 9 ? 0.006 : 0.014;
      const corridor = findNearestCorridor(
        graph,
        variantsMap,
        e.lngLat.lat,
        e.lngLat.lng,
        opCodes,
        maxSearchDeg
      );
      if (corridor && cb) {
        markMapClickConsumed(e.originalEvent);
        cb(corridor);
      }
    };

    map.on('click', handleClick);

    return () => {
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID]);
    };
  }, [map, styleVersion, activeBasemapMode, visible, graph, variantsMap, geojson, selectedCorridorId]);

  return null;
};
