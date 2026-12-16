import React, { useEffect, useMemo, useRef } from 'react';
import type { MapMouseEvent } from 'maplibre-gl';
import {
  addLayerInSlot,
  isMapStyleReady,
  markMapClickConsumed,
  safeRemoveLayersAndSources,
  upsertGeoJsonSource,
  useMapContext,
} from '../lib/mapContext';
import {
  getMetrolinkLineColor,
  getRailOperatorStyle,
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

const BUS_LINE_COLOR = '#0284c7';
const BUS_SELECTED_COLOR = '#0369a1';
const RAIL_TRACK_COLOR = '#334155';

const SRC_ID = 'bj-gm-transit-routes-src';
const SEL_SRC_ID = 'bj-gm-transit-routes-sel-src';
const LAYER_IDS = [
  'bj-gm-bus-routes',
  'bj-gm-rail-routes-casing',
  'bj-gm-rail-routes-core',
  'bj-gm-rail-routes-dash',
  'bj-gm-tram-routes-casing',
  'bj-gm-tram-routes-core',
  'bj-gm-sel-route-casing',
  'bj-gm-sel-route-core',
];
const CLICK_LAYER_IDS = ['bj-gm-tram-routes-core', 'bj-gm-rail-routes-core', 'bj-gm-bus-routes'];

function pushSegments(
  out: GeoJSON.Feature<GeoJSON.LineString>[],
  segments: Array<Array<[number, number]>>,
  props: Record<string, string | number | boolean>
) {
  for (const seg of segments) {
    if (seg.length < 2) continue;
    out.push({
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'LineString',
        coordinates: seg.map(([lat, lng]) => [lng, lat]),
      },
    });
  }
}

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
  const { map, styleVersion } = useMapContext();
  const onSelectRef = useRef(onSelectRouteVariant);
  onSelectRef.current = onSelectRouteVariant;

  const { bgGeoJson, selGeoJson, hasSelection } = useMemo(() => {
    const bgFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    const selFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];

    if (busRoutesVisible) {
      for (const svc of filteredBusServices) {
        const pickedPrimaryDir = new Set<string>();
        const primaryStopCountByDir = new Map<string, number>();
        const pickedLongDir = new Set<string>();

        for (const v of svc.variants) {
          if (!v.hasPublishedGeometry) continue;
          const isSel = selectedVariant?.variantId === v.variantId;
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
            showFullRouteBeyondOldham && v.fullPath.length >= 2
              ? [v.fullPath]
              : v.localSegments.length > 0
                ? v.localSegments
                : v.fullPath.length >= 2
                  ? [v.fullPath]
                  : [];
          if (segs.length === 0) continue;
          pushSegments(isSel ? selFeatures : bgFeatures, segs, {
            serviceId: svc.serviceId,
            variantId: v.variantId,
            mode: 'bus',
            color: isSel ? BUS_SELECTED_COLOR : BUS_LINE_COLOR,
          });
        }
      }
    }

    if (railRoutesVisible) {
      const coveredEdgesGlobal = new Set<string>();
      const singleOperatorMode = filteredRailServices.length === 1;
      for (const svc of filteredRailServices) {
        const coveredEdgesSvc = singleOperatorMode ? new Set<string>() : coveredEdgesGlobal;
        const withGeom = svc.variants.filter((v) => v.hasPublishedGeometry);
        const byCoverageDesc = [...withGeom].sort(
          (a, b) => b.stops.length - a.stops.length || b.tripCount - a.tripCount
        );

        for (const v of byCoverageDesc) {
          const isSel = selectedVariant?.variantId === v.variantId;
          let addsNewTrackEdge = false;
          const edgeKeys: string[] = [];
          for (let i = 1; i < v.stops.length; i++) {
            const a = v.stops[i - 1].stopId;
            const b = v.stops[i].stopId;
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            edgeKeys.push(key);
            if (!coveredEdgesSvc.has(key)) addsNewTrackEdge = true;
          }
          if (!isSel && !addsNewTrackEdge) continue;
          for (const key of edgeKeys) coveredEdgesSvc.add(key);

          const segs =
            (showFullRouteBeyondOldham || isSel) && v.fullPath.length >= 2
              ? [v.fullPath]
              : v.localSegments.length > 0
                ? v.localSegments
                : v.fullPath.length >= 2
                  ? [v.fullPath]
                  : [];
          if (segs.length === 0) continue;
          const color = isSel
            ? getRailOperatorStyle(svc.serviceCode).selected
            : singleOperatorMode
              ? getRailOperatorStyle(svc.serviceCode).line
              : RAIL_TRACK_COLOR;
          pushSegments(isSel ? selFeatures : bgFeatures, segs, {
            serviceId: svc.serviceId,
            variantId: v.variantId,
            mode: 'train',
            color,
          });
        }
      }
    }

    if (tramRoutesVisible) {
      for (const svc of filteredTramServices) {
        const withGeom = svc.variants.filter((v) => v.hasPublishedGeometry);
        const byLengthDesc = [...withGeom].sort(
          (a, b) => b.stops.length - a.stops.length || b.tripCount - a.tripCount
        );
        const pickedDir = new Set<string>();
        const coveredTermini = new Set<string>();

        for (const v of byLengthDesc) {
          const isSel = selectedVariant?.variantId === v.variantId;
          const origKey = v.stops[0]?.name ?? v.origin;
          const destKey = v.stops[v.stops.length - 1]?.name ?? v.destination;
          const coversNewTerminus =
            !coveredTermini.has(origKey) || !coveredTermini.has(destKey);

          if (!isSel && pickedDir.has(v.directionId) && !coversNewTerminus) continue;
          pickedDir.add(v.directionId);
          coveredTermini.add(origKey);
          coveredTermini.add(destKey);

          const segs = v.fullPath.length >= 2 ? [v.fullPath] : v.localSegments;
          if (segs.length === 0) continue;
          const palette = getMetrolinkLineColor(svc.serviceCode);
          pushSegments(isSel ? selFeatures : bgFeatures, segs, {
            serviceId: svc.serviceId,
            variantId: v.variantId,
            mode: 'tram',
            color: isSel ? palette.selected : palette.line,
          });
        }
      }
    }

    if (selectedVariant && selectedVariant.hasPublishedGeometry && selFeatures.length === 0) {
      const segs =
        (selectedVariant.mode === 'tram' ||
          selectedVariant.mode === 'train' ||
          showFullRouteBeyondOldham) &&
        selectedVariant.fullPath.length >= 2
          ? [selectedVariant.fullPath]
          : selectedVariant.localSegments.length > 0
            ? selectedVariant.localSegments
            : selectedVariant.fullPath.length >= 2
              ? [selectedVariant.fullPath]
              : [];
      if (segs.length > 0) {
        const mainColor =
          selectedVariant.mode === 'train'
            ? getRailOperatorStyle(selectedVariant.serviceCode).selected
            : selectedVariant.mode === 'tram'
              ? getMetrolinkLineColor(selectedVariant.serviceCode).selected
              : BUS_SELECTED_COLOR;
        pushSegments(selFeatures, segs, {
          serviceId: selectedVariant.serviceId,
          variantId: selectedVariant.variantId,
          mode: selectedVariant.mode,
          color: mainColor,
        });
      }
    }

    return {
      bgGeoJson: { type: 'FeatureCollection', features: bgFeatures } as GeoJSON.FeatureCollection,
      selGeoJson: { type: 'FeatureCollection', features: selFeatures } as GeoJSON.FeatureCollection,
      hasSelection: Boolean(selectedVariant),
    };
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

  useEffect(() => {
    const hasAny = bgGeoJson.features.length > 0 || selGeoJson.features.length > 0;
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !hasAny) {
      if (map) safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID, SEL_SRC_ID]);
      return;
    }

    upsertGeoJsonSource(map, SRC_ID, bgGeoJson);
    upsertGeoJsonSource(map, SEL_SRC_ID, selGeoJson);

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-bus-routes',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'bus'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.3, 11, 1.8, 13, 2.5],
          'line-opacity': hasSelection ? 0.2 : 0.56,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-rail-routes-casing',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'train'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 4.8, 12, 5.6, 14, 6.6],
          'line-opacity': hasSelection ? 0.3 : 0.84,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-rail-routes-core',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'train'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.7, 12, 3.5, 14, 4.2],
          'line-opacity': hasSelection ? 0.3 : 0.88,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-rail-routes-dash',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'train'],
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.4,
          'line-dasharray': [3, 3],
          'line-opacity': hasSelection ? 0.25 : 0.82,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-tram-routes-casing',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'tram'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5.2, 12, 6.0, 14, 6.8],
          'line-opacity': hasSelection ? 0.35 : 0.88,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-tram-routes-core',
        type: 'line',
        source: SRC_ID,
        filter: ['==', ['get', 'mode'], 'tram'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.0, 12, 3.6, 14, 4.4],
          'line-opacity': hasSelection ? 0.35 : 0.92,
        },
      },
      'slot-transit-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-sel-route-casing',
        type: 'line',
        source: SEL_SRC_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 8.6,
          'line-opacity': 0.96,
        },
      },
      'slot-selected-routes'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-gm-sel-route-core',
        type: 'line',
        source: SEL_SRC_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 5.2,
          'line-opacity': 1,
        },
      },
      'slot-selected-routes'
    );

    const handleClick = (e: MapMouseEvent) => {
      const activeLayers = CLICK_LAYER_IDS.filter((id) => Boolean(map.getLayer(id)));
      if (activeLayers.length === 0) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 8, e.point.y - 8],
        [e.point.x + 8, e.point.y + 8],
      ];
      const hits = map.queryRenderedFeatures(bbox, { layers: activeLayers });
      const hit = hits[0];
      if (!hit?.properties?.serviceId || !hit?.properties?.variantId) return;
      markMapClickConsumed(e.originalEvent);
      onSelectRef.current(String(hit.properties.serviceId), String(hit.properties.variantId));
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID, SEL_SRC_ID]);
    };
  }, [map, styleVersion, bgGeoJson, selGeoJson, hasSelection]);

  return null;
};
