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
import {
  fetchUkRailwayStations,
  type UkRailwayStation,
  type UkStationsDataset,
} from '../lib/ukRailClient';
import { EUROSTAR_CONTINENTAL_CRS_SET } from '../lib/eurostarData';

export interface UkRailwayStationsOverlayProps {
  visible: boolean;
  basemapMode: BasemapMode;
  selectedStation: UkRailwayStation | null;
  onSelectStation: (station: UkRailwayStation | null) => void;
  onDatasetLoaded?: (dataset: UkStationsDataset) => void;
}

const SRC_ID = 'bj-uk-rail-stations-src';
const LAYER_IDS = [
  'bj-uk-rail-stations-halo',
  'bj-uk-rail-stations-dot',
  'bj-uk-rail-stations-sel-ring',
  'bj-uk-rail-stations-sel-outer',
  'bj-uk-rail-stations-labels',
  'bj-eurostar-stations-labels',
];

export const UkRailwayStationsOverlay: React.FC<UkRailwayStationsOverlayProps> = ({
  visible,
  basemapMode,
  selectedStation,
  onSelectStation,
  onDatasetLoaded,
}) => {
  const { map, styleVersion, activeBasemapMode } = useMapContext();
  const [stations, setStations] = useState<UkRailwayStation[]>([]);

  const propsRef = useRef({ visible, selectedStation, onSelectStation, onDatasetLoaded });
  propsRef.current = { visible, selectedStation, onSelectStation, onDatasetLoaded };

  // Lazy-load the 2,629 UK stations dataset once visible
  useEffect(() => {
    if (!visible || stations.length > 0) return;
    let cancelled = false;

    fetchUkRailwayStations()
      .then((data) => {
        if (cancelled) return;
        setStations(data.stations);
        propsRef.current.onDatasetLoaded?.(data);
      })
      .catch((err) => {
        console.error('Failed to load national railway stations:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, stations.length]);

  const { geojson, lookup } = useMemo(() => {
    const mapByCrs = new Map<string, UkRailwayStation>();
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
    for (const st of stations) {
      mapByCrs.set(st.crs, st);
      features.push({
        type: 'Feature',
        properties: {
          crs: st.crs,
          name: st.name,
          entries: st.annualEntriesExits ?? 0,
          isEurostarIntl: EUROSTAR_CONTINENTAL_CRS_SET.has(st.crs),
        },
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat],
        },
      });
    }
    return {
      geojson: { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection,
      lookup: mapByCrs,
    };
  }, [stations]);

  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;

  // Mount native GPU MapLibre circle & symbol layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !visible || stations.length === 0) {
      if (map) safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID]);
      return;
    }

    const isDark = isDarkBasemapMode(activeBasemapMode ?? basemapMode);
    const selCrs = selectedStation?.crs ?? '__NONE__';

    upsertGeoJsonSource(map, SRC_ID, geojson);

    // Outer casing halo (yellow trim for continental Eurostar hubs, crisp neutral halo for UK stations)
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-stations-halo',
        type: 'circle',
        source: SRC_ID,
        paint: {
          'circle-radius': [
            'case',
            ['get', 'isEurostarIntl'],
            ['interpolate', ['linear'], ['zoom'], 4.5, 5.4, 7, 6.4, 10, 7.8, 13, 9.2],
            ['interpolate', ['linear'], ['zoom'], 4.5, 3.6, 7, 4.6, 10, 6.0, 13, 7.6],
          ],
          'circle-color': [
            'case',
            ['get', 'isEurostarIntl'],
            '#FACC15',
            isDark ? '#0f172a' : '#ffffff',
          ],
          'circle-opacity': 0.96,
        },
      },
      'slot-stations'
    );

    // Crimson National Rail roundel (Eurostar navy for continental international hubs)
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-stations-dot',
        type: 'circle',
        source: SRC_ID,
        paint: {
          'circle-radius': [
            'case',
            ['get', 'isEurostarIntl'],
            ['interpolate', ['linear'], ['zoom'], 4.5, 3.6, 7, 4.4, 10, 5.8, 13, 7.2],
            ['interpolate', ['linear'], ['zoom'], 4.5, 2.5, 7, 3.3, 10, 4.6, 13, 6.0],
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'crs'], selCrs],
            ['case', ['get', 'isEurostarIntl'], '#0B1F4B', '#be123c'],
            ['get', 'isEurostarIntl'],
            '#0B1F4B',
            '#9f1239',
          ],
          'circle-stroke-width': [
            'case',
            ['get', 'isEurostarIntl'],
            1.4,
            ['interpolate', ['linear'], ['zoom'], 7, 0, 9, 1.1, 12, 1.6],
          ],
          'circle-stroke-color': ['case', ['get', 'isEurostarIntl'], '#FACC15', '#ffffff'],
        },
      },
      'slot-stations'
    );

    // Selected station cyan + amber beacon rings
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-stations-sel-ring',
        type: 'circle',
        source: SRC_ID,
        filter: ['==', ['get', 'crs'], selCrs],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 7.5, 10, 10.5, 13, 12.5],
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-width': 2.4,
          'circle-stroke-color': '#06b6d4',
        },
      },
      'slot-stations'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-stations-sel-outer',
        type: 'circle',
        source: SRC_ID,
        filter: ['==', ['get', 'crs'], selCrs],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 14, 13, 16],
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#f59e0b',
        },
      },
      'slot-stations'
    );

    // GPU collision-checked station labels (prioritised by annual passenger entries)
    addLayerInSlot(
      map,
      {
        id: 'bj-uk-rail-stations-labels',
        type: 'symbol',
        source: SRC_ID,
        filter: ['!', ['get', 'isEurostarIntl']],
        minzoom: 8.2,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 8.2, 9.5, 11, 11, 14, 12],
          'text-offset': [0.85, 0],
          'text-anchor': 'left',
          'text-max-width': 12,
          'symbol-sort-key': ['*', -1, ['get', 'entries']],
          'text-optional': true,
        },
        paint: {
          'text-color': [
            'case',
            ['==', ['get', 'crs'], selCrs],
            isDark ? '#22d3ee' : '#0891b2',
            isDark ? '#f8fafc' : '#0f172a',
          ],
          'text-halo-color': isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)',
          'text-halo-width': 1.6,
        },
      },
      'slot-stations'
    );

    // Continental Eurostar international hub labels visible from corridor zoom
    addLayerInSlot(
      map,
      {
        id: 'bj-eurostar-stations-labels',
        type: 'symbol',
        source: SRC_ID,
        filter: ['==', ['get', 'isEurostarIntl'], true],
        minzoom: 5.0,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5.0, 10, 8.5, 11.5, 13, 12.5],
          'text-offset': [0.95, 0],
          'text-anchor': 'left',
          'text-max-width': 14,
          'text-optional': true,
        },
        paint: {
          'text-color': [
            'case',
            ['==', ['get', 'crs'], selCrs],
            isDark ? '#FACC15' : '#0B1F4B',
            isDark ? '#FEF08A' : '#0B1F4B',
          ],
          'text-halo-color': isDark ? 'rgba(11, 31, 75, 0.94)' : 'rgba(255, 255, 255, 0.96)',
          'text-halo-width': 1.8,
        },
      },
      'slot-stations'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-rail-stations-dot')) return;
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - 10, e.point.y - 10],
        [e.point.x + 10, e.point.y + 10],
      ];
      const hits = map.queryRenderedFeatures(bbox, { layers: ['bj-uk-rail-stations-dot'] });
      if (hits.length === 0) return;
      const crs = String(hits[0].properties?.crs ?? '');
      const st = lookupRef.current.get(crs);
      if (st) {
        markMapClickConsumed(e.originalEvent);
        propsRef.current.onSelectStation(st);
      }
    };

    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', handleClick);
    map.on('mouseenter', 'bj-uk-rail-stations-dot', handleMouseEnter);
    map.on('mouseleave', 'bj-uk-rail-stations-dot', handleMouseLeave);

    return () => {
      map.off('click', handleClick);
      map.off('mouseenter', 'bj-uk-rail-stations-dot', handleMouseEnter);
      map.off('mouseleave', 'bj-uk-rail-stations-dot', handleMouseLeave);
      safeRemoveLayersAndSources(map, LAYER_IDS, [SRC_ID]);
    };
  }, [map, styleVersion, activeBasemapMode, visible, stations.length, geojson, selectedStation]);

  return null;
};
