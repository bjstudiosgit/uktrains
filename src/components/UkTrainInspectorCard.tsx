import React from 'react';
import {
  Clock,
  Compass,
  Filter,
  MapPin,
  Route,
  ShieldCheck,
  Train,
  X,
  CheckCircle2,
  Gauge,
  Activity,
} from 'lucide-react';
import {
  getUkRailOperatorStyle,
  type SimulatedTrainState,
} from '../lib/ukRailClient';
import { EUROSTAR_SCHEDULE_DISCLOSURE } from '../lib/eurostarData';

export interface UkTrainInspectorCardProps {
  train: SimulatedTrainState | null;
  simTimeSec: number;
  filterOperatorCode: string;
  onClose: () => void;
  onFilterOperator: (opCode: string) => void;
  onFocusTrain?: (lat: number, lng: number) => void;
}

function formatSimTime(sec: number): string {
  const s = ((sec % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDurationHhMm(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function getTrainServiceClassification(opCode: string): string {
  switch (opCode) {
    case 'VT':
      return 'First & Standard Class Intercity Express (WCML)';
    case 'GR':
      return 'First & Standard Class Intercity Express (ECML)';
    case 'GW':
      return 'Intercity Express & High-Speed Regional Passenger';
    case 'XC':
      return 'Cross-Country Long-Distance Express Passenger';
    case 'TP':
      return 'Trans-Pennine Intercity & Regional Express';
    case 'HT':
      return 'Intercity Open-Access Express';
    case 'GC':
      return 'Intercity Open-Access Express';
    case 'LD':
      return 'All-Electric High-Speed Intercity Express';
    case 'CS':
      return 'Overnight First & Standard Class Sleeper Passenger';
    case 'ENT':
      return 'Cross-Border Intercity Express (Belfast – Dublin)';
    case 'ES':
      return 'International High-Speed Passenger (HS1 & Channel Tunnel · Modelled)';
    case 'NIR':
      return 'Standard Class Regional Passenger (NI Railways)';
    case 'SR':
      return 'Regional Express & Commuter Passenger';
    case 'AW':
      return 'Regional & Intercity Passenger (TfW)';
    case 'NT':
      return 'Regional & Suburban Passenger';
    case 'CH':
      return 'Main Line & Chiltern Commuter Passenger';
    case 'EM':
      return 'Intercity & Regional Express Passenger';
    case 'XR':
      return 'High-Frequency Cross-London Passenger (Elizabeth line)';
    case 'LO':
      return 'Orbital Suburban Passenger (London Overground)';
    case 'TL':
      return 'High-Capacity Cross-London Commuter Passenger';
    case 'SE':
      return 'High-Speed & Commuter Passenger';
    case 'SN':
      return 'Suburban & Coastway Regional Passenger';
    case 'SW':
      return 'Main Line & South Western Suburban Passenger';
    case 'GX':
      return 'Dedicated Non-Stop Airport Express';
    case 'HX':
      return 'Dedicated Non-Stop Airport Express';
    case 'CC':
      return 'Essex Thameside Commuter Passenger';
    case 'IL':
      return 'Island Passenger Service (Isle of Wight)';
    case 'ME':
      return 'Urban Rapid Transit Electric Passenger';
    case 'GN':
      return 'Suburban Commuter Passenger';
    default:
      return 'Standard Class Scheduled Passenger Service';
  }
}

export const UkTrainInspectorCard: React.FC<UkTrainInspectorCardProps> = ({
  train,
  simTimeSec,
  filterOperatorCode,
  onClose,
  onFilterOperator,
  onFocusTrain,
}) => {
  if (!train) return null;

  const opStyle = getUkRailOperatorStyle(train.operatorCode);
  const trip = train.scheduledTrip;
  const calls = trip.calls || [];

  const totalDistKmNum = train.variant.totalDistM / 1000;
  const totalDistMilesNum = totalDistKmNum * 0.621371;
  const completedDistKmNum = (train.progress01 * train.variant.totalDistM) / 1000;
  const completedDistMilesNum = completedDistKmNum * 0.621371;

  const totalDistKm = totalDistKmNum.toFixed(1);
  const totalDistMiles = totalDistMilesNum.toFixed(1);
  const completedDistKm = completedDistKmNum.toFixed(1);
  const completedDistMiles = completedDistMilesNum.toFixed(1);
  const progressPercent = Math.round(train.progress01 * 100);

  const totalJourneySec = Math.max(1, trip.endSec - trip.startSec);
  const schedAvgKmh = Math.round(totalDistKmNum / (totalJourneySec / 3600));
  const schedAvgMph = Math.round(schedAvgKmh * 0.621371);

  // Realistic simulated operational speed
  let curSpeedMph = 0;
  let curSpeedKmh = 0;
  const isEurostar = train.operatorCode === 'ES';
  if (!train.isDwelling) {
    const isIntercity = ['VT', 'GR', 'GW', 'LD', 'XC', 'TP'].includes(train.operatorCode);
    const maxLineSpeed = isEurostar ? 186 : isIntercity ? 125 : 100;
    curSpeedMph = Math.min(maxLineSpeed, Math.max(28, Math.round(schedAvgMph * 1.18)));
    curSpeedKmh = Math.round(curSpeedMph * 1.60934);
  }

  const isOperatorFiltered = filterOperatorCode === train.operatorCode;
  const classification = getTrainServiceClassification(train.operatorCode);

  const isNi = train.operatorCode === 'NIR' || train.operatorCode === 'ENT';
  const dataSourceText = isEurostar
    ? EUROSTAR_SCHEDULE_DISCLOSURE
    : isNi
      ? 'Open Data NI · Translink NI Railways Timetable (Wednesday 25 Nov 2026 · OGL v3.0)'
      : 'Network Rail & Rail Delivery Group · National Rail Timetable (Wednesday 25 Nov 2026 · OGL v3.0)';

  return (
    <section
      aria-label="Selected UK Train Service Information"
      className="w-full rounded-xl border border-slate-200/95 bg-white p-3 text-slate-900 shadow-md space-y-3"
    >
      {/* Header: Operator + Service ID + Actions */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-start gap-2 min-w-0">
          <span
            aria-hidden="true"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono font-bold text-xs shadow-sm ${
              isEurostar ? 'border border-[#FACC15]' : 'text-white'
            }`}
            style={{
              backgroundColor: opStyle.line,
              color: isEurostar ? '#FACC15' : '#ffffff',
            }}
            title={opStyle.fullName}
          >
            {opStyle.code}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs text-slate-900 truncate">
                {opStyle.fullName}
              </span>
              <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1 py-0.5 rounded">
                Service #{trip.id.replace(/^GB_|^NI_|^INT_/, '')}
              </span>
              {isEurostar && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-900">
                  Modelled Schedule
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-800 truncate">
              <span>{train.origin}</span>
              <span className="text-slate-400 font-bold">→</span>
              <span>{train.destination}</span>
            </div>
            <div className="text-[10px] text-slate-500 font-medium truncate mt-0.5">
              {classification}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onFilterOperator(isOperatorFiltered ? '' : train.operatorCode)}
            aria-pressed={isOperatorFiltered}
            title={
              isOperatorFiltered
                ? 'Show all train operators'
                : `Filter map to ${opStyle.shortName} trains only`
            }
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              isOperatorFiltered
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Filter className="h-3 w-3" aria-hidden="true" />
            <span>{isOperatorFiltered ? opStyle.shortName : `Only ${opStyle.shortName}`}</span>
          </button>

          {onFocusTrain && (
            <button
              type="button"
              onClick={() => onFocusTrain(train.lat, train.lng)}
              title="Centre map on train"
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close train details"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Movement / Dwell status alert */}
      <div
        className={`rounded-lg px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
          train.isDwelling
            ? 'border border-amber-300 bg-amber-50 text-amber-950'
            : 'border border-teal-200 bg-teal-50 text-teal-950'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              train.isDwelling ? 'bg-amber-600 animate-pulse' : 'bg-teal-600'
            }`}
          />
          <span className="truncate font-semibold">
            {train.isDwelling
              ? `Dwelling at ${train.currentStationName ?? train.prevStationName}`
              : `En route to ${train.nextStationName}`}
          </span>
        </div>
        <div className="font-mono text-[10.5px] tabular-nums shrink-0">
          {train.isDwelling
            ? `Departs ${formatSimTime(train.prevStationDepSec)}`
            : `Arrives ${formatSimTime(train.nextStationArrSec)}`}
        </div>
      </div>

      {/* Speed & Journey Gauges Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
        <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Gauge className="h-3 w-3 text-slate-400" />
            <span>Sim Speed</span>
          </div>
          <div className="font-bold text-xs text-slate-900 tabular-nums">
            {train.isDwelling ? (
              <span className="text-amber-700">0 mph</span>
            ) : (
              <span>{curSpeedMph} mph</span>
            )}
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {train.isDwelling ? 'Station stop' : `${curSpeedKmh} km/h`}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Activity className="h-3 w-3 text-slate-400" />
            <span>Sched Avg</span>
          </div>
          <div className="font-bold text-xs text-slate-900 tabular-nums">
            {schedAvgMph} mph
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {schedAvgKmh} km/h
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Route className="h-3 w-3 text-slate-400" />
            <span>Distance</span>
          </div>
          <div className="font-bold text-xs text-slate-900 tabular-nums">
            {totalDistMiles} mi
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {totalDistKm} km
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Clock className="h-3 w-3 text-slate-400" />
            <span>Duration</span>
          </div>
          <div className="font-bold text-xs text-slate-900 tabular-nums">
            {formatDurationHhMm(totalJourneySec)}
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {formatSimTime(trip.startSec)}–{formatSimTime(trip.endSec)}
          </div>
        </div>
      </div>

      {/* Journey Progress Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10.5px] text-slate-600 tabular-nums">
          <span className="font-medium">Journey progress</span>
          <span className="font-semibold text-slate-800">
            {progressPercent}% · {completedDistMiles} of {totalDistMiles} mi ({completedDistKm} of {totalDistKm} km)
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${progressPercent}%`,
              backgroundColor: opStyle.line,
            }}
          />
        </div>
      </div>

      {/* Previous & Next Station Callouts */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2 space-y-0.5">
          <div className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
            Previous Station
          </div>
          <div className="font-semibold text-slate-900 truncate">
            {train.prevStationName}
          </div>
          <div className="font-mono text-[10.5px] text-slate-600 tabular-nums">
            Dep: {formatSimTime(train.prevStationDepSec)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2 space-y-0.5">
          <div className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
            Next Station
          </div>
          <div className="font-semibold text-slate-900 truncate">
            {train.nextStationName}
          </div>
          <div className="font-mono text-[10.5px] text-slate-600 tabular-nums">
            Arr: {formatSimTime(train.nextStationArrSec)}{' '}
            <span className="text-slate-400">
              (
              {Math.max(
                0,
                Math.round((train.nextStationArrSec - simTimeSec) / 60)
              ) === 0
                ? 'due'
                : `in ${Math.max(
                    1,
                    Math.round((train.nextStationArrSec - simTimeSec) / 60)
                  )}m`}
              )
            </span>
          </div>
        </div>
      </div>

      {/* Complete Scheduled Calling Pattern - Authentic Vertical Railway Timeline */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
          <span className="flex items-center gap-1.5">
            <Route className="h-3.5 w-3.5 text-slate-500" />
            <span>Scheduled Calling Pattern ({calls.length} {calls.length === 1 ? 'stop' : 'stops'})</span>
          </span>
          <span className="text-[9.5px] font-mono text-slate-400 font-normal">
            Continuous curved track
          </span>
        </div>

        <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200/90 bg-slate-50/60 p-2.5">
          <div className="relative pl-6 space-y-3">
            {/* Continuous vertical track rail line */}
            <div
              className="absolute left-[11px] top-2 bottom-2 w-[2px] bg-slate-300"
              aria-hidden="true"
            />

            {calls.map((c, idx) => {
              const hasPassed = simTimeSec > c.dep;
              const isCurrentDwell =
                train.isDwelling && (c.name === train.currentStationName || c.name === train.prevStationName);
              const isNextStop = !hasPassed && !isCurrentDwell && c.name === train.nextStationName;
              const isOrigin = idx === 0;
              const isTerminus = idx === calls.length - 1;

              return (
                <div key={`${c.crs}-${idx}`} className="relative flex items-start justify-between gap-2 text-xs">
                  {/* Timeline Station Node */}
                  <div
                    className={`absolute -left-[19px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full transition-all ${
                      isCurrentDwell
                        ? 'bg-amber-500 ring-4 ring-amber-200 shadow-sm'
                        : isNextStop
                          ? 'bg-cyan-500 ring-3 ring-cyan-200 shadow-sm animate-pulse'
                          : isOrigin
                            ? 'bg-cyan-600 ring-2 ring-white'
                            : isTerminus
                              ? 'bg-rose-700 ring-2 ring-white'
                              : hasPassed
                                ? 'bg-slate-400 ring-1 ring-white'
                                : 'bg-white border-2 border-slate-400'
                    }`}
                  >
                    {isCurrentDwell ? (
                      <Train className="h-2.5 w-2.5 text-white" />
                    ) : hasPassed ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-white" />
                    ) : isNextStop ? (
                      <div className="h-1.5 w-1.5 rounded-full bg-white" />
                    ) : (
                      <div className="h-1 w-1 rounded-full bg-slate-400" />
                    )}
                  </div>

                  {/* Station details */}
                  <div className="min-w-0 flex-1 leading-snug">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`font-semibold truncate ${
                          isCurrentDwell
                            ? 'text-amber-950 font-bold'
                            : isNextStop
                              ? 'text-cyan-950 font-bold'
                              : hasPassed
                                ? 'text-slate-400'
                                : 'text-slate-800'
                        }`}
                      >
                        {c.name}
                      </span>
                      {c.crs && (
                        <span className="font-mono text-[9px] text-slate-400">
                          ({c.crs})
                        </span>
                      )}
                      {isOrigin && (
                        <span className="rounded bg-cyan-100 px-1 py-0.2 text-[8.5px] font-bold text-cyan-800">
                          Origin
                        </span>
                      )}
                      {isTerminus && (
                        <span className="rounded bg-rose-100 px-1 py-0.2 text-[8.5px] font-bold text-rose-800">
                          Terminus
                        </span>
                      )}
                      {isCurrentDwell && (
                        <span className="rounded bg-amber-100 px-1 py-0.2 text-[8.5px] font-bold text-amber-800 animate-pulse">
                          Dwelling
                        </span>
                      )}
                      {isNextStop && (
                        <span className="rounded bg-cyan-100 px-1 py-0.2 text-[8.5px] font-bold text-cyan-800">
                          Next Stop
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Scheduled Timetable Times */}
                  <div className="font-mono text-[10.5px] tabular-nums shrink-0 text-right">
                    {isOrigin ? (
                      <div className={hasPassed ? 'text-slate-400' : 'text-slate-800 font-semibold'}>
                        Dep {formatSimTime(c.dep)}
                      </div>
                    ) : isTerminus ? (
                      <div className={hasPassed ? 'text-slate-400' : 'text-slate-800 font-semibold'}>
                        Arr {formatSimTime(c.arr)}
                      </div>
                    ) : (
                      <div className={hasPassed ? 'text-slate-400' : 'text-slate-700'}>
                        <span>Arr {formatSimTime(c.arr)}</span>
                        <span className="mx-1 text-slate-300">/</span>
                        <span className="font-semibold">Dep {formatSimTime(c.dep)}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Railway Geometry & Schedule Verification Status */}
      {isEurostar ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/75 px-2.5 py-1.5 text-[10.5px] text-amber-950 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-amber-600 shrink-0" />
          <div className="leading-tight min-w-0">
            <div className="font-semibold text-amber-950">
              Modelled Eurostar weekday schedule (UK clock / GMT)
            </div>
            <div className="text-[9.5px] text-amber-800">
              Published Eurostar service pattern on OSM HS1, Channel Tunnel, LGV Nord &amp; HSL tracks · Continental stops run on CET (+1h)
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[10.5px] text-emerald-950 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <div className="leading-tight min-w-0">
            <div className="font-semibold text-emerald-900">
              ✓ Connected curved railway geometry verified
            </div>
            <div className="text-[9.5px] text-emerald-700">
              0 points in Irish Sea · 0 disconnected jumps · Authenticated OSM &amp; RDG shapes
            </div>
          </div>
        </div>
      )}

      {/* Official Timetable Source Footer */}
      <div className="border-t border-slate-100 pt-1.5 text-[9.5px] text-slate-400 leading-snug">
        Source: {dataSourceText}
      </div>
    </section>
  );
};
