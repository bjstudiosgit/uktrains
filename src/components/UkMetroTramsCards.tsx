import React from 'react';
import { Crosshair, MapPin, TramFront, X } from 'lucide-react';
import {
  formatUkMetroTimeSec,
  UK_METRO_SYSTEM_META_MAP,
  type SimulatedUkMetroVehicle,
  type UkMetroLineRecord,
  type UkMetroStationRecord,
} from '../lib/ukMetroTramsClient';

export interface UkMetroStationCardProps {
  station: UkMetroStationRecord;
  linesById?: ReadonlyMap<string, UkMetroLineRecord>;
  onClose: () => void;
  onFocus?: (lat: number, lng: number) => void;
}

export const UkMetroStationCard: React.FC<UkMetroStationCardProps> = ({
  station,
  linesById,
  onClose,
  onFocus,
}) => {
  const sys = UK_METRO_SYSTEM_META_MAP[station.systemId];

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 border-b border-slate-100">
        <div className="min-w-0 flex items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
            style={{ backgroundColor: sys?.color || '#0F172A' }}
          >
            <TramFront className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-slate-900">{station.name}</h3>
            <p className="truncate text-[10.5px] text-slate-500">
              {sys?.name || station.systemId} · {sys?.city}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onFocus && (
            <button
              type="button"
              onClick={() => onFocus(station.lat, station.lng)}
              title="Centre map on stop"
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close station details"
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="px-3.5 py-2.5 space-y-2 text-[11px]">
        <div className="flex flex-wrap gap-1">
          {station.lines.map((lid) => {
            const line = linesById?.get(lid);
            const color = line?.color || sys?.color || '#334155';
            const textColor = line?.textColor || sys?.textColor || '#FFFFFF';
            return (
              <span
                key={lid}
                className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: color, color: textColor }}
              >
                {line?.shortName || lid}
              </span>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1 text-[10.5px] text-slate-600">
          <div>
            <span className="text-slate-400 block text-[9.5px]">Operator</span>
            <span className="font-medium text-slate-800">{sys?.operator || 'Regional'}</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[9.5px]">NaPTAN ID</span>
            <span className="font-mono text-slate-800">{station.naptanId}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono">
          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            {station.lat.toFixed(5)}, {station.lng.toFixed(5)}
          </span>
        </div>
      </div>
    </div>
  );
};

export interface UkMetroVehicleCardProps {
  vehicle: SimulatedUkMetroVehicle;
  onClose: () => void;
  onFocus?: (lat: number, lng: number) => void;
}

export const UkMetroVehicleCard: React.FC<UkMetroVehicleCardProps> = ({
  vehicle,
  onClose,
  onFocus,
}) => {
  const pct = Math.round(vehicle.progress * 100);
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-start justify-between gap-2 px-3 py-2 border-b border-slate-100">
        <div className="min-w-0 flex items-center gap-2">
          <span
            className="h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: vehicle.color }}
          />
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-slate-900">
              {vehicle.systemName} · {vehicle.lineShortName}
            </h3>
            <p className="truncate text-[10.5px] text-slate-500">
              {vehicle.originName} → {vehicle.destinationName}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onFocus && (
            <button
              type="button"
              onClick={() => onFocus(vehicle.lat, vehicle.lng)}
              title="Follow on map"
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close service details"
            className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="px-3 py-2 space-y-2 text-[11px]">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="text-slate-500">
            {vehicle.status === 'at_stop' ? 'At stop' : 'Next stop'}:{' '}
            <strong className="font-semibold text-slate-900">
              {vehicle.status === 'at_stop' ? vehicle.currentStopName : vehicle.nextStopName}
            </strong>
          </span>
          <span className="font-mono text-[10px] font-semibold text-slate-700 tabular-nums">
            {formatUkMetroTimeSec(vehicle.depSec)} – {formatUkMetroTimeSec(vehicle.arrSec)}
          </span>
        </div>

        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{ width: `${pct}%`, backgroundColor: vehicle.color }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
            <span>
              Stop {vehicle.currentStopIdx + 1} of {vehicle.stopNames.length}
            </span>
            <span>{pct}% complete</span>
          </div>
        </div>
      </div>
    </div>
  );
};
