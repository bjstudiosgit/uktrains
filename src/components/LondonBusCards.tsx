import React from 'react';
import { Bus, Crosshair, Filter, MapPin, X } from 'lucide-react';
import {
  LONDON_BUS_CATEGORY_META,
  type LondonBusStopRecord,
  type SimulatedLondonBusState,
} from '../lib/londonBusClient';

export const LondonBusRoundelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.2" fill="none" stroke="#DC241F" strokeWidth="3.4" />
    <rect x="1.5" y="10.1" width="21" height="3.8" rx="1" fill="#DC241F" />
  </svg>
);

function formatSecHHMM(sec: number): string {
  const norm = ((Math.floor(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface LondonBusStopCardProps {
  stop: LondonBusStopRecord;
  activeFilterRouteId: string;
  onFilterRoute: (routeId: string) => void;
  onZoomToStop: (lat: number, lng: number) => void;
  onClose: () => void;
}

export const LondonBusStopCard: React.FC<LondonBusStopCardProps> = ({
  stop,
  activeFilterRouteId,
  onFilterRoute,
  onZoomToStop,
  onClose,
}) => {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border-b border-slate-100">
        <div className="flex items-start gap-2 min-w-0">
          <LondonBusRoundelIcon className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-slate-900 truncate leading-tight">
              {stop.name}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              London Buses · TfL Stop · NaPTAN {stop.id}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
          aria-label="Close London bus stop details"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-3 space-y-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Routes Serving This Stop ({stop.routes.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {stop.routes.map((rId) => {
              const isSelected = activeFilterRouteId === rId;
              const isSuperloop = /^SL\d+/i.test(rId);
              const isNight = /^N\d+/i.test(rId);
              const bg = isSuperloop ? '#007229' : isNight ? '#1D2951' : '#DC241F';
              return (
                <button
                  key={rId}
                  type="button"
                  onClick={() => onFilterRoute(isSelected ? '' : rId)}
                  style={{ backgroundColor: bg, color: '#ffffff' }}
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold tabular-nums transition-opacity cursor-pointer ${
                    isSelected ? 'ring-2 ring-cyan-500 ring-offset-1' : 'hover:opacity-90'
                  }`}
                  title={isSelected ? 'Clear route filter' : `Filter map to London Bus ${rId}`}
                >
                  {rId}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
          <span className="text-[10px] text-slate-400 tabular-nums">
            {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
          </span>
          <button
            type="button"
            onClick={() => onZoomToStop(stop.lat, stop.lng)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <MapPin className="w-3 h-3" />
            Zoom to stop
          </button>
        </div>
      </div>
    </div>
  );
};

export interface LondonBusVehicleCardProps {
  bus: SimulatedLondonBusState;
  activeFilterRouteId: string;
  onFilterRoute: (routeId: string) => void;
  onCentreOnBus: (lat: number, lng: number) => void;
  onClose: () => void;
}

export const LondonBusVehicleCard: React.FC<LondonBusVehicleCardProps> = ({
  bus,
  activeFilterRouteId,
  onFilterRoute,
  onCentreOnBus,
  onClose,
}) => {
  const isFiltered = activeFilterRouteId === bus.routeId;
  const pct = Math.round(bus.progress01 * 100);
  const catMeta = LONDON_BUS_CATEGORY_META[bus.category];

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div
        className="flex items-start justify-between gap-2 px-3.5 py-2.5 text-white"
        style={{ backgroundColor: bus.color }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider opacity-90">
            <Bus className="w-3 h-3 shrink-0" />
            <span>London Buses · {catMeta.label}</span>
          </div>
          <div className="text-[15px] font-extrabold leading-snug mt-0.5 truncate">
            Route {bus.routeName}
          </div>
          <div className="text-[11px] opacity-95 truncate">
            {bus.originName} → {bus.destinationName}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md opacity-85 hover:opacity-100 hover:bg-black/15 transition-colors cursor-pointer"
          aria-label="Close London bus inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {bus.isDwelling ? 'At Bus Stop' : 'Next Stop'}
            </div>
            <div className="text-[12px] font-bold text-slate-900 truncate mt-0.5">
              {bus.isDwelling && bus.currentStopName ? bus.currentStopName : bus.nextStopName}
            </div>
            <div className="text-[10px] text-slate-500 truncate mt-0.5">
              {bus.isDwelling ? 'Boarding passengers' : `From ${bus.prevStopName}`}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Modelled Run
            </div>
            <div className="text-[12px] font-bold text-slate-900 tabular-nums mt-0.5">
              {formatSecHHMM(bus.startSec)} – {formatSecHHMM(bus.endSec)}
            </div>
            <div className="text-[10px] text-slate-500 tabular-nums mt-0.5">
              {bus.stopCount} stops · {pct}% complete
            </div>
          </div>
        </div>

        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-150"
            style={{ width: `${pct}%`, backgroundColor: bus.color }}
          />
        </div>

        <div className="text-[10px] text-slate-500 bg-slate-50 border border-slate-100 rounded-md px-2.5 py-1.5">
          Modelled weekday timetable simulation on official TfL stop sequences &amp; OSM London streets (not live GPS).
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCentreOnBus(bus.lat, bus.lng)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Centre on bus
          </button>
          <button
            type="button"
            onClick={() => onFilterRoute(isFiltered ? '' : bus.routeId)}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              isFiltered
                ? 'border-cyan-500 bg-cyan-50 text-cyan-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            {isFiltered ? 'Show all routes' : `Route ${bus.routeName} only`}
          </button>
        </div>
      </div>
    </div>
  );
};
