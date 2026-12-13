import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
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
  England: '#2563eb', // Blue
  Scotland: '#7c3aed', // Purple
  Wales: '#16a34a', // Green
  'Northern Ireland': '#ea580c', // Orange
};

const COUNTRY_LABEL_POSITIONS: Record<string, { lat: number; lng: number }> = {
  England: { lat: 52.55, lng: -1.45 },
  Scotland: { lat: 56.75, lng: -4.2 },
  Wales: { lat: 52.28, lng: -3.75 },
  'Northern Ireland': { lat: 54.65, lng: -6.7 },
};

/**
 * Distinct neighbouring colours across all 19 official UK regional areas
 * (9 English ITL1 + 6 Scottish ITL2 + 3 Welsh ITL2 + 1 Northern Ireland ITL2).
 */
export const UK_REGION_COLORS_BY_CODE: Record<string, string> = {
  // England (ITL1 Jan 2025)
  TLC: '#7c3aed', // North East: Purple
  TLD: '#0d9488', // North West: Teal
  TLE: '#ea580c', // Yorkshire and The Humber: Orange
  TLF: '#2563eb', // East Midlands: Blue
  TLG: '#dc2626', // West Midlands: Red
  TLH: '#16a34a', // East of England: Green
  TLI: '#db2777', // London: Pink
  TLJ: '#d97706', // South East: Amber
  TLK: '#4f46e5', // South West: Indigo
  // Legacy ONS E12 codes retained for compatibility
  E12000001: '#7c3aed',
  E12000002: '#0d9488',
  E12000003: '#ea580c',
  E12000004: '#2563eb',
  E12000005: '#dc2626',
  E12000006: '#16a34a',
  E12000007: '#db2777',
  E12000008: '#d97706',
  E12000009: '#4f46e5',
  // Wales (ITL2 Jan 2025)
  TLL3: '#d97706', // North Wales: Amber (contrasts NW Teal & WM Red)
  TLL4: '#059669', // Mid and South West Wales: Jade Green
  TLL5: '#9333ea', // South East Wales: Violet
  // Scotland (ITL2 Jan 2025)
  TLM0: '#16a34a', // Eastern Scotland: Emerald Green
  TLM1: '#2563eb', // East Central Scotland: Royal Blue
  TLM2: '#0284c7', // Highlands and Islands: Cerulean
  TLM3: '#e11d48', // West Central Scotland: Crimson
  TLM5: '#9333ea', // North Eastern Scotland: Violet
  TLM9: '#ca8a04', // Southern Scotland: Gold (contrasts NE Purple & NW Teal)
  // Northern Ireland (ITL2 Jan 2025)
  TLN0: '#0891b2', // Northern Ireland: Cyan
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
  // England
  TLC: { lat: 55.12, lng: -1.78 },
  TLD: { lat: 54.22, lng: -2.75 },
  TLE: { lat: 53.75, lng: -1.05 },
  TLF: { lat: 52.95, lng: -0.68 },
  TLG: { lat: 52.38, lng: -2.25 },
  TLH: { lat: 52.26, lng: 0.65 },
  TLI: { lat: 51.5, lng: -0.1 },
  TLJ: { lat: 51.02, lng: -0.95 },
  TLK: { lat: 50.95, lng: -3.45 },
  // Wales
  TLL3: { lat: 53.02, lng: -3.65 },
  TLL4: { lat: 52.22, lng: -3.82 },
  TLL5: { lat: 51.68, lng: -3.18 },
  // Scotland (staggered cleanly so central belt labels remain legible)
  TLM0: { lat: 56.62, lng: -3.55 },
  TLM1: { lat: 55.94, lng: -2.75 },
  TLM2: { lat: 57.58, lng: -4.75 },
  TLM3: { lat: 55.78, lng: -4.45 },
  TLM5: { lat: 57.24, lng: -2.55 },
  TLM9: { lat: 55.25, lng: -3.65 },
  // Northern Ireland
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

function getViewportPadding(sidebarOpen: boolean): google.maps.Padding {
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
  return {
    top: isDesktop ? 64 : 56,
    right: 24,
    bottom: 24,
    left: isDesktop && sidebarOpen ? 380 : 24,
  };
}

function toLatLngBounds(box: GeoBoundsBox): google.maps.LatLngBounds {
  return new google.maps.LatLngBounds(
    { lat: box.minLat, lng: box.minLng },
    { lat: box.maxLat, lng: box.maxLng }
  );
}

function getBoundsCenter(box: GeoBoundsBox | null): { lat: number; lng: number } | null {
  if (!box) return null;
  return {
    lat: (box.minLat + box.maxLat) / 2,
    lng: (box.minLng + box.maxLng) / 2,
  };
}

function latLngToMercatorPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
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
  mapZoom = 6,
  sidebarOpen = true,
  onSelectCountry,
  onSelectRegion,
  onRegionsStatusChange,
  onSelectCeremonialCounty,
  onCeremonialCountiesStatusChange,
}) => {
  const map = useMap();
  const countryPolysRef = useRef<Map<string, google.maps.Polygon>>(new Map());
  const regionPolysRef = useRef<Map<string, google.maps.Polygon>>(new Map());
  const countyPolysRef = useRef<Map<string, google.maps.Polygon>>(new Map());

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

  const prevCountriesVisibleRef = useRef<boolean>(false);
  const prevRegionsVisibleRef = useRef<boolean>(false);
  const prevRegionCountryFilterRef = useRef<RegionCountryFilter>(regionCountryFilter);
  const prevSelectedRegionRef = useRef<string | null>(null);
  const prevCountiesVisibleRef = useRef<boolean>(false);
  const prevCountyCountryFilterRef = useRef<RegionCountryFilter>(countyCountryFilter);
  const prevSelectedCountyRef = useRef<string | null>(null);

  const sidebarOpenRef = useRef<boolean>(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const selectedCountryCodeRef = useRef<string | null>(selectedCountryCode);
  selectedCountryCodeRef.current = selectedCountryCode;
  const countryPopColorsRef = useRef(countryPopulationColorsByCode);
  countryPopColorsRef.current = countryPopulationColorsByCode;
  const regionPopColorsRef = useRef(regionPopulationColorsByCode);
  regionPopColorsRef.current = regionPopulationColorsByCode;
  const countyPopColorsRef = useRef(countyPopulationColorsByCode);
  countyPopColorsRef.current = countyPopulationColorsByCode;
  const suppressCountryFillRef = useRef<boolean>(suppressCountryFill);
  suppressCountryFillRef.current = suppressCountryFill;
  const suppressAutoFitRef = useRef<boolean>(suppressAutoFit);
  suppressAutoFitRef.current = suppressAutoFit;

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

  // ---------------------------------------------------------------------------
  // 1. Countries layer (independent)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    for (const p of countryPolysRef.current.values()) {
      google.maps.event.clearInstanceListeners(p);
      p.setMap(null);
    }
    countryPolysRef.current.clear();

    if (!map || !countriesVisible || countries.length === 0) {
      if (!countriesVisible) {
        prevCountriesVisibleRef.current = false;
      }
      return;
    }

    const justTurnedOn = !prevCountriesVisibleRef.current;
    prevCountriesVisibleRef.current = true;

    const bounds = new google.maps.LatLngBounds();

    for (const country of countries) {
      if (!country.rings || country.rings.length === 0) continue;
      const popColor = countryPopColorsRef.current?.get(country.code);
      const isPassive = suppressCountryFillRef.current && !popColor;
      const color = popColor || COUNTRY_COLORS[country.name] || '#2563eb';
      const isSelected =
        selectedCountryCodeRef.current === country.code ||
        selectedCountryCodeRef.current === country.name;
      const paths = country.rings.map((ring) =>
        ring.map((p) => {
          const pt = { lat: p[0], lng: p[1] };
          bounds.extend(pt);
          return pt;
        })
      );

      const poly = new google.maps.Polygon({
        paths,
        strokeColor: '#0f172a',
        strokeOpacity: isPassive ? 0.55 : 0.92,
        strokeWeight: isPassive ? 1.4 : isSelected ? 3.2 : 2.0,
        fillColor: color,
        fillOpacity: isPassive
          ? 0
          : popColor
            ? isSelected
              ? 0.74
              : 0.62
            : isSelected
              ? 0.52
              : 0.36,
        clickable: !isPassive,
        zIndex: isPassive ? 10 : isSelected ? 18 : 12,
        map,
      });

      poly.addListener('click', () => {
        onSelectCountryRef.current?.(country.name, country.code);
      });

      countryPolysRef.current.set(country.code, poly);
    }

    if (
      !bounds.isEmpty() &&
      justTurnedOn &&
      !regionsVisible &&
      !countiesVisible &&
      !selectedCountryCodeRef.current &&
      !suppressCountryFillRef.current &&
      !suppressAutoFitRef.current
    ) {
      map.fitBounds(bounds, getViewportPadding(sidebarOpenRef.current));
    }

    return () => {
      for (const p of countryPolysRef.current.values()) {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      }
      countryPolysRef.current.clear();
    };
  }, [map, countriesVisible, countries, regionsVisible, countiesVisible]);

  // Style Countries in-place when selection, Population filter colours, or passive state change
  useEffect(() => {
    if (!map || !countriesVisible || countries.length === 0) return;
    for (const country of countries) {
      const poly = countryPolysRef.current.get(country.code);
      if (!poly) continue;
      const popColor = countryPopulationColorsByCode?.get(country.code);
      const isPassive = suppressCountryFill && !popColor;
      const color = popColor || COUNTRY_COLORS[country.name] || '#2563eb';
      const isSelected =
        selectedCountryCode === country.code || selectedCountryCode === country.name;
      poly.setOptions({
        strokeColor: '#0f172a',
        strokeOpacity: isPassive ? 0.55 : 0.92,
        strokeWeight: isPassive ? 1.4 : isSelected ? 3.2 : 2.0,
        fillColor: color,
        fillOpacity: isPassive
          ? 0
          : popColor
            ? isSelected
              ? 0.74
              : 0.62
            : isSelected
              ? 0.52
              : 0.36,
        clickable: !isPassive,
        zIndex: isPassive ? 10 : isSelected ? 18 : 12,
      });
    }
  }, [
    map,
    countriesVisible,
    countries,
    countryPopulationColorsByCode,
    selectedCountryCode,
    suppressCountryFill,
  ]);

  // ---------------------------------------------------------------------------
  // 2. UK Regions layer (19 official ONS ITL1/ITL2 areas, independent + filterable)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    for (const p of regionPolysRef.current.values()) {
      google.maps.event.clearInstanceListeners(p);
      p.setMap(null);
    }
    regionPolysRef.current.clear();

    if (!map || !regionsVisible || filteredRegions.length === 0) {
      if (!regionsVisible) {
        prevRegionsVisibleRef.current = false;
      }
      onRegionsStatusChangeRef.current?.({
        downloadedCount: regionCounts.downloaded,
        validatedCount: regionCounts.validated,
        renderedCount: 0,
        filteredCount: filteredRegions.length,
      });
      return;
    }

    const wasRegionsVisible = prevRegionsVisibleRef.current;
    prevRegionsVisibleRef.current = true;
    const filterChanged = prevRegionCountryFilterRef.current !== regionCountryFilter;
    prevRegionCountryFilterRef.current = regionCountryFilter;

    const bounds = new google.maps.LatLngBounds();
    let renderedCount = 0;

    for (const reg of filteredRegions) {
      if (!reg.rings || reg.rings.length === 0) continue;
      const popColor = regionPopColorsRef.current?.get(reg.code);
      const color = popColor || getUkRegionColor(reg.code, reg.name);
      const isSelected = selectedRegionCode === reg.code;
      const paths = reg.rings.map((ring) =>
        ring.map((p) => {
          const pt = { lat: p[0], lng: p[1] };
          bounds.extend(pt);
          return pt;
        })
      );

      const poly = new google.maps.Polygon({
        paths,
        strokeColor: isSelected ? '#0f172a' : '#1e293b',
        strokeOpacity: 0.92,
        strokeWeight: isSelected ? 3.4 : 1.9,
        fillColor: color,
        fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.56 : 0.36,
        clickable: true,
        zIndex: isSelected ? 22 : 16,
        map,
      });

      poly.addListener('click', () => {
        const latestColor = regionPopColorsRef.current?.get(reg.code) || getUkRegionColor(reg.code, reg.name);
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
          map.fitBounds(toLatLngBounds(reg.bounds), getViewportPadding(sidebarOpenRef.current));
        }
      });

      regionPolysRef.current.set(reg.code, poly);
      renderedCount++;
    }

    onRegionsStatusChangeRef.current?.({
      downloadedCount: regionCounts.downloaded,
      validatedCount: regionCounts.validated,
      renderedCount,
      filteredCount: filteredRegions.length,
    });

    if (
      !bounds.isEmpty() &&
      !selectedRegionCode &&
      !suppressAutoFitRef.current &&
      (!wasRegionsVisible || filterChanged || !countriesVisible)
    ) {
      map.fitBounds(bounds, getViewportPadding(sidebarOpenRef.current));
    }

    return () => {
      for (const p of regionPolysRef.current.values()) {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      }
      regionPolysRef.current.clear();
    };
  }, [map, regionsVisible, filteredRegions, regionCounts, regionCountryFilter, countriesVisible]);

  // Highlight & fit bounds when selectedRegionCode changes
  useEffect(() => {
    const prevSelected = prevSelectedRegionRef.current;
    prevSelectedRegionRef.current = selectedRegionCode;

    if (!map || !regionsVisible || filteredRegions.length === 0) return;

    const allBounds = new google.maps.LatLngBounds();
    for (const reg of filteredRegions) {
      const poly = regionPolysRef.current.get(reg.code);
      if (reg.bounds) {
        allBounds.extend({ lat: reg.bounds.minLat, lng: reg.bounds.minLng });
        allBounds.extend({ lat: reg.bounds.maxLat, lng: reg.bounds.maxLng });
      }
      if (!poly) continue;
      const isSelected = selectedRegionCode === reg.code;
      const popColor = regionPopulationColorsByCode?.get(reg.code);
      poly.setOptions({
        fillColor: popColor || getUkRegionColor(reg.code, reg.name),
        strokeColor: isSelected ? '#0f172a' : '#1e293b',
        strokeWeight: isSelected ? 3.4 : 1.9,
        fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.56 : 0.36,
        zIndex: isSelected ? 22 : 16,
      });
    }

    if (selectedRegionCode && selectedRegionCode !== prevSelected) {
      const found = filteredRegions.find((r) => r.code === selectedRegionCode);
      if (found?.bounds) {
        map.fitBounds(toLatLngBounds(found.bounds), getViewportPadding(sidebarOpenRef.current));
      }
    } else if (!selectedRegionCode && prevSelected !== null && !allBounds.isEmpty()) {
      map.fitBounds(allBounds, getViewportPadding(sidebarOpenRef.current));
    }
  }, [map, regionsVisible, selectedRegionCode, filteredRegions, regionPopulationColorsByCode]);

  // ---------------------------------------------------------------------------
  // 3. UK Counties layer (97 official UK counties, preserved counties & lieutenancy areas)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    for (const p of countyPolysRef.current.values()) {
      google.maps.event.clearInstanceListeners(p);
      p.setMap(null);
    }
    countyPolysRef.current.clear();

    if (!map || !countiesVisible || filteredCounties.length === 0) {
      if (!countiesVisible) {
        prevCountiesVisibleRef.current = false;
      }
      onCeremonialCountiesStatusChangeRef.current?.({
        downloadedCount: countyCounts.downloaded,
        validatedCount: countyCounts.validated,
        renderedCount: 0,
        filteredCount: filteredCounties.length,
      });
      return;
    }

    const wasCountiesVisible = prevCountiesVisibleRef.current;
    prevCountiesVisibleRef.current = true;
    const countyFilterChanged = prevCountyCountryFilterRef.current !== countyCountryFilter;
    prevCountyCountryFilterRef.current = countyCountryFilter;

    const bounds = new google.maps.LatLngBounds();
    let renderedCount = 0;

    for (const county of filteredCounties) {
      if (!county.rings || county.rings.length === 0) continue;
      const isSelected = selectedCountyCode === county.code;
      const popColor = countyPopColorsRef.current?.get(county.code);
      const fillColor = popColor || county.color;
      const paths = county.rings.map((ring) =>
        ring.map((p) => {
          const pt = { lat: p[0], lng: p[1] };
          bounds.extend(pt);
          return pt;
        })
      );

      const poly = new google.maps.Polygon({
        paths,
        strokeColor: isSelected ? '#0f172a' : '#1e293b',
        strokeOpacity: 0.9,
        strokeWeight: isSelected ? 3.2 : 1.7,
        fillColor,
        fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.54 : 0.34,
        clickable: true,
        zIndex: isSelected ? 24 : 20,
        map,
      });

      poly.addListener('click', () => {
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
          map.fitBounds(toLatLngBounds(county.bounds), getViewportPadding(sidebarOpenRef.current));
        }
      });

      countyPolysRef.current.set(county.code, poly);
      renderedCount++;
    }

    onCeremonialCountiesStatusChangeRef.current?.({
      downloadedCount: countyCounts.downloaded,
      validatedCount: countyCounts.validated,
      renderedCount,
      filteredCount: filteredCounties.length,
    });

    if (
      !bounds.isEmpty() &&
      !selectedCountyCode &&
      !suppressAutoFitRef.current &&
      (!wasCountiesVisible || countyFilterChanged || (!countriesVisible && !regionsVisible))
    ) {
      map.fitBounds(bounds, getViewportPadding(sidebarOpenRef.current));
    }

    return () => {
      for (const p of countyPolysRef.current.values()) {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      }
      countyPolysRef.current.clear();
    };
  }, [
    map,
    countiesVisible,
    filteredCounties,
    countyCounts,
    countyCountryFilter,
    countriesVisible,
    regionsVisible,
  ]);

  // Highlight & fit bounds when selectedCountyCode changes
  useEffect(() => {
    const prevSelected = prevSelectedCountyRef.current;
    prevSelectedCountyRef.current = selectedCountyCode;

    if (!map || !countiesVisible || filteredCounties.length === 0) return;

    const allBounds = new google.maps.LatLngBounds();
    for (const county of filteredCounties) {
      const poly = countyPolysRef.current.get(county.code);
      if (county.bounds) {
        allBounds.extend({ lat: county.bounds.minLat, lng: county.bounds.minLng });
        allBounds.extend({ lat: county.bounds.maxLat, lng: county.bounds.maxLng });
      }
      if (!poly) continue;
      const isSelected = selectedCountyCode === county.code;
      const popColor = countyPopulationColorsByCode?.get(county.code);
      poly.setOptions({
        fillColor: popColor || county.color,
        strokeColor: isSelected ? '#0f172a' : '#1e293b',
        strokeWeight: isSelected ? 3.2 : 1.7,
        fillOpacity: popColor ? (isSelected ? 0.76 : 0.64) : isSelected ? 0.54 : 0.34,
        zIndex: isSelected ? 24 : 20,
      });
    }

    if (selectedCountyCode && selectedCountyCode !== prevSelected) {
      const found = filteredCounties.find((c) => c.code === selectedCountyCode);
      if (found?.bounds) {
        map.fitBounds(toLatLngBounds(found.bounds), getViewportPadding(sidebarOpenRef.current));
      }
    } else if (!selectedCountyCode && prevSelected !== null && !allBounds.isEmpty()) {
      map.fitBounds(allBounds, getViewportPadding(sidebarOpenRef.current));
    }
  }, [map, countiesVisible, selectedCountyCode, filteredCounties, countyPopulationColorsByCode]);

  // Zoom-dependent, collision-filtered labels for the 97 UK County / Lieutenancy areas
  const visibleCountyLabels = useMemo(() => {
    if (!countiesVisible || filteredCounties.length === 0) return [];

    const isFilteredCountry = countyCountryFilter !== 'all';
    const minAreaForZoom = isFilteredCountry
      ? mapZoom < 6.3
        ? 900
        : mapZoom < 7.4
          ? 240
          : 0
      : mapZoom < 5.7
        ? 2400
        : mapZoom < 6.7
          ? 1150
          : mapZoom < 7.9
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

    const pad = mapZoom < 6.5 ? 5 : 3;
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
                onClick={() => onSelectCountryRef.current?.(country.name, country.code)}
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
                onClick={() => {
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
                    map.fitBounds(
                      toLatLngBounds(reg.bounds),
                      getViewportPadding(sidebarOpenRef.current)
                    );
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
                onClick={() => {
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
                    map.fitBounds(
                      toLatLngBounds(county.bounds),
                      getViewportPadding(sidebarOpenRef.current)
                    );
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
