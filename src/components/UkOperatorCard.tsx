import React from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  Filter,
  Layers,
  MapPin,
  Route,
  ShieldCheck,
  Train,
  X,
} from 'lucide-react';
import {
  getUkRailOperator,
  type UkRailOperatorMeta,
} from '../lib/ukRailOperators';

export interface UkOperatorCardProps {
  operatorCode: string;
  simTimeSec?: number;
  activeTrainCount?: number;
  onClose: () => void;
  onFilterSimulationToOperator?: (opCode: string) => void;
  onSelectOperatorOnly?: (opCode: string) => void;
  onFocusCorridor?: () => void;
}

export const UkOperatorCard: React.FC<UkOperatorCardProps> = ({
  operatorCode,
  simTimeSec = 0,
  activeTrainCount,
  onClose,
  onFilterSimulationToOperator,
  onSelectOperatorOnly,
  onFocusCorridor,
}) => {
  const op = getUkRailOperator(operatorCode);

  const miles = Math.round(op.uniqueCorridorKm * 0.621371);
  const isEurostar = op.code === 'ES';

  return (
    <section
      aria-label={`${op.fullName} Information`}
      className="w-full rounded-xl border border-slate-200/95 bg-white p-3 text-slate-900 shadow-md space-y-3"
      data-testid="uk-rail-operator-card"
    >
      {/* Header: Company Name, Code & Close Button */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono font-bold text-sm shadow-sm ${
              isEurostar ? 'border border-[#FACC15]' : 'text-white'
            }`}
            style={{
              backgroundColor: op.brandColour,
              color: isEurostar ? op.secondaryColour : '#ffffff',
            }}
            title={`Brand colour: ${op.brandColour}`}
          >
            {op.code}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-bold text-sm text-slate-950 truncate leading-tight">
                {op.fullName}
              </h3>
              <span className="font-mono text-[9.5px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded">
                Code: {op.code}
              </span>
            </div>
            <div className="text-[10.5px] text-slate-600 font-medium truncate mt-0.5">
              {op.serviceClassification}
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {op.parentGroup}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close operator details"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Brand Colours Swatch Strip */}
      <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5 text-[10.5px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-700">Official Brand Colours:</span>
          <div className="flex items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 font-mono text-[9.5px] px-1.5 py-0.5 rounded text-white font-bold"
              style={{ backgroundColor: op.brandColour }}
              title="Primary Brand Colour"
            >
              <span>Primary</span>
              <span className="text-[8.5px] opacity-80">{op.brandColour}</span>
            </span>
            <span
              className="inline-flex items-center gap-1 font-mono text-[9.5px] px-1.5 py-0.5 rounded text-slate-800 font-bold border border-slate-300"
              style={{ backgroundColor: op.secondaryColour }}
              title="Secondary Brand Colour"
            >
              <span>Secondary</span>
              <span className="text-[8.5px] opacity-75">{op.secondaryColour}</span>
            </span>
          </div>
        </div>
        <span className="text-[9.5px] font-medium text-slate-500">{op.category}</span>
      </div>

      {/* Key Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
        {/* Daily Services */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Train className="h-3 w-3 text-slate-400" />
            <span>Daily Services</span>
          </div>
          <div className="font-bold text-sm text-slate-900 font-mono tabular-nums">
            {op.scheduledDailyServices.toLocaleString('en-GB')}
          </div>
          <div className="text-[9.5px] text-slate-500">Representative day</div>
        </div>

        {/* Active Trains */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Clock className="h-3 w-3 text-slate-400" />
            <span>Active Trains</span>
          </div>
          <div className="font-bold text-sm text-emerald-800 font-mono tabular-nums flex items-center justify-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
            <span>{typeof activeTrainCount === 'number' ? activeTrainCount : '—'}</span>
          </div>
          <div className="text-[9.5px] text-slate-500">Simulated current</div>
        </div>

        {/* Stations Served */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <MapPin className="h-3 w-3 text-slate-400" />
            <span>Stations</span>
          </div>
          <div className="font-bold text-sm text-slate-900 font-mono tabular-nums">
            {op.stationsServed.toLocaleString('en-GB')}
          </div>
          <div className="text-[9.5px] text-slate-500">Passenger stops</div>
        </div>

        {/* Unique Corridor Length */}
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-1.5 space-y-0.5">
          <div className="text-[9.5px] text-slate-500 font-semibold uppercase tracking-wider flex items-center justify-center gap-1">
            <Route className="h-3 w-3 text-slate-400" />
            <span>Network Extent</span>
          </div>
          <div className="font-bold text-sm text-slate-900 font-mono tabular-nums">
            {op.uniqueCorridorKm.toLocaleString('en-GB')} <span className="text-[10px] font-sans font-normal text-slate-600">km</span>
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {miles.toLocaleString('en-GB')} miles
          </div>
        </div>
      </div>

      {/* Geographical Coverage */}
      <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2 text-xs space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Geographical Service Coverage
        </div>
        <div className="font-semibold text-slate-800 leading-snug">
          {op.geographicCoverage}
        </div>
      </div>

      {/* Primary Terminal Hubs */}
      {op.primaryHubs.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Primary Hubs &amp; Major Interchange Stations
          </div>
          <div className="flex flex-wrap gap-1">
            {op.primaryHubs.map((hub) => (
              <span
                key={hub}
                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-medium text-[10.5px] text-slate-800"
              >
                {hub}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Actions Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
        {onSelectOperatorOnly && (
          <button
            type="button"
            onClick={() => onSelectOperatorOnly(op.code)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer shadow-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Isolate {op.shortName} Network</span>
          </button>
        )}

        {onFilterSimulationToOperator && (
          <button
            type="button"
            onClick={() => onFilterSimulationToOperator(op.code)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shadow-2xs"
          >
            <Train className="h-3.5 w-3.5 text-rose-700" />
            <span>Filter Train Sim to {op.shortName}</span>
          </button>
        )}
      </div>

      {/* Verification & Timetable Reference */}
      {isEurostar ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/75 px-2.5 py-1.5 text-[10px] text-amber-950">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          <div className="leading-tight">
            <span className="font-semibold text-amber-950">
              Modelled International Weekday Timetable
            </span>{' '}
            · Published Eurostar 2025/2026 service pattern on OSM HS1, Channel Tunnel, LGV Nord &amp; HSL geometry (UK clock / GMT)
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[10px] text-emerald-950">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <div className="leading-tight">
            <span className="font-semibold text-emerald-900">
              Validated Timetable &amp; Network Rail Geometry
            </span>{' '}
            · Reference: Wednesday 25 November 2026 (OGL v3.0)
          </div>
        </div>
      )}
    </section>
  );
};
