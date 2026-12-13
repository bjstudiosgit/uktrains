import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  UK_METRO_SYSTEM_META,
  type PreparedUkMetroTramsEngine,
  type SimulatedUkMetroVehicle,
  type UkMetroStationRecord,
  type UkMetroSystemId,
} from '../lib/ukMetroTramsClient';
import { UkMetroStationCard, UkMetroVehicleCard } from './UkMetroTramsCards';
import {
  BusPinIcon,
  PublicTransportSection,
  TrainPinIcon,
  TramPinIcon,
} from './PublicTransportSection';
import type {
  TransitDatasetMeta,
  TransitRouteVariant,
  TransitServiceRecord,
  TransitStopRecord,
} from '../lib/transitTypes';
import {
  ACCESS_TRAVEL_BANDS,
  formatClockHHMM,
  type AccessHeatmapResponse,
  type AccessPlaceOption,
} from '../lib/transitAccessTypes';
import { formatUkDateShort, getUkTimezoneAbbr } from '../lib/timetableSimulation';
import { PublicTransportAccessControls } from './PublicTransportAccessControls';
import {
  GREATER_MANCHESTER_AIRPORTS,
  GREATER_MANCHESTER_AIRPORTS_BY_ID,
  type GreaterManchesterAirportId,
} from '../data/greaterManchesterAirports';
import { AirportPinIcon } from './GreaterManchesterAirportsLayer';
import type {
  CeremonialCountiesStatus,
  EnglishRegionsStatus,
  SelectedCeremonialCounty,
  SelectedEnglishRegion,
} from './UkNationalBoundaryOverlay';
import {
  UK_RAIL_LAYERS,
  type UkRailLayerId,
  type UkRailManifest,
  type UkRailSegmentRecord,
  type UkRailwayStation,
  type UkRailVisibilityState,
  type SimulatedTrainState,
} from '../lib/ukRailClient';
import { UkRailSegmentCard } from './UkRailSegmentCard';
import { UkStationCard } from './UkStationCard';
import { UkTrainInspectorCard } from './UkTrainInspectorCard';
import { UkOperatorCard } from './UkOperatorCard';
import { UkCorridorCard } from './UkCorridorCard';
import { UkRoadSegmentCard } from './UkRoadSegmentCard';
import type { UkRailCorridorSelection } from '../lib/ukRailOperators';
import type {
  UkRoadClassId,
  UkRoadManifest,
  UkRoadSegmentRecord,
} from '../lib/ukRoadsClient';
import {
  LONDON_TUBE_LINE_META,
  type PreparedLondonTubeEngine,
  type SimulatedTubeTrainState,
  type TubeLineId,
  type TubeNetworkMeta,
  type TubeStationRecord,
} from '../lib/londonTubeClient';
import {
  TubeRoundelIcon,
  TubeStationCard,
  TubeTrainInspectorCard,
} from './LondonTubeCards';
import type {
  LondonBusMeta,
  LondonBusStopRecord,
  SimulatedLondonBusState,
} from '../lib/londonBusClient';
import {
  LondonBusRoundelIcon,
  LondonBusStopCard,
  LondonBusVehicleCard,
} from './LondonBusCards';

export interface LayersPanelProps {
  englishRegionsVisible?: boolean;
  onToggleEnglishRegionsVisible?: (next: boolean) => void;
  selectedEnglishRegion?: SelectedEnglishRegion | null;
  onClearEnglishRegion?: () => void;
  englishRegionsStatus?: EnglishRegionsStatus | null;
  countiesVisible?: boolean;
  onToggleCountiesVisible?: (next: boolean) => void;
  selectedCeremonialCounty?: SelectedCeremonialCounty | null;
  onClearCeremonialCounty?: () => void;
  ceremonialCountiesStatus?: CeremonialCountiesStatus | null;
  /** Greater Manchester public transport layers */
  busStopsVisible: boolean;
  onToggleBusStopsVisible: (next: boolean) => void;
  busRoutesVisible: boolean;
  onToggleBusRoutesVisible: (next: boolean) => void;
  tramStopsVisible: boolean;
  onToggleTramStopsVisible: (next: boolean) => void;
  tramRoutesVisible: boolean;
  onToggleTramRoutesVisible: (next: boolean) => void;
  /** National UK Railway infrastructure & stations */
  ukRailVisibility: UkRailVisibilityState;
  onToggleUkRailLayer: (layerId: UkRailLayerId, next: boolean) => void;
  ukRailManifest?: UkRailManifest | null;
  loadingUkRailLayers?: readonly UkRailLayerId[];
  selectedUkRailSegment?: UkRailSegmentRecord | null;
  onClearUkRailSegment?: () => void;
  ukRailStationsVisible?: boolean;
  onToggleUkRailStationsVisible?: (next: boolean) => void;
  selectedUkOperator?: string | null;
  onClearUkOperator?: () => void;
  selectedUkCorridor?: UkRailCorridorSelection | null;
  onClearUkCorridor?: () => void;
  onSelectOperatorFromCorridor?: (opCode: string) => void;
  onIsolateUkOperator?: (opCode: string) => void;
  onFilterSimulationToOperator?: (opCode: string) => void;
  ukTrainByOperatorCounts?: Record<string, number>;
  selectedUkStation?: UkRailwayStation | null;
  onClearUkStation?: () => void;
  selectedUkTrain?: SimulatedTrainState | null;
  onClearUkTrain?: () => void;
  ukTrainFilterOp?: string;
  onFilterUkTrainOp?: (op: string) => void;
  onFocusUkTrain?: (lat: number, lng: number) => void;
  simTimeSec?: number;
  /** UK Roads */
  nwMotorwaysVisible: boolean;
  onToggleNwMotorwaysVisible: (next: boolean) => void;
  nwARoadsVisible: boolean;
  onToggleNwARoadsVisible: (next: boolean) => void;
  nwBRoadsVisible: boolean;
  onToggleNwBRoadsVisible: (next: boolean) => void;
  nwMinorRoadsVisible: boolean;
  onToggleNwMinorRoadsVisible: (next: boolean) => void;
  ukRoadManifest?: UkRoadManifest | null;
  loadingUkRoadLayers?: readonly UkRoadClassId[];
  selectedUkRoad?: UkRoadSegmentRecord | null;
  onClearUkRoad?: () => void;
  onZoomToUkRoad?: (road: UkRoadSegmentRecord) => void;
  /** Greater Manchester licensed airports (Manchester Airport MAN & City Airport Barton EGCB) */
  airportsVisible: boolean;
  onToggleAirportsVisible: (next: boolean) => void;
  selectedAirportId: GreaterManchesterAirportId | '';
  onSelectAirportId: (id: GreaterManchesterAirportId | '') => void;
  onZoomToAirport?: (id: GreaterManchesterAirportId) => void;
  onCheckAccessForAirport?: (id: GreaterManchesterAirportId) => void;
  /** Public transport access travel-time heat map across Greater Manchester */
  publicTransportAccessVisible: boolean;
  onTogglePublicTransportAccessVisible: (next: boolean) => void;
  accessPlace: AccessPlaceOption;
  accessDate: string;
  onChangeAccessDate: (next: string) => void;
  accessDepartureTimeSec: number;
  onChangeAccessDepartureTimeSec: (nextSec: number) => void;
  accessHeatmap: AccessHeatmapResponse | null;
  accessLoading: boolean;
  accessError: string | null;
  transitLoading: boolean;
  transitError: string | null;
  transitMeta: TransitDatasetMeta | null;
  transitSearch: string;
  onChangeTransitSearch: (next: string) => void;
  transitWardFilter: string | 'all';
  onChangeTransitWardFilter: (next: string | 'all') => void;
  filteredTransitStops: readonly TransitStopRecord[];
  filteredTransitServices: readonly TransitServiceRecord[];
  selectedTransitStop: TransitStopRecord | null;
  onSelectTransitStopId: (stopId: string, focusOnMap?: boolean) => void;
  selectedTransitService: TransitServiceRecord | null;
  selectedTransitVariant: TransitRouteVariant | null;
  onSelectTransitRouteVariant: (serviceId: string, variantId: string, focusOnMap?: boolean) => void;
  onClearTransitRouteSelection: () => void;
  showFullRouteBeyondOldham: boolean;
  onToggleShowFullRouteBeyondOldham: (next: boolean) => void;
  onFitSelectedTransitRoute: (fullExtent: boolean) => void;
  onFocusTownCentre: () => void;
  onRefreshOfficialTransitFeeds: () => Promise<{ ok: boolean; message: string }>;
  onUploadLocalTransitFeeds: (files: {
    gtfs?: File | null;
    txc?: File | null;
    naptan?: File | null;
  }) => Promise<{ ok: boolean; message: string }>;
  /** Timetable simulations */
  tramSimVisible: boolean;
  onToggleTramSimVisible: (next: boolean) => void;
  simActiveTramCount: number;
  busSimVisible: boolean;
  onToggleBusSimVisible: (next: boolean) => void;
  simActiveBusCount: number;
  trainSimVisible: boolean;
  onToggleTrainSimVisible: (next: boolean) => void;
  simActiveTrainCount: number;
  /** London Underground (Tube) network & simulation */
  tubeStopsVisible?: boolean;
  onToggleTubeStopsVisible?: (next: boolean) => void;
  tubeRoutesVisible?: boolean;
  onToggleTubeRoutesVisible?: (next: boolean) => void;
  tubeSimVisible?: boolean;
  onToggleTubeSimVisible?: (next: boolean) => void;
  simActiveTubeCount?: number;
  tubeNetworkMeta?: TubeNetworkMeta | null;
  tubeEngine?: PreparedLondonTubeEngine | null;
  selectedTubeStation?: TubeStationRecord | null;
  onClearTubeStation?: () => void;
  selectedTubeTrain?: SimulatedTubeTrainState | null;
  onClearTubeTrain?: () => void;
  tubeFilterLineId?: TubeLineId | '';
  onFilterTubeLine?: (lineId: TubeLineId | '') => void;
  onFocusTubePosition?: (lat: number, lng: number) => void;
  /** London Buses (TfL) network & simulation */
  londonBusStopsVisible?: boolean;
  onToggleLondonBusStopsVisible?: (next: boolean) => void;
  londonBusRoutesVisible?: boolean;
  onToggleLondonBusRoutesVisible?: (next: boolean) => void;
  londonBusSimVisible?: boolean;
  onToggleLondonBusSimVisible?: (next: boolean) => void;
  simActiveLondonBusCount?: number;
  londonBusMeta?: LondonBusMeta | null;
  selectedLondonBusStop?: LondonBusStopRecord | null;
  onClearLondonBusStop?: () => void;
  selectedLondonBus?: SimulatedLondonBusState | null;
  onClearLondonBus?: () => void;
  londonBusFilterRouteId?: string;
  onFilterLondonBusRoute?: (routeId: string) => void;
  onFocusLondonBusPosition?: (lat: number, lng: number) => void;
  /** UK Regional Metros & Trams (9 UK cities) */
  ukMetroStopsVisible?: boolean;
  onToggleUkMetroStopsVisible?: (next: boolean) => void;
  ukMetroRoutesVisible?: boolean;
  onToggleUkMetroRoutesVisible?: (next: boolean) => void;
  ukMetroSimVisible?: boolean;
  onToggleUkMetroSimVisible?: (next: boolean) => void;
  simActiveUkMetroCount?: number;
  ukMetroEngine?: PreparedUkMetroTramsEngine | null;
  selectedUkMetroStation?: UkMetroStationRecord | null;
  onClearUkMetroStation?: () => void;
  selectedUkMetroVehicle?: SimulatedUkMetroVehicle | null;
  onClearUkMetroVehicle?: () => void;
  ukMetroFilterSystemId?: UkMetroSystemId | '';
  onFilterUkMetroSystem?: (systemId: UkMetroSystemId | '') => void;
  onFocusUkMetroCity?: (systemId: UkMetroSystemId) => void;
  onFocusUkMetroPosition?: (lat: number, lng: number) => void;
  isOpen: boolean;
  onToggleOpen: () => void;
  onClearAllLayers?: () => void;
  mobileTab?: 'layers' | 'data';
  onChangeMobileTab?: (tab: 'layers' | 'data') => void;
}

const LayersPanelComponent: React.FC<LayersPanelProps> = ({
  englishRegionsVisible = false,
  onToggleEnglishRegionsVisible,
  selectedEnglishRegion = null,
  onClearEnglishRegion,
  englishRegionsStatus = null,
  countiesVisible = false,
  onToggleCountiesVisible,
  selectedCeremonialCounty = null,
  onClearCeremonialCounty,
  ceremonialCountiesStatus = null,
  busStopsVisible,
  onToggleBusStopsVisible,
  busRoutesVisible,
  onToggleBusRoutesVisible,
  tramStopsVisible,
  onToggleTramStopsVisible,
  tramRoutesVisible,
  onToggleTramRoutesVisible,
  ukRailVisibility,
  onToggleUkRailLayer,
  ukRailManifest = null,
  loadingUkRailLayers = [],
  selectedUkRailSegment = null,
  onClearUkRailSegment,
  ukRailStationsVisible = false,
  onToggleUkRailStationsVisible,
  selectedUkOperator = null,
  onClearUkOperator,
  selectedUkCorridor = null,
  onClearUkCorridor,
  onSelectOperatorFromCorridor,
  onIsolateUkOperator,
  onFilterSimulationToOperator,
  ukTrainByOperatorCounts,
  selectedUkStation = null,
  onClearUkStation,
  selectedUkTrain = null,
  onClearUkTrain,
  ukTrainFilterOp = '',
  onFilterUkTrainOp,
  onFocusUkTrain,
  simTimeSec = 30600,
  nwMotorwaysVisible,
  onToggleNwMotorwaysVisible,
  nwARoadsVisible,
  onToggleNwARoadsVisible,
  nwBRoadsVisible,
  onToggleNwBRoadsVisible,
  nwMinorRoadsVisible,
  onToggleNwMinorRoadsVisible,
  ukRoadManifest = null,
  loadingUkRoadLayers = [],
  selectedUkRoad = null,
  onClearUkRoad,
  onZoomToUkRoad,
  airportsVisible,
  onToggleAirportsVisible,
  selectedAirportId,
  onSelectAirportId,
  onZoomToAirport,
  onCheckAccessForAirport,
  publicTransportAccessVisible,
  onTogglePublicTransportAccessVisible,
  accessPlace,
  accessDate,
  onChangeAccessDate,
  accessDepartureTimeSec,
  onChangeAccessDepartureTimeSec,
  accessHeatmap,
  accessLoading,
  accessError,
  transitLoading,
  transitError,
  transitMeta,
  transitSearch,
  onChangeTransitSearch,
  transitWardFilter,
  onChangeTransitWardFilter,
  filteredTransitStops,
  filteredTransitServices,
  selectedTransitStop,
  onSelectTransitStopId,
  selectedTransitService,
  selectedTransitVariant,
  onSelectTransitRouteVariant,
  onClearTransitRouteSelection,
  showFullRouteBeyondOldham,
  onToggleShowFullRouteBeyondOldham,
  onFitSelectedTransitRoute,
  onFocusTownCentre,
  onRefreshOfficialTransitFeeds,
  onUploadLocalTransitFeeds,
  tramSimVisible,
  onToggleTramSimVisible,
  simActiveTramCount,
  busSimVisible,
  onToggleBusSimVisible,
  simActiveBusCount,
  trainSimVisible,
  onToggleTrainSimVisible,
  simActiveTrainCount,
  tubeStopsVisible = false,
  onToggleTubeStopsVisible,
  tubeRoutesVisible = false,
  onToggleTubeRoutesVisible,
  tubeSimVisible = false,
  onToggleTubeSimVisible,
  simActiveTubeCount = 0,
  tubeNetworkMeta = null,
  tubeEngine = null,
  selectedTubeStation = null,
  onClearTubeStation,
  selectedTubeTrain = null,
  onClearTubeTrain,
  tubeFilterLineId = '',
  onFilterTubeLine,
  onFocusTubePosition,
  londonBusStopsVisible = false,
  onToggleLondonBusStopsVisible,
  londonBusRoutesVisible = false,
  onToggleLondonBusRoutesVisible,
  londonBusSimVisible = false,
  onToggleLondonBusSimVisible,
  simActiveLondonBusCount = 0,
  londonBusMeta = null,
  selectedLondonBusStop = null,
  onClearLondonBusStop,
  selectedLondonBus = null,
  onClearLondonBus,
  londonBusFilterRouteId = '',
  onFilterLondonBusRoute,
  onFocusLondonBusPosition,
  ukMetroStopsVisible = false,
  onToggleUkMetroStopsVisible,
  ukMetroRoutesVisible = false,
  onToggleUkMetroRoutesVisible,
  ukMetroSimVisible = false,
  onToggleUkMetroSimVisible,
  simActiveUkMetroCount = 0,
  ukMetroEngine = null,
  selectedUkMetroStation = null,
  onClearUkMetroStation,
  selectedUkMetroVehicle = null,
  onClearUkMetroVehicle,
  ukMetroFilterSystemId = '',
  onFilterUkMetroSystem,
  onFocusUkMetroCity,
  onFocusUkMetroPosition,
  isOpen,
  onToggleOpen,
  onClearAllLayers,
  mobileTab = 'layers',
  onChangeMobileTab,
}) => {
  const [publicTransportOpen, setPublicTransportOpen] = useState(true);

  const transitDetailRef = useRef<HTMLDivElement | null>(null);
  const airportDetailRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if ((selectedTransitStop || selectedTransitVariant) && isOpen) {
      setPublicTransportOpen(true);
      window.setTimeout(() => {
        transitDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  }, [selectedTransitStop, selectedTransitVariant, isOpen]);

  useEffect(() => {
    if (selectedAirportId && isOpen) {
      window.setTimeout(() => {
        airportDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  }, [selectedAirportId, isOpen]);

  const anyTransitVisible =
    busStopsVisible ||
    busRoutesVisible ||
    tramStopsVisible ||
    tramRoutesVisible;

  const selectedAirport = selectedAirportId
    ? GREATER_MANCHESTER_AIRPORTS_BY_ID[selectedAirportId] ?? null
    : null;

  const visibleCount =
    (englishRegionsVisible ? 1 : 0) +
    (countiesVisible ? 1 : 0) +
    (nwMotorwaysVisible ? 1 : 0) +
    (nwARoadsVisible ? 1 : 0) +
    (nwBRoadsVisible ? 1 : 0) +
    (nwMinorRoadsVisible ? 1 : 0) +
    (busStopsVisible ? 1 : 0) +
    (busRoutesVisible ? 1 : 0) +
    (tramStopsVisible ? 1 : 0) +
    (tramRoutesVisible ? 1 : 0) +
    (tubeStopsVisible ? 1 : 0) +
    (tubeRoutesVisible ? 1 : 0) +
    (londonBusStopsVisible ? 1 : 0) +
    (londonBusRoutesVisible ? 1 : 0) +
    (ukMetroStopsVisible ? 1 : 0) +
    (ukMetroRoutesVisible ? 1 : 0) +
    (airportsVisible ? 1 : 0) +
    (publicTransportAccessVisible ? 1 : 0) +
    (tramSimVisible ? 1 : 0) +
    (busSimVisible ? 1 : 0) +
    (londonBusSimVisible ? 1 : 0) +
    (trainSimVisible ? 1 : 0) +
    (tubeSimVisible ? 1 : 0) +
    (ukMetroSimVisible ? 1 : 0) +
    (ukRailStationsVisible ? 1 : 0) +
    (ukRailVisibility.main ? 1 : 0) +
    (ukRailVisibility.branch ? 1 : 0) +
    (ukRailVisibility.freight ? 1 : 0) +
    (ukRailVisibility.sidings ? 1 : 0) +
    (ukRailVisibility.heritage ? 1 : 0) +
    (ukRailVisibility.other ? 1 : 0);

  const hasSelectedFeature = Boolean(
    selectedUkTrain ||
      selectedTubeTrain ||
      selectedTubeStation ||
      selectedLondonBus ||
      selectedLondonBusStop ||
      selectedUkMetroStation ||
      selectedUkMetroVehicle ||
      selectedUkStation ||
      selectedUkOperator ||
      selectedUkCorridor ||
      selectedUkRailSegment ||
      selectedUkRoad ||
      selectedEnglishRegion ||
      selectedCeremonialCounty ||
      selectedAirport ||
      selectedTransitStop ||
      selectedTransitVariant
  );

  const handleSetMobileTab = (next: 'layers' | 'data') => {
    onChangeMobileTab?.(next);
  };

  return (
    <>
      {/* Mobile-only tap-to-dismiss backdrop when bottom sheet is open */}
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={onToggleOpen}
          className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] md:hidden"
        />
      )}

      <aside
        aria-label="United Kingdom transport map layers and details"
        data-testid="left-layers-panel"
        className={
          isOpen
            ? 'fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white text-slate-900 shadow-2xl md:relative md:inset-auto md:z-20 md:h-full md:max-h-none md:w-[340px] md:shrink-0 md:rounded-none md:border-t-0 md:border-r md:border-slate-200 md:bg-white md:shadow-none'
            : 'hidden'
        }
      >
        {isOpen && (
          <>
            {/* Unified top header + segmented Layers | Details switcher */}
            <div className="shrink-0 border-b border-slate-200 bg-white px-3.5 py-2.5">
              <div
                aria-hidden="true"
                className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300 md:hidden"
              />

              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-700 text-white">
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <h1 className="truncate text-[13px] font-semibold tracking-tight text-slate-900">
                    Map Layers
                  </h1>
                  {visibleCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-teal-700 tabular-nums whitespace-nowrap">
                      {visibleCount} active
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {onClearAllLayers && visibleCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearAllLayers}
                      title={`Turn off all ${visibleCount} active layers`}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onToggleOpen}
                    aria-expanded={true}
                    aria-label="Close panel"
                    title="Close panel"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Map sidebar view"
                className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === 'layers'}
                  onClick={() => handleSetMobileTab('layers')}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    mobileTab === 'layers'
                      ? 'bg-white font-semibold text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                  <span>Layers</span>
                  {visibleCount > 0 && (
                    <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                      {visibleCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === 'data'}
                  onClick={() => handleSetMobileTab('data')}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    mobileTab === 'data'
                      ? 'bg-white font-semibold text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>Details</span>
                  {hasSelectedFeature && (
                    <span
                      aria-label="Item selected"
                      className="h-1.5 w-1.5 rounded-full bg-teal-600 shrink-0"
                    />
                  )}
                </button>
              </div>
            </div>

            {/* FULL-HEIGHT VIEW 1: Clean single-scroll Map Layers */}
            {mobileTab === 'layers' && (
              <section
                aria-label="Map layer switches"
                className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white text-slate-900"
              >
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-5">
                  {/* Group 1: Geography */}
                  <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Geography
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      UK boundaries
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* UK Regions */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <svg viewBox="0 0 20 16" className="h-4 w-4 text-teal-600" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <circle cx="10" cy="8" r="5" />
                        </svg>
                      </span>
                      <label htmlFor="layer-toggle-uk-regions" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">Regions</div>
                        <div
                          className="text-[11px] text-slate-500 truncate tabular-nums"
                          data-testid="uk-regions-status"
                        >
                          {englishRegionsStatus && englishRegionsStatus.validatedCount > 0
                            ? `${englishRegionsStatus.validatedCount} UK regions (ITL1/ITL2)`
                            : '19 UK regions (ITL1/ITL2)'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-uk-regions"
                        type="button"
                        role="switch"
                        aria-checked={englishRegionsVisible}
                        aria-label="Toggle Regions boundary layer visibility"
                        onClick={() => onToggleEnglishRegionsVisible?.(!englishRegionsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                          englishRegionsVisible ? 'bg-teal-700' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${englishRegionsVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>

                    {/* UK Counties */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <svg viewBox="0 0 20 16" className="h-4 w-4 text-purple-600" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <path d="M2 3h16M2 8h16M2 13h16" />
                        </svg>
                      </span>
                      <label htmlFor="layer-toggle-counties" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">Counties</div>
                        <div
                          className="text-[11px] text-slate-500 truncate tabular-nums"
                          data-testid="counties-status"
                        >
                          {ceremonialCountiesStatus && ceremonialCountiesStatus.validatedCount > 0
                            ? `${ceremonialCountiesStatus.validatedCount} UK counties & lieutenancies`
                            : '97 UK counties & lieutenancies'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-counties"
                        type="button"
                        role="switch"
                        aria-checked={countiesVisible}
                        aria-label="Toggle Counties boundary layer visibility"
                        onClick={() => onToggleCountiesVisible?.(!countiesVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                          countiesVisible ? 'bg-teal-700' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${countiesVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>
                  </div>

                  {/* Group 2: Railways */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Railways
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      Complete UK · OSM
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* 6 Independent National UK Railway Infrastructure Layers */}
                    {UK_RAIL_LAYERS.map((railLayer) => {
                      const isOn = ukRailVisibility[railLayer.id];
                      const isLoadingLayer = isOn && loadingUkRailLayers.includes(railLayer.id);
                      const clsStats = ukRailManifest?.classes?.[railLayer.id];
                      const subtitle = isLoadingLayer
                        ? 'Loading track geometry…'
                        : clsStats
                          ? `${clsStats.featureCount.toLocaleString('en-GB')} segments · ${clsStats.physicalTrackLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km`
                          : railLayer.description;
                      return (
                        <div
                          key={railLayer.id}
                          className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80"
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-5 w-5 shrink-0 items-center justify-center"
                          >
                            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                              <line
                                x1="2"
                                y1="10"
                                x2="18"
                                y2="10"
                                stroke={railLayer.colour}
                                strokeWidth="3.2"
                                strokeLinecap="round"
                                strokeDasharray={railLayer.id === 'heritage' ? '3.5 2' : undefined}
                              />
                              <line
                                x1="5"
                                y1="7"
                                x2="5"
                                y2="13"
                                stroke={railLayer.colour}
                                strokeWidth="1.4"
                              />
                              <line
                                x1="10"
                                y1="7"
                                x2="10"
                                y2="13"
                                stroke={railLayer.colour}
                                strokeWidth="1.4"
                              />
                              <line
                                x1="15"
                                y1="7"
                                x2="15"
                                y2="13"
                                stroke={railLayer.colour}
                                strokeWidth="1.4"
                              />
                            </svg>
                          </span>
                          <label
                            htmlFor={`layer-toggle-uk-rail-${railLayer.id}`}
                            className="min-w-0 flex-1 cursor-pointer leading-snug"
                          >
                            <div className="text-[12.5px] font-medium text-slate-900 truncate">
                              {railLayer.label}
                            </div>
                            <div className={`text-[11px] truncate tabular-nums ${isLoadingLayer ? 'text-teal-700 font-medium' : 'text-slate-500'}`}>
                              {subtitle}
                            </div>
                          </label>
                          <button
                            id={`layer-toggle-uk-rail-${railLayer.id}`}
                            type="button"
                            role="switch"
                            aria-checked={isOn}
                            aria-label={`Toggle ${railLayer.label} layer`}
                            onClick={() => onToggleUkRailLayer(railLayer.id, !isOn)}
                            style={isOn ? { backgroundColor: railLayer.colour } : undefined}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                              isOn ? '' : 'bg-slate-200'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                isOn ? 'translate-x-4.5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}

                    {/* National Railway Stations */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <TrainPinIcon size="sm" className="shrink-0 text-red-600" />
                      <label
                        htmlFor="layer-toggle-uk-rail-stations"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Railway Stations
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          2,629 passenger stations · ORR &amp; NaPTAN
                        </div>
                      </label>
                      <button
                        id="layer-toggle-uk-rail-stations"
                        type="button"
                        role="switch"
                        aria-checked={ukRailStationsVisible}
                        aria-label="Toggle Railway Stations layer"
                        onClick={() => onToggleUkRailStationsVisible?.(!ukRailStationsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          ukRailStationsVisible ? 'bg-red-700' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            ukRailStationsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Group 3: Roads */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Roads
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap tabular-nums">
                      {ukRoadManifest
                        ? `Complete UK · ${ukRoadManifest.totals.totalLengthKm.toLocaleString('en-GB', {
                            maximumFractionDigits: 0,
                          })} km`
                        : 'Complete UK · OSM'}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* Motorways */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <span className="h-2.5 w-4 rounded-xs bg-[#0284c7]" />
                      </span>
                      <label htmlFor="layer-toggle-motorways" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Motorways &amp; slip roads
                        </div>
                        <div className={`text-[11px] truncate tabular-nums ${nwMotorwaysVisible && loadingUkRoadLayers.includes('motorways') ? 'text-sky-700 font-medium' : 'text-slate-500'}`}>
                          {nwMotorwaysVisible && loadingUkRoadLayers.includes('motorways')
                            ? 'Loading motorway geometry…'
                            : ukRoadManifest?.classes?.motorways
                              ? `${ukRoadManifest.classes.motorways.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.motorways.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km`
                              : 'M-roads, A(M) & slip roads'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-motorways"
                        type="button"
                        role="switch"
                        aria-checked={nwMotorwaysVisible}
                        aria-label="Toggle Motorways layer"
                        onClick={() => onToggleNwMotorwaysVisible(!nwMotorwaysVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          nwMotorwaysVisible ? 'bg-sky-600' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${nwMotorwaysVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>

                    {/* A Roads */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <span className="h-2 w-4 rounded-xs bg-[#15803d]" />
                      </span>
                      <label htmlFor="layer-toggle-aroads" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          A Roads
                        </div>
                        <div className={`text-[11px] truncate tabular-nums ${nwARoadsVisible && loadingUkRoadLayers.includes('a_roads') ? 'text-emerald-700 font-medium' : 'text-slate-500'}`}>
                          {nwARoadsVisible && loadingUkRoadLayers.includes('a_roads')
                            ? 'Loading A-road geometry…'
                            : ukRoadManifest?.classes?.a_roads
                              ? `${ukRoadManifest.classes.a_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.a_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km`
                              : 'Primary & non-primary A routes'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-aroads"
                        type="button"
                        role="switch"
                        aria-checked={nwARoadsVisible}
                        aria-label="Toggle A Roads layer"
                        onClick={() => onToggleNwARoadsVisible(!nwARoadsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          nwARoadsVisible ? 'bg-emerald-600' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${nwARoadsVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>

                    {/* B Roads */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <span className="h-1.5 w-4 rounded-xs bg-[#d97706]" />
                      </span>
                      <label htmlFor="layer-toggle-broads" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          B Roads
                        </div>
                        <div className={`text-[11px] truncate tabular-nums ${nwBRoadsVisible && loadingUkRoadLayers.includes('b_roads') ? 'text-amber-700 font-medium' : 'text-slate-500'}`}>
                          {nwBRoadsVisible && loadingUkRoadLayers.includes('b_roads')
                            ? 'Loading B-road geometry…'
                            : ukRoadManifest?.classes?.b_roads
                              ? `${ukRoadManifest.classes.b_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.b_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km`
                              : 'B-numbered & secondary routes'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-broads"
                        type="button"
                        role="switch"
                        aria-checked={nwBRoadsVisible}
                        aria-label="Toggle B Roads layer"
                        onClick={() => onToggleNwBRoadsVisible(!nwBRoadsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          nwBRoadsVisible ? 'bg-amber-600' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${nwBRoadsVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>

                    {/* Minor Roads & Streets */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center">
                        <span className="h-1 w-4 rounded-xs bg-[#475569]" />
                      </span>
                      <label htmlFor="layer-toggle-minor-roads" className="min-w-0 flex-1 cursor-pointer leading-snug">
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Minor Roads &amp; Streets
                        </div>
                        <div className={`text-[11px] truncate tabular-nums ${nwMinorRoadsVisible && loadingUkRoadLayers.includes('minor_roads') ? 'text-slate-700 font-medium' : 'text-slate-500'}`}>
                          {nwMinorRoadsVisible && loadingUkRoadLayers.includes('minor_roads')
                            ? 'Loading minor roads & streets…'
                            : ukRoadManifest?.classes?.minor_roads
                              ? `${ukRoadManifest.classes.minor_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.minor_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km`
                              : 'Tertiary, unclassified & residential'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-minor-roads"
                        type="button"
                        role="switch"
                        aria-checked={nwMinorRoadsVisible}
                        aria-label="Toggle Minor Roads layer"
                        onClick={() => onToggleNwMinorRoadsVisible(!nwMinorRoadsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          nwMinorRoadsVisible ? 'bg-slate-700' : 'bg-slate-200'
                        }`}
                      >
                        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${nwMinorRoadsVisible ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
                      </button>
                    </div>
                  </div>

                  {/* Group 4: Bus & Metrolink */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Bus &amp; Metrolink
                    </h2>
                    <span className="text-[10.5px] text-amber-700/90 whitespace-nowrap">
                      Regional · Greater Manchester
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* Bus Stops */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <BusPinIcon size="sm" className="shrink-0" />
                      <label
                        htmlFor="layer-toggle-bus-stops"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Bus stops
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {transitMeta
                            ? `${transitMeta.counts.busStopsTotal.toLocaleString('en-GB')} stops · TfGM & NaPTAN`
                            : transitLoading
                              ? 'Loading TfGM & NaPTAN stops…'
                              : 'TfGM scheduled + DfT NaPTAN'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-bus-stops"
                        type="button"
                        role="switch"
                        aria-checked={busStopsVisible}
                        aria-label="Toggle Bus stops layer"
                        onClick={() => {
                          const next = !busStopsVisible;
                          onToggleBusStopsVisible(next);
                          if (next) setPublicTransportOpen(true);
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 cursor-pointer ${
                          busStopsVisible ? 'bg-sky-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            busStopsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Bus routes */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Scheduled Bee Network bus route lines across Greater Manchester"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <path
                            d="M2.5 14.5C5.5 14.5 6.5 5.5 10 5.5C13.5 5.5 14.5 14.5 17.5 14.5"
                            stroke="#0284c7"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                          />
                          <circle cx="3.5" cy="14.5" r="2" fill="#0284c7" stroke="#ffffff" strokeWidth="1" />
                          <circle cx="16.5" cy="14.5" r="2" fill="#0284c7" stroke="#ffffff" strokeWidth="1" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-bus-routes"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Bus routes
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {transitMeta
                            ? `${transitMeta.counts.busServices} scheduled Bee Network services`
                            : 'Scheduled Bee Network bus routes'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-bus-routes"
                        type="button"
                        role="switch"
                        aria-checked={busRoutesVisible}
                        aria-label="Toggle Bus routes layer"
                        onClick={() => {
                          const next = !busRoutesVisible;
                          onToggleBusRoutesVisible(next);
                          if (next) setPublicTransportOpen(true);
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 cursor-pointer ${
                          busRoutesVisible ? 'bg-sky-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            busRoutesVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>


                    {/* Metrolink stops */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <TramPinIcon size="sm" className="shrink-0" />
                      <label
                        htmlFor="layer-toggle-tram-stops"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Metrolink stops
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {transitMeta
                            ? `${transitMeta.counts.tramStopsTotal} platform stops`
                            : 'Bee Network Metrolink platforms'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tram-stops"
                        type="button"
                        role="switch"
                        aria-checked={tramStopsVisible}
                        aria-label="Toggle Metrolink stops layer"
                        onClick={() => {
                          const next = !tramStopsVisible;
                          onToggleTramStopsVisible(next);
                          if (next) setPublicTransportOpen(true);
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-700 cursor-pointer ${
                          tramStopsVisible ? 'bg-pink-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tramStopsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Metrolink routes */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Scheduled Metrolink tram route lines"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <path
                            d="M2.5 14L7.5 6.5L13 12.5L17.5 5.5"
                            stroke="#db2777"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <polygon points="17.5,3.5 19.3,6 15.7,6" fill="#db2777" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-tram-routes"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Metrolink routes
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {transitMeta
                            ? `${transitMeta.counts.tramServices} Bee Network ${transitMeta.counts.tramServices === 1 ? 'line' : 'lines'} · ${transitMeta.counts.tramVariants} variants`
                            : 'Bee Network Metrolink lines'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tram-routes"
                        type="button"
                        role="switch"
                        aria-checked={tramRoutesVisible}
                        aria-label="Toggle Metrolink routes layer"
                        onClick={() => {
                          const next = !tramRoutesVisible;
                          onToggleTramRoutesVisible(next);
                          if (next) setPublicTransportOpen(true);
                        }}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-700 cursor-pointer ${
                          tramRoutesVisible ? 'bg-pink-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tramRoutesVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                  </div>

                  {/* Group 5: London Underground */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      London Underground
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      Complete network · TfL
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* Tube stations */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="London Underground stations"
                      >
                        <TubeRoundelIcon className="h-4 w-4" />
                      </span>
                      <label
                        htmlFor="layer-toggle-tube-stops"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Tube stations
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {tubeNetworkMeta
                            ? `${tubeNetworkMeta.stationCount} stations · TfL Unified API`
                            : '272 London Underground stations'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tube-stops"
                        type="button"
                        role="switch"
                        aria-checked={tubeStopsVisible}
                        aria-label="Toggle London Underground stations layer"
                        onClick={() => onToggleTubeStopsVisible?.(!tubeStopsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0019A8] cursor-pointer ${
                          tubeStopsVisible ? 'bg-[#0019A8]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tubeStopsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Tube lines */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="11 London Underground lines in official TfL brand colours"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <line x1="2" y1="5" x2="18" y2="5" stroke="#E32017" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="10" x2="18" y2="10" stroke="#0098D4" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="15" x2="18" y2="15" stroke="#00782A" strokeWidth="2.4" strokeLinecap="round" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-tube-routes"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Tube lines
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {tubeNetworkMeta
                            ? `${tubeNetworkMeta.lineCount} lines · ${tubeNetworkMeta.totalRouteLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · OSM subway`
                            : '11 Underground lines · official colours'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tube-routes"
                        type="button"
                        role="switch"
                        aria-checked={tubeRoutesVisible}
                        aria-label="Toggle London Underground lines layer"
                        onClick={() => onToggleTubeRoutesVisible?.(!tubeRoutesVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0019A8] cursor-pointer ${
                          tubeRoutesVisible ? 'bg-[#0019A8]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tubeRoutesVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Group 5a: London Buses (TfL) */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      London Buses
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      Greater London · TfL
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* London Bus stops */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Official TfL London Bus stops"
                      >
                        <LondonBusRoundelIcon className="h-4 w-4" />
                      </span>
                      <label
                        htmlFor="layer-toggle-london-bus-stops"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          London bus stops
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {londonBusMeta
                            ? `${londonBusMeta.stopCount.toLocaleString('en-GB')} TfL stops · NaPTAN`
                            : '20,046 TfL stops · Greater London'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-london-bus-stops"
                        type="button"
                        role="switch"
                        aria-checked={londonBusStopsVisible}
                        aria-label="Toggle London Bus stops layer"
                        onClick={() => onToggleLondonBusStopsVisible?.(!londonBusStopsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC241F] cursor-pointer ${
                          londonBusStopsVisible ? 'bg-[#DC241F]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            londonBusStopsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* London Bus routes */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="678 TfL London Bus routes snapped to curved London OSM streets"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <line x1="2" y1="5" x2="18" y2="5" stroke="#DC241F" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="10" x2="18" y2="10" stroke="#007229" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="15" x2="18" y2="15" stroke="#1D2951" strokeWidth="2.4" strokeLinecap="round" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-london-bus-routes"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          London bus routes
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {londonBusMeta
                            ? `${londonBusMeta.routeCount} routes · ${londonBusMeta.totalRouteLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · OSM streets`
                            : '678 routes · Day, Superloop & Night'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-london-bus-routes"
                        type="button"
                        role="switch"
                        aria-checked={londonBusRoutesVisible}
                        aria-label="Toggle London Bus routes layer"
                        onClick={() => onToggleLondonBusRoutesVisible?.(!londonBusRoutesVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC241F] cursor-pointer ${
                          londonBusRoutesVisible ? 'bg-[#DC241F]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            londonBusRoutesVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Group 5b: UK Metros & Trams (9 UK Cities) */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      UK Metros &amp; Trams
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      9 UK cities · Complete
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* UK Metro & Tram stations */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Glasgow Subway, Tyne & Wear Metro, DLR, Sheffield, Nottingham, West Midlands, Edinburgh, London Trams & Blackpool"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle cx="10" cy="10" r="7" stroke="#F58220" strokeWidth="2.2" />
                          <circle cx="10" cy="10" r="2.8" fill="#00AFAD" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-uk-metro-stops"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Metro &amp; tram stops
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          355 stops · Glasgow, Tyne, DLR &amp; 6 trams
                        </div>
                      </label>
                      <button
                        id="layer-toggle-uk-metro-stops"
                        type="button"
                        role="switch"
                        aria-checked={ukMetroStopsVisible}
                        aria-label="Toggle UK Metro and Tram stops layer"
                        onClick={() => onToggleUkMetroStopsVisible?.(!ukMetroStopsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                          ukMetroStopsVisible ? 'bg-teal-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            ukMetroStopsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* UK Metro & Tram lines */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Curved OSM tracks for 9 UK urban metro and tram networks"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <line x1="2" y1="5" x2="18" y2="5" stroke="#F58220" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="10" x2="18" y2="10" stroke="#00AFAD" strokeWidth="2.4" strokeLinecap="round" />
                          <line x1="2" y1="15" x2="18" y2="15" stroke="#C8102E" strokeWidth="2.4" strokeLinecap="round" />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-uk-metro-routes"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Metro &amp; tram lines
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          16 lines · 371 km · Loops &amp; light rail
                        </div>
                      </label>
                      <button
                        id="layer-toggle-uk-metro-routes"
                        type="button"
                        role="switch"
                        aria-checked={ukMetroRoutesVisible}
                        aria-label="Toggle UK Metro and Tram lines layer"
                        onClick={() => onToggleUkMetroRoutesVisible?.(!ukMetroRoutesVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                          ukMetroRoutesVisible ? 'bg-teal-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            ukMetroRoutesVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Group 6: Simulations */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Simulations
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      Timetable sim · Not GPS
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* Train simulation */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Simulated UK National Rail passenger trains across 36 train operating companies"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            fill={trainSimVisible ? '#be123c' : '#f1f5f9'}
                            stroke={trainSimVisible ? '#be123c' : '#64748b'}
                            strokeWidth="1.5"
                          />
                          <polygon
                            points="8,6.3 14.2,10 8,13.7"
                            fill={trainSimVisible ? '#ffffff' : '#be123c'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-train-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Train simulation
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {trainSimVisible
                            ? `${simActiveTrainCount.toLocaleString('en-GB')} active trains · 36 operators`
                            : 'UK National Rail · 36 operators'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-train-sim"
                        type="button"
                        role="switch"
                        aria-checked={trainSimVisible}
                        aria-label="Toggle Train simulation playback"
                        onClick={() => onToggleTrainSimVisible(!trainSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 cursor-pointer ${
                          trainSimVisible ? 'bg-rose-700' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            trainSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Tube simulation */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Simulated London Underground trains across all 11 TfL lines"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            fill={tubeSimVisible ? '#0019A8' : '#f1f5f9'}
                            stroke={tubeSimVisible ? '#0019A8' : '#DC241F'}
                            strokeWidth="1.7"
                          />
                          <polygon
                            points="8,6.3 14.2,10 8,13.7"
                            fill={tubeSimVisible ? '#ffffff' : '#0019A8'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-tube-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Tube simulation
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {tubeSimVisible
                            ? `${simActiveTubeCount.toLocaleString('en-GB')} active trains · 11 lines`
                            : 'London Underground · 11 lines · TfL'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tube-sim"
                        type="button"
                        role="switch"
                        aria-checked={tubeSimVisible}
                        aria-label="Toggle London Tube simulation playback"
                        onClick={() => onToggleTubeSimVisible?.(!tubeSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0019A8] cursor-pointer ${
                          tubeSimVisible ? 'bg-[#0019A8]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tubeSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* UK Metros & Trams simulation (9 UK cities) */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Simulated trams, subways & light rail across 9 UK cities"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            fill={ukMetroSimVisible ? '#0D9488' : '#f1f5f9'}
                            stroke={ukMetroSimVisible ? '#0D9488' : '#F58220'}
                            strokeWidth="1.7"
                          />
                          <polygon
                            points="8,6.3 14.2,10 8,13.7"
                            fill={ukMetroSimVisible ? '#ffffff' : '#0D9488'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-uk-metro-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          UK metros &amp; trams sim
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {ukMetroSimVisible
                            ? `${simActiveUkMetroCount.toLocaleString('en-GB')} active vehicles · 9 cities`
                            : 'Glasgow, Tyne, DLR, Sheffield & 5 more'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-uk-metro-sim"
                        type="button"
                        role="switch"
                        aria-checked={ukMetroSimVisible}
                        aria-label="Toggle UK Metros and Trams simulation playback"
                        onClick={() => onToggleUkMetroSimVisible?.(!ukMetroSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                          ukMetroSimVisible ? 'bg-teal-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            ukMetroSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Metrolink simulation */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Animated trams across the Greater Manchester Bee Network"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <polygon
                            points="10,1.6 17.3,5.8 17.3,14.2 10,18.4 2.7,14.2 2.7,5.8"
                            fill={tramSimVisible ? '#db2777' : '#f1f5f9'}
                            stroke={tramSimVisible ? '#db2777' : '#64748b'}
                            strokeWidth="1.5"
                          />
                          <polygon
                            points="8.2,6.4 14.2,10 8.2,13.6"
                            fill={tramSimVisible ? '#ffffff' : '#db2777'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-tram-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Metrolink simulation
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {tramSimVisible
                            ? `${simActiveTramCount} active ${simActiveTramCount === 1 ? 'tram' : 'trams'} · 7 lines`
                            : 'Greater Manchester · 7 tram lines'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-tram-sim"
                        type="button"
                        role="switch"
                        aria-checked={tramSimVisible}
                        aria-label="Toggle Metrolink tram simulation playback"
                        onClick={() => onToggleTramSimVisible(!tramSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-700 cursor-pointer ${
                          tramSimVisible ? 'bg-pink-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            tramSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Bus simulation */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Animated Greater Manchester Bee Network bus positions from scheduled TfGM timetables"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            fill={busSimVisible ? '#0284c7' : '#f1f5f9'}
                            stroke={busSimVisible ? '#0284c7' : '#64748b'}
                            strokeWidth="1.5"
                          />
                          <polygon
                            points="8,6.3 14.2,10 8,13.7"
                            fill={busSimVisible ? '#ffffff' : '#0284c7'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-bus-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Bus simulation
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {busSimVisible
                            ? `${simActiveBusCount} active ${simActiveBusCount === 1 ? 'bus' : 'buses'}`
                            : 'Greater Manchester · Bee Network'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-bus-sim"
                        type="button"
                        role="switch"
                        aria-checked={busSimVisible}
                        aria-label="Toggle Bus simulation playback"
                        onClick={() => onToggleBusSimVisible(!busSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 cursor-pointer ${
                          busSimVisible ? 'bg-sky-600' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            busSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* London Bus simulation */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Simulated TfL London Buses across 678 routes (modelled weekday timetable)"
                      >
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                          <circle
                            cx="10"
                            cy="10"
                            r="8"
                            fill={londonBusSimVisible ? '#DC241F' : '#f1f5f9'}
                            stroke={londonBusSimVisible ? '#DC241F' : '#DC241F'}
                            strokeWidth="1.6"
                          />
                          <polygon
                            points="8,6.3 14.2,10 8,13.7"
                            fill={londonBusSimVisible ? '#ffffff' : '#DC241F'}
                          />
                        </svg>
                      </span>
                      <label
                        htmlFor="layer-toggle-london-bus-sim"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          London bus simulation
                        </div>
                        <div className="text-[11px] text-slate-500 truncate tabular-nums">
                          {londonBusSimVisible
                            ? `${simActiveLondonBusCount.toLocaleString('en-GB')} active buses · 678 routes`
                            : 'TfL Greater London · 678 routes'}
                        </div>
                      </label>
                      <button
                        id="layer-toggle-london-bus-sim"
                        type="button"
                        role="switch"
                        aria-checked={londonBusSimVisible}
                        aria-label="Toggle London Bus simulation playback"
                        onClick={() => onToggleLondonBusSimVisible?.(!londonBusSimVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC241F] cursor-pointer ${
                          londonBusSimVisible ? 'bg-[#DC241F]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            londonBusSimVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Group 5: Airports & Travel Access */}
                  <div className="mt-1 border-t border-slate-100 flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                    <h2 className="text-[11px] font-semibold text-slate-500">
                      Airports &amp; Access
                    </h2>
                    <span className="text-[10.5px] text-slate-400 whitespace-nowrap">
                      Greater Manchester
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100/80">
                    {/* Airports */}
                    <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                      <span
                        aria-hidden="true"
                        className="flex h-5 w-5 shrink-0 items-center justify-center"
                        title="Manchester Airport (MAN / EGCC) and City Airport Barton (EGCB)"
                      >
                        <AirportPinIcon size="sm" className="shrink-0" />
                      </span>
                      <label
                        htmlFor="layer-toggle-airports"
                        className="min-w-0 flex-1 cursor-pointer leading-snug"
                      >
                        <div className="text-[12.5px] font-medium text-slate-900 truncate">
                          Airports
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          Manchester (MAN) · Barton (EGCB)
                        </div>
                      </label>
                      <button
                        id="layer-toggle-airports"
                        type="button"
                        role="switch"
                        aria-checked={airportsVisible}
                        aria-label="Toggle Greater Manchester airports layer"
                        onClick={() => onToggleAirportsVisible(!airportsVisible)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 cursor-pointer ${
                          airportsVisible ? 'bg-indigo-700' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            airportsVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Public transport access */}
                    <div>
                      <div className="flex items-center gap-3 px-3.5 py-2 transition-colors hover:bg-slate-50/80">
                        <span
                          aria-hidden="true"
                          className="flex h-5 w-5 shrink-0 items-center justify-center"
                          title="Scheduled public transport travel-time heat map across Greater Manchester"
                        >
                          <span
                            className="h-3.5 w-4 rounded-xs border border-black/15"
                            style={{
                              background:
                                'linear-gradient(90deg, #16a34a 0%, #eab308 35%, #f97316 65%, #dc2626 100%)',
                            }}
                          />
                        </span>
                        <label
                          htmlFor="layer-toggle-public-transport-access"
                          className="min-w-0 flex-1 cursor-pointer leading-snug"
                        >
                          <div className="text-[12.5px] font-medium text-slate-900 truncate">
                            Public transport access
                          </div>
                          <div className="text-[11px] text-slate-500 truncate tabular-nums">
                            {publicTransportAccessVisible
                              ? `${accessPlace.label} · click map to move`
                              : 'Travel-time heat map'}
                          </div>
                        </label>
                        <button
                          id="layer-toggle-public-transport-access"
                          type="button"
                          role="switch"
                          aria-checked={publicTransportAccessVisible}
                          aria-label="Toggle Public transport access travel-time heat map"
                          onClick={() =>
                            onTogglePublicTransportAccessVisible(!publicTransportAccessVisible)
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                            publicTransportAccessVisible ? 'bg-teal-700' : 'bg-slate-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              publicTransportAccessVisible ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>

                      {publicTransportAccessVisible && (
                        <PublicTransportAccessControls
                          place={accessPlace}
                          date={accessDate}
                          onChangeDate={onChangeAccessDate}
                          departureTimeSec={accessDepartureTimeSec}
                          onChangeDepartureTimeSec={onChangeAccessDepartureTimeSec}
                          heatmap={accessHeatmap}
                          loading={accessLoading}
                          error={accessError}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* FULL-HEIGHT VIEW 2: Feature Inspector, Filters & Active Legends */}
            {mobileTab === 'data' && (
              <section
                aria-label="Active layer filters, legends, and area details"
                className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white text-slate-900"
              >
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 pb-6 space-y-3">
                  {selectedTubeTrain && (
                    <TubeTrainInspectorCard
                      train={selectedTubeTrain}
                      simTimeSec={simTimeSec}
                      activeFilterLineId={tubeFilterLineId}
                      onFilterLine={(lid) => onFilterTubeLine?.(lid)}
                      onCentreOnTrain={(lat, lng) => onFocusTubePosition?.(lat, lng)}
                      onClose={() => onClearTubeTrain?.()}
                    />
                  )}

                  {selectedTubeStation && (
                    <TubeStationCard
                      station={selectedTubeStation}
                      engine={tubeEngine}
                      simTimeSec={simTimeSec}
                      activeFilterLineId={tubeFilterLineId}
                      onFilterLine={(lid) => onFilterTubeLine?.(lid)}
                      onZoomToStation={(lat, lng) => onFocusTubePosition?.(lat, lng)}
                      onClose={() => onClearTubeStation?.()}
                    />
                  )}

                  {selectedLondonBus && (
                    <LondonBusVehicleCard
                      bus={selectedLondonBus}
                      activeFilterRouteId={londonBusFilterRouteId}
                      onFilterRoute={(rId) => onFilterLondonBusRoute?.(rId)}
                      onCentreOnBus={(lat, lng) => onFocusLondonBusPosition?.(lat, lng)}
                      onClose={() => onClearLondonBus?.()}
                    />
                  )}

                  {selectedLondonBusStop && (
                    <LondonBusStopCard
                      stop={selectedLondonBusStop}
                      activeFilterRouteId={londonBusFilterRouteId}
                      onFilterRoute={(rId) => onFilterLondonBusRoute?.(rId)}
                      onZoomToStop={(lat, lng) => onFocusLondonBusPosition?.(lat, lng)}
                      onClose={() => onClearLondonBusStop?.()}
                    />
                  )}

                  {(tubeRoutesVisible || tubeStopsVisible || tubeSimVisible) &&
                    !selectedTubeTrain &&
                    !selectedTubeStation && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <TubeRoundelIcon className="h-4 w-4 shrink-0" />
                            <span className="text-xs font-bold text-slate-900">
                              London Underground (11 lines)
                            </span>
                          </div>
                          {tubeFilterLineId && (
                            <button
                              type="button"
                              onClick={() => onFilterTubeLine?.('')}
                              className="text-[10.5px] font-semibold text-[#0019A8] hover:underline cursor-pointer"
                            >
                              Show all
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {LONDON_TUBE_LINE_META.map((line) => {
                            const active = tubeFilterLineId === line.id;
                            return (
                              <button
                                key={line.id}
                                type="button"
                                onClick={() => onFilterTubeLine?.(active ? '' : line.id)}
                                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                                  active
                                    ? 'border-[#0019A8] bg-blue-50 font-semibold text-slate-950'
                                    : 'border-slate-100 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                                  style={{ backgroundColor: line.color }}
                                />
                                <span className="truncate">{line.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {selectedUkMetroVehicle && (
                    <UkMetroVehicleCard
                      vehicle={selectedUkMetroVehicle}
                      onClose={() => onClearUkMetroVehicle?.()}
                      onFocus={(lat, lng) => onFocusUkMetroPosition?.(lat, lng)}
                    />
                  )}

                  {selectedUkMetroStation && (
                    <UkMetroStationCard
                      station={selectedUkMetroStation}
                      linesById={ukMetroEngine?.linesById}
                      onClose={() => onClearUkMetroStation?.()}
                      onFocus={(lat, lng) => onFocusUkMetroPosition?.(lat, lng)}
                    />
                  )}

                  {(ukMetroRoutesVisible || ukMetroStopsVisible || ukMetroSimVisible) &&
                    !selectedUkMetroVehicle &&
                    !selectedUkMetroStation && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            UK Metros &amp; Trams (9 cities)
                          </span>
                          {ukMetroFilterSystemId && (
                            <button
                              type="button"
                              onClick={() => onFilterUkMetroSystem?.('')}
                              className="text-[10.5px] font-medium text-teal-700 hover:underline cursor-pointer"
                            >
                              Show all
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {UK_METRO_SYSTEM_META.map((sys) => {
                            const active = ukMetroFilterSystemId === sys.id;
                            return (
                              <button
                                key={sys.id}
                                type="button"
                                onClick={() => {
                                  onFilterUkMetroSystem?.(active ? '' : sys.id);
                                  if (!active) onFocusUkMetroCity?.(sys.id);
                                }}
                                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                                  active
                                    ? 'border-teal-600 bg-teal-50 font-semibold text-slate-950'
                                    : 'border-slate-100 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                                  style={{ backgroundColor: sys.color }}
                                />
                                <span className="truncate">{sys.shortName}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {selectedUkTrain && (
                    <UkTrainInspectorCard
                      train={selectedUkTrain}
                      simTimeSec={simTimeSec}
                      filterOperatorCode={ukTrainFilterOp}
                      onClose={() => onClearUkTrain?.()}
                      onFilterOperator={(op) => onFilterUkTrainOp?.(op)}
                      onFocusTrain={onFocusUkTrain}
                    />
                  )}

                  {selectedUkStation && (
                    <UkStationCard
                      station={selectedUkStation}
                      onClear={() => onClearUkStation?.()}
                      onSelectOperator={(op) => onSelectOperatorFromCorridor?.(op)}
                    />
                  )}

                  {selectedUkOperator && (
                    <UkOperatorCard
                      operatorCode={selectedUkOperator}
                      simTimeSec={simTimeSec}
                      activeTrainCount={ukTrainByOperatorCounts?.[selectedUkOperator]}
                      onClose={() => onClearUkOperator?.()}
                      onFilterSimulationToOperator={(op) => onFilterSimulationToOperator?.(op)}
                      onSelectOperatorOnly={(op) => (onIsolateUkOperator ?? onSelectOperatorFromCorridor)?.(op)}
                    />
                  )}

                  {selectedUkCorridor && (
                    <UkCorridorCard
                      corridor={selectedUkCorridor}
                      onClose={() => onClearUkCorridor?.()}
                      onSelectOperator={(op) => onSelectOperatorFromCorridor?.(op)}
                    />
                  )}

                  {selectedUkRailSegment && (
                    <UkRailSegmentCard
                      segment={selectedUkRailSegment}
                      onClear={() => onClearUkRailSegment?.()}
                    />
                  )}

                  {selectedUkRoad && (
                    <UkRoadSegmentCard
                      road={selectedUkRoad}
                      manifest={ukRoadManifest}
                      onClear={() => onClearUkRoad?.()}
                      onZoomToRoad={onZoomToUkRoad}
                    />
                  )}

                  {selectedEnglishRegion ? (
                    <div
                      className="rounded-lg border border-slate-200/90 bg-slate-50/75 p-2.5 space-y-2.5"
                      data-testid="selected-uk-region-card"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
                            UK Region · {selectedEnglishRegion.country}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="h-3 w-3 shrink-0 rounded-[3px] ring-1 ring-black/20"
                              style={{ backgroundColor: selectedEnglishRegion.color }}
                            />
                            <span className="text-sm font-bold text-slate-950 leading-tight">
                              {selectedEnglishRegion.name}
                            </span>
                          </div>
                          {selectedEnglishRegion.officialName !== selectedEnglishRegion.name && (
                            <div className="mt-0.5 text-[10px] text-slate-500">
                              Official ONS name: {selectedEnglishRegion.officialName}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onClearEnglishRegion?.()}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-50 cursor-pointer"
                        >
                          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>All Regions</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 rounded-md border border-slate-200/80 bg-white px-2 py-1.5 text-[10px]">
                        <div>
                          <span className="text-slate-500">Official Code</span>
                          <div
                            className="font-mono font-semibold text-slate-900"
                            data-testid="selected-uk-region-code"
                          >
                            {selectedEnglishRegion.code}
                            {selectedEnglishRegion.gssCode ? ` · ${selectedEnglishRegion.gssCode}` : ''}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500">Classification</span>
                          <div
                            className="font-semibold text-slate-900"
                            data-testid="selected-uk-region-classification"
                          >
                            {selectedEnglishRegion.classificationLabel}
                          </div>
                        </div>
                        <div className="col-span-2 text-[9.5px] text-slate-500">
                          Source: {selectedEnglishRegion.source}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5 text-[9.5px] leading-snug text-slate-600">
                        <span className="font-semibold text-slate-800">Combined regional classification:</span>{' '}
                        UK Regions pairs English ITL1 areas with Scottish, Welsh and Northern Irish ITL2 areas.
                        {selectedEnglishRegion.futureSubLevel === 'ITL3' && (
                          <span className="block mt-0.5 text-teal-800 font-medium">
                            Northern Ireland ITL3 sub-regional breakdown is prepared for a future phase.
                          </span>
                        )}
                      </div>
                    </div>
                  ) : selectedCeremonialCounty ? (
                    <div
                      className="rounded-lg border border-slate-200/90 bg-slate-50/75 p-2.5 space-y-2.5"
                      data-testid="selected-county-card"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-purple-800">
                            {selectedCeremonialCounty.country} · {selectedCeremonialCounty.classification}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="h-3 w-3 shrink-0 rounded-[3px] ring-1 ring-black/20"
                              style={{ backgroundColor: selectedCeremonialCounty.color }}
                            />
                            <span className="text-sm font-bold text-slate-950 leading-tight">
                              {selectedCeremonialCounty.name}
                            </span>
                          </div>
                          {selectedCeremonialCounty.officialName !== selectedCeremonialCounty.name && (
                            <div className="mt-0.5 text-[10px] text-slate-500">
                              Official source name: {selectedCeremonialCounty.officialName}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onClearCeremonialCounty?.()}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-50 cursor-pointer"
                        >
                          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>All Counties</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 rounded-md border border-slate-200/80 bg-white px-2 py-1.5 text-[10px]">
                        <div>
                          <span className="text-slate-500">Country</span>
                          <div
                            className="font-semibold text-slate-900"
                            data-testid="selected-uk-county-country"
                          >
                            {selectedCeremonialCounty.country}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500">Classification</span>
                          <div
                            className="font-semibold text-slate-900"
                            data-testid="selected-uk-county-classification"
                          >
                            {selectedCeremonialCounty.classification}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500">Geographical area</span>
                          <div
                            className="font-mono font-semibold text-slate-900 tabular-nums"
                            data-testid="selected-uk-county-area"
                          >
                            {selectedCeremonialCounty.areaKm2 !== null
                              ? `${selectedCeremonialCounty.areaKm2.toLocaleString('en-GB', {
                                  minimumFractionDigits: 1,
                                  maximumFractionDigits: 1,
                                })} km²`
                              : '—'}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500">Boundary vintage</span>
                          <div
                            className="font-semibold text-slate-900"
                            data-testid="selected-uk-county-vintage"
                          >
                            {selectedCeremonialCounty.vintage}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-500">Source identifier</span>
                          <div
                            className="font-mono text-[9.5px] font-semibold text-slate-900 break-words"
                            data-testid="selected-uk-county-source-id"
                          >
                            {selectedCeremonialCounty.sourceId}
                          </div>
                        </div>
                        <div className="col-span-2 text-[9.5px] text-slate-500 border-t border-slate-100 pt-1">
                          <div>Source: {selectedCeremonialCounty.source}</div>
                          <div>{selectedCeremonialCounty.attribution}</div>
                        </div>
                      </div>
                    </div>
                  ) : !hasSelectedFeature &&
                    !anyTransitVisible &&
                    !airportsVisible &&
                    !publicTransportAccessVisible &&
                    !tubeRoutesVisible &&
                    !tubeStopsVisible &&
                    !tubeSimVisible &&
                    !ukMetroRoutesVisible &&
                    !ukMetroStopsVisible &&
                    !ukMetroSimVisible ? (
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-4 text-center space-y-1">
                      <div className="text-xs font-semibold text-slate-800">
                        Select any transport feature
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        Click a train, station, bus, tram, road, region, or county on the map to inspect its live details here.
                      </p>
                    </div>
                  ) : null}

                  {/* Greater Manchester Airports Card (Manchester Airport & Barton Airport) */}
                  {(airportsVisible || selectedAirport) && (
                    <section
                      ref={airportDetailRef}
                      aria-label="Greater Manchester airports"
                      className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 px-2.5 py-2 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 leading-tight">
                          <AirportPinIcon
                            size="sm"
                            international={!selectedAirport || selectedAirport.iata !== null}
                            className="shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold tracking-tight text-slate-900 truncate">
                              {selectedAirport ? selectedAirport.name : 'Greater Manchester Airports'}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {selectedAirport
                                ? `${selectedAirport.iata ? `${selectedAirport.iata} / ${selectedAirport.icao}` : selectedAirport.icao} · ${selectedAirport.locality}, ${selectedAirport.borough}`
                                : '2 licensed aerodromes · verified UK AIP runways'}
                            </div>
                          </div>
                        </div>
                        {selectedAirport && (
                          <button
                            type="button"
                            onClick={() => onSelectAirportId('')}
                            aria-label="Clear airport selection"
                            className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>Close</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {GREATER_MANCHESTER_AIRPORTS.map((airport) => {
                          const isSel = selectedAirportId === airport.id;
                          const code = airport.iata ?? airport.icao;
                          return (
                            <button
                              key={airport.id}
                              type="button"
                              onClick={() => {
                                if (isSel) {
                                  onZoomToAirport?.(airport.id);
                                } else {
                                  onSelectAirportId(airport.id);
                                  onZoomToAirport?.(airport.id);
                                }
                              }}
                              className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                isSel
                                  ? 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                                  : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/70'
                              }`}
                            >
                              <AirportPinIcon
                                size="xs"
                                international={airport.iata !== null}
                                selected={isSel}
                                className="shrink-0"
                              />
                              <span className="min-w-0 leading-tight">
                                <span className="block truncate text-[10.5px] font-semibold">
                                  {airport.shortName}
                                </span>
                                <span
                                  className={`block truncate font-mono text-[9.5px] ${
                                    isSel ? 'text-indigo-100' : 'text-slate-500'
                                  }`}
                                >
                                  {code} · {airport.runways.length} rwy
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {selectedAirport && (
                        <div className="rounded-md border border-indigo-200/80 bg-white px-2.5 py-2 space-y-2 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-900 border border-indigo-200/70">
                              {selectedAirport.category}
                            </span>
                            <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                              Elev. {selectedAirport.elevationFt} ft ({selectedAirport.elevationM} m) · Est. {selectedAirport.openedYear}
                            </span>
                          </div>

                          <p className="text-[10.5px] leading-snug text-slate-600">
                            {selectedAirport.summary}
                          </p>

                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              Runways (UK AIP)
                            </div>
                            <div className="space-y-1">
                              {selectedAirport.runways.map((rwy) => (
                                <div
                                  key={rwy.designation}
                                  className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1 text-[10.5px]"
                                >
                                  <span className="font-mono font-semibold text-slate-900">
                                    {rwy.designation}
                                  </span>
                                  <span className="text-slate-600 tabular-nums">
                                    {rwy.lengthM.toLocaleString()} × {rwy.widthM} m · {rwy.surface}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              Public transport links
                            </div>
                            <ul className="space-y-0.5 text-[10.5px] text-slate-700">
                              {selectedAirport.transitLinks.map((link) => (
                                <li key={link} className="flex items-start gap-1.5">
                                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-indigo-600" />
                                  <span>{link}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-500 pt-0.5 border-t border-slate-100">
                            <span className="truncate">Operator: {selectedAirport.operator}</span>
                            <a
                              href={selectedAirport.officialUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-indigo-700 hover:underline"
                            >
                              <span>Website</span>
                              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                            </a>
                          </div>

                          <div className="flex items-center gap-1.5 pt-0.5">
                            {onZoomToAirport && (
                              <button
                                type="button"
                                onClick={() => onZoomToAirport(selectedAirport.id)}
                                className="flex-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10.5px] font-semibold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
                              >
                                Zoom to runways
                              </button>
                            )}
                            {onCheckAccessForAirport && (
                              <button
                                type="button"
                                onClick={() => onCheckAccessForAirport(selectedAirport.id)}
                                className="flex-1 rounded-md border border-teal-200 bg-teal-600 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
                              >
                                Check travel times
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* 5c. Public transport (shown in Data card when any transit switch is ON or stop/route selected) */}
                  {(anyTransitVisible || Boolean(selectedTransitStop) || Boolean(selectedTransitVariant)) && (
                    <section
                      aria-label="Public transport search, filters, stops and routes"
                      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                    >
                      <button
                        type="button"
                        aria-expanded={publicTransportOpen}
                        onClick={() => setPublicTransportOpen((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-2 bg-slate-50/80 px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-teal-700 cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold tracking-tight text-slate-900">
                          <BusPinIcon size="xs" className="shrink-0" />
                          <TramPinIcon size="xs" className="shrink-0 -ml-1" />
                          <TrainPinIcon size="xs" className="shrink-0 -ml-1" />
                          <span className="truncate">Public transport (scheduled)</span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-sky-800">
                          <span>{publicTransportOpen ? 'Hide' : 'Show'}</span>
                          {publicTransportOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </span>
                      </button>

                      {(publicTransportOpen ||
                        Boolean(selectedTransitStop) ||
                        Boolean(selectedTransitVariant)) && (
                        <div className="border-t border-slate-200 px-2.5 pb-2.5">
                          <PublicTransportSection
                            loading={transitLoading}
                            error={transitError}
                            meta={transitMeta}
                            busStopsVisible={busStopsVisible}
                            busRoutesVisible={busRoutesVisible}
                            tramStopsVisible={tramStopsVisible}
                            tramRoutesVisible={tramRoutesVisible}
                            searchQuery={transitSearch}
                            onChangeSearchQuery={onChangeTransitSearch}
                            wardFilter={transitWardFilter}
                            onChangeWardFilter={onChangeTransitWardFilter}
                            filteredStops={filteredTransitStops}
                            filteredServices={filteredTransitServices}
                            selectedStop={selectedTransitStop}
                            onSelectStopId={onSelectTransitStopId}
                            selectedService={selectedTransitService}
                            selectedVariant={selectedTransitVariant}
                            onSelectRouteVariant={onSelectTransitRouteVariant}
                            onClearRouteSelection={onClearTransitRouteSelection}
                            showFullRouteBeyondOldham={showFullRouteBeyondOldham}
                            onToggleShowFullRouteBeyondOldham={onToggleShowFullRouteBeyondOldham}
                            onFitSelectedRoute={onFitSelectedTransitRoute}
                            onFocusTownCentre={onFocusTownCentre}
                            onRefreshOfficialFeeds={onRefreshOfficialTransitFeeds}
                            onUploadLocalFeeds={onUploadLocalTransitFeeds}
                            detailCardRef={transitDetailRef}
                          />
                        </div>
                      )}
                    </section>
                  )}

                  {/* 6. Compact Visible Layer Legends */}
                  {(anyTransitVisible ||
                    nwMotorwaysVisible ||
                    nwARoadsVisible ||
                    nwBRoadsVisible ||
                    nwMinorRoadsVisible ||
                    airportsVisible ||
                    publicTransportAccessVisible ||
                    tramSimVisible ||
                    busSimVisible ||
                    trainSimVisible ||
                    ukRailStationsVisible ||
                    Object.values(ukRailVisibility).some(Boolean)) && (
                  <div className="border-t border-slate-200 pt-2.5 space-y-2.5" aria-label="Visible layer legends">
                    {/* UK Road Network Legends */}
                    {nwMotorwaysVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span aria-hidden="true" className="h-2 w-4 shrink-0 rounded-xs bg-[#0284c7]" />
                        <div className="leading-tight min-w-0">
                          <div className="font-semibold text-slate-700 truncate">
                            Motorways &amp; Slip Roads (United Kingdom)
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {ukRoadManifest?.classes?.motorways
                              ? `${ukRoadManifest.classes.motorways.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.motorways.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · Click any segment to inspect`
                              : 'Geofabrik UK OpenStreetMap motorways & slip roads'}
                          </div>
                        </div>
                      </div>
                    )}

                    {nwARoadsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span aria-hidden="true" className="h-1.5 w-4 shrink-0 rounded-xs bg-[#15803d]" />
                        <div className="leading-tight min-w-0">
                          <div className="font-semibold text-slate-700 truncate">
                            A Roads (Primary &amp; Non-Primary · UK)
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {ukRoadManifest?.classes?.a_roads
                              ? `${ukRoadManifest.classes.a_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.a_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · Click any segment to inspect`
                              : 'Geofabrik UK OpenStreetMap primary & non-primary A roads'}
                          </div>
                        </div>
                      </div>
                    )}

                    {nwBRoadsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span aria-hidden="true" className="h-1.5 w-4 shrink-0 rounded-xs bg-[#d97706]" />
                        <div className="leading-tight min-w-0">
                          <div className="font-semibold text-slate-700 truncate">
                            B Roads (United Kingdom)
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {ukRoadManifest?.classes?.b_roads
                              ? `${ukRoadManifest.classes.b_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.b_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · Click any segment to inspect`
                              : 'Geofabrik UK OpenStreetMap B roads'}
                          </div>
                        </div>
                      </div>
                    )}

                    {nwMinorRoadsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span aria-hidden="true" className="h-1 w-4 shrink-0 rounded-xs bg-[#475569]" />
                        <div className="leading-tight min-w-0">
                          <div className="font-semibold text-slate-700 truncate">
                            Minor Roads &amp; Residential Streets (UK)
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {ukRoadManifest?.classes?.minor_roads
                              ? `${ukRoadManifest.classes.minor_roads.segmentCount.toLocaleString('en-GB')} segments · ${ukRoadManifest.classes.minor_roads.totalLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km · Click any segment to inspect`
                              : 'Geofabrik UK OpenStreetMap tertiary, unclassified & residential roads'}
                          </div>
                        </div>
                      </div>
                    )}
                    {/* Airports Legend (Manchester Airport & Barton Airport) */}
                    {airportsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <AirportPinIcon size="sm" className="shrink-0" />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">Airports (Greater Manchester)</div>
                          <div className="text-[10px] text-slate-500">
                            Manchester Airport (MAN / EGCC) &amp; City Airport Barton (EGCB) · UK AIP runways
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Public transport access travel-time heat map legend */}
                    {publicTransportAccessVisible && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50/75 p-2 space-y-1.5">
                        <div className="min-w-0 leading-tight">
                          <div className="text-[11px] font-bold text-slate-900">
                            Public transport access
                          </div>
                          <div className="text-[10px] font-semibold text-teal-900 truncate">
                            {accessPlace.label}
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-600 tabular-nums">
                            {formatUkDateShort(accessDate)} · {formatClockHHMM(accessDepartureTimeSec)}{' '}
                            {getUkTimezoneAbbr(accessDate)}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[9.5px] text-slate-700">
                          {ACCESS_TRAVEL_BANDS.filter(
                            (b) =>
                              b.id !== 'missing_data' ||
                              (accessHeatmap && accessHeatmap.dataStatus !== 'ok')
                          ).map((band) => (
                            <span key={band.id} className="inline-flex items-center gap-1.5 min-w-0">
                              <span
                                aria-hidden="true"
                                className="h-3 w-3.5 shrink-0 rounded-xs border border-black/20"
                                style={
                                  band.id === 'walkable'
                                    ? {
                                        backgroundColor: 'rgba(22, 163, 74, 0.45)',
                                        backgroundImage:
                                          'repeating-linear-gradient(135deg, rgba(21,128,61,0.55) 0, rgba(21,128,61,0.55) 1.5px, transparent 1.5px, transparent 5px)',
                                      }
                                    : band.id === 'missing_data'
                                      ? {
                                          backgroundColor: 'rgba(148, 163, 184, 0.35)',
                                          backgroundImage:
                                            'repeating-linear-gradient(45deg, rgba(100,116,139,0.5) 0, rgba(100,116,139,0.5) 1.5px, transparent 1.5px, transparent 5px)',
                                        }
                                      : { backgroundColor: band.fillHex, opacity: 0.78 }
                                }
                              />
                              <span className="truncate">
                                {band.id === 'walkable' ? '< 15 min (direct)' : band.label}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* UK Railway Infrastructure Legends */}
                    {UK_RAIL_LAYERS.filter((l) => ukRailVisibility[l.id]).map((railLayer) => {
                      const clsStats = ukRailManifest?.classes?.[railLayer.id];
                      return (
                        <div key={railLayer.id} className="flex items-center gap-2 text-[11px]">
                          {railLayer.id === 'heritage' ? (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-4 shrink-0 flex items-center justify-between"
                            >
                              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: railLayer.colour }} />
                              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: railLayer.colour }} />
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-4 shrink-0 rounded-full"
                              style={{ backgroundColor: railLayer.colour }}
                            />
                          )}
                          <div className="leading-tight min-w-0">
                            <div className="font-semibold text-slate-700 truncate">{railLayer.label}</div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {clsStats
                                ? `${clsStats.physicalTrackLengthKm.toLocaleString('en-GB', { maximumFractionDigits: 0 })} km track · ${railLayer.osmRule}`
                                : railLayer.osmRule}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {ukRailStationsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <TrainPinIcon size="sm" className="shrink-0 text-red-600" />
                        <div className="leading-tight min-w-0">
                          <div className="font-semibold text-slate-700 truncate">Railway Stations (United Kingdom)</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            2,629 active passenger stations · National Rail &amp; Translink NI
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Public Transport Legends */}
                    {busStopsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <BusPinIcon size="sm" className="shrink-0" />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">Bus stops</div>
                          <div className="text-[10px] text-slate-500">
                            Sky-blue = scheduled TfGM · slate = active NaPTAN (no scheduled service in this feed)
                          </div>
                        </div>
                      </div>
                    )}

                    {busRoutesVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="h-1 w-4 shrink-0 rounded-full bg-sky-600"
                        />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">Bus routes (scheduled)</div>
                          <div className="text-[10px] text-slate-500">
                            Full cross-boundary routes shown by default · select any route to inspect stops &amp; direction
                          </div>
                        </div>
                      </div>
                    )}

                    {tramStopsVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <TramPinIcon size="sm" className="shrink-0" />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">Metrolink stops</div>
                          <div className="text-[10px] text-slate-500">
                            Platform pins across all Greater Manchester Bee Network lines
                          </div>
                        </div>
                      </div>
                    )}

                    {tramRoutesVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="h-1 w-4 shrink-0 rounded-full bg-pink-600"
                        />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">Metrolink routes (scheduled)</div>
                          <div className="text-[10px] text-slate-500">
                            All Bee Network Metrolink lines in line colour · select to inspect direction &amp; ordered stops
                          </div>
                        </div>
                      </div>
                    )}

                    {tramSimVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="flex h-4 w-4 shrink-0 items-center justify-center"
                        >
                          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
                            <polygon
                              points="10,1.5 17.4,5.8 17.4,14.2 10,18.5 2.6,14.2 2.6,5.8"
                              fill="#db2777"
                            />
                          </svg>
                        </span>
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">
                            Metrolink tram simulation · Bee Network
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Line-coloured hexagons across all 7 GM lines · pointer shows heading · optional amber stop flash
                          </div>
                        </div>
                      </div>
                    )}

                    {busSimVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-sky-600 font-mono text-[8.5px] font-bold text-white"
                        >
                          81
                        </span>
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">
                            Bus simulation · Bee Network timetable
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Numbered sky-blue badges = scheduled buses · optional amber stop flash
                          </div>
                        </div>
                      </div>
                    )}

                    {(londonBusStopsVisible || londonBusRoutesVisible || londonBusSimVisible) && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <LondonBusRoundelIcon className="h-4 w-4 shrink-0" />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">
                            London Buses (TfL) · Greater London
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Red = Day/24h · Green = Superloop · Navy = Night · 678 OSM street-snapped routes
                          </div>
                        </div>
                      </div>
                    )}

                    {(tubeStopsVisible || tubeRoutesVisible || tubeSimVisible) && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <TubeRoundelIcon className="h-4 w-4 shrink-0" />
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">
                            London Underground · 11 TfL lines
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Official line colours · 272 stations · modelled weekday frequency
                          </div>
                        </div>
                      </div>
                    )}

                    {trainSimVisible && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-rose-700 text-white"
                        >
                          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="currentColor">
                            <polygon points="3.5,2 10,6 3.5,10" />
                          </svg>
                        </span>
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-700">
                            Train simulation · UK National Rail
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Operator-coloured trains across 36 TOCs · click any train to inspect stops &amp; timetable
                          </div>
                        </div>
                      </div>
                    )}

                  </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </aside>
    </>
  );
};

export const LayersPanel = React.memo(LayersPanelComponent, (prev, next) => {
  const keys = Object.keys(next) as (keyof LayersPanelProps)[];
  for (const key of keys) {
    const prevVal = prev[key];
    const nextVal = next[key];
    if (typeof prevVal === 'function' && typeof nextVal === 'function') {
      continue;
    }
    if (key === 'ukTrainByOperatorCounts' && !next.selectedUkOperator) {
      continue;
    }
    if (!Object.is(prevVal, nextVal)) {
      return false;
    }
  }
  return true;
});

