import React, { useMemo, useState } from 'react';
import {
  Bus,
  Check,
  Crosshair,
  Filter,
  Info,
  Moon,
  PanelRightClose,
  Pause,
  Play,
  RotateCcw,
  Route,
  Search,
  Train,
  TramFront,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ALL_UK_OPERATOR_CODES,
  getAllUkRailOperators,
} from '../lib/ukRailOperators';
import type { SimulatedTrainState } from '../lib/ukRailClient';
import {
  getMetrolinkLineColor,
  type DailySimulationScheduleResponse,
  type SimulatedVehicleState,
  type TransitServiceRecord,
} from '../lib/transitTypes';
import { formatSimTime, getUkTimezoneAbbr } from '../lib/timetableSimulation';
import {
  formatTubeTimeSec,
  LONDON_TUBE_LINE_META,
  type SimulatedTubeTrainState,
  type TubeLineId,
} from '../lib/londonTubeClient';
import { TubeRoundelIcon } from './LondonTubeCards';
import {
  formatUkMetroTimeSec,
  UK_METRO_SYSTEM_META,
  type SimulatedUkMetroVehicle,
  type UkMetroSystemId,
} from '../lib/ukMetroTramsClient';
import {
  LONDON_BUS_CATEGORY_META,
  type LondonBusRouteRecord,
  type SimulatedLondonBusState,
} from '../lib/londonBusClient';
import { LondonBusRoundelIcon } from './LondonBusCards';

export const SIMULATION_SPEED_OPTIONS = [1, 5, 10, 30, 60, 120, 360, 720] as const;

export interface QuickTimeJump {
  readonly id: string;
  readonly timeSec: number;
  readonly timeLabel: string;
  readonly shortLabel: string;
  readonly description: string;
}

export const QUICK_TIME_JUMPS: readonly QuickTimeJump[] = [
  {
    id: 'quietest',
    timeSec: 3 * 3600 + 15 * 60,
    timeLabel: '03:15',
    shortLabel: 'Quietest',
    description: 'Jump to 03:15 — quietest pre-dawn lull, ideal for starting timelapse videos',
  },
  {
    id: 'busiest',
    timeSec: 7 * 3600 + 50 * 60,
    timeLabel: '07:50',
    shortLabel: 'Busiest',
    description: 'Jump to 07:50 — peak UK rail network density (1,729 active trains)',
  },
  {
    id: 'dawn',
    timeSec: 5.5 * 3600,
    timeLabel: '05:30',
    shortLabel: 'Dawn',
    description: 'Jump to 05:30 early-morning service ramp-up',
  },
  {
    id: 'midday',
    timeSec: 12 * 3600,
    timeLabel: '12:00',
    shortLabel: 'Midday',
    description: 'Jump to 12:00 daytime off-peak services',
  },
  {
    id: 'evening_rush',
    timeSec: 17.5 * 3600,
    timeLabel: '17:30',
    shortLabel: 'PM Peak',
    description: 'Jump to 17:30 evening rush hour',
  },
  {
    id: 'late_evening',
    timeSec: 22.5 * 3600,
    timeLabel: '22:30',
    shortLabel: 'Late',
    description: 'Jump to 22:30 late evening wind-down',
  },
];

function formatClockWithSeconds(sec: number): string {
  const s = ((sec % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const secPart = Math.floor(s % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(secPart).padStart(2, '0')}`;
}

function secondsToHHMM(sec: number): string {
  const s = ((sec % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function hhmmToSeconds(hhmm: string): number {
  const parts = hhmm.split(':');
  if (parts.length < 2) return 0;
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return Math.min(86399, Math.max(0, h * 3600 + m * 60));
}

export interface TransportSimulationPanelProps {
  isOpen: boolean;
  onToggleOpen: () => void;

  // Transport mode toggles
  trainSimVisible: boolean;
  onToggleTrainSimVisible: (next: boolean) => void;
  ukRailOperatorsVisible: boolean;
  onToggleUkRailOperatorsVisible: (next: boolean) => void;
  tramSimVisible: boolean;
  onToggleTramSimVisible: (next: boolean) => void;
  busSimVisible: boolean;
  onToggleBusSimVisible: (next: boolean) => void;

  // Unified simulation clock & playback controls
  simTimeSec: number;
  onChangeSimTimeSec: (sec: number) => void;
  simDate: string;
  onChangeSimDate: (date: string) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  showStationFlash?: boolean;
  onToggleShowStationFlash?: (next: boolean) => void;

  // National Rail live statistics
  ukTotalActive: number;
  viewportActive: number;
  totalScheduled: number;
  operatorActiveCounts: Record<string, number>;

  // Operator filtering & corridor selection
  filterOperatorCode: string;
  onChangeFilterOperator: (opCode: string) => void;
  selectedOperatorCodes?: readonly string[];
  onChangeSelectedOperators: (codes: string[]) => void;
  onOpenOperatorModal?: () => void;
  onOpenFullOperatorModal?: () => void;
  onInspectOperator: (opCode: string) => void;

  // Selected National Train Inspector
  selectedUkTrain: SimulatedTrainState | null;
  onClearUkTrain: () => void;
  onFocusUkTrain: (lat: number, lng: number) => void;

  // London Underground (Tube) simulation integration
  tubeSimVisible?: boolean;
  onToggleTubeSimVisible?: (next: boolean) => void;
  tubeRoutesVisible?: boolean;
  onToggleTubeRoutesVisible?: (next: boolean) => void;
  activeTubeCount?: number;
  tubeLineActiveCounts?: Readonly<Record<string, number>>;
  tubeFilterLineId?: TubeLineId | '';
  onChangeTubeFilterLineId?: (lineId: TubeLineId | '') => void;
  onFitTubeNetwork?: () => void;
  selectedTubeTrain?: SimulatedTubeTrainState | null;
  onClearTubeTrain?: () => void;
  onFocusTubeTrain?: (lat: number, lng: number) => void;

  // UK Urban Metros & Trams (9 cities) integration
  ukMetroSimVisible?: boolean;
  onToggleUkMetroSimVisible?: (next: boolean) => void;
  ukMetroRoutesVisible?: boolean;
  onToggleUkMetroRoutesVisible?: (next: boolean) => void;
  activeUkMetroCount?: number;
  ukMetroSystemActiveCounts?: Readonly<Record<string, number>>;
  ukMetroFilterSystemId?: UkMetroSystemId | '';
  onChangeUkMetroFilterSystemId?: (systemId: UkMetroSystemId | '') => void;
  onFocusUkMetroCity?: (systemId: UkMetroSystemId) => void;
  selectedUkMetroVehicle?: SimulatedUkMetroVehicle | null;
  onClearUkMetroVehicle?: () => void;
  onFocusUkMetroVehicle?: (lat: number, lng: number) => void;

  // London Buses (TfL) simulation integration
  londonBusSimVisible?: boolean;
  onToggleLondonBusSimVisible?: (next: boolean) => void;
  londonBusRoutesVisible?: boolean;
  onToggleLondonBusRoutesVisible?: (next: boolean) => void;
  activeLondonBusCount?: number;
  londonBusDailyTrips?: number;
  londonBusRoutes?: readonly LondonBusRouteRecord[];
  onEnsureLondonBusRoutesLoaded?: () => void;
  londonBusRouteActiveCounts?: Readonly<Record<string, number>>;
  londonBusFilterRouteId?: string;
  onChangeLondonBusFilterRouteId?: (routeId: string) => void;
  onFitLondonBusNetwork?: () => void;
  selectedLondonBus?: SimulatedLondonBusState | null;
  onClearLondonBus?: () => void;
  onFocusLondonBus?: (lat: number, lng: number) => void;

  // Regional Tram & Bus simulation integration
  activeTramCount: number;
  activeBusCount: number;
  tramServices?: readonly TransitServiceRecord[];
  tramLineActiveCounts?: Readonly<Record<string, number>>;
  totalActiveTramsUnfiltered?: number;
  availableBusServices?: readonly TransitServiceRecord[];
  availableServices?: readonly TransitServiceRecord[];
  filterServiceId: string;
  onChangeFilterServiceId: (serviceId: string) => void;
  onFitTramNetwork?: () => void;
  busRoutesVisible?: boolean;
  onToggleBusRoutesVisible?: (next: boolean) => void;
  tramRoutesVisible?: boolean;
  onToggleTramRoutesVisible?: (next: boolean) => void;
  schedule?: DailySimulationScheduleResponse | null;
  selectedRegionalVehicle?: SimulatedVehicleState | null;
  selectedVehicle?: SimulatedVehicleState | null;
  onClearSelectedRegionalVehicle?: () => void;
  onClearSelectedVehicle?: () => void;
  followSelectedVehicle: boolean;
  onToggleFollowSelectedVehicle: () => void;
  onShowSelectedVehicleRoute: (vehicle: SimulatedVehicleState) => void;
}

export const TransportSimulationPanel: React.FC<TransportSimulationPanelProps> = ({
  isOpen,
  onToggleOpen,
  trainSimVisible,
  onToggleTrainSimVisible,
  tramSimVisible,
  onToggleTramSimVisible,
  busSimVisible,
  onToggleBusSimVisible,
  simTimeSec,
  onChangeSimTimeSec,
  simDate,
  onChangeSimDate,
  isPlaying,
  onTogglePlay,
  speed,
  onChangeSpeed,
  showStationFlash = false,
  onToggleShowStationFlash,
  ukTotalActive,
  viewportActive,
  operatorActiveCounts = {},
  filterOperatorCode,
  onChangeFilterOperator,
  selectedOperatorCodes = ['ALL'],
  onChangeSelectedOperators,
  onInspectOperator,
  selectedUkTrain,
  onClearUkTrain,
  onFocusUkTrain,
  tubeSimVisible = false,
  onToggleTubeSimVisible,
  tubeRoutesVisible = false,
  onToggleTubeRoutesVisible,
  activeTubeCount = 0,
  tubeLineActiveCounts = {},
  tubeFilterLineId = '',
  onChangeTubeFilterLineId,
  onFitTubeNetwork,
  selectedTubeTrain = null,
  onClearTubeTrain,
  onFocusTubeTrain,
  ukMetroSimVisible = false,
  onToggleUkMetroSimVisible,
  ukMetroRoutesVisible = false,
  onToggleUkMetroRoutesVisible,
  activeUkMetroCount = 0,
  ukMetroSystemActiveCounts = {},
  ukMetroFilterSystemId = '',
  onChangeUkMetroFilterSystemId,
  onFocusUkMetroCity,
  selectedUkMetroVehicle = null,
  onClearUkMetroVehicle,
  onFocusUkMetroVehicle,
  londonBusSimVisible = false,
  onToggleLondonBusSimVisible,
  londonBusRoutesVisible = false,
  onToggleLondonBusRoutesVisible,
  activeLondonBusCount = 0,
  londonBusDailyTrips = 100479,
  londonBusRoutes = [],
  onEnsureLondonBusRoutesLoaded,
  londonBusRouteActiveCounts = {},
  londonBusFilterRouteId = '',
  onChangeLondonBusFilterRouteId,
  onFitLondonBusNetwork,
  selectedLondonBus = null,
  onClearLondonBus,
  onFocusLondonBus,
  activeTramCount,
  activeBusCount,
  tramServices = [],
  tramLineActiveCounts = {},
  totalActiveTramsUnfiltered,
  availableBusServices,
  availableServices,
  filterServiceId,
  onChangeFilterServiceId,
  onFitTramNetwork,
  busRoutesVisible = false,
  onToggleBusRoutesVisible,
  tramRoutesVisible = false,
  onToggleTramRoutesVisible,
  schedule = null,
  selectedRegionalVehicle,
  selectedVehicle,
  onClearSelectedRegionalVehicle,
  onClearSelectedVehicle,
  followSelectedVehicle,
  onToggleFollowSelectedVehicle,
  onShowSelectedVehicleRoute,
}) => {
  const effectiveBusServices = availableBusServices ?? availableServices ?? [];
  const effectiveTotalActiveTrams = totalActiveTramsUnfiltered ?? activeTramCount ?? 0;
  const effectiveSelectedVehicle = selectedRegionalVehicle ?? selectedVehicle ?? null;
  const handleClearRegionalVehicle =
    onClearSelectedRegionalVehicle ?? onClearSelectedVehicle ?? (() => {});

  const [operatorSearch, setOperatorSearch] = useState('');
  const [londonBusSearch, setLondonBusSearch] = useState('');
  const [busCityTab, setBusCityTab] = useState<'london' | 'gm'>('london');
  const [activeLegendMode, setActiveLegendMode] = useState<'train' | 'tube' | 'metro' | 'tram' | 'bus'>('train');

  const filteredLondonBusRoutes = useMemo(() => {
    const q = londonBusSearch.trim().toLowerCase();
    const list = q
      ? londonBusRoutes.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.originName.toLowerCase().includes(q) ||
            r.destinationName.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q)
        )
      : londonBusRoutes;
    return [...list]
      .sort((a, b) => {
        const ca = londonBusRouteActiveCounts[a.id] ?? 0;
        const cb = londonBusRouteActiveCounts[b.id] ?? 0;
        if (cb !== ca) return cb - ca;
        return a.name.localeCompare(b.name, 'en', { numeric: true });
      })
      .slice(0, 80);
  }, [londonBusRoutes, londonBusSearch, londonBusRouteActiveCounts]);

  const allOperators = useMemo(() => {
    return getAllUkRailOperators().sort(
      (a, b) => b.scheduledDailyServices - a.scheduledDailyServices
    );
  }, []);

  const filteredOperators = useMemo(() => {
    const q = operatorSearch.trim().toLowerCase();
    if (!q) return allOperators;
    return allOperators.filter(
      (op) =>
        op.fullName.toLowerCase().includes(q) ||
        op.shortName.toLowerCase().includes(q) ||
        op.code.toLowerCase().includes(q) ||
        op.geographicCoverage.toLowerCase().includes(q)
    );
  }, [allOperators, operatorSearch]);

  const isAllOperatorsSelected =
    selectedOperatorCodes.includes('ALL') ||
    selectedOperatorCodes.length === ALL_UK_OPERATOR_CODES.length;

  const selectedOpSet = useMemo(() => {
    if (isAllOperatorsSelected) return new Set(ALL_UK_OPERATOR_CODES);
    return new Set(selectedOperatorCodes);
  }, [isAllOperatorsSelected, selectedOperatorCodes]);

  const selectedOperatorCount = isAllOperatorsSelected
    ? ALL_UK_OPERATOR_CODES.length
    : selectedOperatorCodes.length;

  const handleToggleSingleOperatorSelection = (code: string) => {
    if (isAllOperatorsSelected) {
      onChangeSelectedOperators([code]);
      if (filterOperatorCode) {
        onChangeFilterOperator('');
      }
      return;
    }
    const next = new Set(selectedOperatorCodes);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    if (next.size === ALL_UK_OPERATOR_CODES.length) {
      onChangeSelectedOperators(['ALL']);
    } else {
      onChangeSelectedOperators(Array.from(next));
    }
  };

  const handleIsolateOperator = (code: string) => {
    if (
      !isAllOperatorsSelected &&
      selectedOperatorCodes.length === 1 &&
      selectedOperatorCodes[0] === code &&
      filterOperatorCode === code
    ) {
      onChangeSelectedOperators(['ALL']);
      onChangeFilterOperator('');
    } else {
      onChangeSelectedOperators([code]);
      if (trainSimVisible) {
        onChangeFilterOperator(code);
      }
    }
  };

  const handleSelectAllOperators = () => {
    onChangeSelectedOperators(['ALL']);
    onChangeFilterOperator('');
  };

  const handleClearOperators = () => {
    onChangeSelectedOperators([]);
    onChangeFilterOperator('');
  };

  const tzAbbr = getUkTimezoneAbbr(simDate);
  const anySimActive =
    trainSimVisible ||
    tubeSimVisible ||
    londonBusSimVisible ||
    ukMetroSimVisible ||
    tramSimVisible ||
    busSimVisible;
  const totalLiveVehicles =
    (trainSimVisible ? ukTotalActive : 0) +
    (tubeSimVisible ? activeTubeCount : 0) +
    (londonBusSimVisible ? activeLondonBusCount : 0) +
    (ukMetroSimVisible ? activeUkMetroCount : 0) +
    (tramSimVisible ? activeTramCount : 0) +
    (busSimVisible ? activeBusCount : 0);

  // Mode-aware Quietest (pre-dawn video start) and Busiest (peak density) moments
  const timePresets = useMemo(() => {
    const londonBusOnly =
      londonBusSimVisible && !trainSimVisible && !tubeSimVisible && !tramSimVisible && !busSimVisible;
    const tubeOnly =
      tubeSimVisible && !trainSimVisible && !londonBusSimVisible && !tramSimVisible && !busSimVisible;
    const gmOnly =
      (busSimVisible || tramSimVisible) && !trainSimVisible && !tubeSimVisible && !londonBusSimVisible;

    const quietest = londonBusOnly
      ? {
          id: 'quietest',
          timeSec: 3 * 3600 + 30 * 60,
          timeLabel: '03:30',
          label: 'Quietest',
          subtitle: 'Night buses · Pre-dawn lull',
          description: 'Jump to 03:30 — quietest pre-dawn London Night Bus & 24h service period',
        }
      : tubeOnly
        ? {
            id: 'quietest',
            timeSec: 3.5 * 3600,
            timeLabel: '03:30',
            label: 'Quietest',
            subtitle: 'Pre-dawn · 11 Tube trains',
            description: 'Jump to 03:30 — quietest Tube night lull before the 05:30 morning wave',
          }
        : gmOnly
          ? {
              id: 'quietest',
              timeSec: 3 * 3600 + 20 * 60,
              timeLabel: '03:20',
              label: 'Quietest',
              subtitle: 'Pre-dawn · Ideal start',
              description: 'Jump to 03:20 — quietest pre-dawn lull before early Greater Manchester services',
            }
          : {
              id: 'quietest',
              timeSec: 3 * 3600 + 15 * 60,
              timeLabel: '03:15',
              label: 'Quietest',
              subtitle: 'Pre-dawn · Ideal start',
              description: 'Jump to 03:15 — quietest moment of the day (11 UK trains), ideal to start timelapse videos',
            };

    const busiest = londonBusOnly
      ? {
          id: 'busiest',
          timeSec: 8 * 3600 + 15 * 60,
          timeLabel: '08:15',
          label: 'Busiest',
          subtitle: 'Peak · 5,354 London buses',
          description: 'Jump to 08:15 — morning rush peak across 678 TfL London Bus routes (5,354 active buses)',
        }
      : tubeOnly
        ? {
            id: 'busiest',
            timeSec: 17 * 3600 + 15 * 60,
            timeLabel: '17:15',
            label: 'Busiest',
            subtitle: 'Peak · 378 Tube trains',
            description: 'Jump to 17:15 — peak London Underground service density (378 active trains)',
          }
        : gmOnly
          ? {
              id: 'busiest',
              timeSec: 17 * 3600 + 15 * 60,
              timeLabel: '17:15',
              label: 'Busiest',
              subtitle: 'Peak GM network',
              description: 'Jump to 17:15 — peak Greater Manchester bus & Metrolink density',
            }
          : {
              id: 'busiest',
              timeSec: 7 * 3600 + 50 * 60,
              timeLabel: '07:50',
              label: 'Busiest',
              subtitle: 'Peak · 1,729 UK trains',
              description: 'Jump to 07:50 — busiest moment across UK National Rail (1,729 active trains)',
            };

    const checkpoints: readonly QuickTimeJump[] =
      tubeOnly || gmOnly
        ? [
            {
              id: 'dawn',
              timeSec: 5.5 * 3600,
              timeLabel: '05:30',
              shortLabel: 'Dawn',
              description: 'Jump to 05:30 early-morning service ramp-up',
            },
            {
              id: 'am_peak',
              timeSec: 8.5 * 3600,
              timeLabel: '08:30',
              shortLabel: 'AM Peak',
              description: 'Jump to 08:30 morning rush hour',
            },
            {
              id: 'midday',
              timeSec: 12 * 3600,
              timeLabel: '12:00',
              shortLabel: 'Midday',
              description: 'Jump to 12:00 daytime services',
            },
            {
              id: 'late',
              timeSec: 22.5 * 3600,
              timeLabel: '22:30',
              shortLabel: 'Late',
              description: 'Jump to 22:30 late evening wind-down',
            },
          ]
        : [
            {
              id: 'dawn',
              timeSec: 5.5 * 3600,
              timeLabel: '05:30',
              shortLabel: 'Dawn',
              description: 'Jump to 05:30 early-morning service ramp-up',
            },
            {
              id: 'midday',
              timeSec: 12 * 3600,
              timeLabel: '12:00',
              shortLabel: 'Midday',
              description: 'Jump to 12:00 daytime off-peak services',
            },
            {
              id: 'pm_peak',
              timeSec: 17.5 * 3600,
              timeLabel: '17:30',
              shortLabel: 'PM Peak',
              description: 'Jump to 17:30 evening rush hour',
            },
            {
              id: 'late',
              timeSec: 22.5 * 3600,
              timeLabel: '22:30',
              shortLabel: 'Late',
              description: 'Jump to 22:30 late evening wind-down',
            },
          ];

    return { quietest, busiest, checkpoints };
  }, [trainSimVisible, tubeSimVisible, londonBusSimVisible, tramSimVisible, busSimVisible]);

  return (
    <>
      {isOpen && (
        <div
          aria-hidden="true"
          onClick={onToggleOpen}
          className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] md:hidden"
        />
      )}

      <aside
        aria-label="Transport Simulation Controls"
        data-testid="right-simulation-panel"
        className={
          isOpen
            ? 'fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200/80 bg-white text-slate-900 shadow-2xl md:relative md:inset-auto md:z-20 md:h-full md:max-h-none md:w-[348px] md:shrink-0 md:rounded-none md:border-t-0 md:border-l md:border-slate-200/80 md:bg-white md:shadow-none'
            : 'hidden'
        }
      >
        {/* Clean panel header matching left Map Layers sidebar */}
        <div className="shrink-0 border-b border-slate-200/80 bg-white px-4 py-3">
          <div
            aria-hidden="true"
            className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-slate-300 md:hidden"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
                <Train className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h2 className="truncate text-[13.5px] font-semibold tracking-tight text-slate-900">
                Simulation
              </h2>
              {totalLiveVehicles > 0 && (
                <span className="font-mono text-[11px] font-semibold text-teal-700 tabular-nums whitespace-nowrap">
                  {totalLiveVehicles.toLocaleString('en-GB')} active
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleOpen}
              aria-label="Close simulation panel"
              title="Close simulation panel"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <PanelRightClose className="h-4 w-4 hidden md:block" />
              <X className="h-4 w-4 md:hidden" />
            </button>
          </div>
        </div>

        {/* Single smooth-scrolling panel body */}
        <div className="minimal-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100">
          {/* SECTION 1: Compact Clock, Timeline, Quick Jumps & Speed */}
          <section aria-label="Simulation clock and playback controls" className="px-4 py-3.5 space-y-3.5">
            {/* Digital clock + Play/Pause/Reset + Live network stats underneath */}
            <div className="rounded-2xl bg-slate-900/95 px-3.5 py-3 text-white shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                    <span>Wed 25 Nov 2026</span>
                    <span className="text-slate-600">·</span>
                    <span>{isPlaying && anySimActive ? 'Playing' : 'Paused'}</span>
                    <span className="text-slate-600">·</span>
                    <span className="font-mono text-teal-300">{speed}×</span>
                  </div>
                  <div
                    className="mt-1 font-mono text-[20px] font-semibold tracking-tight text-white tabular-nums leading-none"
                    data-testid="sim-digital-clock"
                  >
                    {formatClockWithSeconds(simTimeSec)}
                    <span className="ml-1.5 font-sans text-[10.5px] font-medium text-slate-400">
                      GMT
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (!anySimActive) {
                        onToggleTrainSimVisible(true);
                      } else {
                        onTogglePlay();
                      }
                    }}
                    aria-label={isPlaying && anySimActive ? 'Pause simulation' : 'Play simulation'}
                    className={`inline-flex h-8 px-3 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                      isPlaying && anySimActive
                        ? 'bg-white/14 text-white hover:bg-white/22'
                        : 'bg-teal-600 text-white hover:bg-teal-500'
                    }`}
                  >
                    {isPlaying && anySimActive ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
                        <span>Play</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onChangeSimTimeSec(timePresets.quietest.timeSec)}
                    title={`Reset to quietest moment (${timePresets.quietest.timeLabel})`}
                    aria-label={`Reset simulation clock to quietest moment (${timePresets.quietest.timeLabel})`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-slate-300 hover:bg-white/18 hover:text-white transition-colors duration-150 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {anySimActive && (() => {
                const activeRailProviders = trainSimVisible
                  ? Object.entries(operatorActiveCounts).filter(
                      ([code, c]) =>
                        Number(c) > 0 &&
                        (!filterOperatorCode || code === filterOperatorCode) &&
                        (isAllOperatorsSelected || selectedOpSet.has(code))
                    ).length
                  : 0;
                const totalRailProviders = filterOperatorCode ? 1 : selectedOperatorCount;
                const activeTubeLines = tubeSimVisible
                  ? Object.values(tubeLineActiveCounts).filter((n) => Number(n) > 0).length
                  : 0;
                const activeLondonBusRoutes = londonBusSimVisible
                  ? Object.values(londonBusRouteActiveCounts).filter((n) => Number(n) > 0).length
                  : 0;
                const activeUkMetroSystems = ukMetroSimVisible
                  ? Object.values(ukMetroSystemActiveCounts).filter((n) => Number(n) > 0).length
                  : 0;

                const tflEnabled = tubeSimVisible || londonBusSimVisible;
                const tflActive =
                  (tubeSimVisible && activeTubeCount > 0) ||
                  (londonBusSimVisible && activeLondonBusCount > 0);
                const beeEnabled = tramSimVisible || busSimVisible;
                const beeActive =
                  (tramSimVisible && activeTramCount > 0) ||
                  (busSimVisible && activeBusCount > 0);

                const activeProviders =
                  activeRailProviders +
                  (tflActive ? 1 : 0) +
                  activeUkMetroSystems +
                  (beeActive ? 1 : 0);
                const totalProviders =
                  (trainSimVisible ? totalRailProviders : 0) +
                  (tflEnabled ? 1 : 0) +
                  (ukMetroSimVisible ? 9 : 0) +
                  (beeEnabled ? 1 : 0);

                const onlyTube =
                  tubeSimVisible &&
                  !trainSimVisible &&
                  !londonBusSimVisible &&
                  !ukMetroSimVisible &&
                  !tramSimVisible &&
                  !busSimVisible;
                const onlyLondonBus =
                  londonBusSimVisible &&
                  !trainSimVisible &&
                  !tubeSimVisible &&
                  !ukMetroSimVisible &&
                  !tramSimVisible &&
                  !busSimVisible;
                const railOnly =
                  (trainSimVisible || tubeSimVisible) &&
                  !londonBusSimVisible &&
                  !ukMetroSimVisible &&
                  !tramSimVisible &&
                  !busSimVisible;

                const countLabel = railOnly
                  ? 'Trains on network'
                  : onlyLondonBus
                    ? 'Buses on network'
                    : 'Vehicles on network';
                const providerLabel = onlyTube
                  ? 'Lines active'
                  : onlyLondonBus
                    ? 'Routes active'
                    : 'Providers active';
                const providerVal = onlyTube
                  ? activeTubeLines
                  : onlyLondonBus
                    ? activeLondonBusRoutes
                    : activeProviders;
                const providerMax = onlyTube ? 11 : onlyLondonBus ? 678 : totalProviders;

                return (
                  <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-2.5">
                    <div className="min-w-0">
                      <div className="text-[10.5px] font-medium text-slate-400 truncate">
                        {countLabel}
                      </div>
                      <div className="mt-0.5 font-mono text-[14.5px] font-semibold text-white tabular-nums leading-tight">
                        {totalLiveVehicles.toLocaleString('en-GB')}
                      </div>
                    </div>
                    <div className="min-w-0 border-l border-white/10 pl-3">
                      <div className="text-[10.5px] font-medium text-slate-400 truncate">
                        {providerLabel}
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-1 font-mono text-[14.5px] font-semibold text-teal-300 tabular-nums leading-tight">
                        <span>{providerVal.toLocaleString('en-GB')}</span>
                        <span className="text-[10.5px] font-normal text-slate-400">
                          / {providerMax.toLocaleString('en-GB')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Timeline scrubber */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="right-panel-time-slider"
                  className="text-[11.5px] font-medium text-slate-600"
                >
                  Time of day
                </label>
                <input
                  id="right-panel-time-input"
                  aria-label="Set simulation time"
                  type="time"
                  value={secondsToHHMM(simTimeSec)}
                  onChange={(e) => {
                    if (e.target.value) {
                      onChangeSimTimeSec(hhmmToSeconds(e.target.value));
                    }
                  }}
                  className="rounded-lg border border-slate-200/90 bg-slate-50/80 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-800 tabular-nums focus:border-teal-600 focus:bg-white focus:outline-none cursor-pointer"
                />
              </div>

              <input
                id="right-panel-time-slider"
                type="range"
                min={0}
                max={86340}
                step={60}
                value={Math.min(86340, Math.floor(simTimeSec / 60) * 60)}
                onChange={(e) => onChangeSimTimeSec(Number(e.target.value))}
                className="sim-timeline-slider w-full cursor-pointer"
              />

              <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>23:59</span>
              </div>
            </div>

            {/* Quick Timetable Jumps: Quietest (video start) & Busiest featured first, then day arc */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {([timePresets.quietest, timePresets.busiest] as const).map((preset) => {
                  const active = Math.abs(simTimeSec - preset.timeSec) < 300;
                  const isQuietest = preset.id === 'quietest';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      aria-pressed={active}
                      onClick={() => onChangeSimTimeSec(preset.timeSec)}
                      className={`group flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-all duration-150 cursor-pointer ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200/80 bg-slate-50/60 text-slate-800 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold leading-none">
                          {isQuietest ? (
                            <Moon
                              className={`h-3 w-3 shrink-0 ${
                                active ? 'text-teal-300' : 'text-slate-500'
                              }`}
                              aria-hidden="true"
                            />
                          ) : (
                            <TrendingUp
                              className={`h-3 w-3 shrink-0 ${
                                active ? 'text-teal-300' : 'text-teal-600'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          <span>{preset.label}</span>
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums leading-none ${
                            active ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {preset.timeLabel}
                        </span>
                      </div>
                      <span
                        className={`mt-1 truncate max-w-full text-[10px] leading-tight ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {preset.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {timePresets.checkpoints.map((jump) => {
                  const active = Math.abs(simTimeSec - jump.timeSec) < 300;
                  return (
                    <button
                      key={jump.id}
                      type="button"
                      title={jump.description}
                      aria-pressed={active}
                      onClick={() => onChangeSimTimeSec(jump.timeSec)}
                      className={`flex flex-col items-center rounded-lg border py-1.5 px-1 text-center transition-all duration-150 cursor-pointer ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200/80 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-mono text-[10.5px] font-semibold tabular-nums leading-tight">
                        {jump.timeLabel}
                      </span>
                      <span
                        className={`text-[9.5px] leading-tight mt-0.5 truncate max-w-full ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {jump.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Playback Speed */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-medium text-slate-600">Playback speed</span>
                <span className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                  {speed}×
                </span>
              </div>
              <div
                role="group"
                aria-label="Playback speed options from 1x to 720x"
                className="grid grid-cols-4 gap-0.5 rounded-[10px] bg-slate-200/60 p-[3px]"
              >
                {SIMULATION_SPEED_OPTIONS.map((opt) => {
                  const active = speed === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeSpeed(opt)}
                      className={`rounded-[7px] py-1 font-mono text-[11px] font-medium tabular-nums transition-all duration-150 cursor-pointer ${
                        active
                          ? 'bg-white text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.08)] font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt}×
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Station / stop dwell flash toggle (off by default for clean playback & timelapses) */}
            {onToggleShowStationFlash && (
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                <div className="min-w-0 leading-snug">
                  <div className="text-[12px] font-medium text-slate-800">
                    Station stop flash
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Highlight vehicles stopping at stations
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showStationFlash}
                  aria-label="Toggle station stop flash"
                  onClick={() => onToggleShowStationFlash(!showStationFlash)}
                  className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                    showStationFlash ? 'bg-amber-500' : 'bg-slate-200/90'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                      showStationFlash ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            )}

            {(tramSimVisible || busSimVisible) && (
              <div className="flex items-center justify-between gap-2 pt-1 text-[11.5px]">
                <span className="font-medium text-slate-600">
                  Greater Manchester date ({tzAbbr})
                </span>
                <input
                  type="date"
                  value={simDate}
                  onChange={(e) => {
                    if (e.target.value) onChangeSimDate(e.target.value);
                  }}
                  className="rounded-lg border border-slate-200/90 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-800"
                />
              </div>
            )}
          </section>

          {/* SECTION 2: Unified Active Modes (Clean borderless list matching LayersPanel) */}
          <section aria-label="Simulation modes">
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-1.5">
              <h3 className="text-[11.5px] font-semibold text-slate-500">
                Networks
              </h3>
              <span className="text-[11px] text-slate-400">
                Active
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {/* National Rail */}
              <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
                  <Train className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="text-[13px] font-medium text-slate-900 truncate">
                    National Rail
                  </div>
                  <div className="text-[11.5px] text-slate-500 truncate tabular-nums">
                    {trainSimVisible
                      ? `${viewportActive.toLocaleString('en-GB')} in view · 36 operators`
                      : '36 rail operators'}
                  </div>
                </div>
                {trainSimVisible && (
                  <span className="font-mono text-[11.5px] font-semibold text-rose-700 tabular-nums shrink-0">
                    {ukTotalActive.toLocaleString('en-GB')}
                  </span>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={trainSimVisible}
                  aria-label="Toggle UK Train Simulation"
                  onClick={() => {
                    const next = !trainSimVisible;
                    onToggleTrainSimVisible(next);
                    if (next) setActiveLegendMode('train');
                  }}
                  className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                    trainSimVisible ? 'bg-rose-700' : 'bg-slate-200/90'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                      trainSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>

              {/* London Underground */}
              {onToggleTubeSimVisible && (
                <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-50/80">
                    <TubeRoundelIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1 leading-snug">
                    <div className="text-[13px] font-medium text-slate-900 truncate">
                      London Underground
                    </div>
                    <div className="text-[11.5px] text-slate-500 truncate tabular-nums">
                      11 Tube lines
                    </div>
                  </div>
                  {tubeSimVisible && (
                    <span className="font-mono text-[11.5px] font-semibold text-[#0019A8] tabular-nums shrink-0">
                      {activeTubeCount.toLocaleString('en-GB')}
                    </span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={tubeSimVisible}
                    aria-label="Toggle London Tube Simulation"
                    onClick={() => {
                      const next = !tubeSimVisible;
                      onToggleTubeSimVisible(next);
                      if (next) setActiveLegendMode('tube');
                    }}
                    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                      tubeSimVisible ? 'bg-[#0019A8]' : 'bg-slate-200/90'
                    }`}
                  >
                    <span
                      className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                        tubeSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* London Buses (TfL) */}
              {onToggleLondonBusSimVisible && (
                <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-red-50/90">
                    <LondonBusRoundelIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1 leading-snug">
                    <div className="text-[13px] font-medium text-slate-900 truncate">
                      London Buses
                    </div>
                    <div className="text-[11.5px] text-slate-500 truncate tabular-nums">
                      Greater London · 678 routes
                    </div>
                  </div>
                  {londonBusSimVisible && (
                    <span className="font-mono text-[11.5px] font-semibold text-[#DC241F] tabular-nums shrink-0">
                      {activeLondonBusCount.toLocaleString('en-GB')}
                    </span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={londonBusSimVisible}
                    aria-label="Toggle London Buses Simulation"
                    onClick={() => {
                      const next = !londonBusSimVisible;
                      onToggleLondonBusSimVisible(next);
                      if (next) {
                        setActiveLegendMode('bus');
                        setBusCityTab('london');
                      }
                    }}
                    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                      londonBusSimVisible ? 'bg-[#DC241F]' : 'bg-slate-200/90'
                    }`}
                  >
                    <span
                      className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                        londonBusSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* UK Metros & Trams (9 UK Cities) */}
              {onToggleUkMetroSimVisible && (
                <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <TramFront className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 leading-snug">
                    <div className="text-[13px] font-medium text-slate-900 truncate">
                      UK Metros &amp; Trams
                    </div>
                    <div className="text-[11.5px] text-slate-500 truncate tabular-nums">
                      9 UK cities
                    </div>
                  </div>
                  {ukMetroSimVisible && (
                    <span className="font-mono text-[11.5px] font-semibold text-teal-700 tabular-nums shrink-0">
                      {activeUkMetroCount.toLocaleString('en-GB')}
                    </span>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={ukMetroSimVisible}
                    aria-label="Toggle UK Metros and Trams Simulation"
                    onClick={() => {
                      const next = !ukMetroSimVisible;
                      onToggleUkMetroSimVisible(next);
                      if (next) setActiveLegendMode('metro');
                    }}
                    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                      ukMetroSimVisible ? 'bg-teal-600' : 'bg-slate-200/90'
                    }`}
                  >
                    <span
                      className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                        ukMetroSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* Metrolink Tram */}
              <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-pink-50 text-pink-700">
                  <TramFront className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="text-[13px] font-medium text-slate-900 truncate">
                    Metrolink Tram
                  </div>
                  <div className="text-[11.5px] text-slate-500 truncate">
                    Greater Manchester · 7 lines
                  </div>
                </div>
                {tramSimVisible && (
                  <span className="font-mono text-[11.5px] font-semibold text-pink-700 tabular-nums shrink-0">
                    {activeTramCount.toLocaleString('en-GB')}
                  </span>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={tramSimVisible}
                  aria-label="Toggle Metrolink Tram Simulation"
                  onClick={() => {
                    const next = !tramSimVisible;
                    onToggleTramSimVisible(next);
                    if (next) setActiveLegendMode('tram');
                  }}
                  className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                    tramSimVisible ? 'bg-pink-600' : 'bg-slate-200/90'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                      tramSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>

              {/* Bee Network Bus */}
              <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                  <Bus className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="text-[13px] font-medium text-slate-900 truncate">
                    Bee Network Bus
                  </div>
                  <div className="text-[11.5px] text-slate-500 truncate">
                    Greater Manchester
                  </div>
                </div>
                {busSimVisible && (
                  <span className="font-mono text-[11.5px] font-semibold text-sky-700 tabular-nums shrink-0">
                    {activeBusCount.toLocaleString('en-GB')}
                  </span>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={busSimVisible}
                  aria-label="Toggle Bus Network Simulation"
                  onClick={() => {
                    const next = !busSimVisible;
                    onToggleBusSimVisible(next);
                    if (next) {
                      setActiveLegendMode('bus');
                      setBusCityTab('gm');
                    }
                  }}
                  className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
                    busSimVisible ? 'bg-sky-600' : 'bg-slate-200/90'
                  }`}
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                      busSimVisible ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Selected live vehicle inspector cards (when active) */}
            {(selectedUkTrain ||
              selectedTubeTrain ||
              selectedLondonBus ||
              selectedUkMetroVehicle ||
              effectiveSelectedVehicle) && (
              <div className="px-3.5 pb-3 pt-2 space-y-2">
                {selectedLondonBus && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="flex h-5 px-1.5 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold text-white"
                          style={{ backgroundColor: selectedLondonBus.color }}
                        >
                          {selectedLondonBus.routeName}
                        </span>
                        <div className="min-w-0 leading-tight">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            London Bus {selectedLondonBus.routeName} ·{' '}
                            {LONDON_BUS_CATEGORY_META[selectedLondonBus.category].shortLabel}
                          </div>
                          <div className="text-[10.5px] text-slate-600 truncate">
                            {selectedLondonBus.originName} → {selectedLondonBus.destinationName}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onClearLondonBus?.()}
                        aria-label="Clear selected London bus"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-[10.5px] text-slate-600 truncate">
                      {selectedLondonBus.isDwelling && selectedLondonBus.currentStopName
                        ? `At ${selectedLondonBus.currentStopName}`
                        : `Next: ${selectedLondonBus.nextStopName}`}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onFocusLondonBus?.(selectedLondonBus.lat, selectedLondonBus.lng)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>Centre</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeLondonBusFilterRouteId?.(
                            londonBusFilterRouteId === selectedLondonBus.routeId
                              ? ''
                              : selectedLondonBus.routeId
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Filter className="h-3 w-3" />
                        <span>
                          {londonBusFilterRouteId === selectedLondonBus.routeId
                            ? 'All routes'
                            : 'Isolate'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
                {selectedUkMetroVehicle && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                          style={{ backgroundColor: selectedUkMetroVehicle.color }}
                        />
                        <div className="min-w-0 leading-tight">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {selectedUkMetroVehicle.systemName} · {selectedUkMetroVehicle.lineShortName}
                          </div>
                          <div className="text-[10.5px] text-slate-600 truncate">
                            {selectedUkMetroVehicle.originName} → {selectedUkMetroVehicle.destinationName}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onClearUkMetroVehicle}
                        aria-label="Close metro vehicle details"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-slate-600">
                      <span className="truncate">
                        {selectedUkMetroVehicle.status === 'at_stop'
                          ? `At ${selectedUkMetroVehicle.currentStopName}`
                          : `Next: ${selectedUkMetroVehicle.nextStopName}`}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                        {formatUkMetroTimeSec(selectedUkMetroVehicle.depSec)}–{formatUkMetroTimeSec(selectedUkMetroVehicle.arrSec)}
                      </span>
                    </div>
                    {onFocusUkMetroVehicle && (
                      <button
                        type="button"
                        onClick={() =>
                          onFocusUkMetroVehicle(selectedUkMetroVehicle.lat, selectedUkMetroVehicle.lng)
                        }
                        className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>Centre on vehicle</span>
                      </button>
                    )}
                  </div>
                )}
                {selectedUkTrain && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="flex h-5 px-1.5 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold text-white"
                          style={{ backgroundColor: selectedUkTrain.color }}
                        >
                          {selectedUkTrain.operatorCode}
                        </span>
                        <div className="min-w-0 leading-tight">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {selectedUkTrain.operatorName}
                          </div>
                          <div className="text-[10.5px] text-slate-600 truncate">
                            {selectedUkTrain.origin} → {selectedUkTrain.destination}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onClearUkTrain}
                        aria-label="Clear selected train"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-slate-600">
                      <span className="truncate">
                        {selectedUkTrain.isDwelling
                          ? `At ${selectedUkTrain.currentStationName}`
                          : `Next: ${selectedUkTrain.nextStationName || selectedUkTrain.destination}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onFocusUkTrain(selectedUkTrain.lat, selectedUkTrain.lng)}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>Centre</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectOperator(selectedUkTrain.operatorCode)}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Info className="h-3 w-3" />
                        <span>Operator</span>
                      </button>
                    </div>
                  </div>
                )}

                {selectedTubeTrain && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="flex h-5 px-1.5 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                          style={{
                            backgroundColor: selectedTubeTrain.color,
                            color: selectedTubeTrain.textColor,
                          }}
                        >
                          {selectedTubeTrain.shortName}
                        </span>
                        <div className="min-w-0 leading-tight">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {selectedTubeTrain.lineName} line
                          </div>
                          <div className="text-[10.5px] text-slate-600 truncate">
                            {selectedTubeTrain.originName} → {selectedTubeTrain.destinationName}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onClearTubeTrain?.()}
                        aria-label="Clear selected Tube train"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-[10.5px] text-slate-600 truncate">
                      {selectedTubeTrain.isDwelling
                        ? `At ${selectedTubeTrain.currentStationName}`
                        : `Next: ${selectedTubeTrain.nextStationName} (${formatTubeTimeSec(selectedTubeTrain.nextStopArrivalSec)})`}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onFocusTubeTrain?.(selectedTubeTrain.lat, selectedTubeTrain.lng)}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>Centre</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeTubeFilterLineId?.(
                            tubeFilterLineId === selectedTubeTrain.lineId
                              ? ''
                              : selectedTubeTrain.lineId
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Filter className="h-3 w-3" />
                        <span>
                          {tubeFilterLineId === selectedTubeTrain.lineId ? 'All lines' : 'Isolate'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {effectiveSelectedVehicle && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 leading-tight">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {effectiveSelectedVehicle.mode === 'tram'
                            ? `Metrolink ${effectiveSelectedVehicle.serviceCode}`
                            : `Bus ${effectiveSelectedVehicle.serviceCode}`}{' '}
                          → {effectiveSelectedVehicle.destination}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-600 truncate">
                          {effectiveSelectedVehicle.isDwelling
                            ? `At ${effectiveSelectedVehicle.currentStopName}`
                            : `Next: ${effectiveSelectedVehicle.nextStopName} (${formatSimTime(effectiveSelectedVehicle.nextStopArrivalSec)})`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearRegionalVehicle}
                        aria-label="Close vehicle details"
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onToggleFollowSelectedVehicle}
                        className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          followSelectedVehicle
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>{followSelectedVehicle ? 'Following' : 'Follow'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onShowSelectedVehicleRoute(effectiveSelectedVehicle)}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Route className="h-3 w-3" />
                        <span>Route</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SECTION 3: Operators & Lines Filter */}
          <section aria-label="Operators and line filters" className="px-4 py-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11.5px] font-semibold text-slate-500">
                Filter by operator or line
              </h3>
              {activeLegendMode === 'train' && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleSelectAllOperators}
                    className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    All ({selectedOperatorCount}/{ALL_UK_OPERATOR_CODES.length})
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={handleClearOperators}
                    className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    None
                  </button>
                </div>
              )}
              {activeLegendMode === 'tube' && (
                <div className="flex items-center gap-1">
                  {onToggleTubeRoutesVisible && (
                    <button
                      type="button"
                      onClick={() => onToggleTubeRoutesVisible(!tubeRoutesVisible)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        tubeRoutesVisible
                          ? 'border-[#0019A8]/30 bg-blue-50 text-[#0019A8]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Lines {tubeRoutesVisible ? 'on' : 'off'}
                    </button>
                  )}
                  {onFitTubeNetwork && (
                    <button
                      type="button"
                      onClick={onFitTubeNetwork}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Fit London
                    </button>
                  )}
                </div>
              )}
              {activeLegendMode === 'metro' && (
                <div className="flex items-center gap-1">
                  {onToggleUkMetroRoutesVisible && (
                    <button
                      type="button"
                      onClick={() => onToggleUkMetroRoutesVisible(!ukMetroRoutesVisible)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        ukMetroRoutesVisible
                          ? 'border-teal-600/30 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Lines {ukMetroRoutesVisible ? 'on' : 'off'}
                    </button>
                  )}
                </div>
              )}
              {activeLegendMode === 'tram' && (
                <div className="flex items-center gap-1">
                  {onToggleTramRoutesVisible && (
                    <button
                      type="button"
                      onClick={() => onToggleTramRoutesVisible(!tramRoutesVisible)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        tramRoutesVisible
                          ? 'border-pink-600/30 bg-pink-50 text-pink-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Lines {tramRoutesVisible ? 'on' : 'off'}
                    </button>
                  )}
                  {onFitTramNetwork && (
                    <button
                      type="button"
                      onClick={onFitTramNetwork}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Fit GM
                    </button>
                  )}
                </div>
              )}
              {activeLegendMode === 'bus' && (
                <div className="flex items-center gap-1">
                  {busCityTab === 'london' ? (
                    <>
                      {onToggleLondonBusRoutesVisible && (
                        <button
                          type="button"
                          onClick={() => onToggleLondonBusRoutesVisible(!londonBusRoutesVisible)}
                          className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            londonBusRoutesVisible
                              ? 'border-[#DC241F]/30 bg-red-50 text-[#DC241F]'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Routes {londonBusRoutesVisible ? 'on' : 'off'}
                        </button>
                      )}
                      {onFitLondonBusNetwork && (
                        <button
                          type="button"
                          onClick={onFitLondonBusNetwork}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          Fit London
                        </button>
                      )}
                    </>
                  ) : (
                    onToggleBusRoutesVisible && (
                      <button
                        type="button"
                        onClick={() => onToggleBusRoutesVisible(!busRoutesVisible)}
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          busRoutesVisible
                            ? 'border-sky-600/30 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Routes {busRoutesVisible ? 'on' : 'off'}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Clean 5-tab switcher */}
            <div className="grid grid-cols-5 gap-0.5 rounded-[10px] bg-slate-200/60 p-[3px] text-[11px] font-medium">
              {(
                [
                  { id: 'train', label: 'Rail' },
                  { id: 'tube', label: 'Tube' },
                  { id: 'metro', label: 'Metros' },
                  { id: 'tram', label: 'GM' },
                  { id: 'bus', label: 'Bus' },
                ] as const
              ).map((tab) => {
                const active = activeLegendMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveLegendMode(tab.id);
                      if (tab.id === 'bus' && busCityTab === 'london') {
                        onEnsureLondonBusRoutesLoaded?.();
                      }
                    }}
                    className={`rounded-[7px] py-1 transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.08)] font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Rail 36 Operators — FIXED authentic brandColour swatches & checkboxes */}
            {activeLegendMode === 'train' && (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={operatorSearch}
                    onChange={(e) => setOperatorSearch(e.target.value)}
                    placeholder="Search rail operators…"
                    className="w-full rounded-xl border border-slate-200/80 bg-slate-50/70 py-1.5 pl-8.5 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none transition-colors"
                  />
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/75 bg-white">
                  {filteredOperators.map((op) => {
                    const isChecked = selectedOpSet.has(op.code);
                    const isIsolated = filterOperatorCode === op.code;
                    const activeCount = operatorActiveCounts[op.code] ?? 0;
                    const opColor = op.brandColour || op.line || '#334155';
                    return (
                      <div
                        key={op.code}
                        className={`flex items-center gap-2 px-2.5 py-1.5 transition-colors ${
                          isIsolated ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleSingleOperatorSelection(op.code)}
                          aria-label={`Toggle ${op.fullName}`}
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
                            isChecked
                              ? op.code === 'ES'
                                ? 'border-[#FACC15]'
                                : 'border-transparent text-white'
                              : 'border-slate-300 bg-white text-transparent'
                          }`}
                          style={
                            isChecked
                              ? {
                                  backgroundColor: opColor,
                                  color: op.code === 'ES' ? '#FACC15' : '#ffffff',
                                }
                              : undefined
                          }
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleIsolateOperator(op.code)}
                          className="min-w-0 flex-1 text-left leading-tight cursor-pointer"
                          title={`Isolate ${op.fullName}`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-slate-900">
                              {op.shortName}
                            </span>
                            <span
                              className={`font-mono text-[10px] shrink-0 ${
                                op.code === 'ES'
                                  ? 'rounded bg-[#0B1F4B] px-1 py-0.2 font-bold text-[#FACC15]'
                                  : 'text-slate-400'
                              }`}
                            >
                              {op.code}
                            </span>
                          </div>
                        </button>
                        <span className="font-mono text-[10.5px] font-medium text-slate-500 tabular-nums shrink-0">
                          {trainSimVisible
                            ? activeCount
                            : op.scheduledDailyServices.toLocaleString('en-GB')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* London Underground 11 Lines */}
            {activeLegendMode === 'tube' && (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white">
                <button
                  type="button"
                  onClick={() => onChangeTubeFilterLineId?.('')}
                  className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                    tubeFilterLineId === '' ? 'bg-blue-50/60 text-[#0019A8] font-semibold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>All 11 Tube lines</span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums">
                    {activeTubeCount}
                  </span>
                </button>
                {LONDON_TUBE_LINE_META.map((line) => {
                  const count = tubeLineActiveCounts[line.id] ?? 0;
                  const active = tubeFilterLineId === line.id;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onChangeTubeFilterLineId?.(active ? '' : line.id)}
                      className={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: line.color }}
                      />
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className={`text-xs truncate ${active ? 'font-semibold text-slate-950' : 'font-medium text-slate-900'}`}>
                          {line.name}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {line.summary}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] font-medium text-slate-500 tabular-nums shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* UK Metros & Trams (9 Regional Systems with 1-click City Fly-to) */}
            {activeLegendMode === 'metro' && (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white">
                <button
                  type="button"
                  onClick={() => onChangeUkMetroFilterSystemId?.('')}
                  className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                    ukMetroFilterSystemId === ''
                      ? 'bg-teal-50/70 text-teal-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>All 9 UK metro &amp; tram networks</span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums">
                    {activeUkMetroCount}
                  </span>
                </button>
                {UK_METRO_SYSTEM_META.map((sys) => {
                  const count = ukMetroSystemActiveCounts[sys.id] ?? 0;
                  const active = ukMetroFilterSystemId === sys.id;
                  return (
                    <div
                      key={sys.id}
                      className={`flex items-center gap-2 px-2.5 py-2 transition-colors ${
                        active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const next = active ? '' : sys.id;
                          onChangeUkMetroFilterSystemId?.(next);
                          if (!ukMetroSimVisible && !active) {
                            onToggleUkMetroSimVisible?.(true);
                          }
                          if (!active) onFocusUkMetroCity?.(sys.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                        title={`Focus ${sys.name} (${sys.city})`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                          style={{ backgroundColor: sys.color }}
                        />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs truncate ${
                                active ? 'font-semibold text-slate-950' : 'font-medium text-slate-900'
                              }`}
                            >
                              {sys.name}
                            </span>
                            {sys.isLoop && (
                              <span className="text-[9.5px] font-medium text-teal-700 shrink-0">
                                Loop
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {sys.summary}
                          </div>
                        </div>
                      </button>
                      <span className="font-mono text-[10.5px] font-medium text-slate-500 tabular-nums shrink-0">
                        {count}
                      </span>
                      {onFocusUkMetroCity && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!ukMetroSimVisible && !ukMetroRoutesVisible) {
                              onToggleUkMetroSimVisible?.(true);
                            }
                            onFocusUkMetroCity(sys.id);
                          }}
                          title={`Zoom to ${sys.city}`}
                          aria-label={`Zoom to ${sys.name}`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Metrolink 7 Lines */}
            {activeLegendMode === 'tram' && (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white">
                <button
                  type="button"
                  onClick={() => onChangeFilterServiceId('')}
                  className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                    filterServiceId === '' ? 'bg-pink-50/60 text-pink-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>All {tramServices.length} Metrolink lines</span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums">
                    {effectiveTotalActiveTrams}
                  </span>
                </button>
                {tramServices.map((svc) => {
                  const palette = getMetrolinkLineColor(svc.serviceCode);
                  const count = tramLineActiveCounts[svc.serviceId] ?? 0;
                  const active = filterServiceId === svc.serviceId;
                  return (
                    <button
                      key={svc.serviceId}
                      type="button"
                      onClick={() => onChangeFilterServiceId(active ? '' : svc.serviceId)}
                      className={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active ? 'bg-pink-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: palette.line }}
                      />
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className={`text-xs truncate ${active ? 'font-semibold text-slate-950' : 'font-medium text-slate-900'}`}>
                          {svc.serviceCode}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {svc.routeLongName}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] font-medium text-slate-500 tabular-nums shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Bus Networks: London Buses (TfL, 678 routes) & Greater Manchester Bee Network (601 routes) */}
            {activeLegendMode === 'bus' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      setBusCityTab('london');
                      onEnsureLondonBusRoutesLoaded?.();
                    }}
                    className={`rounded-md py-1 transition-colors cursor-pointer ${
                      busCityTab === 'london'
                        ? 'bg-white text-[#DC241F] shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    London TfL (678)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBusCityTab('gm')}
                    className={`rounded-md py-1 transition-colors cursor-pointer ${
                      busCityTab === 'gm'
                        ? 'bg-white text-sky-700 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Greater Manchester ({effectiveBusServices.length || 601})
                  </button>
                </div>

                {busCityTab === 'london' ? (
                  <div className="space-y-2">
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-2 text-[11px] text-slate-600 space-y-1">
                      <div className="flex justify-between">
                        <span>Modelled daily trips</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {londonBusDailyTrips.toLocaleString('en-GB')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Active simulated</span>
                        <span className="font-mono font-semibold text-[#DC241F] tabular-nums">
                          {activeLondonBusCount.toLocaleString('en-GB')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 pt-1 text-[10px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#DC241F]" />
                          Day/24h
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#007229]" />
                          Superloop
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#1D2951]" />
                          Night
                        </span>
                      </div>
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={londonBusSearch}
                        onChange={(e) => setLondonBusSearch(e.target.value)}
                        placeholder="Search 678 London routes (e.g. 24, SL1, N9)…"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#DC241F] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white max-h-64 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => onChangeLondonBusFilterRouteId?.('')}
                        className={`flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                          londonBusFilterRouteId === ''
                            ? 'bg-red-50/70 text-[#DC241F] font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>All 678 London Bus routes</span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums">
                          {activeLondonBusCount.toLocaleString('en-GB')}
                        </span>
                      </button>

                      {londonBusRoutes.length === 0 ? (
                        <div className="px-2.5 py-3 text-[11px] text-slate-600 space-y-2">
                          <div>Loading 678 TfL London Bus routes…</div>
                          {onToggleLondonBusSimVisible && !londonBusSimVisible && (
                            <button
                              type="button"
                              onClick={() => onToggleLondonBusSimVisible(true)}
                              className="w-full rounded-md bg-[#DC241F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#b91c1c] transition-colors cursor-pointer"
                            >
                              Start London Buses simulation
                            </button>
                          )}
                        </div>
                      ) : (
                        filteredLondonBusRoutes.map((r) => {
                          const active = londonBusFilterRouteId === r.id;
                          const count = londonBusRouteActiveCounts[r.id] ?? 0;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                onChangeLondonBusFilterRouteId?.(active ? '' : r.id);
                                if (!londonBusSimVisible && !londonBusRoutesVisible && !active) {
                                  onToggleLondonBusSimVisible?.(true);
                                }
                              }}
                              className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                                active ? 'bg-red-50/70' : 'hover:bg-slate-50'
                              }`}
                            >
                              <span
                                className="inline-flex h-5 min-w-[2.1rem] shrink-0 items-center justify-center rounded px-1 font-mono text-[10px] font-bold text-white"
                                style={{ backgroundColor: r.color }}
                              >
                                {r.name}
                              </span>
                              <div className="min-w-0 flex-1 leading-tight">
                                <div className="text-[11px] font-medium text-slate-900 truncate">
                                  {r.originName} → {r.destinationName}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {LONDON_BUS_CATEGORY_META[r.category].label} · {r.lengthKm} km
                                </div>
                              </div>
                              <span className="font-mono text-[10.5px] font-medium text-slate-500 tabular-nums shrink-0">
                                {count}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <select
                      value={filterServiceId}
                      onChange={(e) => onChangeFilterServiceId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none cursor-pointer"
                    >
                      <option value="">All scheduled GM bus services ({effectiveBusServices.length})</option>
                      {effectiveBusServices.map((svc) => (
                        <option key={svc.serviceId} value={svc.serviceId}>
                          {svc.mode === 'bus'
                            ? `Bus ${svc.serviceCode} · ${svc.routeLongName}`
                            : `${svc.serviceCode} · ${svc.routeLongName}`}
                        </option>
                      ))}
                    </select>

                    {schedule && (
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-2 text-[11px] text-slate-600 space-y-1">
                        <div className="flex justify-between">
                          <span>Daily GM bus trips</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {schedule.summary.busTrips.toLocaleString('en-GB')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Active simulated</span>
                          <span className="font-mono font-semibold text-sky-700 tabular-nums">
                            {activeBusCount.toLocaleString('en-GB')}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Crisp minimal footer */}
        <div className="shrink-0 border-t border-slate-200/80 bg-white px-4 py-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="truncate">Scheduled timetable simulation</span>
          <span className="text-[10.5px] text-slate-400 shrink-0">
            Not live GPS
          </span>
        </div>
      </aside>
    </>
  );
};
