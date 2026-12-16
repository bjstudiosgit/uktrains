import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { LngLatBoundsLike, MapMouseEvent } from 'maplibre-gl';
import {
  addLayerInSlot,
  isMapStyleReady,
  markMapClickConsumed,
  safeRemoveLayersAndSources,
  upsertGeoJsonSource,
  useMapContext,
} from '../lib/mapContext';
import {
  fetchUkCountries,
  fetchUkRegionsWithValidation,
  type GeoBoundsBox,
  type RegionCountryFilter,
  type RegionItlClassification,
  type UkCountryBoundary,
  type UkCountryName,
  type UkRegionBoundary,
} from '../lib/ukNationalBoundaries';
import {
  fetchUkCountiesWithValidation,
  type UkCountyBoundary,
  type UkCountyClassification,
} from '../lib/ceremonialCountiesClient';
import { MapOverlayMarker } from './MapOverlayMarker';

export interface SelectedUkRegion {
  code: string;
  gssCode: string | null;
  name: string;
  officialName: string;
  country: UkCountryName;
  classification: RegionItlClassification;
  classificationLabel: string;
  futureSubLevel: 'ITL3' | null;
  source: string;
  color: string;
}

/** Backward-compatible alias */
export type SelectedEnglishRegion = SelectedUkRegion;

export interface UkRegionsStatus {
  downloadedCount: number;
  validatedCount: number;
  renderedCount: number;
  filteredCount: number;
}

/** Backward-compatible alias */
export type EnglishRegionsStatus = UkRegionsStatus;

export interface SelectedUkCounty {
  code: string;
  sourceId: string;
  name: string;
  officialName: string;
  country: UkCountryName;
  classification: UkCountyClassification;
  designation: string;
  vintage: string;
  source: string;
  attribution: string;
  areaKm2: number | null;
  color: string;
}

/** Backward-compatible alias */
export type SelectedCeremonialCounty = SelectedUkCounty;

export interface UkCountiesStatus {
  downloadedCount: number;
  validatedCount: number;
  renderedCount: number;
  filteredCount: number;
}

/** Backward-compatible alias */
export type CeremonialCountiesStatus = UkCountiesStatus;

export interface UkNationalBoundaryOverlayProps {
  viewMode?: 'uk' | 'england' | 'region' | 'county';
  selectedCountryCode?: string | null;
  selectedRegionCode: string | null;
  selectedCountyCode?: string | null;
  countriesVisible: boolean;
  regionsVisible: boolean;
  regionCountryFilter?: RegionCountryFilter;
  countiesVisible?: boolean;
  countyCountryFilter?: RegionCountryFilter;
  countryPopulationColorsByCode?: ReadonlyMap<string, string> | null;
  regionPopulationColorsByCode?: ReadonlyMap<string, string> | null;
  countyPopulationColorsByCode?: ReadonlyMap<string, string> | null;
  suppressCountryFill?: boolean;
  suppressAutoFit?: boolean;
  mapZoom?: number;
  sidebarOpen?: boolean;
  onSelectCountry?: (countryName: string, countryCode?: string) => void;
  onSelectRegion?: (region: SelectedUkRegion | null) => void;
  onRegionsStatusChange?: (status: UkRegionsStatus) => void;
  onSelectCeremonialCounty?: (county: SelectedUkCounty | null) => void;
  onCeremonialCountiesStatusChange?: (status: UkCountiesStatus) => void;
}

const COUNTRY_COLORS: Record<string, string> = {
  England: '#2563eb',
  Scotland: '#7c3aed',
  Wales: '#16a34a',
  'Northern Ireland': '#ea580c',
};

const COUNTRY_LABEL_POSITIONS: Record<string, { lat: number; lng: number }> = {
  England: { lat: 52.55, lng: -1.45 },
  Scotland: { lat: 56.75, lng: -4.2 },
  Wales: { lat: 52.28, lng: -3.75 },
  'Northern Ireland': { lat: 54.65, lng: -6.7 },
};

export const UK_REGION_COLORS_BY_CODE: Record<string, string> = {
  TLC: '#7c3aed',
  TLD: '#0d9488',
  TLE: '#ea580c',
  TLF: '#2563eb',
  TLG: '#dc2626',
  TLH: '#16a34a',
  TLI: '#db2777',
  TLJ: '#d97706',
  TLK: '#4f46e5',
  E12000001: '#7c3aed',
  E12000002: '#0d9488',
  E12000003: '#ea580c',
  E12000004: '#2563eb',
  E12000005: '#dc2626',
  E12000006: '#16a34a',
  E12000007: '#db2777',
  E12000008: '#d97706',
  E12000009: '#4f46e5',
  TLL3: '#d97706',
  TLL4: '#059669',
  TLL5: '#9333ea',
  TLM0: '#16a34a',
  TLM1: '#2563eb',
  TLM2: '#0284c7',
  TLM3: '#e11d48',
  TLM5: '#9333ea',
  TLM9: '#ca8a04',
  TLN0: '#0891b2',
};

const UK_REGION_COLORS_BY_NAME: Record<string, string> = {
  'north east': '#7c3aed',
  'north west': '#0d9488',
  'yorkshire and the humber': '#ea580c',
  'east midlands': '#2563eb',
  'west midlands': '#dc2626',
  'east of england': '#16a34a',
  london: '#db2777',
  'south east': '#d97706',
  'south west': '#4f46e5',
  'north wales': '#d97706',
  'mid and south west wales': '#059669',
  'south east wales': '#9333ea',
  'eastern scotland': '#16a34a',
  'east central scotland': '#2563eb',
  'highlands and islands': '#0284c7',
  'west central scotland': '#e11d48',
  'north eastern scotland': '#9333ea',
  'southern scotland': '#ca8a04',
  'northern ireland': '#0891b2',
};

const REGION_LABEL_POSITION_OVERRIDES: Record<string, { lat: number; lng: number }> = {
  TLC: { lat: 55.12, lng: -1.78 },
  TLD: { lat: 54.22, lng: -2.75 },
  TLE: { lat: 53.75, lng: -1.05 },
  TLF: { lat: 52.95, lng: -0.68 },
  TLG: { lat: 52.38, lng: -2.25 },
  TLH: { lat: 52.26, lng: 0.65 },
  TLI: { lat: 51.5, lng: -0.1 },
  TLJ: { lat: 51.02, lng: -0.95 },
  TLK: { lat: 50.95, lng: -3.45 },
  TLL3: { lat: 53.02, lng: -3.65 },
  TLL4: { lat: 52.22, lng: -3.82 },
  TLL5: { lat: 51.68, lng: -3.18 },
  TLM0: { lat: 56.62, lng: -3.55 },
  TLM1: { lat: 55.94, lng: -2.75 },
  TLM2: { lat: 57.58, lng: -4.75 },
  TLM3: { lat: 55.78, lng: -4.45 },
  TLM5: { lat: 57.24, lng: -2.55 },
  TLM9: { lat: 55.25, lng: -3.65 },
  TLN0: { lat: 54.65, lng: -6.72 },
};

export function getUkRegionColor(code: string, name: string): string {
  return (
    UK_REGION_COLORS_BY_CODE[code] ||
    UK_REGION_COLORS_BY_NAME[name.toLowerCase()] ||
    '#0d9488'
  );
}

/** Backward-compatible alias */
export const getEnglishRegionColor = getUkRegionColor;

function getViewportPadding(sidebarOpen: boolean) {
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
  return {
    top: isDesktop ? 64 : 56,
    right: 24,
    bottom: 24,
    left: isDesktop && sidebarOpen ? 380 : 24,
  };
}

function toLngLatBounds(box: GeoBoundsBox): LngLatBoundsLike {
  return [
    [box.minLng, box.minLat],
    [box.maxLng, box.maxLat],
  ];
}

function mergeBoundsBoxes(boxes: Array<GeoBoundsBox | null | undefined>): GeoBoundsBox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let hasAny = false;
  for (const b of boxes) {
    if (!b) continue;
    hasAny = true;
    if (b.minLat < minLat) minLat = b.minLat;
    if (b.maxLat > maxLat) maxLat = b.maxLat;
    if (b.minLng < minLng) minLng = b.minLng;
    if (b.maxLng > maxLng) maxLng = b.maxLng;
  }
  return hasAny ? { minLat, maxLat, minLng, maxLng } : null;
}

function getBoundsCenter(box: GeoBoundsBox | null): { lat: number; lng: number } | null {
  if (!box) return null;
  return {
    lat: (box.minLat + box.maxLat) / 2,
    lng: (box.minLng + box.maxLng) / 2,
  };
}

function ringsToMultiPolygon(
  rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>
): GeoJSON.MultiPolygon {
  const polygons: GeoJSON.Position[][][] = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const coords: GeoJSON.Position[] = ring.map(([lat, lng]) => [lng, lat]);
    const first = coords[0];
    const last = coords[coords.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      coords.push([first[0], first[1]]);
    }
    polygons.push([coords]);
  }
  return {
    type: 'MultiPolygon',
    coordinates: polygons,
  };
}

function latLngToMercatorPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 512 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function boxesOverlap(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number }
): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

const COUNTRY_SRC = 'bj-uk-countries-src';
const REGION_SRC = 'bj-uk-regions-src';
const COUNTY_SRC = 'bj-uk-counties-src';

const COUNTRY_LAYERS = ['bj-uk-countries-fill', 'bj-uk-countries-line'];
const REGION_LAYERS = ['bj-uk-regions-fill', 'bj-uk-regions-line'];
const COUNTY_LAYERS = ['bj-uk-counties-fill', 'bj-uk-counties-line'];

export const UkNationalBoundaryOverlay: React.FC<UkNationalBoundaryOverlayProps> = ({
  selectedCountryCode = null,
  selectedRegionCode,
  selectedCountyCode = null,
  countriesVisible,
  regionsVisible,
  regionCountryFilter = 'all',
  countiesVisible = false,
  countyCountryFilter = 'all',
  countryPopulationColorsByCode = null,
  regionPopulationColorsByCode = null,
  countyPopulationColorsByCode = null,
  suppressCountryFill = false,
  suppressAutoFit = false,
  mapZoom = 5.1,
  sidebarOpen = true,
  onSelectCountry,
  onSelectRegion,
  onRegionsStatusChange,
  onSelectCeremonialCounty,
  onCeremonialCountiesStatusChange,
}) => {
  const { map, styleVersion } = useMapContext();

  const [countries, setCountries] = useState<UkCountryBoundary[]>([]);
  const [regions, setRegions] = useState<UkRegionBoundary[]>([]);
  const [regionCounts, setRegionCounts] = useState<{ downloaded: number; validated: number }>({
    downloaded: 0,
    validated: 0,
  });
  const [ukCounties, setUkCounties] = useState<UkCountyBoundary[]>([]);
  const [countyCounts, setCountyCounts] = useState<{ downloaded: number; validated: number }>({
    downloaded: 0,
    validated: 0,
  });

  const prevRegionsVisibleRef = useRef<boolean>(false);
  const prevRegionCountryFilterRef = useRef<RegionCountryFilter>(regionCountryFilter);
  const prevSelectedRegionRef = useRef<string | null>(null);
  const prevCountiesVisibleRef = useRef<boolean>(false);
  const prevCountyCountryFilterRef = useRef<RegionCountryFilter>(countyCountryFilter);
  const prevSelectedCountyRef = useRef<string | null>(null);

  const sidebarOpenRef = useRef<boolean>(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const suppressAutoFitRef = useRef<boolean>(suppressAutoFit);
  suppressAutoFitRef.current = suppressAutoFit;
  const regionPopColorsRef = useRef(regionPopulationColorsByCode);
  regionPopColorsRef.current = regionPopulationColorsByCode;
  const countyPopColorsRef = useRef(countyPopulationColorsByCode);
  countyPopColorsRef.current = countyPopulationColorsByCode;

  const onSelectCountryRef = useRef(onSelectCountry);
  onSelectCountryRef.current = onSelectCountry;
  const onSelectRegionRef = useRef(onSelectRegion);
  onSelectRegionRef.current = onSelectRegion;
  const onRegionsStatusChangeRef = useRef(onRegionsStatusChange);
  onRegionsStatusChangeRef.current = onRegionsStatusChange;
  const onSelectCeremonialCountyRef = useRef(onSelectCeremonialCounty);
  onSelectCeremonialCountyRef.current = onSelectCeremonialCounty;
  const onCeremonialCountiesStatusChangeRef = useRef(onCeremonialCountiesStatusChange);
  onCeremonialCountiesStatusChangeRef.current = onCeremonialCountiesStatusChange;

  useEffect(() => {
    if (!countriesVisible || countries.length > 0) return;
    let cancelled = false;
    fetchUkCountries().then((data) => {
      if (!cancelled) setCountries(data);
    });
    return () => {
      cancelled = true;
    };
  }, [countriesVisible, countries.length]);

  useEffect(() => {
    if (!regionsVisible || regions.length > 0) return;
    let cancelled = false;
    fetchUkRegionsWithValidation().then((res) => {
      if (cancelled) return;
      setRegions(res.regions);
      setRegionCounts({
        downloaded: res.downloadedCount,
        validated: res.validatedCount,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [regionsVisible, regions.length]);

  useEffect(() => {
    if (!countiesVisible || ukCounties.length > 0) return;
    let cancelled = false;
    fetchUkCountiesWithValidation().then((res) => {
      if (cancelled) return;
      setUkCounties(res.counties);
      setCountyCounts({
        downloaded: res.downloadedCount,
        validated: res.validatedCount,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [countiesVisible, ukCounties.length]);

  const filteredRegions = useMemo(() => {
    if (regionCountryFilter === 'all') return regions;
    return regions.filter((r) => r.country === regionCountryFilter);
  }, [regions, regionCountryFilter]);

  const filteredCounties = useMemo(() => {
    if (countyCountryFilter === 'all') return ukCounties;
    return ukCounties.filter((c) => c.country === countyCountryFilter);
  }, [ukCounties, countyCountryFilter]);

  // 1. Countries GPU layers
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !countriesVisible || countries.length === 0) {
      if (map) safeRemoveLayersAndSources(map, COUNTRY_LAYERS, [COUNTRY_SRC]);
      return;
    }

    const features: GeoJSON.Feature<GeoJSON.MultiPolygon>[] = [];
    for (const c of countries) {
      if (!c.rings || c.rings.length === 0) continue;
      const popColor = countryPopulationColorsByCode?.get(c.code);
      const isPassive = suppressCountryFill && !popColor;
      const isSelected = selectedCountryCode === c.code || selectedCountryCode === c.name;
      const color = popColor || COUNTRY_COLORS[c.name] || '#2563eb';
      features.push({
        type: 'Feature',
        properties: {
          code: c.code,
          name: c.name,
          fillColor: color,
          fillOpacity: isPassive ? 0 : popColor ? (isSelected ? 0.74 : 0.62) : isSelected ? 0.52 : 0.36,
          lineWidth: isPassive ? 1.4 : isSelected ? 3.2 : 2.0,
          lineOpacity: isPassive ? 0.55 : 0.92,
          clickable: !isPassive,
        },
        geometry: ringsToMultiPolygon(c.rings),
      });
    }

    upsertGeoJsonSource(map, COUNTRY_SRC, { type: 'FeatureCollection', features });

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-countries-fill',
        type: 'fill',
        source: COUNTRY_SRC,
        paint: {
          'fill-color': ['get', 'fillColor'],
          'fill-opacity': ['get', 'fillOpacity'],
        },
      },
      'slot-boundaries'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-countries-line',
        type: 'line',
        source: COUNTRY_SRC,
        paint: {
          'line-color': '#0f172a',
          'line-width': ['get', 'lineWidth'],
          'line-opacity': ['get', 'lineOpacity'],
        },
      },
      'slot-boundaries'
    );

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-countries-fill')) return;
      const hits = map.queryRenderedFeatures(e.point, { layers: ['bj-uk-countries-fill'] });
      const hit = hits[0];
      if (!hit || !hit.properties?.clickable) return;
      markMapClickConsumed(e.originalEvent);
      onSelectCountryRef.current?.(String(hit.properties.name), String(hit.properties.code));
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, COUNTRY_LAYERS, [COUNTRY_SRC]);
    };
  }, [
    map,
    styleVersion,
    countriesVisible,
    countries,
    countryPopulationColorsByCode,
    selectedCountryCode,
    suppressCountryFill,
  ]);

  // 2. UK Regions GPU layers (19 official ONS ITL1/ITL2 areas)
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !regionsVisible || filteredRegions.length === 0) {
      if (!regionsVisible) prevRegionsVisibleRef.current = false;
      onRegionsStatusChangeRef.current?.({
        downloadedCount: regionCounts.downloaded,
        validatedCount: regionCounts.validated,
        renderedCount: 0,
        filteredCount: filteredRegions.length,
      });
      if (map) safeRemoveLayersAndSources(map, REGION_LAYERS, [REGION_SRC]);
      return;
    }

    const wasVisible = prevRegionsVisibleRef.current;
    prevRegionsVisibleRef.current = true;
    const filterChanged = prevRegionCountryFilterRef.current !== regionCountryFilter;
    prevRegionCountryFilterRef.current = regionCountryFilter;

    const regByCode = new Map<string, UkRegionBoundary>();
    const features: GeoJSON.Feature<GeoJSON.MultiPolygon>[] = [];

    for (const reg of filteredRegions) {
      if (!reg.rings || reg.rings.length === 0) continue;
      regByCode.set(reg.code, reg);
      const popColor = regionPopulationColorsByCode?.get(reg.code);
      const color = popColor || getUkRegionColor(reg.code, reg.name);
      const isSelected = selectedRegionCode === reg.code;
      features.push({
        type: 'Feature',
        properties: {
          code: reg.code,
          fillColor: color,
          fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.56 : 0.36,
          lineColor: isSelected ? '#0f172a' : '#1e293b',
          lineWidth: isSelected ? 3.4 : 1.9,
        },
        geometry: ringsToMultiPolygon(reg.rings),
      });
    }

    upsertGeoJsonSource(map, REGION_SRC, { type: 'FeatureCollection', features });

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-regions-fill',
        type: 'fill',
        source: REGION_SRC,
        paint: {
          'fill-color': ['get', 'fillColor'],
          'fill-opacity': ['get', 'fillOpacity'],
        },
      },
      'slot-boundaries'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-regions-line',
        type: 'line',
        source: REGION_SRC,
        paint: {
          'line-color': ['get', 'lineColor'],
          'line-width': ['get', 'lineWidth'],
          'line-opacity': 0.92,
        },
      },
      'slot-boundaries'
    );

    onRegionsStatusChangeRef.current?.({
      downloadedCount: regionCounts.downloaded,
      validatedCount: regionCounts.validated,
      renderedCount: features.length,
      filteredCount: filteredRegions.length,
    });

    const allBounds = mergeBoundsBoxes(filteredRegions.map((r) => r.bounds));
    if (
      allBounds &&
      !selectedRegionCode &&
      !suppressAutoFitRef.current &&
      (!wasVisible || filterChanged)
    ) {
      map.fitBounds(toLngLatBounds(allBounds), {
        padding: getViewportPadding(sidebarOpenRef.current),
      });
    }

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-regions-fill')) return;
      // Let counties take priority if also visible and hit
      if (map.getLayer('bj-uk-counties-fill')) {
        const countyHits = map.queryRenderedFeatures(e.point, { layers: ['bj-uk-counties-fill'] });
        if (countyHits.length > 0) return;
      }
      const hits = map.queryRenderedFeatures(e.point, { layers: ['bj-uk-regions-fill'] });
      const code = hits[0]?.properties?.code;
      if (!code) return;
      const reg = regByCode.get(String(code));
      if (!reg) return;
      markMapClickConsumed(e.originalEvent);
      const latestColor =
        regionPopColorsRef.current?.get(reg.code) || getUkRegionColor(reg.code, reg.name);
      onSelectRegionRef.current?.({
        code: reg.code,
        gssCode: reg.gssCode,
        name: reg.name,
        officialName: reg.officialName,
        country: reg.country,
        classification: reg.classification,
        classificationLabel: reg.classificationLabel,
        futureSubLevel: reg.futureSubLevel,
        source: reg.source,
        color: latestColor,
      });
      if (reg.bounds) {
        map.fitBounds(toLngLatBounds(reg.bounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, REGION_LAYERS, [REGION_SRC]);
    };
  }, [
    map,
    styleVersion,
    regionsVisible,
    filteredRegions,
    regionCounts,
    regionCountryFilter,
    selectedRegionCode,
    regionPopulationColorsByCode,
  ]);

  // Fit bounds when selectedRegionCode changes externally
  useEffect(() => {
    const prevSelected = prevSelectedRegionRef.current;
    prevSelectedRegionRef.current = selectedRegionCode;
    if (!map || !regionsVisible || filteredRegions.length === 0) return;

    if (selectedRegionCode && selectedRegionCode !== prevSelected) {
      const found = filteredRegions.find((r) => r.code === selectedRegionCode);
      if (found?.bounds) {
        map.fitBounds(toLngLatBounds(found.bounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    } else if (!selectedRegionCode && prevSelected !== null) {
      const allBounds = mergeBoundsBoxes(filteredRegions.map((r) => r.bounds));
      if (allBounds) {
        map.fitBounds(toLngLatBounds(allBounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    }
  }, [map, regionsVisible, selectedRegionCode, filteredRegions]);

  // 3. UK Counties GPU layers (97 official UK counties & lieutenancy areas)
  useEffect(() => {
    if (!map || styleVersion === 0 || !isMapStyleReady(map) || !countiesVisible || filteredCounties.length === 0) {
      if (!countiesVisible) prevCountiesVisibleRef.current = false;
      onCeremonialCountiesStatusChangeRef.current?.({
        downloadedCount: countyCounts.downloaded,
        validatedCount: countyCounts.validated,
        renderedCount: 0,
        filteredCount: filteredCounties.length,
      });
      if (map) safeRemoveLayersAndSources(map, COUNTY_LAYERS, [COUNTY_SRC]);
      return;
    }

    const wasVisible = prevCountiesVisibleRef.current;
    prevCountiesVisibleRef.current = true;
    const filterChanged = prevCountyCountryFilterRef.current !== countyCountryFilter;
    prevCountyCountryFilterRef.current = countyCountryFilter;

    const countyByCode = new Map<string, UkCountyBoundary>();
    const features: GeoJSON.Feature<GeoJSON.MultiPolygon>[] = [];

    for (const county of filteredCounties) {
      if (!county.rings || county.rings.length === 0) continue;
      countyByCode.set(county.code, county);
      const isSelected = selectedCountyCode === county.code;
      const popColor = countyPopulationColorsByCode?.get(county.code);
      const fillColor = popColor || county.color;
      features.push({
        type: 'Feature',
        properties: {
          code: county.code,
          fillColor,
          fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.54 : 0.34,
          lineColor: isSelected ? '#0f172a' : '#1e293b',
          lineWidth: isSelected ? 3.2 : 1.7,
        },
        geometry: ringsToMultiPolygon(county.rings),
      });
    }

    upsertGeoJsonSource(map, COUNTY_SRC, { type: 'FeatureCollection', features });

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-counties-fill',
        type: 'fill',
        source: COUNTY_SRC,
        paint: {
          'fill-color': ['get', 'fillColor'],
          'fill-opacity': ['get', 'fillOpacity'],
        },
      },
      'slot-boundaries'
    );

    addLayerInSlot(
      map,
      {
        id: 'bj-uk-counties-line',
        type: 'line',
        source: COUNTY_SRC,
        paint: {
          'line-color': ['get', 'lineColor'],
          'line-width': ['get', 'lineWidth'],
          'line-opacity': 0.9,
        },
      },
      'slot-boundaries'
    );

    onCeremonialCountiesStatusChangeRef.current?.({
      downloadedCount: countyCounts.downloaded,
      validatedCount: countyCounts.validated,
      renderedCount: features.length,
      filteredCount: filteredCounties.length,
    });

    const allBounds = mergeBoundsBoxes(filteredCounties.map((c) => c.bounds));
    if (
      allBounds &&
      !selectedCountyCode &&
      !suppressAutoFitRef.current &&
      (!wasVisible || filterChanged)
    ) {
      map.fitBounds(toLngLatBounds(allBounds), {
        padding: getViewportPadding(sidebarOpenRef.current),
      });
    }

    const handleClick = (e: MapMouseEvent) => {
      if (!map.getLayer('bj-uk-counties-fill')) return;
      const hits = map.queryRenderedFeatures(e.point, { layers: ['bj-uk-counties-fill'] });
      const code = hits[0]?.properties?.code;
      if (!code) return;
      const county = countyByCode.get(String(code));
      if (!county) return;
      markMapClickConsumed(e.originalEvent);
      const latestFillColor = countyPopColorsRef.current?.get(county.code) || county.color;
      onSelectCeremonialCountyRef.current?.({
        code: county.code,
        sourceId: county.sourceId,
        name: county.name,
        officialName: county.officialName,
        country: county.country,
        classification: county.classification,
        designation: county.designation,
        vintage: county.vintage,
        source: county.source,
        attribution: county.attribution,
        areaKm2: county.areaKm2,
        color: latestFillColor,
      });
      if (county.bounds) {
        map.fitBounds(toLngLatBounds(county.bounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      safeRemoveLayersAndSources(map, COUNTY_LAYERS, [COUNTY_SRC]);
    };
  }, [
    map,
    styleVersion,
    countiesVisible,
    filteredCounties,
    countyCounts,
    countyCountryFilter,
    selectedCountyCode,
    countyPopulationColorsByCode,
  ]);

  // Fit bounds when selectedCountyCode changes externally
  useEffect(() => {
    const prevSelected = prevSelectedCountyRef.current;
    prevSelectedCountyRef.current = selectedCountyCode;
    if (!map || !countiesVisible || filteredCounties.length === 0) return;

    if (selectedCountyCode && selectedCountyCode !== prevSelected) {
      const found = filteredCounties.find((c) => c.code === selectedCountyCode);
      if (found?.bounds) {
        map.fitBounds(toLngLatBounds(found.bounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    } else if (!selectedCountyCode && prevSelected !== null) {
      const allBounds = mergeBoundsBoxes(filteredCounties.map((c) => c.bounds));
      if (allBounds) {
        map.fitBounds(toLngLatBounds(allBounds), {
          padding: getViewportPadding(sidebarOpenRef.current),
        });
      }
    }
  }, [map, countiesVisible, selectedCountyCode, filteredCounties]);

  // Zoom-dependent, collision-filtered labels for the 97 UK County / Lieutenancy areas
  const visibleCountyLabels = useMemo(() => {
    if (!countiesVisible || filteredCounties.length === 0) return [];

    // MapLibre 512px zoom thresholds (-0.9 vs legacy 256px)
    const isFilteredCountry = countyCountryFilter !== 'all';
    const minAreaForZoom = isFilteredCountry
      ? mapZoom < 5.4
        ? 900
        : mapZoom < 6.5
          ? 240
          : 0
      : mapZoom < 4.8
        ? 2400
        : mapZoom < 5.8
          ? 1150
          : mapZoom < 7.0
            ? 350
            : 0;

    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const sorted = [...filteredCounties].sort((a, b) => {
      if (a.code === selectedCountyCode) return -1;
      if (b.code === selectedCountyCode) return 1;
      const areaA =
        a.areaKm2 ??
        (a.bounds ? (a.bounds.maxLat - a.bounds.minLat) * (a.bounds.maxLng - a.bounds.minLng) * 7500 : 0);
      const areaB =
        b.areaKm2 ??
        (b.bounds ? (b.bounds.maxLat - b.bounds.minLat) * (b.bounds.maxLng - b.bounds.minLng) * 7500 : 0);
      return areaB - areaA;
    });

    const pad = mapZoom < 5.6 ? 5 : 3;
    const out: Array<{ county: UkCountyBoundary; pos: { lat: number; lng: number } }> = [];
    for (const county of sorted) {
      const approxArea =
        county.areaKm2 ??
        (county.bounds
          ? (county.bounds.maxLat - county.bounds.minLat) * (county.bounds.maxLng - county.bounds.minLng) * 7500
          : 0);
      if (county.code !== selectedCountyCode && approxArea < minAreaForZoom) {
        continue;
      }

      const pos = county.labelCenter
        ? { lat: county.labelCenter[0], lng: county.labelCenter[1] }
        : getBoundsCenter(county.bounds);
      if (!pos) continue;
      const px = latLngToMercatorPx(pos.lat, pos.lng, mapZoom);
      const halfW = Math.max(32, county.name.length * 3.1 + 12) + pad;
      const halfH = 11 + pad;
      const box = {
        x1: px.x - halfW,
        y1: px.y - halfH,
        x2: px.x + halfW,
        y2: px.y + halfH,
      };
      if (county.code !== selectedCountyCode && placed.some((p) => boxesOverlap(box, p))) {
        continue;
      }
      placed.push(box);
      out.push({ county, pos });
    }
    return out;
  }, [countiesVisible, filteredCounties, countyCountryFilter, selectedCountyCode, mapZoom]);

  return (
    <>
      {countriesVisible &&
        (!suppressCountryFill || Boolean(countryPopulationColorsByCode)) &&
        countries.map((country) => {
          const pos = COUNTRY_LABEL_POSITIONS[country.name];
          if (!pos) return null;
          const color =
            countryPopulationColorsByCode?.get(country.code) ||
            COUNTRY_COLORS[country.name] ||
            '#2563eb';
          const isSelected =
            selectedCountryCode === country.code || selectedCountryCode === country.name;
          return (
            <MapOverlayMarker
              key={`uk-country-label-${country.code}`}
              position={pos}
              anchor="center"
              interactive={true}
              zIndex={isSelected ? 45 : 34}
            >
              <button
                type="button"
                data-map-label="uk-country"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCountryRef.current?.(country.name, country.code);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-extrabold tracking-tight shadow-md backdrop-blur-[2px] transition-transform hover:scale-105 cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'border-slate-950 bg-slate-900 text-white scale-105'
                    : 'border-slate-900/75 bg-white/95 text-slate-950'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-[2px] ring-1 ring-black/25"
                  style={{ backgroundColor: color }}
                />
                <span>{country.name}</span>
              </button>
            </MapOverlayMarker>
          );
        })}

      {regionsVisible &&
        filteredRegions.map((reg) => {
          const pos =
            REGION_LABEL_POSITION_OVERRIDES[reg.code] ||
            (reg.labelCenter ? { lat: reg.labelCenter[0], lng: reg.labelCenter[1] } : null) ||
            getBoundsCenter(reg.bounds);
          if (!pos) return null;
          const color =
            regionPopulationColorsByCode?.get(reg.code) || getUkRegionColor(reg.code, reg.name);
          const isSelected = selectedRegionCode === reg.code;
          return (
            <MapOverlayMarker
              key={`uk-region-label-${reg.code}`}
              position={pos}
              anchor="center"
              interactive={true}
              zIndex={isSelected ? 46 : 40}
            >
              <button
                type="button"
                data-map-label="uk-region"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRegionRef.current?.({
                    code: reg.code,
                    gssCode: reg.gssCode,
                    name: reg.name,
                    officialName: reg.officialName,
                    country: reg.country,
                    classification: reg.classification,
                    classificationLabel: reg.classificationLabel,
                    futureSubLevel: reg.futureSubLevel,
                    source: reg.source,
                    color,
                  });
                  if (map && reg.bounds) {
                    map.fitBounds(toLngLatBounds(reg.bounds), {
                      padding: getViewportPadding(sidebarOpenRef.current),
                    });
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold tracking-tight shadow-md backdrop-blur-[2px] transition-transform hover:scale-105 cursor-pointer whitespace-nowrap md:text-[10.5px] ${
                  isSelected
                    ? 'border-slate-950 bg-slate-900 text-white scale-105'
                    : 'border-slate-900/75 bg-white/95 text-slate-950'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-[2px] ring-1 ring-black/25"
                  style={{ backgroundColor: color }}
                />
                <span>{reg.name}</span>
              </button>
            </MapOverlayMarker>
          );
        })}

      {countiesVisible &&
        visibleCountyLabels.map(({ county, pos }) => {
          const isSelected = selectedCountyCode === county.code;
          const countyColor = countyPopulationColorsByCode?.get(county.code) || county.color;
          return (
            <MapOverlayMarker
              key={`en-county-label-${county.code}`}
              position={pos}
              anchor="center"
              interactive={true}
              zIndex={isSelected ? 48 : 42}
            >
              <button
                type="button"
                data-map-label="en-ceremonial-county"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCeremonialCountyRef.current?.({
                    code: county.code,
                    sourceId: county.sourceId,
                    name: county.name,
                    officialName: county.officialName,
                    country: county.country,
                    classification: county.classification,
                    designation: county.designation,
                    vintage: county.vintage,
                    source: county.source,
                    attribution: county.attribution,
                    areaKm2: county.areaKm2,
                    color: countyColor,
                  });
                  if (map && county.bounds) {
                    map.fitBounds(toLngLatBounds(county.bounds), {
                      padding: getViewportPadding(sidebarOpenRef.current),
                    });
                  }
                }}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-bold tracking-tight shadow-sm backdrop-blur-[2px] transition-transform hover:scale-105 cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'border-slate-950 bg-slate-900 text-white scale-105'
                    : 'border-slate-800/70 bg-white/92 text-slate-900'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-[2px] ring-1 ring-black/20"
                  style={{ backgroundColor: countyColor }}
                />
                <span>{county.name}</span>
              </button>
            </MapOverlayMarker>
          );
        })}
    </>
  );
};
