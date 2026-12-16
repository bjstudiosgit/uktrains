import React, { useCallback, useEffect, useRef } from 'react';
import type { ExpressionSpecification, MapMouseEvent } from 'maplibre-gl';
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
import { EUROSTAR_CONTINENTAL_RAIL_SEGMENTS } from '../lib/eurostarData';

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

// MapLibre 512px zoom 8.0 corresponds to legacy 256px zoom 9.0
const TILE_ZOOM_THRESHOLD = 8.0;

const SRC_ID = 'bj-uk-rail-src';
const SEL_SRC_ID = 'bj-uk-rail-sel-src';
const ALL_LAYER_IDS = [
  ...LAYER_DRAW_ORDER.flatMap((cls) => [`bj-uk-rail-${cls}-casing`, `bj-uk-rail-${cls}`]),
  'bj-uk-rail-sel-halo',
  'bj-uk-rail-sel-core',
  'bj-uk-rail-sel-dash',
];
const CLICK_LAYER_IDS = LAYER_DRAW_ORDER.map((cls) => `bj-uk-rail-${cls}`);

const WIDTH_STOPS: Record<UkRailLayerId, readonly [number, number, number, number]> = {
  main: [1.6, 2.2, 3.0, 3.9],
  branch: [1.15, 1.6, 2.2, 2.85],
  heritage: [1.1, 1.5, 2.15, 2.75],
  freight: [1.1, 1.5, 2.05, 2.65],
  other: [1.0, 1.4, 1.85, 2.25],
  sidings: [0.75, 1.0, 1.35, 1.7],
};

function buildWidthExpression(cls: UkRailLayerId, extraWidth = 0): ExpressionSpecification {
  const [z45, z7, z10, z13] = WIDTH_STOPS[cls];
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    4.5,
    Number((z45 + extraWidth).toFixed(2)),
    7,
    Number((z7 + extraWidth).toFixed(2)),
    10,
    Number((z10 + extraWidth).toFixed(2)),
    13,
    Number((z13 + extraWidth).toFixed(2)),
  ];
}

function segToFeature(seg: UkRailSegmentRecord): GeoJSON.Feature<GeoJSON.LineString> {
  return {
    type: 'Feature',
    properties: {
      id: seg.id,
      cls: seg.cls,
    },
    geometry: {
      type: 'LineString',
      coordinates: seg.path.map(([lat, lng]) => [lng, lat]),
    },
  };
}

export const UkRailwayOverlay: React.FC<UkRailwayOverlayProps> = ({
  visibility,
  basemapMode,
  selectedSegment,
  onSelectSegment,
  onManifestLoaded,
  onLoadingChange,
}) => {
  const { map, styleVersion, activeBasemapMode } = useMapContext();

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

  const styleVersionRef = useRef(styleVersion);
  styleVersionRef.current = styleVersion;

  const manifestRef = useRef<UkRailManifest | null>(null);
  const overviewsRef = useRef<Partial<Record<UkRailLayerId, UkRailOverviewBundle>>>({});
  const inflightOverviewsRef = useRef<Set<UkRailLayerId>>(new Set());
  const inflightTilesRef = useRef<Set<string>>(new Set());
  const segmentLookupRef = useRef<Map<number, UkRailSegmentRecord>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const notifyLoading = useCallback(() => {
    if (!mountedRef.current) return;
    propsRef.current.onLoadingChange?.(Array.from(inflightOverviewsRef.current));
  }, []);

  const syncDataToMap = useCallback(() => {
    if (!map || styleVersionRef.current === 0 || !isMapStyleReady(map)) return;
    const { visibility: vis, selectedSegment: selSeg } = propsRef.current;
    const enabledLayers = LAYER_DRAW_ORDER.filter((cls) => vis[cls]);

    if (enabledLayers.length === 0) {
      segmentLookupRef.current.clear();
      if (map.getSource(SRC_ID)) {
        upsertGeoJsonSource(map, SRC_ID, { type: 'FeatureCollection', features: [] });
      }
      if (map.getSource(SEL_SRC_ID)) {
        upsertGeoJsonSource(map, SEL_SRC_ID, { type: 'FeatureCollection', features: [] });
      }
      return;
    }

    const bounds = map.getBounds();
    const zoom = map.getZoom();
    const north = Math.min(84, bounds.getNorth() + (bounds.getNorth() - bounds.getSouth()) * 0.25);
    const south = Math.max(-84, bounds.getSouth() - (bounds.getNorth() - bounds.getSouth()) * 0.25);
    const east = Math.min(179, bounds.getEast() + (bounds.getEast() - bounds.getWest()) * 0.25);
    const west = Math.max(-179, bounds.getWest() - (bounds.getEast() - bounds.getWest()) * 0.25);

    const inViewport = (seg: UkRailSegmentRecord): boolean => {
      const b = seg.bounds;
      return !(b.maxLat < south || b.minLat > north || b.maxLng < west || b.minLng > east);
    };

    const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    const lookup = new Map<number, UkRailSegmentRecord>();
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
            if (!vis[seg.cls] || lookup.has(seg.id)) continue;
            if (!inViewport(seg) || seg.path.length < 2) continue;
            lookup.set(seg.id, seg);
            features.push(segToFeature(seg));
          }
        } else {
          allViewportTilesCached = false;
          if (!inflightTilesRef.current.has(tileMeta.key)) {
            inflightTilesRef.current.add(tileMeta.key);
            fetchUkRailTile(tileMeta)
              .then(() => {
                inflightTilesRef.current.delete(tileMeta.key);
                if (mountedRef.current) syncDataToMap();
              })
              .catch(() => {
                inflightTilesRef.current.delete(tileMeta.key);
              });
          }
        }
      }
    }

    if (!useDetailedTiles || !allViewportTilesCached) {
      for (const cls of enabledLayers) {
        const ov = overviewsRef.current[cls] ?? getCachedUkRailOverview(cls);
        if (!ov) continue;
        if (!overviewsRef.current[cls]) {
          overviewsRef.current[cls] = ov;
        }
        for (const seg of ov.segments) {
          if (lookup.has(seg.id) || seg.path.length < 2) continue;
          // At national zoom (< TILE_ZOOM_THRESHOLD), load all UK overview segments once so GPU panning is instant!
          if (useDetailedTiles && !inViewport(seg)) continue;
          lookup.set(seg.id, seg);
          features.push(segToFeature(seg));
        }
      }
    }

    // Always include Eurostar continental high-speed corridor segments (Channel Tunnel, LGV Nord,
    // HSL 1, HSL 4 & HSL-Zuid) when Main Railway Lines is enabled, including at high zoom where
    // UK-only detailed tiles do not cover continental Europe.
    if (vis.main) {
      for (const seg of EUROSTAR_CONTINENTAL_RAIL_SEGMENTS) {
        if (lookup.has(seg.id) || seg.path.length < 2) continue;
        if (useDetailedTiles && !inViewport(seg)) continue;
        lookup.set(seg.id, seg);
        features.push(segToFeature(seg));
      }
    }

    segmentLookupRef.current = lookup;
    upsertGeoJsonSource(map, SRC_ID, { type: 'FeatureCollection', features });

    // Selected segment highlight
    const selFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
    if (selSeg && vis[selSeg.cls] && selSeg.path.length >= 2) {
      const activeSel = lookup.get(selSeg.id) ?? selSeg;
      selFeatures.push({
        type: 'Feature',
        properties: { colour: UK_RAIL_LAYER_MAP[activeSel.cls].colour },
        geometry: {
          type: 'LineString',
          coordinates: activeSel.path.map(([lat, lng]) => [lng, lat]),
        },
      });
    }
    upsertGeoJsonSource(map, SEL_SRC_ID, { type: 'FeatureCollection', features: selFeatures });
  }, [map]);

  // Load lightweight manifest once
  useEffect(() => {
    fetchUkRailManifest()
      .then((m) => {
        if (!mountedRef.current) return;
        manifestRef.current = m;
        propsRef.current.onManifestLoaded?.(m);
        syncDataToMap();
      })
      .catch((err) => {
        console.warn('UK rail manifest fetch failed:', err);
      });
  }, [syncDataToMap]);

  // Lazy-fetch overview bundles for enabled rail classes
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
        syncDataToMap();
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
          syncDataToMap();
        })
        .catch((err) => {
          inflightOverviewsRef.current.delete(cls);
          console.warn(`UK rail overview fetch failed (${cls}):`, err);
          notifyLoading();
        });
    }
  }, [visMain, visBranch, visFreight, visSidings, visHeritage, visOther, notifyLoading, syncDataToMap]);

  // Attach native GPU MapLibre sources & layers whenever map or styleVersion changes
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map)) return;

    const isDark = isDarkBasemapMode(activeBasemapMode ?? propsRef.current.basemapMode);

    upsertGeoJsonSource(map, SRC_ID, { type: 'FeatureCollection', features: [] });
    upsertGeoJsonSource(map, SEL_SRC_ID, { type: 'FeatureCollection', features: [] });

    for (const cls of LAYER_DRAW_ORDER) {
      const colour = UK_RAIL_LAYER_MAP[cls].colour;
      const isHeritage = cls === 'heritage';
      const widthExpr = buildWidthExpression(cls);

      if (isDark) {
        addLayerInSlot(
          map,
          {
            id: `bj-uk-rail-${cls}-casing`,
            type: 'line',
            source: SRC_ID,
            filter: ['==', ['get', 'cls'], cls],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': 'rgba(15, 23, 42, 0.78)',
              'line-width': buildWidthExpression(cls, 1.8),
              'line-opacity': cls === 'sidings' ? 0.55 : 0.88,
              ...(isHeritage ? { 'line-dasharray': [4, 2.5] } : {}),
            },
          },
          'slot-rail'
        );
      }

      addLayerInSlot(
        map,
        {
          id: `bj-uk-rail-${cls}`,
          type: 'line',
          source: SRC_ID,
          filter: ['==', ['get', 'cls'], cls],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': colour,
            'line-width': widthExpr,
            'line-opacity': cls === 'sidings' ? 0.8 : cls === 'other' ? 0.9 : 0.96,
            ...(isHeritage ? { 'line-dasharray': [4, 2.5] } : {}),
          },
        },
        'slot-rail'
      );
    }

    // Selected rail segment highlight layers
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-sel-halo',
        type: 'line',
        source: SEL_SRC_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 8.5, 'line-opacity': 0.98 },
      },
      'slot-selected-routes'
    );
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-sel-core',
        type: 'line',
        source: SEL_SRC_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'colour'], 'line-width': 5.2, 'line-opacity': 1 },
      },
      'slot-selected-routes'
    );
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-sel-dash',
        type: 'line',
        source: SEL_SRC_ID,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#fde047',
          'line-width': 1.8,
          'line-dasharray': [3, 2],
        },
      },
      'slot-selected-routes'
    );

    syncDataToMap();

    const handleMoveEnd = () => {
      if (map.getZoom() >= TILE_ZOOM_THRESHOLD - 0.5) {
        syncDataToMap();
      }
    };

    const handleClick = (e: MapMouseEvent) => {
      const { visibility: vis, onSelectSegment: onSel } = propsRef.current;
      const activeLayerIds = CLICK_LAYER_IDS.filter(
        (id, idx) => vis[LAYER_DRAW_ORDER[idx]] && Boolean(map.getLayer(id))
      );
      if (activeLayerIds.length === 0) return;

      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 8, e.point.y - 8],
        [e.point.x + 8, e.point.y + 8],
      ];
      const hits = map.queryRenderedFeatures(bbox, { layers: activeLayerIds });
      if (hits.length === 0) return;

      const hitId = Number(hits[0].properties?.id);
      const seg = segmentLookupRef.current.get(hitId);
      if (seg) {
        markMapClickConsumed(e.originalEvent);
        onSel(seg);
      }
    };

    map.on('moveend', handleMoveEnd);
    map.on('click', handleClick);

    return () => {
      map.off('moveend', handleMoveEnd);
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, ALL_LAYER_IDS, [SRC_ID, SEL_SRC_ID]);
    };
  }, [map, styleVersion, activeBasemapMode, syncDataToMap]);

  // Sync data when visibility or selected segment changes
  useEffect(() => {
    syncDataToMap();
  }, [visibility, selectedSegment, syncDataToMap]);

  return null;
};
