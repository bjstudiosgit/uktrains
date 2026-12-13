import React, { useMemo } from 'react';
import { Crosshair, Filter, MapPin, Navigation, X } from 'lucide-react';
import {
  formatTubeTimeSec,
  getUpcomingTubeDepartures,
  LONDON_TUBE_LINE_META_MAP,
  type PreparedLondonTubeEngine,
  type SimulatedTubeTrainState,
  type TubeLineId,
  type TubeStationRecord,
} from '../lib/londonTubeClient';

export const TubeRoundelIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.2" fill="none" stroke="#DC241F" strokeWidth="3.4" />
    <rect x="1.5" y="10.1" width="21" height="3.8" rx="1" fill="#0019A8" />
  </svg>
);

export interface TubeStationCardProps {
  station: TubeStationRecord;
  engine: PreparedLondonTubeEngine | null;
  simTimeSec: number;
  activeFilterLineId: TubeLineId | '';
  onFilterLine: (lineId: TubeLineId | '') => void;
  onZoomToStation: (lat: number, lng: number) => void;
  onClose: () => void;
}

export const TubeStationCard: React.FC<TubeStationCardProps> = ({
  station,
  engine,
  simTimeSec,
  activeFilterLineId,
  onFilterLine,
  onZoomToStation,
  onClose,
}) => {
  const departures = useMemo(() => {
    if (!engine) return [];
    return getUpcomingTubeDepartures(engine, station.id, simTimeSec, 8);
  }, [engine, station.id, simTimeSec]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border-b border-slate-100">
        <div className="flex items-start gap-2 min-w-0">
          <TubeRoundelIcon className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-slate-900 truncate leading-tight">
              {station.name}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              London Underground{station.zone ? ` · Zone ${station.zone}` : ''}
              {station.isInterchange ? ' · Interchange' : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
          aria-label="Close station details"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-3 space-y-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Lines Served ({station.lines.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {station.lines.map((lid) => {
              const meta = LONDON_TUBE_LINE_META_MAP[lid];
              if (!meta) return null;
              const isSelected = activeFilterLineId === lid;
              return (
                <button
                  key={lid}
                  type="button"
                  onClick={() => onFilterLine(isSelected ? '' : lid)}
                  style={{
                    backgroundColor: meta.color,
                    color: meta.textColor,
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-opacity cursor-pointer ${
                    isSelected ? 'ring-2 ring-cyan-500 ring-offset-1' : 'hover:opacity-90'
                  }`}
                  title={isSelected ? 'Clear line filter' : `Filter map to ${meta.name} line`}
                >
                  {meta.name}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Scheduled Departures ({formatTubeTimeSec(simTimeSec)})
            </span>
          </div>
          {departures.length > 0 ? (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/50">
              {departures.map((dep, idx) => {
                const meta = LONDON_TUBE_LINE_META_MAP[dep.lineId];
                return (
                  <div
                    key={`${dep.tripId}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                        style={{ backgroundColor: meta?.color ?? '#DC241F' }}
                      />
                      <span className="font-medium text-slate-800 truncate">
                        {dep.destinationName}
                      </span>
                    </div>
                    <div className="shrink-0 tabular-nums text-right">
                      <span className="font-semibold text-slate-900">
                        {formatTubeTimeSec(dep.depSec)}
                      </span>
                      <span className="ml-1.5 text-[10px] text-slate-500">
                        {dep.inMin === 0 ? 'Due' : `${dep.inMin}m`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Enable Tube simulation to browse scheduled weekday platform departures at {station.name}.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
          <span className="text-[10px] text-slate-400 tabular-nums">
            {station.lat.toFixed(4)}, {station.lng.toFixed(4)}
          </span>
          <button
            type="button"
            onClick={() => onZoomToStation(station.lat, station.lng)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <MapPin className="w-3 h-3" />
            Zoom to station
          </button>
        </div>
      </div>
    </div>
  );
};

export interface TubeTrainInspectorCardProps {
  train: SimulatedTubeTrainState;
  simTimeSec: number;
  activeFilterLineId: TubeLineId | '';
  onFilterLine: (lineId: TubeLineId | '') => void;
  onCentreOnTrain: (lat: number, lng: number) => void;
  onClose: () => void;
}

export const TubeTrainInspectorCard: React.FC<TubeTrainInspectorCardProps> = ({
  train,
  simTimeSec,
  activeFilterLineId,
  onFilterLine,
  onCentreOnTrain,
  onClose,
}) => {
  const isFilteredToLine = activeFilterLineId === train.lineId;
  const pct = Math.round(train.progress01 * 100);

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div
        className="flex items-start justify-between gap-2 px-3.5 py-2.5"
        style={{ backgroundColor: train.color, color: train.textColor }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider opacity-85">
              London Underground
            </span>
          </div>
          <div className="text-[14px] font-bold leading-snug mt-0.5 truncate">
            {train.lineName} line
          </div>
          <div className="text-[11px] opacity-90 truncate">
            {train.originName} → {train.destinationName}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md opacity-80 hover:opacity-100 hover:bg-black/15 transition-colors cursor-pointer"
          aria-label="Close Tube train inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {train.isDwelling ? 'At Platform' : 'Next Station'}
            </div>
            <div className="text-[12px] font-bold text-slate-900 truncate mt-0.5">
              {train.isDwelling ? train.currentStationName : train.nextStationName}
            </div>
            <div className="text-[10px] text-slate-500 tabular-nums mt-0.5">
              {train.isDwelling
                ? 'Boarding passengers'
                : `Due ${formatTubeTimeSec(train.nextStopArrivalSec)}`}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Scheduled Run
            </div>
            <div className="text-[12px] font-bold text-slate-900 tabular-nums mt-0.5">
              {formatTubeTimeSec(train.startSec)} – {formatTubeTimeSec(train.endSec)}
            </div>
            <div className="text-[10px] text-slate-500 tabular-nums mt-0.5">
              Stop {train.stopIndex + 1} of {train.totalStops} · {pct}%
            </div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-150"
            style={{ width: `${pct}%`, backgroundColor: train.color }}
          />
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCentreOnTrain(train.lat, train.lng)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Centre on train
          </button>
          <button
            type="button"
            onClick={() => onFilterLine(isFilteredToLine ? '' : train.lineId)}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              isFilteredToLine
                ? 'border-cyan-500 bg-cyan-50 text-cyan-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            {isFilteredToLine ? 'Show all lines' : `${train.lineName} only`}
          </button>
        </div>

        {/* Calling Points */}
        {train.callingPoints.length > 0 && (
          <div>
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              <span className="inline-flex items-center gap-1">
                <Navigation className="w-3 h-3" />
                Calling Stations ({train.callingPoints.length})
              </span>
              <span className="tabular-nums">{formatTubeTimeSec(simTimeSec)}</span>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
              {train.callingPoints.map((cp, idx) => {
                const isNext = !train.isDwelling && cp.stationName === train.nextStationName;
                return (
                  <div
                    key={`${cp.stationId}-${idx}`}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
                      cp.isCurrent || isNext
                        ? 'bg-amber-50/80 font-semibold text-slate-900'
                        : cp.hasPassed
                          ? 'text-slate-400'
                          : 'text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            cp.isCurrent || isNext
                              ? '#f59e0b'
                              : cp.hasPassed
                                ? '#cbd5e1'
                                : train.color,
                        }}
                      />
                      <span className="truncate">{cp.stationName}</span>
                    </div>
                    <span className="tabular-nums shrink-0 text-[10px]">
                      {formatTubeTimeSec(cp.arrSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
