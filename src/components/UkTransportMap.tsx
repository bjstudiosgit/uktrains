import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Map,
  useMap,
  useApiIsLoaded,
  useApiLoadingStatus,
  APILoadingStatus,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { MapOverlayMarker } from './MapOverlayMarker';
import {
  Crosshair,
  Loader2,
  AlertTriangle,
  MapPin,
  X,
  Info,
  Database,
  Building2,
  Layers,
  SlidersHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Train,
  Clock,
  Play,
  Pause,
  RotateCcw,
  Share2,
  Compass,
} from 'lucide-react';
import {
  GREATER_MANCHESTER_BOUNDS,
  GREATER_MANCHESTER_TOWNS,
  MANCHESTER_CITY_CENTRE_VIEW,
  isPointInGreaterManchester,
  type GreaterManchesterTown,
  type LatLngPoint,
} from '../data/greaterManchesterBoundary';
import {
  GREATER_MANCHESTER_AIRPORTS_BY_ID,
  airportToAccessPlace,
  type GreaterManchesterAirportId,
} from '../data/greaterManchesterAirports';
import { GreaterManchesterAirportsLayer } from './GreaterManchesterAirportsLayer';
import { computeViewportCamera, getStandardMapPadding } from '../lib/geoGeometry';
import {
  clearAllLayerVisibilities,
  loadLayerPreferences,
  saveLayerPreferences,
  type BasemapMode,
  type LayerPreferences,
} from '../lib/layerPreferences';
import {
  loadUkRoadsManifest,
  type UkRoadClassId,
  type UkRoadManifest,
  type UkRoadSegmentRecord,
} from '../lib/ukRoadsClient';
import { UkRoadsOverlay, type UkRoadVisibilityState } from './UkRoadsOverlay';
import { UkRailwayOverlay } from './UkRailwayOverlay';
import { UkRailwayStationsOverlay } from './UkRailwayStationsOverlay';
import {
  fetchUkRailManifest,
  fetchUkRailTimetableManifest,
  type SimulatedTrainState,
  type UkRailLayerId,
  type UkRailManifest,
  type UkRailSegmentRecord,
  type UkRailwayStation,
  type UkRailVisibilityState,
  type UkTimetableManifest,
} from '../lib/ukRailClient';
import {
  UkNationalBoundaryOverlay,
  type CeremonialCountiesStatus,
  type EnglishRegionsStatus,
  type SelectedCeremonialCounty,
  type SelectedEnglishRegion,
} from './UkNationalBoundaryOverlay';
import { TransitRoutesOverlay } from './TransitRoutesOverlay';
import { BusClusterPin, BusPinIcon, TramPinIcon } from './PublicTransportSection';
import {
  clusterBusStops,
  filterTransitServices,
  filterTransitStops,
  separateCoincidentStops,
  type BusStopClusterNode,
  type RenderedStopPosition,
} from '../lib/transitClustering';
import {
  OLDHAM_TOWN_CENTRE_VIEW,
  getMetrolinkLineColor,
  getRailOperatorStyle,
  type DailySimulationScheduleResponse,
  type OldhamTransitDataset,
  type SimulationSpeed,
  type SimulatedVehicleState,
  type TransitRouteVariant,
  type TransitServiceRecord,
  type TransitStopRecord,
} from '../lib/transitTypes';
import {
  addDaysToIsoDate,
  evaluateTripAtTime,
  formatSimTime,
  formatUkDateShort,
  getShortcutDateTime,
  getUkNow,
  getUkTimezoneAbbr,
  precomputeVariantGeometry,
  type PrecomputedVariantGeometry,
} from '../lib/timetableSimulation';
import { TimetableSimulationOverlay } from './TimetableSimulationOverlay';
import { UkTrainSimulationOverlay } from './UkTrainSimulationOverlay';
import {
  LondonTubeNetworkOverlay,
  LondonTubeSimulationOverlay,
} from './LondonTubeOverlay';
import {
  evaluateTubeTrainAtTime,
  fetchLondonTubeEngine,
  LONDON_TUBE_BOUNDS,
  type PreparedLondonTubeEngine,
  type SimulatedTubeTrainState,
  type TubeLineId,
  type TubeNetworkMeta,
  type TubeStationRecord,
} from '../lib/londonTubeClient';
import {
  LondonBusNetworkOverlay,
  LondonBusSimulationOverlay,
} from './LondonBusOverlay';
import {
  fetchLondonBusManifest,
  fetchLondonBusNetwork,
  LONDON_BUS_BOUNDS,
  type LondonBusMeta,
  type LondonBusRouteRecord,
  type LondonBusStopRecord,
  type SimulatedLondonBusState,
} from '../lib/londonBusClient';
import {
  UkMetroTramsNetworkOverlay,
  UkMetroTramsSimulationOverlay,
} from './UkMetroTramsOverlay';
import {
  computeUkMetroActiveCounts,
  evaluateUkMetroVehicleAtTime,
  fetchUkMetroTramsEngine,
  UK_METRO_SYSTEM_META_MAP,
  type PreparedUkMetroTramsEngine,
  type SimulatedUkMetroVehicle,
  type UkMetroStationRecord,
  type UkMetroSystemId,
} from '../lib/ukMetroTramsClient';
import { UkRailwayOperatorsOverlay } from './UkRailwayOperatorsOverlay';
import { UkOperatorSelectionPanel } from './UkOperatorSelectionPanel';
import { TransportSimulationPanel } from './TransportSimulationPanel';
import { QuickCityNav } from './QuickCityNav';
import { ShareViewPopover } from './ShareViewPopover';
import { WelcomePanel, type WelcomePresetId } from './WelcomePanel';
import { SourcesMethodologyModal } from './SourcesMethodologyModal';
import {
  UK_QUICK_LOCATIONS,
  applyParsedShareToPrefs,
  buildShareUrl,
  parseShareUrl,
  type UkQuickLocation,
} from '../lib/mapViewShare';
import type { UkRailCorridorSelection } from '../lib/ukRailOperators';
import { PublicTransportAccessOverlay } from './PublicTransportAccessOverlay';
import {
  ACCESS_BAND_BY_ID,
  DEFAULT_ACCESS_PLACE,
  formatDurationMin,
  type AccessHeatmapCell,
  type AccessHeatmapResponse,
  type AccessPlaceOption,
} from '../lib/transitAccessTypes';
import { LayersPanel } from './LayersPanel';
import { DataCoverageSection } from './DataCoverageSection';

interface UkTransportMapProps {
  onSelectLocation?: (location: LatLngPoint | null) => void;
}

const UK_NATIONAL_CAMERA_BOUNDS = {
  north: 60.86,
  south: 49.86,
  east: 1.77,
  west: -8.65,
};

const UK_WIDE_PAN_BOUNDS = {
  north: 61.5,
  south: 49.0,
  east: 3.0,
  west: -11.0,
};

function computeUkCamera(
  width: number,
  height: number,
  sidebarOpen: boolean,
  playbackBarOpen = false
): { center: LatLngPoint; zoom: number } {
  const padding = getStandardMapPadding(width, sidebarOpen, playbackBarOpen);
  return computeViewportCamera(UK_NATIONAL_CAMERA_BOUNDS, width, height, padding);
}

/**
 * Standard civic map style: hides commercial business clutter while keeping landmarks,
 * parks, civic buildings, and transit stations visible.
 */
const UK_MAP_STYLES: google.maps.MapTypeStyle[] = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.attraction', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.medical', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.government', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.place_of_worship', stylers: [{ visibility: 'on' }] },
  { featureType: 'poi.sports_complex', stylers: [{ visibility: 'on' }] },
  { featureType: 'transit', stylers: [{ visibility: 'on' }] },
];

/**
 * Clean GIS basemap style: strips Google Maps POIs, transit icons, and labels so
 * transport infrastructure and live simulation layers stand out cleanly.
 */
const CLEAN_UK_MAP_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f3f5f7' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#e9f0ec' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#cde5f2' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#dde3ea' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#f8fafc' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'administrative', stylers: [{ visibility: 'off' }] },
];

/**
 * Synchronises initial UK framing, Map | Satellite | Clean basemap styling, and
 * smooth viewport resize handling without resetting user pan/zoom on panel toggles.
 */
const UkMapCameraFraming: React.FC<{
  containerRef: React.RefObject<HTMLDivElement | null>;
  basemapMode: BasemapMode;
  sidebarOpen: boolean;
  playbackBarOpen: boolean;
  initialCameraOverride?: { lat: number; lng: number; zoom: number } | null;
}> = ({
  containerRef,
  basemapMode,
  sidebarOpen,
  playbackBarOpen,
  initialCameraOverride = null,
}) => {
  const map = useMap();
  const hasInitializedRef = useRef(false);
  const basemapModeRef = useRef(basemapMode);
  const sidebarOpenRef = useRef(sidebarOpen);
  const playbackBarOpenRef = useRef(playbackBarOpen);
  const lastSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  basemapModeRef.current = basemapMode;
  sidebarOpenRef.current = sidebarOpen;
  playbackBarOpenRef.current = playbackBarOpen;

  const syncMapFraming = useCallback(
    (resetCamera: boolean) => {
      if (!map || !containerRef.current) return;
      const { width, height } = containerRef.current.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;

      const { center, zoom: fitZoom } = computeUkCamera(
        width,
        height,
        sidebarOpenRef.current,
        playbackBarOpenRef.current
      );
      const isClean = basemapModeRef.current === 'clean';
      const isSatellite = basemapModeRef.current === 'satellite';

      map.setMapTypeId(isSatellite ? 'satellite' : 'roadmap');
      map.setOptions({
        minZoom: 5,
        maxZoom: 21,
        draggable: true,
        scrollwheel: true,
        disableDoubleClickZoom: false,
        keyboardShortcuts: true,
        clickableIcons: false,
        styles: isClean ? CLEAN_UK_MAP_STYLES : UK_MAP_STYLES,
        restriction: { latLngBounds: UK_WIDE_PAN_BOUNDS, strictBounds: false },
      });

      if (resetCamera) {
        map.setCenter(center);
        map.setZoom(fitZoom);
      }
    },
    [map, containerRef]
  );

  useEffect(() => {
    if (!map) return;
    syncMapFraming(false);
  }, [map, basemapMode, sidebarOpen, playbackBarOpen, syncMapFraming]);

  useEffect(() => {
    if (!map) return;

    if (!hasInitializedRef.current) {
      hasInitializedRef.current = true;
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        lastSizeRef.current = { width: rect.width, height: rect.height };
      }
      if (initialCameraOverride) {
        syncMapFraming(false);
        map.setCenter({ lat: initialCameraOverride.lat, lng: initialCameraOverride.lng });
        map.setZoom(initialCameraOverride.zoom);
      } else {
        syncMapFraming(true);
      }
    }

    const el = containerRef.current;
    let observer: ResizeObserver | null = null;
    let resizeTimer: number | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        const rect = el.getBoundingClientRect();
        const dw = Math.abs(rect.width - lastSizeRef.current.width);
        const dh = Math.abs(rect.height - lastSizeRef.current.height);
        if (dw < 4 && dh < 4) return;
        lastSizeRef.current = { width: rect.width, height: rect.height };
        if (resizeTimer !== null) window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          const prevCenter = map.getCenter();
          if (typeof google !== 'undefined' && google.maps?.event) {
            google.maps.event.trigger(map, 'resize');
          }
          if (prevCenter) {
            map.setCenter(prevCenter);
          }
        }, 40);
      });
      observer.observe(el);
    }

    return () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      observer?.disconnect();
    };
  }, [map, containerRef, syncMapFraming, initialCameraOverride]);

  return null;
};

interface MapCameraHandle {
  zoomToBounds: (bounds: { north: number; south: number; east: number; west: number }) => void;
  focusPosition: (pos: LatLngPoint, minZoom?: number) => void;
  panTo: (pos: LatLngPoint) => void;
  setView: (pos: LatLngPoint, zoom: number) => void;
  getCenter: () => LatLngPoint | null;
  getZoom: () => number | null;
}

const MapCameraController: React.FC<{
  cameraRef: React.MutableRefObject<MapCameraHandle | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  sidebarOpen: boolean;
  playbackBarOpen: boolean;
  onZoomChange: (zoom: number) => void;
  onBoundsChange?: (bounds: { north: number; south: number; east: number; west: number }) => void;
}> = ({ cameraRef, containerRef, sidebarOpen, playbackBarOpen, onZoomChange, onBoundsChange }) => {
  const map = useMap();
  const sidebarOpenRef = useRef(sidebarOpen);
  const playbackBarOpenRef = useRef(playbackBarOpen);
  sidebarOpenRef.current = sidebarOpen;
  playbackBarOpenRef.current = playbackBarOpen;

  useEffect(() => {
    if (!map) return;

    const syncZoom = () => {
      const z = map.getZoom();
      if (typeof z === 'number' && !Number.isNaN(z)) {
        onZoomChange(z);
      }
    };

    const syncBounds = () => {
      const b = map.getBounds();
      if (!b) return;
      const ne = b.getNorthEast();
      const sw = b.getSouthWest();
      onBoundsChange?.({
        north: ne.lat(),
        south: sw.lat(),
        east: ne.lng(),
        west: sw.lng(),
      });
    };

    syncZoom();
    syncBounds();
    const zoomListener = map.addListener('zoom_changed', syncZoom);
    const idleListener = map.addListener('idle', () => {
      syncZoom();
      syncBounds();
    });

    cameraRef.current = {
      zoomToBounds: (bounds) => {
        const spanLat = Math.abs(bounds.north - bounds.south);
        const spanLng = Math.abs(bounds.east - bounds.west);
        if (spanLat < 0.0005 && spanLng < 0.0005) {
          map.panTo({
            lat: (bounds.north + bounds.south) / 2,
            lng: (bounds.east + bounds.west) / 2,
          });
          map.setZoom(Math.max(map.getZoom() ?? 12, 15));
          return;
        }
        const el = containerRef.current;
        if (el) {
          const { width, height } = el.getBoundingClientRect();
          if (width > 0 && height > 0) {
            const padding = getStandardMapPadding(
              width,
              sidebarOpenRef.current,
              playbackBarOpenRef.current
            );
            const { center, zoom } = computeViewportCamera(bounds, width, height, padding);
            map.setCenter(center);
            map.setZoom(zoom);
            return;
          }
        }
        map.fitBounds(bounds, 56);
      },
      focusPosition: (pos, minZoom = 14.5) => {
        map.panTo(pos);
        const currentZoom = map.getZoom() ?? 10.5;
        if (currentZoom < minZoom) {
          map.setZoom(minZoom);
        }
      },
      panTo: (pos) => {
        map.panTo(pos);
      },
      setView: (pos, zoom) => {
        map.setCenter(pos);
        map.setZoom(zoom);
      },
      getCenter: () => {
        const c = map.getCenter();
        return c ? { lat: c.lat(), lng: c.lng() } : null;
      },
      getZoom: () => {
        const z = map.getZoom();
        return typeof z === 'number' && !Number.isNaN(z) ? z : null;
      },
    };

    return () => {
      zoomListener.remove();
      idleListener.remove();
      cameraRef.current = null;
    };
  }, [map, cameraRef, containerRef, onZoomChange, onBoundsChange]);

  return null;
};

/**
 * Floating recenter (full UK) + quick city centre buttons in bottom-right.
 */
const RecenterButton: React.FC<{
  containerRef: React.RefObject<HTMLDivElement | null>;
  sidebarOpen: boolean;
  onFocusCityCentre: () => void;
}> = ({ containerRef, sidebarOpen, onFocusCityCentre }) => {
  const map = useMap();

  const handleRecenter = useCallback(() => {
    if (!map || !containerRef.current) return;
    const { width, height } = containerRef.current.getBoundingClientRect();
    const { center, zoom } = computeUkCamera(width, height, sidebarOpen);
    map.setCenter(center);
    map.setZoom(zoom);
  }, [map, containerRef, sidebarOpen]);

  return (
    <div className="absolute bottom-24 right-2.5 z-10 flex flex-col items-end gap-2 md:bottom-28">
      <button
        type="button"
        onClick={onFocusCityCentre}
        title="Quick view: Manchester City Centre"
        aria-label="Quick view: Manchester City Centre"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-md ring-1 ring-black/10 transition hover:bg-sky-50 hover:text-sky-700 active:scale-95 focus-visible:outline-2 focus-visible:outline-sky-700 cursor-pointer"
      >
        <Building2 className="h-4.5 w-4.5" />
      </button>
      <button
        type="button"
        onClick={handleRecenter}
        title="Reset to full United Kingdom view"
        aria-label="Reset to full United Kingdom view"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-md ring-1 ring-black/10 transition hover:bg-slate-50 hover:text-teal-700 active:scale-95 focus-visible:outline-2 focus-visible:outline-teal-700 cursor-pointer"
      >
        <Crosshair className="h-5 w-5" />
      </button>
    </div>
  );
};

export const UkTransportMap: React.FC<UkTransportMapProps> = ({ onSelectLocation }) => {
  const isLoaded = useApiIsLoaded();
  const apiStatus = useApiLoadingStatus();
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Pin & Greater Manchester boundary notice state (used by GM Public Transport Access picker)
  const [selectedPoint, setSelectedPoint] = useState<LatLngPoint | null>(null);
  const [outsideNotice, setOutsideNotice] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  // Parse shareable URL parameters once on initial load
  const parsedShare = useMemo(
    () => parseShareUrl(typeof window !== 'undefined' ? window.location.search : ''),
    []
  );

  // Persisted layer visibility & preferences (overridden by shared URL parameters when present)
  const [prefs, setPrefs] = useState<LayerPreferences>(() => {
    const base = loadLayerPreferences();
    return parsedShare.hasShareParams ? applyParsedShareToPrefs(base, parsedShare) : base;
  });

  // UK Regions & Counties reference overlays
  const [selectedEnglishRegion, setSelectedEnglishRegion] =
    useState<SelectedEnglishRegion | null>(null);
  const [englishRegionsStatus, setEnglishRegionsStatus] =
    useState<EnglishRegionsStatus | null>(null);
  const [selectedCeremonialCounty, setSelectedCeremonialCounty] =
    useState<SelectedCeremonialCounty | null>(null);
  const [ceremonialCountiesStatus, setCeremonialCountiesStatus] =
    useState<CeremonialCountiesStatus | null>(null);

  // Greater Manchester Airports selection & hover state
  const [selectedAirportId, setSelectedAirportId] = useState<GreaterManchesterAirportId | ''>('');
  const [hoveredAirportId, setHoveredAirportId] = useState<GreaterManchesterAirportId | null>(null);

  // Greater Manchester public transport state (lazy-loaded from /api/transit/data)
  const [transitDataset, setTransitDataset] = useState<OldhamTransitDataset | null>(null);
  const [transitLoading, setTransitLoading] = useState<boolean>(false);
  const [transitError, setTransitError] = useState<string | null>(null);

  // UK National Rail & Road manifests and selection state
  const [ukRoadManifest, setUkRoadManifest] = useState<UkRoadManifest | null>(null);
  const [ukRailManifest, setUkRailManifest] = useState<UkRailManifest | null>(null);
  const [ukRailTimetableManifest, setUkRailTimetableManifest] =
    useState<UkTimetableManifest | null>(null);
  const [loadingUkRailLayers, setLoadingUkRailLayers] = useState<UkRailLayerId[]>([]);
  const [loadingUkRoadLayers, setLoadingUkRoadLayers] = useState<UkRoadClassId[]>([]);
  const [selectedUkRailSegment, setSelectedUkRailSegment] =
    useState<UkRailSegmentRecord | null>(null);
  const [selectedUkStation, setSelectedUkStation] = useState<UkRailwayStation | null>(null);
  const [selectedUkRoad, setSelectedUkRoad] = useState<UkRoadSegmentRecord | null>(null);

  // Greater Manchester transit filtering & selection
  const [transitSearch, setTransitSearch] = useState<string>('');
  const [transitWardFilter, setTransitWardFilter] = useState<string | 'all'>('all');
  const [selectedTransitStopId, setSelectedTransitStopId] = useState<string>('');
  const [hoveredTransitStopId, setHoveredTransitStopId] = useState<string | null>(null);
  const [hoveredBusCluster, setHoveredBusCluster] = useState<BusStopClusterNode | null>(null);
  const [selectedTransitServiceId, setSelectedTransitServiceId] = useState<string>('');
  const [selectedTransitVariantId, setSelectedTransitVariantId] = useState<string>('');
  const [showFullRouteBeyondOldham, setShowFullRouteBeyondOldham] = useState<boolean>(true);

  // Synchronised UK timetable simulation clock state
  const initialSim = useMemo(() => getShortcutDateTime('after_school', getUkNow().dateStr), []);
  const [simDate, setSimDate] = useState<string>(() => parsedShare.simDate ?? initialSim.dateStr);
  const [simTimeSec, setSimTimeSec] = useState<number>(
    () => parsedShare.simTimeSec ?? initialSim.timeSec
  );
  const [simPlaying, setSimPlaying] = useState<boolean>(() => parsedShare.simPlaying ?? false);
  const [simSpeed, setSimSpeed] = useState<SimulationSpeed>(() => parsedShare.simSpeed ?? 10);
  const [simFilterServiceId, setSimFilterServiceId] = useState<string>(
    () => parsedShare.simFilterServiceId ?? ''
  );
  const [selectedSimTripId, setSelectedSimTripId] = useState<string>('');
  const [hoveredSimTripId, setHoveredSimTripId] = useState<string | null>(null);
  const [followSelectedVehicle, setFollowSelectedVehicle] = useState<boolean>(false);
  const [dailySchedule, setDailySchedule] = useState<DailySimulationScheduleResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState<boolean>(false);
  const scheduleCacheRef = useRef<Map<string, DailySimulationScheduleResponse>>(
    new globalThis.Map<string, DailySimulationScheduleResponse>()
  );
  const simTimeRef = useRef<number>(simTimeSec);
  simTimeRef.current = simTimeSec;
  const simDateRef = useRef<string>(simDate);
  simDateRef.current = simDate;
  const lastFollowPanMsRef = useRef<number>(0);

  // National Railway Simulation state (36 operators, 22,732 daily trips)
  const [selectedUkTrain, setSelectedUkTrain] = useState<SimulatedTrainState | null>(null);
  const [ukTrainFilterOp, setUkTrainFilterOp] = useState<string>(
    () => parsedShare.ukTrainFilterOp ?? ''
  );
  const [ukTrainCounts, setUkTrainCounts] = useState<{
    ukTotal: number;
    viewport: number;
    totalScheduled: number;
  }>({
    ukTotal: 0,
    viewport: 0,
    totalScheduled: 22732,
  });
  const [ukTrainByOperatorCounts, setUkTrainByOperatorCounts] = useState<Record<string, number>>(
    {}
  );
  const handleUkTrainCountsUpdate = useCallback(
    (
      ukTotal: number,
      viewport: number,
      totalScheduled: number,
      byOperator?: Record<string, number>
    ) => {
      setUkTrainCounts((prev) =>
        prev.ukTotal === ukTotal &&
        prev.viewport === viewport &&
        prev.totalScheduled === totalScheduled
          ? prev
          : { ukTotal, viewport, totalScheduled }
      );
      if (byOperator) {
        setUkTrainByOperatorCounts(byOperator);
      }
    },
    []
  );
  const [selectedUkCorridor, setSelectedUkCorridor] = useState<UkRailCorridorSelection | null>(
    null
  );
  const [selectedUkOperator, setSelectedUkOperator] = useState<string | null>(null);
  const [isOperatorSelectorOpen, setIsOperatorSelectorOpen] = useState<boolean>(false);

  // Public transport access travel-time heat map state (Greater Manchester)
  const [accessPlace, setAccessPlace] = useState<AccessPlaceOption>(DEFAULT_ACCESS_PLACE);
  const [accessDate, setAccessDate] = useState<string>(initialSim.dateStr);
  const [accessDepartureTimeSec, setAccessDepartureTimeSec] = useState<number>(initialSim.timeSec);
  const [accessHeatmap, setAccessHeatmap] = useState<AccessHeatmapResponse | null>(null);
  const [accessLoading, setAccessLoading] = useState<boolean>(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [hoveredAccessCell, setHoveredAccessCell] = useState<AccessHeatmapCell | null>(null);

  // Map camera & modal visibility
  const [mapZoom, setMapZoom] = useState<number>(6);
  const [mapBounds, setMapBounds] = useState<{
    north: number;
    south: number;
    east: number;
    west: number;
  } | null>(null);
  const mapCameraRef = useRef<MapCameraHandle | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState<boolean>(false);
  const [dataCoverageOpen, setDataCoverageOpen] = useState<boolean>(false);

  // London Underground (Tube) network & simulation state
  const [tubeNetworkMeta, setTubeNetworkMeta] = useState<TubeNetworkMeta | null>(null);
  const [tubeEngine, setTubeEngine] = useState<PreparedLondonTubeEngine | null>(null);
  const [selectedTubeStation, setSelectedTubeStation] = useState<TubeStationRecord | null>(null);
  const [selectedTubeTrain, setSelectedTubeTrain] = useState<SimulatedTubeTrainState | null>(null);
  const [tubeFilterLineId, setTubeFilterLineId] = useState<TubeLineId | ''>(
    () => parsedShare.tubeFilterLineId ?? ''
  );
  const [tubeActiveCounts, setTubeActiveCounts] = useState<{
    total: number;
    byLine: Record<string, number>;
    dailyTrips: number;
  }>({ total: 0, byLine: {}, dailyTrips: 0 });

  // London Buses (TfL) network & simulation state
  const [londonBusMeta, setLondonBusMeta] = useState<LondonBusMeta | null>(null);
  const [londonBusRoutes, setLondonBusRoutes] = useState<LondonBusRouteRecord[]>([]);
  const [selectedLondonBusStop, setSelectedLondonBusStop] =
    useState<LondonBusStopRecord | null>(null);
  const [selectedLondonBus, setSelectedLondonBus] = useState<SimulatedLondonBusState | null>(null);
  const [londonBusFilterRouteId, setLondonBusFilterRouteId] = useState<string>(
    () => parsedShare.londonBusFilterRouteId ?? ''
  );
  const [londonBusActiveCounts, setLondonBusActiveCounts] = useState<{
    total: number;
    viewport: number;
    dailyTrips: number;
    byRoute: Record<string, number>;
  }>({ total: 0, viewport: 0, dailyTrips: 100479, byRoute: {} });

  // UK Regional Metros & Trams (9 UK cities) network & simulation state
  const [ukMetroEngine, setUkMetroEngine] = useState<PreparedUkMetroTramsEngine | null>(null);
  const [selectedUkMetroStation, setSelectedUkMetroStation] =
    useState<UkMetroStationRecord | null>(null);
  const [selectedUkMetroVehicle, setSelectedUkMetroVehicle] =
    useState<SimulatedUkMetroVehicle | null>(null);
  const [ukMetroFilterSystemId, setUkMetroFilterSystemId] = useState<UkMetroSystemId | ''>(
    () => parsedShare.ukMetroFilterSystemId ?? ''
  );

  // Quick geographic navigation, shareable URL popover, and collapsible welcome panel
  const [activeQuickLocationId, setActiveQuickLocationId] = useState<string>('uk');
  const [sharePopoverOpen, setSharePopoverOpen] = useState<boolean>(false);
  const [shareSnapshot, setShareSnapshot] = useState<{
    url: string;
    locationLabel: string;
    zoom: number;
    activeNetworkSummary: string;
  }>({
    url: '',
    locationLabel: 'United Kingdom',
    zoom: 6,
    activeNetworkSummary: 'None',
  });
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    if (parsedShare.hasShareParams) return false;
    try {
      const saved = window.localStorage.getItem('bjstudio_uk_map_welcome_v1');
      if (saved === 'dismissed') return false;
    } catch {
      // Ignore storage restrictions
    }
    return true;
  });
  const [welcomeCollapsed, setWelcomeCollapsed] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('bjstudio_uk_map_welcome_v1');
      if (saved === 'collapsed') return true;
    } catch {
      // Ignore storage restrictions
    }
    return typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  });

  // Left LayersPanel & right TransportSimulationPanel docking state
  const [panelOpen, setPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [simPanelOpen, setSimPanelOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );
  const [mobileTab, setMobileTab] = useState<'layers' | 'data'>('layers');

  const isMobileViewport = useCallback(
    () => typeof window !== 'undefined' && window.innerWidth < 768,
    []
  );

  const openPanelOnTab = useCallback(
    (tab: 'layers' | 'data') => {
      setMobileTab(tab);
      setPanelOpen(true);
      if (isMobileViewport()) {
        setSimPanelOpen(false);
        setDataCoverageOpen(false);
        setMethodologyOpen(false);
      }
    },
    [isMobileViewport]
  );

  // Persist layer preferences on change
  useEffect(() => {
    saveLayerPreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const {
    englishRegionsVisible,
    regionCountryFilter,
    countiesVisible,
    countyCountryFilter,
    busStopsVisible,
    busRoutesVisible,
    tramStopsVisible,
    tramRoutesVisible,
    tubeStopsVisible,
    tubeRoutesVisible,
    londonBusStopsVisible,
    londonBusRoutesVisible,
    ukMetroStopsVisible,
    ukMetroRoutesVisible,
    airportsVisible,
    publicTransportAccessVisible,
    tramSimVisible,
    busSimVisible,
    londonBusSimVisible,
    trainSimVisible,
    tubeSimVisible,
    ukMetroSimVisible,
    basemapMode,
  } = prefs;

  const activeLayerCount = useMemo(() => {
    let n = 0;
    if (prefs.englishRegionsVisible) n += 1;
    if (prefs.countiesVisible) n += 1;
    if (prefs.nwMotorwaysVisible) n += 1;
    if (prefs.nwARoadsVisible) n += 1;
    if (prefs.nwBRoadsVisible) n += 1;
    if (prefs.nwMinorRoadsVisible) n += 1;
    if (prefs.busStopsVisible) n += 1;
    if (prefs.busRoutesVisible) n += 1;
    if (prefs.tramStopsVisible) n += 1;
    if (prefs.tramRoutesVisible) n += 1;
    if (prefs.tubeStopsVisible) n += 1;
    if (prefs.tubeRoutesVisible) n += 1;
    if (prefs.londonBusStopsVisible) n += 1;
    if (prefs.londonBusRoutesVisible) n += 1;
    if (prefs.ukMetroStopsVisible) n += 1;
    if (prefs.ukMetroRoutesVisible) n += 1;
    if (prefs.airportsVisible) n += 1;
    if (prefs.publicTransportAccessVisible) n += 1;
    if (prefs.tramSimVisible) n += 1;
    if (prefs.busSimVisible) n += 1;
    if (prefs.londonBusSimVisible) n += 1;
    if (prefs.trainSimVisible) n += 1;
    if (prefs.tubeSimVisible) n += 1;
    if (prefs.ukMetroSimVisible) n += 1;
    if (prefs.ukRailMainVisible) n += 1;
    if (prefs.ukRailBranchVisible) n += 1;
    if (prefs.ukRailFreightVisible) n += 1;
    if (prefs.ukRailSidingsVisible) n += 1;
    if (prefs.ukRailHeritageVisible) n += 1;
    if (prefs.ukRailOtherVisible) n += 1;
    if (prefs.ukRailStationsVisible) n += 1;
    if (prefs.ukRailOperatorsVisible) n += 1;
    return n;
  }, [prefs]);

  const handleClearAllLayers = useCallback(() => {
    setPrefs((prev) => clearAllLayerVisibilities(prev));
    setSimPlaying(false);
    setSelectedEnglishRegion(null);
    setSelectedCeremonialCounty(null);
    setSelectedUkRailSegment(null);
    setSelectedUkStation(null);
    setSelectedUkRoad(null);
    setSelectedUkCorridor(null);
    setSelectedUkOperator(null);
    setSelectedUkTrain(null);
    setUkTrainFilterOp('');
    setSelectedTubeStation(null);
    setSelectedTubeTrain(null);
    setTubeFilterLineId('');
    setSelectedLondonBusStop(null);
    setSelectedLondonBus(null);
    setLondonBusFilterRouteId('');
    setSelectedUkMetroStation(null);
    setSelectedUkMetroVehicle(null);
    setUkMetroFilterSystemId('');
    setSelectedTransitStopId('');
    setSelectedTransitServiceId('');
    setSelectedTransitVariantId('');
    setSelectedSimTripId('');
    setFollowSelectedVehicle(false);
    setSelectedAirportId('');
    setSelectedPoint(null);
    onSelectLocation?.(null);
  }, [onSelectLocation]);

  const ukRailVisibility = useMemo<UkRailVisibilityState>(
    () => ({
      main: prefs.ukRailMainVisible,
      branch: prefs.ukRailBranchVisible,
      freight: prefs.ukRailFreightVisible,
      sidings: prefs.ukRailSidingsVisible,
      heritage: prefs.ukRailHeritageVisible,
      other: prefs.ukRailOtherVisible,
    }),
    [
      prefs.ukRailMainVisible,
      prefs.ukRailBranchVisible,
      prefs.ukRailFreightVisible,
      prefs.ukRailSidingsVisible,
      prefs.ukRailHeritageVisible,
      prefs.ukRailOtherVisible,
    ]
  );

  const ukRoadVisibility = useMemo<UkRoadVisibilityState>(
    () => ({
      motorways: Boolean(prefs.nwMotorwaysVisible),
      a_roads: Boolean(prefs.nwARoadsVisible),
      b_roads: Boolean(prefs.nwBRoadsVisible),
      minor_roads: Boolean(prefs.nwMinorRoadsVisible),
    }),
    [
      prefs.nwMotorwaysVisible,
      prefs.nwARoadsVisible,
      prefs.nwBRoadsVisible,
      prefs.nwMinorRoadsVisible,
    ]
  );

  const handleToggleUkRailLayer = useCallback((layerId: UkRailLayerId, next: boolean) => {
    setPrefs((p) => ({
      ...p,
      ukRailMainVisible: layerId === 'main' ? next : p.ukRailMainVisible,
      ukRailBranchVisible: layerId === 'branch' ? next : p.ukRailBranchVisible,
      ukRailFreightVisible: layerId === 'freight' ? next : p.ukRailFreightVisible,
      ukRailSidingsVisible: layerId === 'sidings' ? next : p.ukRailSidingsVisible,
      ukRailHeritageVisible: layerId === 'heritage' ? next : p.ukRailHeritageVisible,
      ukRailOtherVisible: layerId === 'other' ? next : p.ukRailOtherVisible,
    }));
    if (!next) {
      setSelectedUkRailSegment((prev) => (prev && prev.cls === layerId ? null : prev));
    }
  }, []);

  const transitFetchInitiatedRef = useRef<boolean>(false);
  const manifestsLoadedRef = useRef<boolean>(false);

  const loadTransitDataset = useCallback(async () => {
    setTransitLoading(true);
    setTransitError(null);
    try {
      const res = await fetch('/api/transit/data', { cache: 'default' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as OldhamTransitDataset;
      setTransitDataset(data);
    } catch (err) {
      transitFetchInitiatedRef.current = false;
      setTransitError(
        err instanceof Error
          ? `Could not load public transport data (${err.message}).`
          : 'Could not load public transport data.'
      );
    } finally {
      setTransitLoading(false);
    }
  }, []);

  // Lazy-load Greater Manchester Bee Network / Metrolink dataset when its layers or Coverage/Sources are used
  useEffect(() => {
    const needed =
      prefs.busStopsVisible ||
      prefs.busRoutesVisible ||
      prefs.tramStopsVisible ||
      prefs.tramRoutesVisible ||
      prefs.tramSimVisible ||
      prefs.busSimVisible ||
      prefs.publicTransportAccessVisible ||
      dataCoverageOpen ||
      methodologyOpen;
    if (!needed || transitDataset || transitFetchInitiatedRef.current) return;
    transitFetchInitiatedRef.current = true;
    void loadTransitDataset();
  }, [
    prefs.busStopsVisible,
    prefs.busRoutesVisible,
    prefs.tramStopsVisible,
    prefs.tramRoutesVisible,
    prefs.tramSimVisible,
    prefs.busSimVisible,
    prefs.publicTransportAccessVisible,
    dataCoverageOpen,
    methodologyOpen,
    transitDataset,
    loadTransitDataset,
  ]);

  // Lazy-load lightweight static manifests when Coverage Dashboard or Sources Modal opens
  useEffect(() => {
    if (!(dataCoverageOpen || methodologyOpen) || manifestsLoadedRef.current) return;
    manifestsLoadedRef.current = true;
    if (!ukRailManifest) {
      void fetchUkRailManifest()
        .then(setUkRailManifest)
        .catch((err) => console.error('Failed to load UK rail manifest:', err));
    }
    if (!ukRoadManifest) {
      void loadUkRoadsManifest()
        .then(setUkRoadManifest)
        .catch((err) => console.error('Failed to load UK road manifest:', err));
    }
    if (!ukRailTimetableManifest) {
      void fetchUkRailTimetableManifest()
        .then(setUkRailTimetableManifest)
        .catch((err) => console.error('Failed to load UK rail timetable manifest:', err));
    }
    if (!londonBusMeta) {
      void fetchLondonBusManifest()
        .then(setLondonBusMeta)
        .catch((err) => console.error('Failed to load London Bus manifest:', err));
    }
  }, [
    dataCoverageOpen,
    methodologyOpen,
    ukRailManifest,
    ukRoadManifest,
    ukRailTimetableManifest,
    londonBusMeta,
  ]);

  // Quick geographic navigation (10 UK cities/regions) — never resets simulation clock or active layers
  const handleSelectQuickLocation = useCallback((loc: UkQuickLocation) => {
    setActiveQuickLocationId(loc.id);
    mapCameraRef.current?.setView(loc.center, loc.zoom);
  }, []);

  const handleToggleWelcomeCollapsed = useCallback(() => {
    setWelcomeCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('bjstudio_uk_map_welcome_v1', next ? 'collapsed' : 'open');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleDismissWelcome = useCallback(() => {
    setWelcomeOpen(false);
    try {
      window.localStorage.setItem('bjstudio_uk_map_welcome_v1', 'dismissed');
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handleApplyWelcomePreset = useCallback(
    (preset: WelcomePresetId) => {
      if (preset === 'uk-rail') {
        const ukLoc = UK_QUICK_LOCATIONS[0];
        setPrefs((prev) => ({
          ...prev,
          ukRailMainVisible: true,
          ukRailBranchVisible: true,
          trainSimVisible: true,
        }));
        setSimPlaying(true);
        setSimPanelOpen(true);
        setActiveQuickLocationId(ukLoc.id);
        mapCameraRef.current?.setView(ukLoc.center, ukLoc.zoom);
      } else if (preset === 'london-tube') {
        const londonLoc =
          UK_QUICK_LOCATIONS.find((l) => l.id === 'london') ?? UK_QUICK_LOCATIONS[1];
        setPrefs((prev) => ({
          ...prev,
          tubeRoutesVisible: true,
          tubeStopsVisible: true,
          tubeSimVisible: true,
          ukMetroRoutesVisible: true,
          ukMetroSimVisible: true,
        }));
        setSimPlaying(true);
        setSimPanelOpen(true);
        setActiveQuickLocationId(londonLoc.id);
        mapCameraRef.current?.setView(londonLoc.center, londonLoc.zoom);
      } else if (preset === 'london-buses') {
        setPrefs((prev) => ({
          ...prev,
          londonBusRoutesVisible: true,
          londonBusSimVisible: true,
        }));
        setSimPlaying(true);
        setSimPanelOpen(true);
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
        setActiveQuickLocationId('london');
        mapCameraRef.current?.setView({ lat: 51.5074, lng: -0.105 }, 11.8);
      } else if (preset === 'uk-metros') {
        const manchesterLoc =
          UK_QUICK_LOCATIONS.find((l) => l.id === 'greater-manchester') ?? UK_QUICK_LOCATIONS[2];
        setPrefs((prev) => ({
          ...prev,
          ukMetroRoutesVisible: true,
          ukMetroStopsVisible: true,
          ukMetroSimVisible: true,
          tramRoutesVisible: true,
          tramSimVisible: true,
        }));
        setSimPlaying(true);
        setSimPanelOpen(true);
        setActiveQuickLocationId(manchesterLoc.id);
        mapCameraRef.current?.setView(manchesterLoc.center, manchesterLoc.zoom);
      }
      setWelcomeCollapsed(true);
      try {
        window.localStorage.setItem('bjstudio_uk_map_welcome_v1', 'collapsed');
      } catch {
        // Ignore storage restrictions
      }
    },
    [initialSim.timeSec]
  );

  const handleEnsureLondonBusRoutesLoaded = useCallback(() => {
    if (londonBusRoutes.length > 0) return;
    fetchLondonBusNetwork()
      .then((net) => {
        setLondonBusMeta(net.meta);
        setLondonBusRoutes(net.routes);
      })
      .catch(() => {});
  }, [londonBusRoutes.length]);

  const handleViewNetworkFromCoverage = useCallback(
    (networkId: string) => {
      setDataCoverageOpen(false);
      const jumpMorningIfInitial = () => {
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
      };

      if (networkId === 'national-rail') {
        setPrefs((p) => ({
          ...p,
          ukRailMainVisible: true,
          ukRailBranchVisible: true,
          trainSimVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        jumpMorningIfInitial();
        const ukLoc = UK_QUICK_LOCATIONS[0];
        setActiveQuickLocationId(ukLoc.id);
        mapCameraRef.current?.setView(ukLoc.center, ukLoc.zoom);
        return;
      }

      if (networkId === 'london-underground') {
        setPrefs((p) => ({
          ...p,
          tubeRoutesVisible: true,
          tubeStopsVisible: true,
          tubeSimVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        jumpMorningIfInitial();
        setActiveQuickLocationId('london');
        mapCameraRef.current?.setView({ lat: 51.5074, lng: -0.105 }, 11.2);
        return;
      }

      if (networkId === 'london-buses') {
        setPrefs((p) => ({
          ...p,
          londonBusRoutesVisible: true,
          londonBusSimVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        jumpMorningIfInitial();
        setActiveQuickLocationId('london');
        mapCameraRef.current?.setView({ lat: 51.5074, lng: -0.105 }, 11.8);
        return;
      }

      if (networkId === 'manchester-metrolink') {
        setPrefs((p) => ({ ...p, tramRoutesVisible: true, tramSimVisible: true }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        const gmLoc =
          UK_QUICK_LOCATIONS.find((l) => l.id === 'greater-manchester') ?? UK_QUICK_LOCATIONS[2];
        setActiveQuickLocationId(gmLoc.id);
        mapCameraRef.current?.setView(gmLoc.center, gmLoc.zoom);
        return;
      }

      if (networkId === 'gm-bee-buses') {
        setPrefs((p) => ({ ...p, busRoutesVisible: true, busSimVisible: true }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        const gmLoc =
          UK_QUICK_LOCATIONS.find((l) => l.id === 'greater-manchester') ?? UK_QUICK_LOCATIONS[2];
        setActiveQuickLocationId(gmLoc.id);
        mapCameraRef.current?.setView(gmLoc.center, gmLoc.zoom);
        return;
      }

      if (networkId === 'uk-roads') {
        setPrefs((p) => ({ ...p, nwMotorwaysVisible: true, nwARoadsVisible: true }));
        const ukLoc = UK_QUICK_LOCATIONS[0];
        setActiveQuickLocationId(ukLoc.id);
        mapCameraRef.current?.setView(ukLoc.center, ukLoc.zoom);
        return;
      }

      const metroMeta = UK_METRO_SYSTEM_META_MAP[networkId as UkMetroSystemId];
      if (metroMeta) {
        setPrefs((p) => ({
          ...p,
          ukMetroRoutesVisible: true,
          ukMetroStopsVisible: true,
          ukMetroSimVisible: true,
        }));
        setUkMetroFilterSystemId(metroMeta.id);
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        jumpMorningIfInitial();
        mapCameraRef.current?.setView(
          { lat: metroMeta.center[0], lng: metroMeta.center[1] },
          metroMeta.zoom
        );
      }
    },
    [initialSim.timeSec, isMobileViewport]
  );

  const handleOpenShare = useCallback(() => {
    const center = mapCameraRef.current?.getCenter() ?? { lat: 54.85, lng: -2.95 };
    const zoom = mapCameraRef.current?.getZoom() ?? mapZoom;

    const networks: string[] = [];
    if (
      prefs.trainSimVisible ||
      prefs.ukRailMainVisible ||
      prefs.ukRailBranchVisible ||
      prefs.ukRailStationsVisible
    ) {
      networks.push('National Rail');
    }
    if (prefs.tubeSimVisible || prefs.tubeRoutesVisible || prefs.tubeStopsVisible) {
      networks.push('London Underground');
    }
    if (prefs.londonBusSimVisible || prefs.londonBusRoutesVisible || prefs.londonBusStopsVisible) {
      networks.push('London Buses (TfL)');
    }
    if (prefs.ukMetroSimVisible || prefs.ukMetroRoutesVisible || prefs.ukMetroStopsVisible) {
      networks.push('UK Metros & Trams');
    }
    if (prefs.tramSimVisible || prefs.tramRoutesVisible || prefs.tramStopsVisible) {
      networks.push('Metrolink');
    }
    if (prefs.busSimVisible || prefs.busRoutesVisible || prefs.busStopsVisible) {
      networks.push('Bee Network Buses');
    }
    if (
      prefs.nwMotorwaysVisible ||
      prefs.nwARoadsVisible ||
      prefs.nwBRoadsVisible ||
      prefs.nwMinorRoadsVisible
    ) {
      networks.push('UK Roads');
    }

    const nearestQuick =
      UK_QUICK_LOCATIONS.find((l) => l.id === activeQuickLocationId) ?? UK_QUICK_LOCATIONS[0];
    const distDeg =
      Math.abs(center.lat - nearestQuick.center.lat) +
      Math.abs(center.lng - nearestQuick.center.lng);
    const locationLabel =
      distDeg < 0.85
        ? nearestQuick.label
        : `${center.lat.toFixed(2)}°N, ${Math.abs(center.lng).toFixed(2)}°${center.lng < 0 ? 'W' : 'E'}`;

    const url = buildShareUrl({
      lat: center.lat,
      lng: center.lng,
      zoom,
      basemapMode: prefs.basemapMode,
      prefs,
      simTimeSec,
      simSpeed,
      simPlaying,
      simDate,
      ukTrainFilterOp,
      tubeFilterLineId,
      londonBusFilterRouteId,
      ukMetroFilterSystemId,
      simFilterServiceId,
    });

    setShareSnapshot({
      url,
      locationLabel,
      zoom,
      activeNetworkSummary: networks.length > 0 ? networks.join(', ') : 'Base map only',
    });
    setDataCoverageOpen(false);
    setMethodologyOpen(false);
    setSharePopoverOpen(true);
  }, [
    mapZoom,
    prefs,
    activeQuickLocationId,
    simTimeSec,
    simSpeed,
    simPlaying,
    simDate,
    ukTrainFilterOp,
    tubeFilterLineId,
    londonBusFilterRouteId,
    ukMetroFilterSystemId,
    simFilterServiceId,
  ]);

  // Reference overlay handlers (Regions & Counties)
  const handleToggleEnglishRegionsVisible = useCallback((next: boolean) => {
    setPrefs((prev) => ({ ...prev, englishRegionsVisible: next }));
    if (!next) setSelectedEnglishRegion(null);
  }, []);

  const handleToggleCountiesVisible = useCallback((next: boolean) => {
    setPrefs((prev) => ({ ...prev, countiesVisible: next }));
    if (!next) setSelectedCeremonialCounty(null);
  }, []);

  // Airports handlers
  const handleToggleAirportsVisible = useCallback((next: boolean) => {
    setHoveredAirportId(null);
    if (!next) setSelectedAirportId('');
    setPrefs((prev) => ({ ...prev, airportsVisible: next }));
  }, []);

  const handleSelectAirportId = useCallback(
    (id: GreaterManchesterAirportId | '') => {
      setSelectedAirportId(id);
      if (id) {
        setPrefs((prev) => (prev.airportsVisible ? prev : { ...prev, airportsVisible: true }));
        openPanelOnTab('data');
      }
    },
    [openPanelOnTab]
  );

  const handleZoomToAirport = useCallback((id: GreaterManchesterAirportId) => {
    const airport = GREATER_MANCHESTER_AIRPORTS_BY_ID[id];
    if (!airport) return;
    mapCameraRef.current?.zoomToBounds(airport.bounds);
  }, []);

  const handleCheckAccessForAirport = useCallback(
    (id: GreaterManchesterAirportId) => {
      const airport = GREATER_MANCHESTER_AIRPORTS_BY_ID[id];
      if (!airport) return;
      setAccessPlace(airportToAccessPlace(airport));
      setHoveredAccessCell(null);
      setPrefs((prev) => ({ ...prev, publicTransportAccessVisible: true }));
      openPanelOnTab('layers');
      if (mapZoom > 11.4 || mapZoom < 8.5) {
        mapCameraRef.current?.zoomToBounds(GREATER_MANCHESTER_BOUNDS);
      }
    },
    [mapZoom, openPanelOnTab]
  );

  const handleTogglePublicTransportAccessVisible = useCallback(
    (next: boolean) => {
      setHoveredAccessCell(null);
      if (next && (mapZoom > 11.4 || mapZoom < 8.5)) {
        mapCameraRef.current?.zoomToBounds(GREATER_MANCHESTER_BOUNDS);
      }
      setPrefs((prev) => ({ ...prev, publicTransportAccessVisible: next }));
    },
    [mapZoom]
  );

  const handleChangeBasemapMode = useCallback((next: BasemapMode) => {
    setPrefs((prev) => ({ ...prev, basemapMode: next }));
  }, []);

  const handleToggleBusStopsVisible = useCallback(
    (next: boolean) => {
      setHoveredBusCluster(null);
      setHoveredTransitStopId(null);
      if (!next) {
        setSelectedTransitStopId((cur) => {
          const stop = transitDataset?.stops.find((s) => s.id === cur);
          return stop?.mode === 'bus' ? '' : cur;
        });
      }
      setPrefs((prev) => ({ ...prev, busStopsVisible: next }));
    },
    [transitDataset]
  );

  const handleToggleBusRoutesVisible = useCallback(
    (next: boolean) => {
      if (!next) {
        setSelectedTransitServiceId((cur) => {
          const svc = transitDataset?.services.find((s) => s.serviceId === cur);
          if (svc?.mode === 'bus') {
            setSelectedTransitVariantId('');
            return '';
          }
          return cur;
        });
      }
      setPrefs((prev) => ({ ...prev, busRoutesVisible: next }));
    },
    [transitDataset]
  );

  const handleToggleTramStopsVisible = useCallback(
    (next: boolean) => {
      setHoveredTransitStopId(null);
      if (!next) {
        setSelectedTransitStopId((cur) => {
          const stop = transitDataset?.stops.find((s) => s.id === cur);
          return stop?.mode === 'tram' ? '' : cur;
        });
      }
      setPrefs((prev) => ({ ...prev, tramStopsVisible: next }));
    },
    [transitDataset]
  );

  const handleToggleTramRoutesVisible = useCallback(
    (next: boolean) => {
      if (!next) {
        setSelectedTransitServiceId((cur) => {
          const svc = transitDataset?.services.find((s) => s.serviceId === cur);
          if (svc?.mode === 'tram') {
            setSelectedTransitVariantId('');
            return '';
          }
          return cur;
        });
      }
      setPrefs((prev) => ({ ...prev, tramRoutesVisible: next }));
    },
    [transitDataset]
  );

  const anySimVisible = tramSimVisible || busSimVisible;
  const anyClockSimVisible =
    tramSimVisible ||
    busSimVisible ||
    londonBusSimVisible ||
    trainSimVisible ||
    tubeSimVisible ||
    ukMetroSimVisible;

  const handleFitTubeNetwork = useCallback(() => {
    mapCameraRef.current?.zoomToBounds(LONDON_TUBE_BOUNDS);
  }, []);

  const handleFitLondonBusNetwork = useCallback(() => {
    mapCameraRef.current?.zoomToBounds(LONDON_BUS_BOUNDS);
  }, []);

  const handleFocusUkMetroCity = useCallback((systemId: UkMetroSystemId) => {
    const meta = UK_METRO_SYSTEM_META_MAP[systemId];
    if (!meta) return;
    mapCameraRef.current?.setView({ lat: meta.center[0], lng: meta.center[1] }, meta.zoom);
  }, []);

  const handleTubeCountsUpdate = useCallback(
    (total: number, byLine: Record<string, number>, dailyTrips: number) => {
      setTubeActiveCounts({ total, byLine, dailyTrips });
    },
    []
  );

  const handleLondonBusCountsUpdate = useCallback(
    (total: number, viewport: number, dailyTrips: number, byRoute: Record<string, number>) => {
      setLondonBusActiveCounts({ total, viewport, dailyTrips, byRoute });
    },
    []
  );

  const handleLondonBusMetaLoaded = useCallback(
    (meta: LondonBusMeta, routes: LondonBusRouteRecord[]) => {
      setLondonBusMeta(meta);
      setLondonBusRoutes(routes);
    },
    []
  );

  const handleFitTramNetwork = useCallback(() => {
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    let count = 0;

    if (transitDataset) {
      for (const svc of transitDataset.services) {
        if (svc.mode !== 'tram') continue;
        for (const v of svc.variants) {
          for (const pt of v.fullPath) {
            if (pt[0] > north) north = pt[0];
            if (pt[0] < south) south = pt[0];
            if (pt[1] > east) east = pt[1];
            if (pt[1] < west) west = pt[1];
            count++;
          }
        }
      }
    }

    const bounds =
      count >= 2
        ? { north, south, east, west }
        : { north: 53.62, south: 53.36, east: -2.08, west: -2.35 };
    mapCameraRef.current?.zoomToBounds(bounds);
  }, [transitDataset]);

  const handleFitRailNetwork = useCallback(() => {
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    let count = 0;

    if (transitDataset) {
      for (const svc of transitDataset.services) {
        if (svc.mode !== 'train') continue;
        for (const v of svc.variants) {
          for (const seg of v.localSegments) {
            for (const pt of seg) {
              if (pt[0] > north) north = pt[0];
              if (pt[0] < south) south = pt[0];
              if (pt[1] > east) east = pt[1];
              if (pt[1] < west) west = pt[1];
              count++;
            }
          }
        }
      }
    }

    const bounds = count >= 2 ? { north, south, east, west } : GREATER_MANCHESTER_BOUNDS;
    mapCameraRef.current?.zoomToBounds(bounds);
  }, [transitDataset]);

  const handleToggleTramSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({
          ...prev,
          tramSimVisible: true,
          tramRoutesVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        if (
          !busSimVisible &&
          !trainSimVisible &&
          !tubeSimVisible &&
          !ukMetroSimVisible &&
          !londonBusSimVisible
        ) {
          handleFitTramNetwork();
        }
      } else {
        setPrefs((prev) => ({ ...prev, tramSimVisible: false }));
        if (simFilterServiceId && transitDataset) {
          const svc = transitDataset.services.find((s) => s.serviceId === simFilterServiceId);
          if (svc?.mode === 'tram') {
            setSimFilterServiceId('');
          }
        }
        if (
          !busSimVisible &&
          !trainSimVisible &&
          !tubeSimVisible &&
          !ukMetroSimVisible &&
          !londonBusSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        } else {
          setHoveredSimTripId(null);
          setSelectedSimTripId((cur) => {
            const curTrip = dailySchedule?.trips.find((t) => t.tripId === cur);
            if (curTrip?.mode === 'tram') {
              setFollowSelectedVehicle(false);
              return '';
            }
            return cur;
          });
        }
      }
    },
    [
      busSimVisible,
      trainSimVisible,
      tubeSimVisible,
      ukMetroSimVisible,
      londonBusSimVisible,
      handleFitTramNetwork,
      simFilterServiceId,
      transitDataset,
      dailySchedule,
      isMobileViewport,
    ]
  );

  const handleToggleBusSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({ ...prev, busSimVisible: true }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
      } else {
        setPrefs((prev) => ({ ...prev, busSimVisible: false }));
        if (simFilterServiceId && transitDataset) {
          const svc = transitDataset.services.find((s) => s.serviceId === simFilterServiceId);
          if (svc?.mode === 'bus') {
            setSimFilterServiceId('');
          }
        }
        if (
          !tramSimVisible &&
          !trainSimVisible &&
          !tubeSimVisible &&
          !ukMetroSimVisible &&
          !londonBusSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        } else {
          setHoveredSimTripId(null);
          setSelectedSimTripId((cur) => {
            const curTrip = dailySchedule?.trips.find((t) => t.tripId === cur);
            if (curTrip?.mode === 'bus') {
              setFollowSelectedVehicle(false);
              return '';
            }
            return cur;
          });
        }
      }
    },
    [
      tramSimVisible,
      trainSimVisible,
      tubeSimVisible,
      ukMetroSimVisible,
      londonBusSimVisible,
      simFilterServiceId,
      transitDataset,
      dailySchedule,
      isMobileViewport,
    ]
  );

  const handleToggleTrainSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({
          ...prev,
          trainSimVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
      } else {
        setPrefs((prev) => ({ ...prev, trainSimVisible: false }));
        setSelectedUkTrain(null);
        if (
          !tramSimVisible &&
          !busSimVisible &&
          !tubeSimVisible &&
          !ukMetroSimVisible &&
          !londonBusSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        }
      }
    },
    [
      tramSimVisible,
      busSimVisible,
      tubeSimVisible,
      ukMetroSimVisible,
      londonBusSimVisible,
      initialSim.timeSec,
      isMobileViewport,
    ]
  );

  const handleToggleTubeSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({
          ...prev,
          tubeSimVisible: true,
          tubeRoutesVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
        if (!tramSimVisible && !busSimVisible && !trainSimVisible && !londonBusSimVisible) {
          handleFitTubeNetwork();
        }
      } else {
        setPrefs((prev) => ({ ...prev, tubeSimVisible: false }));
        setSelectedTubeTrain(null);
        if (
          !tramSimVisible &&
          !busSimVisible &&
          !trainSimVisible &&
          !ukMetroSimVisible &&
          !londonBusSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        }
      }
    },
    [
      tramSimVisible,
      busSimVisible,
      trainSimVisible,
      ukMetroSimVisible,
      londonBusSimVisible,
      initialSim.timeSec,
      handleFitTubeNetwork,
      isMobileViewport,
    ]
  );

  const handleToggleUkMetroSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({
          ...prev,
          ukMetroSimVisible: true,
          ukMetroRoutesVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
      } else {
        setPrefs((prev) => ({ ...prev, ukMetroSimVisible: false }));
        setSelectedUkMetroVehicle(null);
        if (
          !tramSimVisible &&
          !busSimVisible &&
          !londonBusSimVisible &&
          !trainSimVisible &&
          !tubeSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        }
      }
    },
    [
      tramSimVisible,
      busSimVisible,
      londonBusSimVisible,
      trainSimVisible,
      tubeSimVisible,
      initialSim.timeSec,
      isMobileViewport,
    ]
  );

  const panToLondonIfOutside = useCallback(() => {
    const center = mapCameraRef.current?.getCenter();
    const zoom = mapCameraRef.current?.getZoom() ?? 6;
    const outsideLondon =
      !center ||
      center.lat < 51.18 ||
      center.lat > 51.8 ||
      center.lng < -0.65 ||
      center.lng > 0.45 ||
      zoom < 9.5;
    if (outsideLondon) {
      setActiveQuickLocationId('london');
      mapCameraRef.current?.setView({ lat: 51.5074, lng: -0.105 }, 11.6);
    }
  }, []);

  const handleToggleLondonBusSimVisible = useCallback(
    (next: boolean) => {
      if (next) {
        setPrefs((prev) => ({
          ...prev,
          londonBusSimVisible: true,
        }));
        setSimPlaying(true);
        if (!isMobileViewport()) setSimPanelOpen(true);
        if (simTimeRef.current === initialSim.timeSec) {
          setSimTimeSec(30600);
          simTimeRef.current = 30600;
        }
        panToLondonIfOutside();
      } else {
        setPrefs((prev) => ({ ...prev, londonBusSimVisible: false }));
        setSelectedLondonBus(null);
        if (
          !tramSimVisible &&
          !busSimVisible &&
          !trainSimVisible &&
          !tubeSimVisible &&
          !ukMetroSimVisible
        ) {
          setSimPlaying(false);
          setHoveredSimTripId(null);
          setSelectedSimTripId('');
          setFollowSelectedVehicle(false);
        }
      }
    },
    [
      tramSimVisible,
      busSimVisible,
      trainSimVisible,
      tubeSimVisible,
      ukMetroSimVisible,
      initialSim.timeSec,
      isMobileViewport,
      panToLondonIfOutside,
    ]
  );

  // --- Greater Manchester public transport lookups & clustering ---
  const transitStopsById = useMemo(() => {
    const map: Record<string, TransitStopRecord> = {};
    if (transitDataset) {
      for (const s of transitDataset.stops) map[s.id] = s;
    }
    return map;
  }, [transitDataset]);

  const transitServicesById = useMemo(() => {
    const map: Record<string, TransitServiceRecord> = {};
    if (transitDataset) {
      for (const svc of transitDataset.services) map[svc.serviceId] = svc;
    }
    return map;
  }, [transitDataset]);

  const transitVariantsById = useMemo(() => {
    const map: Record<string, TransitRouteVariant> = {};
    if (transitDataset) {
      for (const svc of transitDataset.services) {
        for (const v of svc.variants) {
          map[v.variantId] = v;
        }
      }
    }
    return map;
  }, [transitDataset]);

  const variantGeomById = useMemo(() => {
    const map: Record<string, PrecomputedVariantGeometry> = {};
    if (transitDataset) {
      for (const svc of transitDataset.services) {
        for (const v of svc.variants) {
          const geom = precomputeVariantGeometry(v);
          if (geom) {
            map[v.variantId] = geom;
          }
        }
      }
    }
    return map;
  }, [transitDataset]);

  const filteredTransitStops = useMemo(() => {
    if (!transitDataset) return [] as TransitStopRecord[];
    return filterTransitStops(transitDataset.stops, {
      wardCode: transitWardFilter,
      query: transitSearch,
    });
  }, [transitDataset, transitWardFilter, transitSearch]);

  const filteredTransitServices = useMemo(() => {
    if (!transitDataset) return [] as TransitServiceRecord[];
    return filterTransitServices(transitDataset.services, {
      wardCode: transitWardFilter,
      query: transitSearch,
    });
  }, [transitDataset, transitWardFilter, transitSearch]);

  const filteredBusStops = useMemo(
    () => filteredTransitStops.filter((s) => s.mode === 'bus'),
    [filteredTransitStops]
  );

  const filteredTramStops = useMemo(
    () => filteredTransitStops.filter((s) => s.mode === 'tram'),
    [filteredTransitStops]
  );

  const filteredBusServices = useMemo(
    () => filteredTransitServices.filter((s) => s.mode === 'bus'),
    [filteredTransitServices]
  );

  const filteredTramServices = useMemo(
    () => filteredTransitServices.filter((s) => s.mode === 'tram'),
    [filteredTransitServices]
  );

  const filteredRailServices = useMemo(
    () => filteredTransitServices.filter((s) => s.mode === 'train'),
    [filteredTransitServices]
  );

  const selectedTransitStop = useMemo(
    () => (selectedTransitStopId ? transitStopsById[selectedTransitStopId] ?? null : null),
    [selectedTransitStopId, transitStopsById]
  );

  const selectedTransitService = useMemo(
    () => (selectedTransitServiceId ? transitServicesById[selectedTransitServiceId] ?? null : null),
    [selectedTransitServiceId, transitServicesById]
  );

  const selectedTransitVariant = useMemo(() => {
    if (!selectedTransitService) return null;
    return (
      selectedTransitService.variants.find((v) => v.variantId === selectedTransitVariantId) ??
      selectedTransitService.variants[0] ??
      null
    );
  }, [selectedTransitService, selectedTransitVariantId]);

  const selectedRouteStopIds = useMemo(() => {
    const set = new Set<string>();
    if (selectedTransitVariant) {
      for (const st of selectedTransitVariant.stops) {
        set.add(st.stopId);
      }
    }
    return set;
  }, [selectedTransitVariant]);

  const busClusterNodes = useMemo(() => {
    if (!busStopsVisible) return [] as BusStopClusterNode[];
    let stopsToCluster = filteredBusStops;
    if (mapZoom >= 12.2 && mapBounds) {
      const padLat = Math.max(0.008, (mapBounds.north - mapBounds.south) * 0.25);
      const padLng = Math.max(0.012, (mapBounds.east - mapBounds.west) * 0.25);
      const minLat = mapBounds.south - padLat;
      const maxLat = mapBounds.north + padLat;
      const minLng = mapBounds.west - padLng;
      const maxLng = mapBounds.east + padLng;
      stopsToCluster = filteredBusStops.filter(
        (s) =>
          s.id === selectedTransitStopId ||
          selectedRouteStopIds.has(s.id) ||
          (s.lat >= minLat && s.lat <= maxLat && s.lng >= minLng && s.lng <= maxLng)
      );
    }
    return clusterBusStops(stopsToCluster, mapZoom, selectedTransitStopId);
  }, [
    busStopsVisible,
    filteredBusStops,
    mapZoom,
    mapBounds,
    selectedTransitStopId,
    selectedRouteStopIds,
  ]);

  const unclusteredBusStopPositions = useMemo(() => {
    if (!busStopsVisible) return [];
    const singles = busClusterNodes.filter((n) => !n.isCluster).map((n) => n.stops[0]);
    return separateCoincidentStops(singles, mapZoom);
  }, [busStopsVisible, busClusterNodes, mapZoom]);

  const busClustersOnly = useMemo(
    () => busClusterNodes.filter((n) => n.isCluster),
    [busClusterNodes]
  );

  const tramStopPositions = useMemo((): RenderedStopPosition[] => {
    if (!tramStopsVisible) return [];
    return separateCoincidentStops(filteredTramStops, mapZoom);
  }, [tramStopsVisible, filteredTramStops, mapZoom]);

  const handleFocusTownCentre = useCallback(() => {
    mapCameraRef.current?.focusPosition(
      OLDHAM_TOWN_CENTRE_VIEW.center,
      OLDHAM_TOWN_CENTRE_VIEW.zoom
    );
  }, []);

  const handleFocusCityCentre = useCallback(() => {
    mapCameraRef.current?.focusPosition(
      MANCHESTER_CITY_CENTRE_VIEW.center,
      MANCHESTER_CITY_CENTRE_VIEW.zoom
    );
  }, []);

  const handleSelectTransitStopId = useCallback(
    (stopId: string, focusOnMap = false) => {
      setSelectedTransitStopId(stopId);
      setHoveredBusCluster(null);
      if (!stopId) return;
      const stop = transitStopsById[stopId];
      if (stop) {
        if (stop.mode === 'bus' && !busStopsVisible) {
          setPrefs((prev) => ({ ...prev, busStopsVisible: true }));
        } else if (stop.mode === 'tram' && !tramStopsVisible) {
          setPrefs((prev) => ({ ...prev, tramStopsVisible: true }));
        } else if (stop.mode === 'train' && !prefs.ukRailStationsVisible) {
          setPrefs((prev) => ({ ...prev, ukRailStationsVisible: true }));
        }
        openPanelOnTab('data');
        if (focusOnMap) {
          mapCameraRef.current?.focusPosition({ lat: stop.lat, lng: stop.lng }, 16);
        }
      }
    },
    [
      transitStopsById,
      busStopsVisible,
      tramStopsVisible,
      prefs.ukRailStationsVisible,
      openPanelOnTab,
    ]
  );

  const fitVariantBounds = useCallback((variant: TransitRouteVariant, fullExtent: boolean) => {
    const pts: Array<[number, number]> = [];
    if (fullExtent && variant.fullPath.length > 0) {
      pts.push(...variant.fullPath);
    } else if (variant.localSegments.length > 0) {
      for (const seg of variant.localSegments) pts.push(...seg);
    } else if (variant.fullPath.length > 0) {
      pts.push(...variant.fullPath);
    } else {
      for (const st of variant.stops) {
        if (fullExtent || st.inOldham) pts.push([st.lat, st.lng]);
      }
    }
    if (pts.length === 0) return;
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const [lat, lng] of pts) {
      if (lat > north) north = lat;
      if (lat < south) south = lat;
      if (lng > east) east = lng;
      if (lng < west) west = lng;
    }
    mapCameraRef.current?.zoomToBounds({ north, south, east, west });
  }, []);

  const handleSelectTransitRouteVariant = useCallback(
    (serviceId: string, variantId: string, focusOnMap = false) => {
      const svc = transitServicesById[serviceId];
      if (!svc) return;
      const variant = svc.variants.find((v) => v.variantId === variantId) ?? svc.variants[0];
      if (!variant) return;

      setSelectedTransitServiceId(serviceId);
      setSelectedTransitVariantId(variant.variantId);

      if (svc.mode === 'bus' && !busRoutesVisible) {
        setPrefs((prev) => ({ ...prev, busRoutesVisible: true }));
      } else if (svc.mode === 'tram' && !tramRoutesVisible) {
        setPrefs((prev) => ({ ...prev, tramRoutesVisible: true }));
      }
      openPanelOnTab('data');

      if (focusOnMap) {
        fitVariantBounds(variant, showFullRouteBeyondOldham);
      }
    },
    [
      transitServicesById,
      busRoutesVisible,
      tramRoutesVisible,
      fitVariantBounds,
      showFullRouteBeyondOldham,
      openPanelOnTab,
    ]
  );

  const handleClearTransitRouteSelection = useCallback(() => {
    setSelectedTransitServiceId('');
    setSelectedTransitVariantId('');
  }, []);

  const handleToggleShowFullRouteBeyondOldham = useCallback(
    (next: boolean) => {
      setShowFullRouteBeyondOldham(next);
      if (selectedTransitVariant) {
        window.setTimeout(() => {
          fitVariantBounds(selectedTransitVariant, next);
        }, 60);
      }
    },
    [selectedTransitVariant, fitVariantBounds]
  );

  const handleFitSelectedTransitRoute = useCallback(
    (fullExtent: boolean) => {
      if (!selectedTransitVariant) return;
      fitVariantBounds(selectedTransitVariant, fullExtent);
    },
    [selectedTransitVariant, fitVariantBounds]
  );

  const handleRefreshOfficialTransitFeeds = useCallback(async () => {
    try {
      const res = await fetch('/api/transit/refresh', { method: 'POST' });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        meta?: OldhamTransitDataset['meta'];
      };
      if (!res.ok || !body.ok) {
        return {
          ok: false,
          message:
            body.error ||
            'Could not fetch official TfGM / NaPTAN feeds directly. Download the ZIP/CSV files and use local import below.',
        };
      }
      scheduleCacheRef.current.clear();
      await loadTransitDataset();
      return {
        ok: true,
        message: body.meta
          ? `Refreshed: ${body.meta.counts.busStopsTotal.toLocaleString('en-GB')} bus stops, ${body.meta.counts.busServices} bus services, ${body.meta.counts.tramStopsTotal} Metrolink stops.`
          : 'Official feeds refreshed successfully.',
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? `Feed refresh failed (${err.message}). Use local ZIP/CSV import below.`
            : 'Feed refresh failed. Use local ZIP/CSV import below.',
      };
    }
  }, [loadTransitDataset]);

  const handleUploadLocalTransitFeeds = useCallback(
    async (files: { gtfs?: File | null; txc?: File | null; naptan?: File | null }) => {
      try {
        const uploads: Array<{ kind: 'gtfs' | 'txc' | 'naptan'; file: File }> = [];
        if (files.gtfs) uploads.push({ kind: 'gtfs', file: files.gtfs });
        if (files.txc) uploads.push({ kind: 'txc', file: files.txc });
        if (files.naptan) uploads.push({ kind: 'naptan', file: files.naptan });

        if (uploads.length === 0) {
          return {
            ok: false,
            message: 'Select a downloaded GTFS ZIP, TXC ZIP, or NaPTAN CSV file first.',
          };
        }

        for (const item of uploads) {
          const buf = await item.file.arrayBuffer();
          const upRes = await fetch('/api/transit/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-feed-kind': item.kind,
              'x-file-name': item.file.name,
            },
            body: buf,
          });
          const upBody = (await upRes.json()) as { ok?: boolean; error?: string };
          if (!upRes.ok || !upBody.ok) {
            return {
              ok: false,
              message: upBody.error || `Failed to upload ${item.file.name}.`,
            };
          }
        }

        const runRes = await fetch('/api/transit/run-import', { method: 'POST' });
        const runBody = (await runRes.json()) as {
          ok?: boolean;
          error?: string;
          meta?: OldhamTransitDataset['meta'];
        };
        if (!runRes.ok || !runBody.ok) {
          return {
            ok: false,
            message: runBody.error || 'Import processing failed.',
          };
        }

        scheduleCacheRef.current.clear();
        await loadTransitDataset();
        return {
          ok: true,
          message: runBody.meta
            ? `Imported: ${runBody.meta.counts.busStopsTotal.toLocaleString('en-GB')} bus stops, ${runBody.meta.counts.busServices} bus services, ${runBody.meta.counts.tramStopsTotal} Metrolink stops.`
            : 'Local feed import completed.',
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Local feed import failed.',
        };
      }
    },
    [loadTransitDataset]
  );

  // --- Greater Manchester daily timetable schedule fetch & cache ---
  const needsDailySchedule = tramSimVisible || busSimVisible;

  useEffect(() => {
    if (!needsDailySchedule) return;
    const cached = scheduleCacheRef.current.get(simDate);
    if (cached) {
      setDailySchedule(cached);
      setScheduleLoading(false);
      return;
    }

    const controller = new AbortController();
    setScheduleLoading(true);

    fetch(`/api/transit/schedule?date=${encodeURIComponent(simDate)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ct = res.headers.get('content-type') ?? '';
        if (!ct.includes('application/json')) {
          throw new Error('Schedule endpoint did not return valid JSON');
        }
        const parsed = (await res.json()) as DailySimulationScheduleResponse;
        if (!parsed || !Array.isArray(parsed.trips)) {
          throw new Error('Invalid schedule payload');
        }
        return parsed;
      })
      .then((data) => {
        scheduleCacheRef.current.set(simDate, data);
        setDailySchedule(data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load GM transit schedule:', err);
        setDailySchedule(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setScheduleLoading(false);
        }
      });

    return () => controller.abort();
  }, [needsDailySchedule, simDate]);

  // --- Smooth requestAnimationFrame simulation clock (1x to 720x; rolls over midnight cleanly) ---
  useEffect(() => {
    if (!simPlaying) return;
    if (
      (tramSimVisible || busSimVisible) &&
      !trainSimVisible &&
      !tubeSimVisible &&
      !londonBusSimVisible &&
      !ukMetroSimVisible &&
      scheduleLoading
    ) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    let lastCommitTs = lastTs;

    const tick = (now: number) => {
      const dtSec = Math.min(0.25, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      let nextSec = simTimeRef.current + dtSec * simSpeed;

      if (nextSec >= 86400) {
        nextSec -= 86400;
        const nextDate = addDaysToIsoDate(simDateRef.current, 1);
        simDateRef.current = nextDate;
        setSimDate(nextDate);
      }

      simTimeRef.current = nextSec;

      if (now - lastCommitTs >= 33) {
        lastCommitTs = now;
        setSimTimeSec(nextSec);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    simPlaying,
    simSpeed,
    tramSimVisible,
    busSimVisible,
    londonBusSimVisible,
    trainSimVisible,
    tubeSimVisible,
    ukMetroSimVisible,
    scheduleLoading,
  ]);

  useEffect(() => {
    if (!selectedTubeStation || tubeEngine) return;
    let cancelled = false;
    fetchLondonTubeEngine()
      .then((eng) => {
        if (!cancelled) {
          setTubeEngine(eng);
          setTubeNetworkMeta(eng.network.meta);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedTubeStation, tubeEngine]);

  useEffect(() => {
    if ((!selectedUkMetroStation && !ukMetroSimVisible) || ukMetroEngine) return;
    let cancelled = false;
    fetchUkMetroTramsEngine()
      .then((eng) => {
        if (!cancelled) setUkMetroEngine(eng);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedUkMetroStation, ukMetroSimVisible, ukMetroEngine]);

  const ukMetroActiveCounts = useMemo(() => {
    if (!ukMetroEngine) return { total: 0, bySystem: {} as Record<string, number> };
    return computeUkMetroActiveCounts(
      ukMetroEngine,
      Math.floor(simTimeSec / 10) * 10,
      ukMetroFilterSystemId
    );
  }, [ukMetroEngine, simTimeSec, ukMetroFilterSystemId]);

  const liveSelectedUkMetroVehicle = useMemo(() => {
    if (!selectedUkMetroVehicle || !ukMetroEngine) return selectedUkMetroVehicle;
    const trip = ukMetroEngine.trips.find((t) => t.id === selectedUkMetroVehicle.tripId);
    if (!trip) return selectedUkMetroVehicle;
    const variant = ukMetroEngine.variantsById.get(trip.variantId);
    if (!variant) return selectedUkMetroVehicle;
    return evaluateUkMetroVehicleAtTime(trip, variant, simTimeSec) ?? selectedUkMetroVehicle;
  }, [selectedUkMetroVehicle, ukMetroEngine, simTimeSec]);

  const liveSelectedTubeTrain = useMemo(() => {
    if (!selectedTubeTrain || !tubeEngine) return selectedTubeTrain;
    const trip = tubeEngine.trips.find((t) => t.id === selectedTubeTrain.tripId);
    if (!trip) return selectedTubeTrain;
    const variant = tubeEngine.variantById.get(trip.variantId);
    const line = tubeEngine.lineById.get(trip.lineId);
    if (!variant || !line) return selectedTubeTrain;
    return (
      evaluateTubeTrainAtTime(
        trip,
        variant,
        line,
        tubeEngine.stationById,
        simTimeSec,
        true
      ) ?? selectedTubeTrain
    );
  }, [selectedTubeTrain, tubeEngine, simTimeSec]);

  // --- Public transport access: compute travel-time heat map via server-side timetable router ---
  useEffect(() => {
    if (!publicTransportAccessVisible) return;
    const controller = new AbortController();
    setAccessLoading(true);
    setAccessError(null);

    fetch('/api/transit/access/heatmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        place: accessPlace,
        direction: 'getting_there',
        date: accessDate,
        departureTimeSec: accessDepartureTimeSec,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ct = res.headers.get('content-type') ?? '';
        if (!ct.includes('application/json')) {
          throw new Error('Unexpected response format');
        }
        return (await res.json()) as AccessHeatmapResponse;
      })
      .then((data) => {
        setAccessHeatmap(data);
        setAccessError(null);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAccessHeatmap(null);
        setAccessError(
          err instanceof Error
            ? `Public transport access calculation failed (${err.message}).`
            : 'Public transport access calculation failed.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAccessLoading(false);
        }
      });

    return () => controller.abort();
  }, [publicTransportAccessVisible, accessPlace, accessDate, accessDepartureTimeSec]);

  const handlePickAccessMapPoint = useCallback((lat: number, lng: number) => {
    if (!isPointInGreaterManchester({ lat, lng })) {
      setOutsideNotice(true);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      noticeTimerRef.current = window.setTimeout(() => {
        setOutsideNotice(false);
      }, 2800);
      return;
    }

    let matchedTown: GreaterManchesterTown | null = null;
    for (const town of GREATER_MANCHESTER_TOWNS) {
      if (
        lat < town.bounds.south ||
        lat > town.bounds.north ||
        lng < town.bounds.west ||
        lng > town.bounds.east
      ) {
        continue;
      }
      const ring = town.paths;
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i].lng;
        const yi = ring[i].lat;
        const xj = ring[j].lng;
        const yj = ring[j].lat;
        const intersect =
          yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) {
        matchedTown = town;
        break;
      }
    }
    if (!matchedTown) {
      let bestTown = GREATER_MANCHESTER_TOWNS[0];
      let bestDist = Infinity;
      for (const town of GREATER_MANCHESTER_TOWNS) {
        const d = (town.center.lat - lat) ** 2 + (town.center.lng - lng) ** 2;
        if (d < bestDist) {
          bestDist = d;
          bestTown = town;
        }
      }
      matchedTown = bestTown;
    }

    setAccessPlace({
      id: `custom:${lat.toFixed(5)},${lng.toFixed(5)}`,
      label: `Clicked point (${matchedTown.name})`,
      subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)} · ${matchedTown.name}, Greater Manchester`,
      kind: 'custom_map_point',
      lat,
      lng,
    });
  }, []);

  // --- Live per-line active tram counts across Bee Network Metrolink ---
  const { tramLineActiveCounts, totalActiveTramsUnfiltered } = useMemo(() => {
    const counts: Record<string, number> = {};
    let total = 0;
    if (!tramSimVisible || !dailySchedule) {
      return { tramLineActiveCounts: counts, totalActiveTramsUnfiltered: 0 };
    }
    for (const trip of dailySchedule.trips) {
      if (trip.mode !== 'tram') continue;
      if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) continue;
      if (!transitVariantsById[trip.variantId] || !variantGeomById[trip.variantId]) continue;
      counts[trip.serviceId] = (counts[trip.serviceId] ?? 0) + 1;
      total += 1;
    }
    return { tramLineActiveCounts: counts, totalActiveTramsUnfiltered: total };
  }, [tramSimVisible, dailySchedule, simTimeSec, transitVariantsById, variantGeomById]);

  // --- Active simulated GM vehicles at the current UK timestamp ---
  const activeSimVehicles = useMemo(() => {
    if (!anySimVisible || !dailySchedule) return [] as SimulatedVehicleState[];
    const list: SimulatedVehicleState[] = [];
    for (const trip of dailySchedule.trips) {
      if (trip.mode === 'tram' && !tramSimVisible) continue;
      if (trip.mode === 'bus' && !busSimVisible) continue;
      if (trip.mode === 'train') continue;
      if (simFilterServiceId && trip.serviceId !== simFilterServiceId) continue;
      if (simTimeSec < trip.startSec || simTimeSec > trip.endSec) continue;
      const variant = transitVariantsById[trip.variantId];
      const geom = variantGeomById[trip.variantId];
      if (!variant || !geom) continue;
      const evaluated = evaluateTripAtTime(trip, variant, geom, simTimeSec);
      if (evaluated) {
        list.push(evaluated);
      }
    }
    return list;
  }, [
    anySimVisible,
    tramSimVisible,
    busSimVisible,
    dailySchedule,
    simFilterServiceId,
    simTimeSec,
    transitVariantsById,
    variantGeomById,
  ]);

  const activeSimBusCount = useMemo(
    () => activeSimVehicles.filter((v) => v.mode === 'bus').length,
    [activeSimVehicles]
  );

  const activeSimTramCount = useMemo(
    () => activeSimVehicles.filter((v) => v.mode === 'tram').length,
    [activeSimVehicles]
  );

  const selectedSimVehicle = useMemo(
    () =>
      selectedSimTripId
        ? activeSimVehicles.find((v) => v.tripId === selectedSimTripId) ?? null
        : null,
    [selectedSimTripId, activeSimVehicles]
  );

  const hoveredSimVehicle = useMemo(
    () =>
      hoveredSimTripId
        ? activeSimVehicles.find((v) => v.tripId === hoveredSimTripId) ?? null
        : null,
    [hoveredSimTripId, activeSimVehicles]
  );

  // Follow selected GM vehicle smoothly while enabled
  useEffect(() => {
    if (!followSelectedVehicle || !selectedSimVehicle) return;
    const now = performance.now();
    if (now - lastFollowPanMsRef.current < 380) return;
    lastFollowPanMsRef.current = now;
    mapCameraRef.current?.panTo({
      lat: selectedSimVehicle.lat,
      lng: selectedSimVehicle.lng,
    });
  }, [followSelectedVehicle, selectedSimVehicle]);

  const simTramServices = useMemo(() => {
    if (!transitDataset) return [] as TransitServiceRecord[];
    return transitDataset.services
      .filter((s) => s.mode === 'tram')
      .sort((a, b) => a.serviceCode.localeCompare(b.serviceCode, 'en', { numeric: true }));
  }, [transitDataset]);

  const simBusServices = useMemo(() => {
    if (!transitDataset) return [] as TransitServiceRecord[];
    return transitDataset.services
      .filter((s) => s.mode === 'bus')
      .sort((a, b) => a.serviceCode.localeCompare(b.serviceCode, 'en', { numeric: true }));
  }, [transitDataset]);

  const simAvailableServices = useMemo(() => {
    if (!transitDataset) return [] as TransitServiceRecord[];
    const modeOrder = (m: string) => (m === 'tram' ? 0 : m === 'train' ? 1 : 2);
    return transitDataset.services
      .filter(
        (s) =>
          (s.mode === 'tram' && tramSimVisible) ||
          (s.mode === 'train' && trainSimVisible) ||
          (s.mode === 'bus' && busSimVisible)
      )
      .sort((a, b) => {
        if (a.mode !== b.mode) return modeOrder(a.mode) - modeOrder(b.mode);
        return a.serviceCode.localeCompare(b.serviceCode, 'en', { numeric: true });
      });
  }, [transitDataset, tramSimVisible, trainSimVisible, busSimVisible]);

  const handleChangeSimDate = useCallback((nextDate: string) => {
    simDateRef.current = nextDate;
    setSimDate(nextDate);
    setSelectedSimTripId('');
    setFollowSelectedVehicle(false);
  }, []);

  const handleFilterSimulationToService = useCallback(
    (serviceId: string) => {
      setSimFilterServiceId(serviceId);
      setSelectedSimTripId('');
      setFollowSelectedVehicle(false);
      if (serviceId) {
        const svc = transitServicesById[serviceId];
        if (svc?.mode === 'tram') {
          if (!tramSimVisible) {
            setPrefs((prev) => ({
              ...prev,
              tramSimVisible: true,
              tramRoutesVisible: true,
            }));
            setSimPlaying(true);
          }
          const longestVariant = [...svc.variants].sort(
            (a, b) => b.stops.length - a.stops.length || b.tripCount - a.tripCount
          )[0];
          if (longestVariant) {
            fitVariantBounds(longestVariant, true);
          }
        } else if (svc?.mode === 'train') {
          if (!trainSimVisible) {
            setPrefs((prev) => ({
              ...prev,
              trainSimVisible: true,
            }));
            setSimPlaying(true);
          }
          handleFitRailNetwork();
        } else if (svc?.mode === 'bus') {
          if (!busSimVisible) {
            setPrefs((prev) => ({ ...prev, busSimVisible: true }));
            setSimPlaying(true);
          }
          if (svc.variants[0]) {
            fitVariantBounds(svc.variants[0], false);
          }
        }
      }
    },
    [
      tramSimVisible,
      trainSimVisible,
      busSimVisible,
      transitServicesById,
      fitVariantBounds,
      handleFitRailNetwork,
    ]
  );

  const handleShowSelectedVehicleRoute = useCallback(
    (vehicle: SimulatedVehicleState) => {
      handleSelectTransitRouteVariant(vehicle.serviceId, vehicle.variantId, true);
    },
    [handleSelectTransitRouteVariant]
  );

  const simFilteredService = simFilterServiceId
    ? transitServicesById[simFilterServiceId] ?? null
    : null;
  const effectiveBusRoutesVisible =
    busRoutesVisible || Boolean(busSimVisible && simFilteredService?.mode === 'bus');
  const effectiveTramRoutesVisible =
    tramRoutesVisible || Boolean(tramSimVisible && simFilteredService?.mode === 'tram');
  const effectiveFilteredBusServices = useMemo(() => {
    if (busSimVisible && simFilteredService?.mode === 'bus') {
      return [simFilteredService];
    }
    return filteredBusServices;
  }, [busSimVisible, simFilteredService, filteredBusServices]);
  const effectiveFilteredTramServices = useMemo(() => {
    if (tramSimVisible && simFilteredService?.mode === 'tram') {
      return [simFilteredService];
    }
    return filteredTramServices;
  }, [tramSimVisible, simFilteredService, filteredTramServices]);
  const effectiveFilteredRailServices = useMemo(() => {
    if (trainSimVisible && simFilteredService?.mode === 'train') {
      return [simFilteredService];
    }
    return filteredRailServices;
  }, [trainSimVisible, simFilteredService, filteredRailServices]);
  const effectiveSelectedRouteVariant = useMemo(() => {
    if (selectedTransitVariant) return selectedTransitVariant;
    if (anySimVisible && selectedSimVehicle) {
      return transitVariantsById[selectedSimVehicle.variantId] ?? null;
    }
    return null;
  }, [selectedTransitVariant, anySimVisible, selectedSimVehicle, transitVariantsById]);

  const handleMapClick = useCallback(
    (event: MapMouseEvent) => {
      if (publicTransportAccessVisible) return;
      const latLng = event.detail.latLng;
      if (!latLng) return;

      const point: LatLngPoint = { lat: latLng.lat, lng: latLng.lng };
      const insideUkBounds =
        point.lat >= UK_WIDE_PAN_BOUNDS.south &&
        point.lat <= UK_WIDE_PAN_BOUNDS.north &&
        point.lng >= UK_WIDE_PAN_BOUNDS.west &&
        point.lng <= UK_WIDE_PAN_BOUNDS.east;

      if (insideUkBounds) {
        setOutsideNotice(false);
        setSelectedPoint(point);
        onSelectLocation?.(point);
      }
    },
    [publicTransportAccessVisible, onSelectLocation]
  );

  const handleClearPin = useCallback(() => {
    setSelectedPoint(null);
    onSelectLocation?.(null);
  }, [onSelectLocation]);

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6 text-slate-800">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-2">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
          <h2 className="text-base font-semibold">Unable to load BJStudio UK Transport Map</h2>
          <p className="text-sm text-slate-600">
            Please verify your Google Maps API key configuration and active quota.
          </p>
        </div>
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100 text-teal-800">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin" />
          <span className="text-sm font-medium tracking-wide">Loading UK Transport Map…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-slate-100">
      {/* Top Toolbar: Branding, Layers, Quick City Nav, Map Style & Global Controls */}
      <header
        aria-label="Application toolbar"
        className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5"
      >
        {/* Left: Brand, Layers Panel Toggle, Clear & Quick City Nav */}
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-2 pr-1">
            <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-teal-600" />
            <h1 className="truncate text-[13px] font-semibold tracking-tight text-slate-900">
              <span className="font-bold text-teal-700">BJStudio</span>{' '}
              <span className="hidden sm:inline font-medium text-slate-700">UK Transport Map</span>
            </h1>
          </div>

          <span
            aria-hidden="true"
            className="hidden md:block h-4 w-px shrink-0 bg-slate-200 mx-0.5"
          />

          <button
            type="button"
            onClick={() => setPanelOpen((prev) => !prev)}
            aria-expanded={panelOpen}
            title={panelOpen ? 'Hide Map Layers panel' : 'Show Map Layers panel'}
            className={`hidden md:inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
              panelOpen
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {panelOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
            <span>Layers</span>
            {activeLayerCount > 0 && (
              <span className="rounded-full bg-teal-600/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-800 tabular-nums leading-none">
                {activeLayerCount}
              </span>
            )}
          </button>

          {activeLayerCount > 0 && (
            <button
              type="button"
              onClick={handleClearAllLayers}
              title={`Clear all ${activeLayerCount} active map layers`}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Clear</span>
            </button>
          )}

          <QuickCityNav
            activeLocationId={activeQuickLocationId}
            onSelectLocation={handleSelectQuickLocation}
          />
        </div>

        {/* Centre: Map Background Style Switcher */}
        <div
          role="group"
          aria-label="Map background style"
          className="inline-flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium"
        >
          {(
            [
              { id: 'map', label: 'Map', title: 'Standard Google Map with civic landmarks' },
              { id: 'satellite', label: 'Satellite', title: 'Aerial satellite imagery' },
              {
                id: 'clean',
                label: 'Clean',
                title:
                  'Clean GIS basemap — hides Google place icons, transit badges, and road labels',
              },
            ] as const
          ).map((item) => {
            const active = basemapMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => handleChangeBasemapMode(item.id)}
                className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white font-semibold text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Right: Global Utilities, Share & Transport Simulation Panel Toggle */}
        <div className="flex shrink-0 items-center gap-1">
          {!welcomeOpen && (
            <button
              type="button"
              onClick={() => {
                setWelcomeOpen(true);
                setWelcomeCollapsed(false);
              }}
              title="About BJStudio UK Transport Map"
              className="hidden lg:inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>About</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const ukLoc = UK_QUICK_LOCATIONS[0];
              setActiveQuickLocationId(ukLoc.id);
              mapCameraRef.current?.setView(ukLoc.center, ukLoc.zoom);
            }}
            title="Reset to full United Kingdom view"
            className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <Crosshair className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span className="hidden xl:inline">Reset view</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSharePopoverOpen(false);
              setDataCoverageOpen((prev) => {
                const next = !prev;
                if (next) setMethodologyOpen(false);
                return next;
              });
            }}
            aria-expanded={dataCoverageOpen}
            title="Coverage & Network Statistics"
            className={`hidden md:inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer ${
              dataCoverageOpen
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Database className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Coverage</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSharePopoverOpen(false);
              setMethodologyOpen((prev) => {
                const next = !prev;
                if (next) setDataCoverageOpen(false);
                return next;
              });
            }}
            aria-expanded={methodologyOpen}
            title="Sources & Methodology"
            className={`hidden md:inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer ${
              methodologyOpen
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Info className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Sources</span>
          </button>

          <button
            type="button"
            onClick={handleOpenShare}
            aria-expanded={sharePopoverOpen}
            title="Share current map location, layers, and simulation clock"
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              sharePopoverOpen
                ? 'bg-teal-800 text-white'
                : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Share</span>
          </button>

          <span
            aria-hidden="true"
            className="hidden md:block h-4 w-px shrink-0 bg-slate-200 mx-0.5"
          />

          <button
            type="button"
            onClick={() => setSimPanelOpen((prev) => !prev)}
            aria-expanded={simPanelOpen}
            title={
              simPanelOpen ? 'Hide Transport Simulation panel' : 'Show Transport Simulation panel'
            }
            className={`hidden md:inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
              simPanelOpen
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Train className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
            <span>Simulation</span>
            {(Boolean(prefs.trainSimVisible) ||
              tubeSimVisible ||
              londonBusSimVisible ||
              ukMetroSimVisible ||
              tramSimVisible ||
              busSimVisible) && (
              <span className="rounded-md bg-teal-600/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-800 tabular-nums leading-none">
                {(
                  (prefs.trainSimVisible ? ukTrainCounts.ukTotal : 0) +
                  (tubeSimVisible ? tubeActiveCounts.total : 0) +
                  (londonBusSimVisible ? londonBusActiveCounts.total : 0) +
                  (ukMetroSimVisible ? ukMetroActiveCounts.total : 0) +
                  (tramSimVisible ? activeSimTramCount : 0) +
                  (busSimVisible ? activeSimBusCount : 0)
                ).toLocaleString('en-GB')}
              </span>
            )}
            {simPanelOpen ? (
              <PanelRightClose className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Column Workspace: [Left Panel (order-1) | Centre Map (order-2) | Right Simulation Panel (order-3)] */}
      <div className="relative flex flex-1 min-h-0 w-full overflow-hidden">
        <div ref={containerRef} className="order-2 relative flex-1 min-w-0 h-full overflow-hidden">
          <Map
            defaultCenter={
              parsedShare.camera
                ? { lat: parsedShare.camera.lat, lng: parsedShare.camera.lng }
                : { lat: 55.3781, lng: -3.436 }
            }
            defaultZoom={parsedShare.camera ? parsedShare.camera.zoom : 6}
            mapTypeId={basemapMode === 'satellite' ? 'satellite' : 'roadmap'}
            styles={basemapMode === 'clean' ? CLEAN_UK_MAP_STYLES : UK_MAP_STYLES}
            clickableIcons={false}
            isFractionalZoomEnabled={true}
            gestureHandling="greedy"
            draggable={true}
            scrollwheel={true}
            disableDoubleClickZoom={false}
            keyboardShortcuts={true}
            mapTypeControl={false}
            fullscreenControl={true}
            zoomControl={true}
            streetViewControl={false}
            cameraControl={false}
            onClick={handleMapClick}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="h-full w-full"
          >
            <UkMapCameraFraming
              containerRef={containerRef}
              basemapMode={basemapMode}
              sidebarOpen={false}
              playbackBarOpen={false}
              initialCameraOverride={parsedShare.camera}
            />

            {/* UK Regions (ITL1/ITL2) & UK Counties Boundary Overlays */}
            <UkNationalBoundaryOverlay
              viewMode="uk"
              selectedRegionCode={selectedEnglishRegion?.code ?? null}
              selectedCountyCode={selectedCeremonialCounty?.code ?? null}
              countriesVisible={false}
              regionsVisible={englishRegionsVisible}
              regionCountryFilter={regionCountryFilter}
              countiesVisible={countiesVisible}
              countyCountryFilter={countyCountryFilter}
              suppressAutoFit={true}
              mapZoom={mapZoom}
              sidebarOpen={panelOpen}
              onSelectRegion={(region) => {
                setSelectedCeremonialCounty(null);
                setSelectedEnglishRegion(region);
                if (region) openPanelOnTab('data');
              }}
              onRegionsStatusChange={setEnglishRegionsStatus}
              onSelectCeremonialCounty={(county) => {
                setSelectedEnglishRegion(null);
                setSelectedCeremonialCounty(county);
                if (county) openPanelOnTab('data');
              }}
              onCeremonialCountiesStatusChange={setCeremonialCountiesStatus}
            />

            {/* Regional Licensed Airports (Manchester Airport MAN & City Airport Barton EGCB) */}
            <GreaterManchesterAirportsLayer
              visible={airportsVisible}
              mapZoom={mapZoom}
              selectedAirportId={selectedAirportId}
              hoveredAirportId={hoveredAirportId}
              onSelectAirport={handleSelectAirportId}
              onHoverAirport={setHoveredAirportId}
            />

            {/* Public transport access travel-time heat map across Greater Manchester */}
            <PublicTransportAccessOverlay
              visible={publicTransportAccessVisible}
              heatmap={accessHeatmap}
              place={accessPlace}
              hoveredCellId={hoveredAccessCell?.id ?? null}
              onHoverCell={setHoveredAccessCell}
              onPickMapPoint={handlePickAccessMapPoint}
            />

            {/* Greater Manchester Bee Network Bus & Metrolink Route Lines */}
            <TransitRoutesOverlay
              busRoutesVisible={effectiveBusRoutesVisible}
              tramRoutesVisible={effectiveTramRoutesVisible}
              railRoutesVisible={false}
              filteredBusServices={effectiveFilteredBusServices}
              filteredTramServices={effectiveFilteredTramServices}
              filteredRailServices={effectiveFilteredRailServices}
              selectedVariant={effectiveSelectedRouteVariant}
              showFullRouteBeyondOldham={showFullRouteBeyondOldham}
              onSelectRouteVariant={(svcId, varId) =>
                handleSelectTransitRouteVariant(svcId, varId, false)
              }
            />

            {/* National UK Railway Infrastructure Overlay (OpenStreetMap · Geofabrik) */}
            <UkRailwayOverlay
              visibility={ukRailVisibility}
              basemapMode={prefs.basemapMode}
              selectedSegment={selectedUkRailSegment}
              onSelectSegment={(seg) => {
                setSelectedUkRailSegment(seg);
                if (seg) openPanelOnTab('data');
              }}
              onManifestLoaded={setUkRailManifest}
              onLoadingChange={setLoadingUkRailLayers}
            />

            {/* National UK Railway Operator Corridors Overlay (36 Train Operating Companies) */}
            <UkRailwayOperatorsOverlay
              visible={Boolean(prefs.ukRailOperatorsVisible)}
              basemapMode={prefs.basemapMode}
              selectedOperatorCodes={prefs.ukSelectedOperators || ['ALL']}
              selectedCorridorId={selectedUkCorridor?.corridorId ?? null}
              onSelectCorridor={(corridor) => {
                setSelectedUkCorridor(corridor);
                setSelectedUkOperator(null);
                openPanelOnTab('data');
              }}
              onSelectOperator={(opCode) => {
                setSelectedUkOperator(opCode);
                setSelectedUkCorridor(null);
                openPanelOnTab('data');
              }}
            />

            {/* National UK Railway Stations Overlay (DfT NaPTAN · ORR Table 1410 · OpenDataNI) */}
            <UkRailwayStationsOverlay
              visible={Boolean(prefs.ukRailStationsVisible)}
              basemapMode={prefs.basemapMode}
              selectedStation={selectedUkStation}
              onSelectStation={(st) => {
                setSelectedUkStation(st);
                if (st) openPanelOnTab('data');
              }}
            />

            {/* UK Road Network Overlay (Motorways, A Roads, B Roads, Minor Roads) */}
            <UkRoadsOverlay
              visibility={ukRoadVisibility}
              basemapMode={prefs.basemapMode}
              selectedSegment={selectedUkRoad}
              onSelectSegment={(road) => {
                setSelectedUkRoad(road);
                if (road) openPanelOnTab('data');
              }}
              onManifestLoaded={setUkRoadManifest}
              onLoadingChange={setLoadingUkRoadLayers}
            />

            {/* National UK Train Simulation Overlay (36 TOCs, 22,732 daily scheduled trains) */}
            <UkTrainSimulationOverlay
              visible={trainSimVisible}
              simTimeSec={simTimeSec}
              isPlaying={simPlaying}
              speed={simSpeed}
              selectedTripId={selectedUkTrain?.tripId ?? null}
              filterOperatorCode={ukTrainFilterOp}
              filterOperatorCodes={
                prefs.ukSelectedOperators && !prefs.ukSelectedOperators.includes('ALL')
                  ? prefs.ukSelectedOperators
                  : undefined
              }
              showStationFlash={Boolean(prefs.showStationFlash)}
              onSelectTrain={(train) => {
                setSelectedUkTrain(train);
                if (train) openPanelOnTab('data');
              }}
              onCountsUpdate={handleUkTrainCountsUpdate}
            />

            {/* London Underground Network Overlay (11 official TfL lines + 272 stations) */}
            <LondonTubeNetworkOverlay
              routesVisible={tubeRoutesVisible}
              stopsVisible={tubeStopsVisible}
              filterLineId={tubeFilterLineId}
              selectedStationId={selectedTubeStation?.id ?? null}
              onSelectStation={(st) => {
                setSelectedTubeStation(st);
                if (st) openPanelOnTab('data');
              }}
              onNetworkLoaded={(net) => setTubeNetworkMeta(net.meta)}
            />

            {/* London Underground 60fps Timetable Train Simulation */}
            <LondonTubeSimulationOverlay
              visible={tubeSimVisible}
              simTimeSec={simTimeSec}
              isPlaying={simPlaying}
              speed={simSpeed}
              selectedTripId={liveSelectedTubeTrain?.tripId ?? null}
              filterLineId={tubeFilterLineId}
              showStationFlash={Boolean(prefs.showStationFlash)}
              onSelectTrain={(train) => {
                setSelectedTubeTrain(train);
                if (train) openPanelOnTab('data');
              }}
              onCountsUpdate={handleTubeCountsUpdate}
              onEngineLoaded={(eng) => {
                setTubeEngine(eng);
                setTubeNetworkMeta(eng.network.meta);
              }}
            />

            {/* London Buses (TfL) Network Overlay (678 routes & 20,046 stops) */}
            <LondonBusNetworkOverlay
              routesVisible={londonBusRoutesVisible}
              stopsVisible={londonBusStopsVisible}
              filterRouteId={londonBusFilterRouteId}
              selectedStopId={selectedLondonBusStop?.id ?? null}
              onSelectStop={(st) => {
                setSelectedLondonBusStop(st);
                if (st) openPanelOnTab('data');
              }}
              onNetworkLoaded={(net) => {
                setLondonBusMeta(net.meta);
                setLondonBusRoutes(net.routes);
              }}
            />

            {/* London Buses (TfL) Web-Worker Timetable Bus Simulation */}
            <LondonBusSimulationOverlay
              visible={londonBusSimVisible}
              simTimeSec={simTimeSec}
              isPlaying={simPlaying}
              speed={simSpeed}
              selectedTripId={selectedLondonBus?.tripId ?? null}
              filterRouteId={londonBusFilterRouteId}
              showStationFlash={Boolean(prefs.showStationFlash)}
              onSelectBus={(bus) => {
                setSelectedLondonBus(bus);
                if (bus) openPanelOnTab('data');
              }}
              onCountsUpdate={handleLondonBusCountsUpdate}
              onMetaLoaded={handleLondonBusMetaLoaded}
            />

            {/* UK Regional Metros & Trams Network Overlay (9 UK cities) */}
            <UkMetroTramsNetworkOverlay
              routesVisible={ukMetroRoutesVisible}
              stopsVisible={ukMetroStopsVisible}
              filterSystemId={ukMetroFilterSystemId}
              selectedStationId={selectedUkMetroStation?.id ?? null}
              onSelectStation={(st) => {
                setSelectedUkMetroStation(st);
                if (st) openPanelOnTab('data');
              }}
            />

            {/* UK Regional Metros & Trams 60fps Timetable Vehicle Simulation */}
            <UkMetroTramsSimulationOverlay
              visible={ukMetroSimVisible}
              simTimeSec={simTimeSec}
              filterSystemId={ukMetroFilterSystemId}
              selectedTripId={liveSelectedUkMetroVehicle?.tripId ?? null}
              showStationFlash={Boolean(prefs.showStationFlash)}
              onSelectVehicle={(veh) => {
                setSelectedUkMetroVehicle(veh);
                if (veh) openPanelOnTab('data');
              }}
              onEngineLoaded={(eng) => setUkMetroEngine(eng)}
            />

            {/* Greater Manchester Metrolink Trams & Bee Network Buses Simulation */}
            <TimetableSimulationOverlay
              visible={tramSimVisible || busSimVisible}
              vehicles={activeSimVehicles}
              selectedTripId={selectedSimTripId}
              hoveredTripId={hoveredSimTripId}
              showStationFlash={Boolean(prefs.showStationFlash)}
              onSelectTrip={(tripId) => {
                setSelectedSimTripId(tripId);
                setFollowSelectedVehicle(false);
              }}
              onHoverTrip={setHoveredSimTripId}
            />

            {selectedPoint && (
              <MapOverlayMarker
                position={selectedPoint}
                anchor="bottom"
                interactive={false}
                title="Selected map location"
                zIndex={50}
              >
                <svg
                  width="28"
                  height="36"
                  viewBox="0 0 28 36"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="block drop-shadow-[0_2px_4px_rgba(15,23,42,0.45)]"
                  aria-hidden="true"
                >
                  <path
                    d="M14 1C6.82 1 1 6.82 1 14C1 22.8 14 35 14 35C14 35 27 22.8 27 14C27 6.82 21.18 1 14 1Z"
                    fill="#EA4335"
                    stroke="#B31412"
                    strokeWidth="1.5"
                  />
                  <circle cx="14" cy="13.5" r="4.5" fill="#7A0C0B" />
                </svg>
              </MapOverlayMarker>
            )}

            {/* Greater Manchester Bus stop clusters */}
            {busStopsVisible &&
              busClustersOnly.map((cluster) => {
                const isHovered = hoveredBusCluster?.id === cluster.id;
                return (
                  <MapOverlayMarker
                    key={cluster.id}
                    position={cluster.position}
                    anchor="center"
                    zIndex={isHovered ? 62 : 44}
                  >
                    <button
                      type="button"
                      title={`${cluster.stops.length} bus stops — click to zoom in`}
                      aria-label={`Zoom into ${cluster.stops.length} bus stops`}
                      onMouseEnter={() => setHoveredBusCluster(cluster)}
                      onMouseLeave={() =>
                        setHoveredBusCluster((cur) => (cur?.id === cluster.id ? null : cur))
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        setHoveredBusCluster(null);
                        mapCameraRef.current?.zoomToBounds(cluster.bounds);
                      }}
                      className="block cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                    >
                      <BusClusterPin count={cluster.stops.length} />
                    </button>
                  </MapOverlayMarker>
                );
              })}

            {/* Greater Manchester Individual Bus stops */}
            {busStopsVisible &&
              unclusteredBusStopPositions.map(({ stop, displayPosition }) => {
                const isSelected = selectedTransitStopId === stop.id;
                const isHovered = hoveredTransitStopId === stop.id;
                const isOnSelectedRoute = selectedRouteStopIds.has(stop.id);
                const stopLabel = stop.indicator ? `${stop.name} (${stop.indicator})` : stop.name;
                const uniqueCodes = Array.from(new Set(stop.services.map((s) => s.serviceCode)));

                return (
                  <MapOverlayMarker
                    key={`bus-stop-${stop.id}`}
                    position={displayPosition}
                    anchor="center"
                    zIndex={isSelected ? 70 : isHovered ? 64 : isOnSelectedRoute ? 56 : 45}
                  >
                    <button
                      type="button"
                      title={`${stopLabel} · ${stop.ward}${stop.hasScheduledService ? ` · ${uniqueCodes.slice(0, 6).join(', ')}` : ' · No scheduled service in this feed'}`}
                      aria-label={`Inspect bus stop ${stopLabel}`}
                      onMouseEnter={() => setHoveredTransitStopId(stop.id)}
                      onMouseLeave={() =>
                        setHoveredTransitStopId((cur) => (cur === stop.id ? null : cur))
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectTransitStopId(stop.id, false);
                      }}
                      className={`block cursor-pointer transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                        isSelected
                          ? 'scale-125 drop-shadow-[0_2px_6px_rgba(12,74,110,0.55)]'
                          : isHovered || isOnSelectedRoute
                            ? 'scale-110'
                            : 'hover:scale-110'
                      }`}
                    >
                      <BusPinIcon
                        size={isSelected ? 'lg' : mapZoom >= 15.2 ? 'md' : 'sm'}
                        selected={isSelected}
                        scheduled={stop.hasScheduledService}
                        standLabel={stop.indicator}
                      />
                    </button>
                  </MapOverlayMarker>
                );
              })}

            {/* Greater Manchester Metrolink stops */}
            {tramStopsVisible &&
              tramStopPositions.map(({ stop, displayPosition }) => {
                const isSelected = selectedTransitStopId === stop.id;
                const isHovered = hoveredTransitStopId === stop.id;
                const isOnSelectedRoute = selectedRouteStopIds.has(stop.id);
                const stopLabel = stop.indicator ? `${stop.name} (${stop.indicator})` : stop.name;
                const uniqueLines = Array.from(new Set(stop.services.map((s) => s.serviceCode)));

                return (
                  <MapOverlayMarker
                    key={`tram-stop-${stop.id}`}
                    position={displayPosition}
                    anchor="center"
                    zIndex={isSelected ? 72 : isHovered ? 66 : isOnSelectedRoute ? 58 : 48}
                  >
                    <button
                      type="button"
                      title={`${stopLabel} · ${stop.ward}, ${stop.district}${stop.hasScheduledService ? ` · ${uniqueLines.join(', ') || 'Metrolink'}` : ' · No scheduled service in this feed'}`}
                      aria-label={`Inspect Metrolink stop ${stopLabel}`}
                      onMouseEnter={() => setHoveredTransitStopId(stop.id)}
                      onMouseLeave={() =>
                        setHoveredTransitStopId((cur) => (cur === stop.id ? null : cur))
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectTransitStopId(stop.id, false);
                      }}
                      className={`block cursor-pointer transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-700 ${
                        isSelected
                          ? 'scale-125 drop-shadow-[0_2px_6px_rgba(131,24,67,0.55)]'
                          : isHovered || isOnSelectedRoute
                            ? 'scale-110'
                            : 'hover:scale-110'
                      }`}
                    >
                      <TramPinIcon
                        size={isSelected ? 'lg' : mapZoom < 12 ? 'xs' : mapZoom < 13.8 ? 'sm' : 'md'}
                        selected={isSelected}
                        scheduled={stop.hasScheduledService}
                      />
                    </button>
                  </MapOverlayMarker>
                );
              })}

            {/* Hover label for Bus stop cluster */}
            {busStopsVisible && hoveredBusCluster && (
              <MapOverlayMarker
                position={hoveredBusCluster.position}
                anchor="bottom"
                interactive={false}
                zIndex={76}
              >
                <div className="mb-4 whitespace-nowrap rounded-lg border border-slate-200 bg-white/98 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 shadow-lg">
                  <span className="font-bold text-sky-800 tabular-nums">
                    {hoveredBusCluster.stops.length} bus stops
                  </span>
                  <span className="ml-1.5 text-slate-500">Click to zoom in</span>
                </div>
              </MapOverlayMarker>
            )}

            {/* Hover label for individual Bus or Metrolink stop */}
            {(busStopsVisible || tramStopsVisible) &&
              hoveredTransitStopId &&
              transitStopsById[hoveredTransitStopId] && (
                <MapOverlayMarker
                  position={{
                    lat: transitStopsById[hoveredTransitStopId].lat,
                    lng: transitStopsById[hoveredTransitStopId].lng,
                  }}
                  anchor="bottom"
                  interactive={false}
                  zIndex={78}
                >
                  {(() => {
                    const st = transitStopsById[hoveredTransitStopId];
                    const uniqueCodes = Array.from(new Set(st.services.map((s) => s.serviceCode)));
                    const uniqueDests = Array.from(new Set(st.services.map((s) => s.destination)));
                    return (
                      <div className="mb-4 max-w-[250px] rounded-lg border border-slate-200 bg-white/98 px-2.5 py-1.5 text-[11px] leading-tight text-slate-800 shadow-lg">
                        <div className="font-bold text-slate-900">
                          {st.name}
                          {st.indicator ? (
                            <span
                              className={`ml-1 font-semibold ${
                                st.mode === 'tram' ? 'text-pink-700' : 'text-sky-700'
                              }`}
                            >
                              ({st.indicator})
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-600">
                          {st.hasScheduledService
                            ? st.mode === 'tram'
                              ? `${uniqueCodes.join(', ') || 'Metrolink'}${uniqueDests.length > 0 ? ` · to ${uniqueDests.slice(0, 2).join(' / ')}` : ''}`
                              : `Routes: ${uniqueCodes.slice(0, 8).join(', ')}${uniqueCodes.length > 8 ? ` +${uniqueCodes.length - 8}` : ''}`
                            : 'No scheduled service in this feed'}
                        </div>
                      </div>
                    );
                  })()}
                </MapOverlayMarker>
              )}

            {/* Hover tooltip for moving simulated GM vehicle */}
            {anySimVisible && hoveredSimVehicle && (
              <MapOverlayMarker
                position={{ lat: hoveredSimVehicle.lat, lng: hoveredSimVehicle.lng }}
                anchor="bottom"
                interactive={false}
                zIndex={82}
              >
                <div className="mb-4 max-w-[270px] rounded-lg border border-slate-200 bg-white/98 px-2.5 py-1.5 text-[11px] leading-tight text-slate-800 shadow-lg">
                  <div className="flex items-center gap-1.5">
                    {hoveredSimVehicle.mode === 'tram' && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: getMetrolinkLineColor(hoveredSimVehicle.serviceCode)
                            .line,
                        }}
                      />
                    )}
                    {hoveredSimVehicle.mode === 'train' && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{
                          backgroundColor: getRailOperatorStyle(hoveredSimVehicle.serviceCode).line,
                        }}
                      />
                    )}
                    <span
                      className={`font-mono font-bold shrink-0 ${
                        hoveredSimVehicle.mode === 'train'
                          ? 'text-rose-900'
                          : hoveredSimVehicle.mode === 'tram'
                            ? 'text-slate-900'
                            : 'text-sky-800'
                      }`}
                    >
                      {hoveredSimVehicle.mode === 'train'
                        ? `${getRailOperatorStyle(hoveredSimVehicle.serviceCode).shortName} (${hoveredSimVehicle.serviceCode})`
                        : hoveredSimVehicle.mode === 'tram'
                          ? hoveredSimVehicle.serviceCode
                          : `Bus ${hoveredSimVehicle.serviceCode}`}
                    </span>
                    <span className="font-semibold text-slate-900 truncate">
                      → {hoveredSimVehicle.destination}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-600 tabular-nums">
                    {hoveredSimVehicle.isDwelling
                      ? `At ${hoveredSimVehicle.currentStopName}${
                          hoveredSimVehicle.dwellUntilSec !== null
                            ? ` · dep ${formatSimTime(hoveredSimVehicle.dwellUntilSec)}`
                            : ''
                        }`
                      : `Next: ${hoveredSimVehicle.nextStopName} · ${formatSimTime(hoveredSimVehicle.nextStopArrivalSec)}`}
                  </div>
                </div>
              </MapOverlayMarker>
            )}

            <MapCameraController
              cameraRef={mapCameraRef}
              containerRef={containerRef}
              sidebarOpen={false}
              playbackBarOpen={false}
              onZoomChange={setMapZoom}
              onBoundsChange={setMapBounds}
            />
            <RecenterButton
              containerRef={containerRef}
              sidebarOpen={false}
              onFocusCityCentre={handleFocusCityCentre}
            />
          </Map>

          {/* On-map Simulation Clock & Live Network Stats HUD (unobstructed top-left overlay) */}
          {anyClockSimVisible &&
            (() => {
              const wrapped = ((Math.floor(simTimeSec) % 86400) + 86400) % 86400;
              const hh = String(Math.floor(wrapped / 3600)).padStart(2, '0');
              const mm = String(Math.floor((wrapped % 3600) / 60)).padStart(2, '0');
              const ss = String(wrapped % 60).padStart(2, '0');

              const selectedRailOps = ukTrainFilterOp
                ? [ukTrainFilterOp]
                : prefs.ukSelectedOperators && !prefs.ukSelectedOperators.includes('ALL')
                  ? prefs.ukSelectedOperators
                  : null;
              const activeRailProviders = trainSimVisible
                ? Object.entries(ukTrainByOperatorCounts).filter(
                    ([code, count]) =>
                      Number(count) > 0 && (!selectedRailOps || selectedRailOps.includes(code))
                  ).length
                : 0;
              const totalRailProviders = selectedRailOps ? selectedRailOps.length : 36;

              const activeTubeLines = tubeSimVisible
                ? Object.values(tubeActiveCounts.byLine).filter((n) => Number(n) > 0).length
                : 0;
              const activeLondonBusRoutes = londonBusSimVisible
                ? Object.values(londonBusActiveCounts.byRoute).filter((n) => Number(n) > 0).length
                : 0;
              const activeUkMetroSystems = ukMetroSimVisible
                ? Object.values(ukMetroActiveCounts.bySystem).filter((n) => Number(n) > 0).length
                : 0;

              const railActiveCount = trainSimVisible ? ukTrainCounts.ukTotal : 0;
              const tubeActiveCount = tubeSimVisible ? tubeActiveCounts.total : 0;
              const londonBusCount = londonBusSimVisible ? londonBusActiveCounts.total : 0;
              const ukMetroCount = ukMetroSimVisible ? ukMetroActiveCounts.total : 0;
              const gmTramCount = tramSimVisible ? activeSimTramCount : 0;
              const gmBusCount = busSimVisible ? activeSimBusCount : 0;

              const totalVehiclesOnNetwork =
                railActiveCount +
                tubeActiveCount +
                londonBusCount +
                ukMetroCount +
                gmTramCount +
                gmBusCount;

              const enabledModeItems: Array<{
                id: string;
                label: string;
                count: number;
                dot: string;
                text: string;
              }> = [];
              if (trainSimVisible) {
                enabledModeItems.push({
                  id: 'rail',
                  label: 'Rail',
                  count: railActiveCount,
                  dot: 'bg-rose-400',
                  text: 'text-rose-300',
                });
              }
              if (tubeSimVisible) {
                enabledModeItems.push({
                  id: 'tube',
                  label: 'Tube',
                  count: tubeActiveCount,
                  dot: 'bg-sky-400',
                  text: 'text-sky-300',
                });
              }
              if (ukMetroSimVisible) {
                enabledModeItems.push({
                  id: 'metro',
                  label: 'Metros',
                  count: ukMetroCount,
                  dot: 'bg-teal-400',
                  text: 'text-teal-300',
                });
              }
              if (tramSimVisible) {
                enabledModeItems.push({
                  id: 'tram',
                  label: 'Metrolink',
                  count: gmTramCount,
                  dot: 'bg-pink-400',
                  text: 'text-pink-300',
                });
              }
              if (londonBusSimVisible) {
                enabledModeItems.push({
                  id: 'lbus',
                  label: 'Lon Bus',
                  count: londonBusCount,
                  dot: 'bg-red-400',
                  text: 'text-red-300',
                });
              }
              if (busSimVisible) {
                enabledModeItems.push({
                  id: 'gmbus',
                  label: 'GM Bus',
                  count: gmBusCount,
                  dot: 'bg-cyan-400',
                  text: 'text-cyan-300',
                });
              }

              const onlyRail = enabledModeItems.length === 1 && trainSimVisible;
              const onlyTube = enabledModeItems.length === 1 && tubeSimVisible;
              const onlyLondonBus = enabledModeItems.length === 1 && londonBusSimVisible;
              const onlyGmTram = enabledModeItems.length === 1 && tramSimVisible;
              const onlyGmBus = enabledModeItems.length === 1 && busSimVisible;
              const railOnlyModes =
                (trainSimVisible || tubeSimVisible) &&
                !londonBusSimVisible &&
                !ukMetroSimVisible &&
                !tramSimVisible &&
                !busSimVisible;

              const primaryCountLabel =
                onlyRail || onlyTube || railOnlyModes
                  ? 'Trains on network'
                  : onlyLondonBus || onlyGmBus
                    ? 'Buses on network'
                    : onlyGmTram
                      ? 'Trams on network'
                      : 'Vehicles on network';

              const tflEnabled = tubeSimVisible || londonBusSimVisible;
              const tflActive = tubeActiveCount > 0 || londonBusCount > 0;
              const beeEnabled = tramSimVisible || busSimVisible;
              const beeActive = gmTramCount > 0 || gmBusCount > 0;

              const totalActiveProviders =
                activeRailProviders +
                (tflActive ? 1 : 0) +
                activeUkMetroSystems +
                (beeActive ? 1 : 0);
              const totalPossibleProviders =
                (trainSimVisible ? totalRailProviders : 0) +
                (tflEnabled ? 1 : 0) +
                (ukMetroSimVisible ? 9 : 0) +
                (beeEnabled ? 1 : 0);

              const secondaryLabel = onlyTube
                ? 'Lines active'
                : onlyLondonBus
                  ? 'Routes active'
                  : 'Providers active';
              const secondaryValue = onlyTube
                ? activeTubeLines
                : onlyLondonBus
                  ? activeLondonBusRoutes
                  : totalActiveProviders;
              const secondaryTotal = onlyTube
                ? 11
                : onlyLondonBus
                  ? 678
                  : totalPossibleProviders;

              return (
                <div
                  role="region"
                  aria-label="On-map simulation clock and live network stats"
                  className="pointer-events-auto absolute top-3 left-3 z-20 min-w-[236px] max-w-[300px] rounded-xl border border-slate-700/80 bg-slate-900/95 px-3.5 py-2.5 text-white shadow-xl ring-1 ring-black/30 backdrop-blur-md"
                >
                  {/* Top row: Date, Speed, Clock & Play/Pause */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full ${
                            simPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                          }`}
                        />
                        <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        <span>
                          {trainSimVisible ||
                          tubeSimVisible ||
                          londonBusSimVisible ||
                          ukMetroSimVisible
                            ? 'Wed 25 Nov 2026'
                            : formatUkDateShort(simDate)}
                        </span>
                        <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9.5px] font-bold text-rose-400 leading-none">
                          {simSpeed}×
                        </span>
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-mono text-[22px] font-black tracking-tight text-white tabular-nums leading-none">
                          {hh}:{mm}:{ss}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                          {trainSimVisible ||
                          tubeSimVisible ||
                          londonBusSimVisible ||
                          ukMetroSimVisible
                            ? 'GMT'
                            : getUkTimezoneAbbr(simDate)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSimPlaying((prev) => !prev)}
                      title={simPlaying ? 'Pause simulation' : 'Resume simulation'}
                      aria-label={simPlaying ? 'Pause simulation' : 'Resume simulation'}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        simPlaying
                          ? 'bg-rose-600 text-white hover:bg-rose-500'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {simPlaying ? (
                        <Pause className="h-4 w-4 fill-current" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                    </button>
                  </div>

                  {/* Live network stats cleanly underneath the time */}
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 border-t border-slate-700/80 pt-2">
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                        {primaryCountLabel}
                      </div>
                      <div className="mt-0.5 font-mono text-[15px] font-bold text-white tabular-nums leading-tight">
                        {totalVehiclesOnNetwork.toLocaleString('en-GB')}
                      </div>
                    </div>

                    <div className="min-w-0 border-l border-slate-700/80 pl-2.5">
                      <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 truncate">
                        {secondaryLabel}
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-1 font-mono text-[15px] font-bold text-teal-300 tabular-nums leading-tight">
                        <span>{secondaryValue.toLocaleString('en-GB')}</span>
                        <span className="text-[10.5px] font-medium text-slate-400">
                          / {secondaryTotal.toLocaleString('en-GB')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Per-mode breakdown when multiple transport networks are active */}
                  {enabledModeItems.length > 1 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-slate-800/90 pt-1.5 text-[10px] tabular-nums">
                      {enabledModeItems.map((m) => (
                        <div key={m.id} className="inline-flex items-center gap-1">
                          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
                          <span className="text-slate-400">{m.label}</span>
                          <span className={`font-mono font-semibold ${m.text}`}>
                            {m.count.toLocaleString('en-GB')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Public transport access travel-time cell hover readout */}
          {publicTransportAccessVisible && hoveredAccessCell && !outsideNotice && (
            <div
              aria-live="off"
              className="pointer-events-none absolute top-3 left-1/2 z-20 hidden -translate-x-1/2 rounded-lg border border-slate-300 bg-white/95 px-3 py-1.5 text-xs text-slate-900 shadow-md backdrop-blur-sm sm:flex sm:items-center sm:gap-2 whitespace-nowrap"
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-xs border border-black/20"
                style={{ backgroundColor: ACCESS_BAND_BY_ID[hoveredAccessCell.band].fillHex }}
              />
              <span className="font-semibold">
                {hoveredAccessCell.wardName}
                {hoveredAccessCell.district &&
                hoveredAccessCell.district !== hoveredAccessCell.wardName
                  ? ` · ${hoveredAccessCell.district}`
                  : ''}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-950">
                {hoveredAccessCell.totalSec >= 0
                  ? formatDurationMin(hoveredAccessCell.totalSec)
                  : 'No journey within 90 min'}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-500">Click map to move heat map</span>
            </div>
          )}

          {outsideNotice && (
            <div
              role="status"
              className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-slate-900/90 px-4 py-2 text-xs font-medium text-white shadow-lg"
            >
              Travel-time heat map covers Greater Manchester only
            </div>
          )}

          {/* Selected pin coordinates readout */}
          {selectedPoint && (
            <div className="pointer-events-auto absolute bottom-24 left-2.5 z-10 flex items-center gap-2 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs text-slate-800 shadow-md ring-1 ring-black/10 backdrop-blur-sm md:bottom-5 md:left-4 md:px-3 md:py-2">
              <MapPin className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <div className="leading-tight">
                <div className="font-semibold text-slate-900">Selected Pin</div>
                <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                  {selectedPoint.lat.toFixed(5)}, {selectedPoint.lng.toFixed(5)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearPin}
                aria-label="Clear selected pin"
                className="ml-0.5 rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Collapsible Public Beta v0.1 Welcome Panel */}
          {!selectedPoint && (
            <WelcomePanel
              isOpen={welcomeOpen}
              isCollapsed={welcomeCollapsed}
              onToggleCollapsed={handleToggleWelcomeCollapsed}
              onDismiss={handleDismissWelcome}
              onApplyPreset={handleApplyWelcomePreset}
              onOpenSources={() => {
                setDataCoverageOpen(false);
                setSharePopoverOpen(false);
                setMethodologyOpen(true);
              }}
            />
          )}

          {/* Shareable View Popover */}
          <ShareViewPopover
            isOpen={sharePopoverOpen}
            onClose={() => setSharePopoverOpen(false)}
            shareUrl={shareSnapshot.url}
            locationLabel={shareSnapshot.locationLabel}
            zoom={shareSnapshot.zoom}
            activeLayerCount={activeLayerCount}
            activeNetworkSummary={shareSnapshot.activeNetworkSummary}
            simTimeLabel={`${formatSimTime(simTimeSec)} ${getUkTimezoneAbbr(simDate)}`}
            simSpeed={simSpeed}
          />

          {/* Coverage & Statistics Dashboard Popover / Mobile Sheet */}
          {dataCoverageOpen && (
            <div
              aria-hidden="true"
              onClick={() => setDataCoverageOpen(false)}
              className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] md:hidden"
            />
          )}

          <div className="pointer-events-none absolute top-12 right-3 z-30 flex flex-col items-end gap-2">
            <div className="pointer-events-auto flex flex-col items-end">
              {dataCoverageOpen && (
                <section
                  aria-label="Transport network coverage and statistics dashboard"
                  className="fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl md:static md:w-[min(42rem,calc(100vw-2rem))] md:max-h-[calc(100vh-8rem)] md:rounded-xl md:border md:border-slate-200/95 md:bg-white/98 md:shadow-lg md:backdrop-blur-sm"
                >
                  <div className="shrink-0 border-b border-slate-100 px-3.5 pb-2 pt-2 md:px-3.5 md:pb-2 md:pt-3">
                    <div
                      aria-hidden="true"
                      className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300 md:hidden"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 md:text-xs">
                          Coverage &amp; Network Statistics
                        </h2>
                        <p className="text-[10.5px] text-slate-500">
                          Verified from loaded datasets · Complete UK rail, roads, 11 urban rail,
                          London &amp; GM buses
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDataCoverageOpen(false)}
                        aria-label="Close Coverage and Statistics"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer md:h-auto md:w-auto md:p-1 md:text-slate-400"
                      >
                        <X className="h-4.5 w-4.5 md:h-3.5 md:w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-2.5 pb-6 space-y-2 md:p-3.5">
                    <DataCoverageSection
                      embedded
                      ukRailManifest={ukRailManifest}
                      ukRoadManifest={ukRoadManifest}
                      ukRailTimetableManifest={ukRailTimetableManifest}
                      tubeNetworkMeta={tubeNetworkMeta}
                      londonBusMeta={londonBusMeta}
                      ukMetroNetwork={ukMetroEngine?.network ?? null}
                      transitMeta={transitDataset?.meta ?? null}
                      activeUkTrains={ukTrainCounts.ukTotal}
                      activeTubeTrains={tubeActiveCounts.total}
                      activeLondonBuses={londonBusActiveCounts.total}
                      ukMetroSystemActiveCounts={ukMetroActiveCounts.bySystem}
                      activeMetrolinkTrams={activeSimTramCount}
                      activeGmBuses={activeSimBusCount}
                      trainSimVisible={Boolean(prefs.trainSimVisible)}
                      tubeSimVisible={tubeSimVisible}
                      londonBusSimVisible={londonBusSimVisible}
                      ukMetroSimVisible={ukMetroSimVisible}
                      tramSimVisible={tramSimVisible}
                      busSimVisible={busSimVisible}
                      onViewNetwork={handleViewNetworkFromCoverage}
                    />
                  </div>
                </section>
              )}
            </div>
          </div>

          {/* Dedicated Sources & Methodology Modal */}
          <SourcesMethodologyModal
            isOpen={methodologyOpen}
            onClose={() => setMethodologyOpen(false)}
            ukRailManifest={ukRailManifest}
            ukRoadManifest={ukRoadManifest}
            ukRailTimetableManifest={ukRailTimetableManifest}
            tubeNetworkMeta={tubeNetworkMeta}
            londonBusMeta={londonBusMeta}
            ukMetroNetwork={ukMetroEngine?.network ?? null}
            transitMeta={transitDataset?.meta ?? null}
          />

          {/* 36 UK Train Operating Companies Filter Modal */}
          <UkOperatorSelectionPanel
            isOpen={isOperatorSelectorOpen}
            onClose={() => setIsOperatorSelectorOpen(false)}
            selectedOperatorCodes={prefs.ukSelectedOperators || ['ALL']}
            onChangeSelectedOperators={(codes) =>
              setPrefs((prev) => ({ ...prev, ukSelectedOperators: codes }))
            }
            onInspectOperator={(opCode) => {
              setSelectedUkOperator(opCode);
              setIsOperatorSelectorOpen(false);
              openPanelOnTab('data');
            }}
            activeTrainsByOperator={ukTrainByOperatorCounts}
          />
        </div>

        {/* Docked Left-Hand Panel: Transport Layers & Feature Inspector (order-1) */}
        <div className="order-1 contents md:flex md:h-full md:shrink-0">
          <LayersPanel
            englishRegionsVisible={englishRegionsVisible}
            onToggleEnglishRegionsVisible={handleToggleEnglishRegionsVisible}
            selectedEnglishRegion={selectedEnglishRegion}
            onClearEnglishRegion={() => setSelectedEnglishRegion(null)}
            englishRegionsStatus={englishRegionsStatus}
            countiesVisible={countiesVisible}
            onToggleCountiesVisible={handleToggleCountiesVisible}
            selectedCeremonialCounty={selectedCeremonialCounty}
            onClearCeremonialCounty={() => setSelectedCeremonialCounty(null)}
            ceremonialCountiesStatus={ceremonialCountiesStatus}
            busStopsVisible={busStopsVisible}
            onToggleBusStopsVisible={handleToggleBusStopsVisible}
            busRoutesVisible={busRoutesVisible}
            onToggleBusRoutesVisible={handleToggleBusRoutesVisible}
            tramStopsVisible={tramStopsVisible}
            onToggleTramStopsVisible={handleToggleTramStopsVisible}
            tramRoutesVisible={tramRoutesVisible}
            onToggleTramRoutesVisible={handleToggleTramRoutesVisible}
            airportsVisible={airportsVisible}
            onToggleAirportsVisible={handleToggleAirportsVisible}
            selectedAirportId={selectedAirportId}
            onSelectAirportId={handleSelectAirportId}
            onZoomToAirport={handleZoomToAirport}
            onCheckAccessForAirport={handleCheckAccessForAirport}
            publicTransportAccessVisible={publicTransportAccessVisible}
            onTogglePublicTransportAccessVisible={handleTogglePublicTransportAccessVisible}
            accessPlace={accessPlace}
            accessDate={accessDate}
            onChangeAccessDate={setAccessDate}
            accessDepartureTimeSec={accessDepartureTimeSec}
            onChangeAccessDepartureTimeSec={setAccessDepartureTimeSec}
            accessHeatmap={accessHeatmap}
            accessLoading={accessLoading}
            accessError={accessError}
            transitLoading={transitLoading}
            transitError={transitError}
            transitMeta={transitDataset?.meta ?? null}
            transitSearch={transitSearch}
            onChangeTransitSearch={setTransitSearch}
            transitWardFilter={transitWardFilter}
            onChangeTransitWardFilter={setTransitWardFilter}
            filteredTransitStops={filteredTransitStops}
            filteredTransitServices={filteredTransitServices}
            selectedTransitStop={selectedTransitStop}
            onSelectTransitStopId={handleSelectTransitStopId}
            selectedTransitService={selectedTransitService}
            selectedTransitVariant={selectedTransitVariant}
            onSelectTransitRouteVariant={handleSelectTransitRouteVariant}
            onClearTransitRouteSelection={handleClearTransitRouteSelection}
            showFullRouteBeyondOldham={showFullRouteBeyondOldham}
            onToggleShowFullRouteBeyondOldham={handleToggleShowFullRouteBeyondOldham}
            onFitSelectedTransitRoute={handleFitSelectedTransitRoute}
            onFocusTownCentre={handleFocusTownCentre}
            ukRailVisibility={ukRailVisibility}
            onToggleUkRailLayer={handleToggleUkRailLayer}
            ukRailManifest={ukRailManifest}
            loadingUkRailLayers={loadingUkRailLayers}
            selectedUkRailSegment={selectedUkRailSegment}
            onClearUkRailSegment={() => setSelectedUkRailSegment(null)}
            ukRailStationsVisible={Boolean(prefs.ukRailStationsVisible)}
            onToggleUkRailStationsVisible={(next) =>
              setPrefs((p) => ({ ...p, ukRailStationsVisible: next }))
            }
            selectedUkStation={selectedUkStation}
            onClearUkStation={() => setSelectedUkStation(null)}
            selectedUkOperator={selectedUkOperator}
            onClearUkOperator={() => setSelectedUkOperator(null)}
            selectedUkCorridor={selectedUkCorridor}
            onClearUkCorridor={() => setSelectedUkCorridor(null)}
            onSelectOperatorFromCorridor={(op) => {
              setSelectedUkOperator(op);
              openPanelOnTab('data');
            }}
            onIsolateUkOperator={(op) => {
              setPrefs((p) => ({
                ...p,
                ukRailOperatorsVisible: true,
                ukSelectedOperators: [op],
              }));
            }}
            onFilterSimulationToOperator={(op) => {
              setUkTrainFilterOp(op);
              if (!prefs.trainSimVisible) {
                setPrefs((p) => ({ ...p, trainSimVisible: true }));
              }
            }}
            ukTrainByOperatorCounts={ukTrainByOperatorCounts}
            nwMotorwaysVisible={prefs.nwMotorwaysVisible}
            onToggleNwMotorwaysVisible={(next) =>
              setPrefs((p) => ({ ...p, nwMotorwaysVisible: next }))
            }
            nwARoadsVisible={prefs.nwARoadsVisible}
            onToggleNwARoadsVisible={(next) => setPrefs((p) => ({ ...p, nwARoadsVisible: next }))}
            nwBRoadsVisible={prefs.nwBRoadsVisible}
            onToggleNwBRoadsVisible={(next) => setPrefs((p) => ({ ...p, nwBRoadsVisible: next }))}
            nwMinorRoadsVisible={prefs.nwMinorRoadsVisible}
            onToggleNwMinorRoadsVisible={(next) =>
              setPrefs((p) => ({ ...p, nwMinorRoadsVisible: next }))
            }
            ukRoadManifest={ukRoadManifest}
            loadingUkRoadLayers={loadingUkRoadLayers}
            selectedUkRoad={selectedUkRoad}
            onClearUkRoad={() => setSelectedUkRoad(null)}
            onZoomToUkRoad={(road) => {
              if (!Array.isArray(road.coords) || road.coords.length === 0) return;
              const [south, west, north, east] = road.bbox;
              mapCameraRef.current?.zoomToBounds({ north, south, east, west });
            }}
            onRefreshOfficialTransitFeeds={handleRefreshOfficialTransitFeeds}
            onUploadLocalTransitFeeds={handleUploadLocalTransitFeeds}
            tramSimVisible={tramSimVisible}
            onToggleTramSimVisible={handleToggleTramSimVisible}
            simActiveTramCount={activeSimTramCount}
            busSimVisible={busSimVisible}
            onToggleBusSimVisible={handleToggleBusSimVisible}
            simActiveBusCount={activeSimBusCount}
            trainSimVisible={trainSimVisible}
            onToggleTrainSimVisible={handleToggleTrainSimVisible}
            simActiveTrainCount={trainSimVisible ? ukTrainCounts.ukTotal : 0}
            tubeStopsVisible={tubeStopsVisible}
            onToggleTubeStopsVisible={(next) =>
              setPrefs((p) => ({ ...p, tubeStopsVisible: next }))
            }
            tubeRoutesVisible={tubeRoutesVisible}
            onToggleTubeRoutesVisible={(next) =>
              setPrefs((p) => ({ ...p, tubeRoutesVisible: next }))
            }
            tubeSimVisible={tubeSimVisible}
            onToggleTubeSimVisible={handleToggleTubeSimVisible}
            simActiveTubeCount={tubeActiveCounts.total}
            tubeNetworkMeta={tubeNetworkMeta}
            tubeEngine={tubeEngine}
            selectedTubeStation={selectedTubeStation}
            onClearTubeStation={() => setSelectedTubeStation(null)}
            selectedTubeTrain={liveSelectedTubeTrain}
            onClearTubeTrain={() => setSelectedTubeTrain(null)}
            tubeFilterLineId={tubeFilterLineId}
            onFilterTubeLine={setTubeFilterLineId}
            onFocusTubePosition={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(13, mapZoom))
            }
            londonBusStopsVisible={londonBusStopsVisible}
            onToggleLondonBusStopsVisible={(next) => {
              setPrefs((p) => ({ ...p, londonBusStopsVisible: next }));
              if (next) panToLondonIfOutside();
            }}
            londonBusRoutesVisible={londonBusRoutesVisible}
            onToggleLondonBusRoutesVisible={(next) => {
              setPrefs((p) => ({ ...p, londonBusRoutesVisible: next }));
              if (next) panToLondonIfOutside();
            }}
            londonBusSimVisible={londonBusSimVisible}
            onToggleLondonBusSimVisible={handleToggleLondonBusSimVisible}
            simActiveLondonBusCount={londonBusActiveCounts.total}
            londonBusMeta={londonBusMeta}
            selectedLondonBusStop={selectedLondonBusStop}
            onClearLondonBusStop={() => setSelectedLondonBusStop(null)}
            selectedLondonBus={selectedLondonBus}
            onClearLondonBus={() => setSelectedLondonBus(null)}
            londonBusFilterRouteId={londonBusFilterRouteId}
            onFilterLondonBusRoute={setLondonBusFilterRouteId}
            onFocusLondonBusPosition={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(14, mapZoom))
            }
            ukMetroStopsVisible={ukMetroStopsVisible}
            onToggleUkMetroStopsVisible={(next) =>
              setPrefs((p) => ({ ...p, ukMetroStopsVisible: next }))
            }
            ukMetroRoutesVisible={ukMetroRoutesVisible}
            onToggleUkMetroRoutesVisible={(next) =>
              setPrefs((p) => ({ ...p, ukMetroRoutesVisible: next }))
            }
            ukMetroSimVisible={ukMetroSimVisible}
            onToggleUkMetroSimVisible={handleToggleUkMetroSimVisible}
            simActiveUkMetroCount={ukMetroActiveCounts.total}
            ukMetroEngine={ukMetroEngine}
            selectedUkMetroStation={selectedUkMetroStation}
            onClearUkMetroStation={() => setSelectedUkMetroStation(null)}
            selectedUkMetroVehicle={liveSelectedUkMetroVehicle}
            onClearUkMetroVehicle={() => setSelectedUkMetroVehicle(null)}
            ukMetroFilterSystemId={ukMetroFilterSystemId}
            onFilterUkMetroSystem={setUkMetroFilterSystemId}
            onFocusUkMetroCity={handleFocusUkMetroCity}
            onFocusUkMetroPosition={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(13, mapZoom))
            }
            selectedUkTrain={selectedUkTrain}
            onClearUkTrain={() => setSelectedUkTrain(null)}
            onFocusUkTrain={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(12, mapZoom))
            }
            ukTrainFilterOp={ukTrainFilterOp}
            onFilterUkTrainOp={setUkTrainFilterOp}
            simTimeSec={
              selectedUkTrain ||
              selectedUkOperator ||
              selectedTubeTrain ||
              selectedTubeStation ||
              selectedUkMetroVehicle
                ? Math.floor(simTimeSec / 5) * 5
                : 30600
            }
            isOpen={panelOpen}
            onToggleOpen={() => {
              setPanelOpen((prev) => {
                const next = !prev;
                if (next && isMobileViewport()) {
                  setSimPanelOpen(false);
                  setDataCoverageOpen(false);
                  setMethodologyOpen(false);
                }
                return next;
              });
            }}
            onClearAllLayers={handleClearAllLayers}
            mobileTab={mobileTab}
            onChangeMobileTab={setMobileTab}
          />
        </div>

        {/* Docked Right-Hand Panel: Transport Simulation Controls, Live Statistics & Operator Legends (order-3) */}
        <div className="order-3 contents md:flex md:h-full md:shrink-0">
          <TransportSimulationPanel
            isOpen={simPanelOpen}
            onToggleOpen={() => {
              setSimPanelOpen((prev) => {
                const next = !prev;
                if (next && isMobileViewport()) {
                  setPanelOpen(false);
                  setDataCoverageOpen(false);
                  setMethodologyOpen(false);
                }
                return next;
              });
            }}
            simDate={simDate}
            onChangeSimDate={handleChangeSimDate}
            simTimeSec={simTimeSec}
            onChangeSimTimeSec={(sec) => {
              simTimeRef.current = sec;
              setSimTimeSec(sec);
            }}
            isPlaying={simPlaying}
            onTogglePlay={() => {
              setSimPlaying((prev) => {
                const next = !prev;
                if (
                  next &&
                  !trainSimVisible &&
                  !tubeSimVisible &&
                  !londonBusSimVisible &&
                  !ukMetroSimVisible &&
                  !tramSimVisible &&
                  !busSimVisible
                ) {
                  setPrefs((p) => ({ ...p, trainSimVisible: true }));
                }
                return next;
              });
            }}
            speed={simSpeed}
            onChangeSpeed={setSimSpeed}
            showStationFlash={Boolean(prefs.showStationFlash)}
            onToggleShowStationFlash={(next) =>
              setPrefs((p) => ({ ...p, showStationFlash: next }))
            }
            trainSimVisible={Boolean(prefs.trainSimVisible)}
            onToggleTrainSimVisible={handleToggleTrainSimVisible}
            tubeSimVisible={tubeSimVisible}
            onToggleTubeSimVisible={handleToggleTubeSimVisible}
            tubeRoutesVisible={tubeRoutesVisible}
            onToggleTubeRoutesVisible={(next) =>
              setPrefs((p) => ({ ...p, tubeRoutesVisible: next }))
            }
            activeTubeCount={tubeActiveCounts.total}
            tubeLineActiveCounts={tubeActiveCounts.byLine}
            tubeFilterLineId={tubeFilterLineId}
            onChangeTubeFilterLineId={setTubeFilterLineId}
            onFitTubeNetwork={handleFitTubeNetwork}
            selectedTubeTrain={liveSelectedTubeTrain}
            onClearTubeTrain={() => setSelectedTubeTrain(null)}
            onFocusTubeTrain={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(13, mapZoom))
            }
            londonBusSimVisible={londonBusSimVisible}
            onToggleLondonBusSimVisible={handleToggleLondonBusSimVisible}
            londonBusRoutesVisible={londonBusRoutesVisible}
            onToggleLondonBusRoutesVisible={(next) => {
              setPrefs((p) => ({ ...p, londonBusRoutesVisible: next }));
              if (next) panToLondonIfOutside();
            }}
            activeLondonBusCount={londonBusActiveCounts.total}
            londonBusDailyTrips={londonBusActiveCounts.dailyTrips}
            londonBusRoutes={londonBusRoutes}
            onEnsureLondonBusRoutesLoaded={handleEnsureLondonBusRoutesLoaded}
            londonBusRouteActiveCounts={londonBusActiveCounts.byRoute}
            londonBusFilterRouteId={londonBusFilterRouteId}
            onChangeLondonBusFilterRouteId={setLondonBusFilterRouteId}
            onFitLondonBusNetwork={handleFitLondonBusNetwork}
            selectedLondonBus={selectedLondonBus}
            onClearLondonBus={() => setSelectedLondonBus(null)}
            onFocusLondonBus={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(14, mapZoom))
            }
            ukMetroSimVisible={ukMetroSimVisible}
            onToggleUkMetroSimVisible={handleToggleUkMetroSimVisible}
            ukMetroRoutesVisible={ukMetroRoutesVisible}
            onToggleUkMetroRoutesVisible={(next) =>
              setPrefs((p) => ({ ...p, ukMetroRoutesVisible: next }))
            }
            activeUkMetroCount={ukMetroActiveCounts.total}
            ukMetroSystemActiveCounts={ukMetroActiveCounts.bySystem}
            ukMetroFilterSystemId={ukMetroFilterSystemId}
            onChangeUkMetroFilterSystemId={setUkMetroFilterSystemId}
            onFocusUkMetroCity={handleFocusUkMetroCity}
            selectedUkMetroVehicle={liveSelectedUkMetroVehicle}
            onClearUkMetroVehicle={() => setSelectedUkMetroVehicle(null)}
            onFocusUkMetroVehicle={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(13, mapZoom))
            }
            ukRailOperatorsVisible={Boolean(prefs.ukRailOperatorsVisible)}
            onToggleUkRailOperatorsVisible={(next) =>
              setPrefs((p) => ({ ...p, ukRailOperatorsVisible: next }))
            }
            ukTotalActive={ukTrainCounts.ukTotal}
            viewportActive={ukTrainCounts.viewport}
            totalScheduled={ukTrainCounts.totalScheduled}
            filterOperatorCode={ukTrainFilterOp}
            onChangeFilterOperator={setUkTrainFilterOp}
            operatorActiveCounts={ukTrainByOperatorCounts}
            selectedOperatorCodes={prefs.ukSelectedOperators || ['ALL']}
            onChangeSelectedOperators={(codes) =>
              setPrefs((prev) => ({ ...prev, ukSelectedOperators: codes }))
            }
            onOpenOperatorModal={() => setIsOperatorSelectorOpen(true)}
            onOpenFullOperatorModal={() => setIsOperatorSelectorOpen(true)}
            onInspectOperator={(opCode) => {
              setSelectedUkOperator(opCode);
              openPanelOnTab('data');
            }}
            selectedUkTrain={selectedUkTrain}
            onClearUkTrain={() => setSelectedUkTrain(null)}
            onFocusUkTrain={(lat, lng) =>
              mapCameraRef.current?.focusPosition({ lat, lng }, Math.max(12, mapZoom))
            }
            tramSimVisible={tramSimVisible}
            onToggleTramSimVisible={handleToggleTramSimVisible}
            busSimVisible={busSimVisible}
            onToggleBusSimVisible={handleToggleBusSimVisible}
            activeTramCount={activeSimTramCount}
            activeBusCount={activeSimBusCount}
            tramServices={simTramServices}
            tramLineActiveCounts={tramLineActiveCounts}
            totalActiveTramsUnfiltered={totalActiveTramsUnfiltered}
            availableBusServices={simBusServices}
            availableServices={simAvailableServices}
            filterServiceId={simFilterServiceId}
            onChangeFilterServiceId={handleFilterSimulationToService}
            onFitTramNetwork={handleFitTramNetwork}
            busRoutesVisible={busRoutesVisible}
            onToggleBusRoutesVisible={handleToggleBusRoutesVisible}
            tramRoutesVisible={tramRoutesVisible}
            onToggleTramRoutesVisible={handleToggleTramRoutesVisible}
            schedule={dailySchedule}
            selectedRegionalVehicle={selectedSimVehicle}
            selectedVehicle={selectedSimVehicle}
            onClearSelectedRegionalVehicle={() => {
              setSelectedSimTripId('');
              setFollowSelectedVehicle(false);
            }}
            onClearSelectedVehicle={() => {
              setSelectedSimTripId('');
              setFollowSelectedVehicle(false);
            }}
            followSelectedVehicle={followSelectedVehicle}
            onToggleFollowSelectedVehicle={() => setFollowSelectedVehicle((prev) => !prev)}
            onShowSelectedVehicleRoute={handleShowSelectedVehicleRoute}
          />
        </div>
      </div>

      {/* Mobile-only thumb-zone bottom navigation dock (hidden when any sheet is open) */}
      {!panelOpen &&
        !simPanelOpen &&
        !dataCoverageOpen &&
        !methodologyOpen &&
        !sharePopoverOpen && (
          <nav
            aria-label="Mobile map controls"
            className="pointer-events-auto fixed inset-x-2 bottom-7 z-20 grid grid-cols-5 overflow-hidden rounded-2xl border border-slate-200/95 bg-white/95 shadow-lg backdrop-blur-md md:hidden"
          >
            <button
              type="button"
              onClick={() => openPanelOnTab('layers')}
              className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-slate-800 transition-colors active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 cursor-pointer"
            >
              <Layers className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap tabular-nums">
                Layers ({activeLayerCount})
              </span>
            </button>

            <button
              type="button"
              onClick={() => openPanelOnTab('data')}
              className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1 py-1.5 text-slate-800 transition-colors active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-700" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                Filters
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPanelOpen(false);
                setDataCoverageOpen(false);
                setMethodologyOpen(false);
                setSimPanelOpen(true);
              }}
              className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1 py-1.5 text-slate-800 transition-colors active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-700 cursor-pointer"
            >
              <Train className="h-4 w-4 text-indigo-700" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                Simulation
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPanelOpen(false);
                setSimPanelOpen(false);
                setMethodologyOpen(false);
                setDataCoverageOpen(true);
              }}
              className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1 py-1.5 text-slate-800 transition-colors active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 cursor-pointer"
            >
              <Database className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                Coverage
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPanelOpen(false);
                setSimPanelOpen(false);
                setDataCoverageOpen(false);
                setMethodologyOpen(true);
              }}
              className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1 py-1.5 text-slate-800 transition-colors active:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700 cursor-pointer"
            >
              <Info className="h-4 w-4 text-slate-700" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                Sources
              </span>
            </button>
          </nav>
        )}

      {/* Slim Public Beta v0.1 release footer */}
      <footer
        aria-label="Release information"
        className="z-20 flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-3.5 py-1 text-[10.5px] text-slate-500"
      >
        <div className="flex min-w-0 items-center gap-2 truncate">
          <span className="font-semibold text-slate-800 shrink-0">
            BJStudio UK Transport Map | Public Beta v0.1
          </span>
          <span aria-hidden="true" className="hidden md:inline text-slate-300">
            ·
          </span>
          <span className="hidden md:inline truncate text-slate-500">
            An interactive visualisation of Britain&apos;s transport infrastructure and scheduled
            transport movements.
          </span>
        </div>
        <div className="hidden sm:flex shrink-0 items-center gap-2.5 text-[10px]">
          <button
            type="button"
            onClick={() => {
              setDataCoverageOpen(false);
              setSharePopoverOpen(false);
              setMethodologyOpen(true);
            }}
            className="text-slate-500 hover:text-slate-900 hover:underline cursor-pointer"
          >
            Sources &amp; attribution
          </button>
        </div>
      </footer>
    </div>
  );
};
