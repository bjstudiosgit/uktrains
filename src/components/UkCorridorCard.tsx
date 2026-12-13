import React from 'react';
import {
  Compass,
  Layers,
  MapPin,
  Route,
  Share2,
  Train,
  X,
} from 'lucide-react';
import type { UkRailCorridorSelection } from '../lib/ukRailOperators';

export interface UkCorridorCardProps {
  corridor: UkRailCorridorSelection;
  onClose: () => void;
  onSelectOperator?: (opCode: string) => void;
}

export const UkCorridorCard: React.FC<UkCorridorCardProps> = ({
  corridor,
  onClose,
  onSelectOperator,
}) => {
  const isShared = corridor.operators.length > 1;

  return (
    <section
      aria-label="Selected Railway Corridor"
      className="w-full rounded-xl border border-slate-200/95 bg-white p-3 text-slate-900 shadow-md space-y-3"
      data-testid="uk-rail-corridor-card"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs"
          >
            {isShared ? <Share2 className="h-4 w-4" /> : <Route className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-800">
                {isShared ? `Shared Railway Corridor` : 'Railway Corridor'}
              </span>
              <span className="text-[9.5px] font-mono font-bold text-slate-500 bg-slate-100 px-1 py-0.2 rounded">
                {corridor.operators.length} {corridor.operators.length === 1 ? 'Operator' : 'Operators'}
              </span>
            </div>
            <h3 className="font-bold text-xs text-slate-900 truncate mt-0.5">
              {corridor.title}
            </h3>
            <div className="text-[10px] font-mono text-slate-400">
              {corridor.lat.toFixed(4)}, {corridor.lng.toFixed(4)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close corridor details"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Corridor Metrics Summary */}
      <div className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-2 space-y-0.5">
          <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
            Total Corridor Traffic
          </div>
          <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
            {corridor.totalDailyServices.toLocaleString('en-GB')}
          </div>
          <div className="text-[9.5px] text-slate-500">Daily scheduled services</div>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-2 space-y-0.5">
          <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
            Parallel Strands
          </div>
          <div className="font-mono text-sm font-bold text-cyan-800 tabular-nums">
            {corridor.operators.length}
          </div>
          <div className="text-[9.5px] text-slate-500">Independent TOCs</div>
        </div>
      </div>

      {/* Operators Serving this Corridor */}
      <div className="space-y-1.5">
        <div className="text-[10.5px] font-semibold text-slate-700 flex items-center justify-between">
          <span>Operating Companies Using Track</span>
          <span className="text-[9.5px] text-slate-400 font-normal">
            Multi-operator representation
          </span>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto">
          {corridor.operators.map((op) => {
            const svcCount = corridor.operatorServiceCounts[op.code] || 0;
            return (
              <div
                key={op.code}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2 transition-colors hover:bg-slate-100/70"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold text-white shadow-2xs"
                    style={{ backgroundColor: op.brandColour }}
                  >
                    {op.code}
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="font-bold text-xs text-slate-900 truncate">
                      {op.fullName}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {op.serviceClassification}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right font-mono text-[10.5px] tabular-nums font-semibold text-slate-800">
                    {svcCount.toLocaleString('en-GB')} <span className="text-[9px] text-slate-500 font-sans font-normal">svcs</span>
                  </div>
                  {onSelectOperator && (
                    <button
                      type="button"
                      onClick={() => onSelectOperator(op.code)}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-50 cursor-pointer shadow-2xs"
                    >
                      Inspect
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sample Origins and Destinations */}
      {(corridor.sampleOrigins.length > 0 || corridor.sampleDestinations.length > 0) && (
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2 text-xs space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Sample Termini Traversing Corridor
          </div>
          <div className="flex flex-wrap gap-1 text-[10.5px]">
            {corridor.sampleOrigins.map((orig) => (
              <span
                key={`orig-${orig}`}
                className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-medium text-slate-700"
              >
                {orig}
              </span>
            ))}
            {corridor.sampleDestinations.map((dest) => (
              <span
                key={`dest-${dest}`}
                className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-medium text-slate-700"
              >
                {dest}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
