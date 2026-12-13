import React from 'react';
import { AlertTriangle, Clock, Loader2, MapPin } from 'lucide-react';
import type {
  AccessHeatmapResponse,
  AccessPlaceOption,
} from '../lib/transitAccessTypes';
import {
  formatUkDateShort,
  getUkTimezoneAbbr,
} from '../lib/timetableSimulation';

export interface PublicTransportAccessControlsProps {
  place: AccessPlaceOption;
  date: string;
  onChangeDate: (next: string) => void;
  departureTimeSec: number;
  onChangeDepartureTimeSec: (nextSec: number) => void;
  heatmap: AccessHeatmapResponse | null;
  loading: boolean;
  error: string | null;
}

function formatClockHHMM(sec: number): string {
  const clamped = Math.max(0, Math.min(86340, Math.floor(sec)));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const PublicTransportAccessControls: React.FC<PublicTransportAccessControlsProps> = ({
  place,
  date,
  onChangeDate,
  departureTimeSec,
  onChangeDepartureTimeSec,
  heatmap,
  loading,
  error,
}) => {
  const tzAbbr = getUkTimezoneAbbr(date);
  const timeInputValue = formatClockHHMM(departureTimeSec);

  const handleTimeInput = (val: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(val);
    if (!m) return;
    const sec = Number(m[1]) * 3600 + Number(m[2]) * 60;
    onChangeDepartureTimeSec(Math.max(0, Math.min(86340, sec)));
  };

  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 space-y-2.5">
      {/* Active clicked map point */}
      <div className="flex items-start gap-2 rounded-md border border-teal-200/80 bg-white px-2.5 py-1.5">
        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[11px] font-semibold text-slate-900">
            {place.label}
          </div>
          <div className="text-[10px] text-slate-500">
            Click anywhere on the map to update heat map
          </div>
        </div>
      </div>

      {/* Day & Time controls */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="access-date-input"
            className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-600"
          >
            <Clock className="h-3 w-3 text-teal-700" aria-hidden="true" />
            <span>Day &amp; time</span>
          </label>
          <span className="font-mono text-[10px] font-semibold text-slate-700 tabular-nums">
            {formatUkDateShort(date)} · {timeInputValue} {tzAbbr}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <input
            id="access-date-input"
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value) onChangeDate(e.target.value);
            }}
            aria-label="Travel day"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
          />
          <input
            id="access-time-input"
            type="time"
            value={timeInputValue}
            onChange={(e) => handleTimeInput(e.target.value)}
            aria-label="Travel time"
            className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <input
          type="range"
          min={0}
          max={86100}
          step={300}
          value={Math.min(86100, Math.floor(departureTimeSec / 300) * 300)}
          onChange={(e) => onChangeDepartureTimeSec(Number(e.target.value))}
          aria-label="Travel time slider"
          className="h-1.5 w-full cursor-pointer accent-teal-700"
        />
      </div>

      {/* Loading / Error status */}
      {loading && (
        <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] text-slate-700">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" aria-hidden="true" />
          <span>Calculating travel-time heat map…</span>
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-900"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && heatmap && heatmap.dataStatus !== 'ok' && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-950">
          <div className="font-semibold">Timetable data unavailable for this date</div>
          {heatmap.dataStatusMessage && (
            <div className="mt-0.5 text-[10px]">{heatmap.dataStatusMessage}</div>
          )}
        </div>
      )}
    </div>
  );
};
