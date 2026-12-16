import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  ChevronDown,
  Filter,
  Info,
  Layers,
  Search,
  Square,
  Train,
  X,
} from 'lucide-react';
import {
  ALL_UK_OPERATOR_CODES,
  getAllUkRailOperators,
  getUkRailOperator,
  type UkOperatorCategory,
  type UkRailOperatorMeta,
} from '../lib/ukRailOperators';

export interface UkOperatorSelectionPanelProps {
  isOpen: boolean;
  onClose: () => void;
  selectedOperatorCodes: readonly string[]; // ['ALL'] or ['VT', 'GR', ...]
  onChangeSelectedOperators: (codes: string[]) => void;
  onInspectOperator: (opCode: string) => void;
  activeTrainsByOperator?: Record<string, number>;
}

const CATEGORY_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'ALL', label: 'All Categories' },
  { id: 'Passenger TOC', label: 'National TOCs' },
  { id: 'Urban Rapid Transit', label: 'Metro & Overground' },
  { id: 'Airport Express', label: 'Airport Express' },
  { id: 'Open-Access Operator', label: 'Open-Access' },
  { id: 'Sleeper Service', label: 'Sleeper' },
  { id: 'Cross-Border Operator', label: 'Northern Ireland & Cross-Border' },
  { id: 'International Operator', label: 'International (Eurostar)' },
];

export const UkOperatorSelectionPanel: React.FC<UkOperatorSelectionPanelProps> = ({
  isOpen,
  onClose,
  selectedOperatorCodes,
  onChangeSelectedOperators,
  onInspectOperator,
  activeTrainsByOperator = {},
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const allOperators = useMemo(() => getAllUkRailOperators(), []);

  const isAllSelected =
    selectedOperatorCodes.includes('ALL') ||
    selectedOperatorCodes.length === ALL_UK_OPERATOR_CODES.length;

  const selectedSet = useMemo(() => {
    if (isAllSelected) {
      return new Set(ALL_UK_OPERATOR_CODES);
    }
    return new Set(selectedOperatorCodes);
  }, [isAllSelected, selectedOperatorCodes]);

  const filteredOperators = useMemo(() => {
    let list = allOperators;
    if (categoryFilter !== 'ALL') {
      if (categoryFilter === 'Cross-Border Operator') {
        list = list.filter(
          (o) => o.category === 'Cross-Border Operator' || o.code === 'NIR'
        );
      } else {
        list = list.filter((o) => o.category === categoryFilter);
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (o) =>
          o.fullName.toLowerCase().includes(q) ||
          o.shortName.toLowerCase().includes(q) ||
          o.code.toLowerCase().includes(q) ||
          o.geographicCoverage.toLowerCase().includes(q) ||
          o.serviceClassification.toLowerCase().includes(q)
      );
    }
    return list;
  }, [allOperators, categoryFilter, searchQuery]);

  const handleSelectAll = () => {
    onChangeSelectedOperators(['ALL']);
  };

  const handleClearSelection = () => {
    onChangeSelectedOperators([]);
  };

  const handleToggleOperator = (code: string) => {
    if (isAllSelected) {
      // If currently all selected, clicking one isolates that single operator
      onChangeSelectedOperators([code]);
      return;
    }

    if (selectedSet.has(code)) {
      const next = selectedOperatorCodes.filter((c) => c !== code);
      onChangeSelectedOperators(next);
    } else {
      const next = [...selectedOperatorCodes, code];
      if (next.length >= ALL_UK_OPERATOR_CODES.length) {
        onChangeSelectedOperators(['ALL']);
      } else {
        onChangeSelectedOperators(next);
      }
    }
  };

  const handleSelectOnly = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChangeSelectedOperators([code]);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Railway Operator Networks Selector"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/45 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-700 text-white shadow-xs"
            >
              <Train className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900 leading-tight">
                  UK Railway Operator Networks
                </h2>
                <span className="text-[10px] font-semibold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded-full">
                  {ALL_UK_OPERATOR_CODES.length} Operators · UK &amp; Eurostar
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                Select individual or multiple railway operators to visualise their scheduled service corridors
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close operator selector"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Controls Bar */}
        <div className="border-b border-slate-100 px-4 py-2.5 space-y-2.5 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Quick Action Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={handleSelectAll}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  isAllSelected
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                <span>All Operators ({ALL_UK_OPERATOR_CODES.length})</span>
              </button>

              <button
                type="button"
                onClick={handleSelectAll}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Select All
              </button>

              <button
                type="button"
                onClick={handleClearSelection}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Clear Selection
              </button>
            </div>

            {/* Selection Status Metric */}
            <div className="text-[11px] text-slate-600 font-medium tabular-nums">
              {isAllSelected ? (
                <span className="text-emerald-700 font-semibold">
                  ✓ Displaying all {ALL_UK_OPERATOR_CODES.length} railway operator networks
                </span>
              ) : selectedOperatorCodes.length === 0 ? (
                <span className="text-amber-700 font-medium">
                  No operators selected · Click below to display networks
                </span>
              ) : (
                <span>
                  <strong className="text-slate-900 font-bold font-mono">
                    {selectedOperatorCodes.length}
                  </strong>{' '}
                  of {ALL_UK_OPERATOR_CODES.length} operators selected
                </span>
              )}
            </div>
          </div>

          {/* Search Input & Category Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by operator name, code (e.g. VT, LNER) or corridor..."
                className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-rose-600 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              {CATEGORY_FILTERS.map((cat) => {
                const active = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Operator Grid List */}
        <div className="flex-1 overflow-y-auto p-4 max-h-[55vh]">
          {filteredOperators.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              No railway operators matched "{searchQuery}".
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {filteredOperators.map((op) => {
                const isSelected = selectedSet.has(op.code);
                const activeTrainCount = activeTrainsByOperator[op.code];

                return (
                  <div
                    key={op.code}
                    onClick={() => handleToggleOperator(op.code)}
                    className={`group relative flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-slate-900/40 bg-slate-50/90 shadow-xs ring-1 ring-slate-900/10'
                        : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    {/* Checkbox indicator */}
                    <div className="pt-0.5 shrink-0 text-slate-400 group-hover:text-slate-600">
                      {isSelected ? (
                        <div
                          className={`flex h-4 w-4 items-center justify-center rounded shadow-xs ${
                            op.code === 'ES' ? 'border border-[#FACC15]' : 'text-white'
                          }`}
                          style={{
                            backgroundColor: op.brandColour,
                            color: op.code === 'ES' ? op.secondaryColour : '#ffffff',
                          }}
                        >
                          <Check className="h-3 w-3 stroke-[2.5]" />
                        </div>
                      ) : (
                        <div className="h-4 w-4 rounded border border-slate-300 bg-white" />
                      )}
                    </div>

                    {/* Operator Details */}
                    <div className="min-w-0 flex-1 leading-tight space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-4 min-w-[1.8rem] items-center justify-center rounded px-1 font-mono text-[9.5px] font-bold shadow-xs ${
                            op.code === 'ES' ? 'border border-[#FACC15]' : 'text-white'
                          }`}
                          style={{
                            backgroundColor: op.brandColour,
                            color: op.code === 'ES' ? op.secondaryColour : '#ffffff',
                          }}
                        >
                          {op.code}
                        </span>
                        <span className="font-bold text-xs text-slate-900 truncate">
                          {op.shortName}
                        </span>
                      </div>

                      <div className="text-[10px] text-slate-600 font-medium truncate">
                        {op.fullName}
                      </div>

                      {/* Service Metrics Row */}
                      <div className="flex items-center gap-1.5 text-[9.5px] text-slate-500 tabular-nums">
                        <span>{op.scheduledDailyServices.toLocaleString('en-GB')} svcs</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span>{op.stationsServed} stns</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span>{op.uniqueCorridorKm.toLocaleString('en-GB')} km</span>
                        {typeof activeTrainCount === 'number' && activeTrainCount > 0 && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-semibold font-mono">
                              {activeTrainCount} live
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Hover Actions: "Only" + "Info" */}
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleSelectOnly(op.code, e)}
                        title={`Display ${op.shortName} network only`}
                        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 opacity-80 hover:border-slate-400 hover:text-slate-900 hover:opacity-100 cursor-pointer shadow-2xs"
                      >
                        Only
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectOperator(op.code);
                        }}
                        title={`View detailed company card for ${op.fullName}`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
                      >
                        <Info className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 bg-slate-50/70 text-xs">
          <div className="text-[11px] text-slate-500">
            Click an operator to toggle · Shared corridors are rendered as parallel multi-track ribbons
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 font-semibold text-white hover:bg-slate-800 cursor-pointer shadow-xs"
          >
            Apply &amp; View Map
          </button>
        </div>
      </div>
    </div>
  );
};
