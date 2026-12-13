import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import { UK_QUICK_LOCATIONS, type UkQuickLocation } from '../lib/mapViewShare';

export interface QuickCityNavProps {
  activeLocationId: string;
  onSelectLocation: (loc: UkQuickLocation) => void;
}

/**
 * Compact toolbar location jumper for the UK + 9 major urban transit hubs.
 * Lives cleanly inside the top header bar so the map canvas remains unobstructed
 * for the on-map simulation clock and network stats HUD.
 * Never resets simulation time or active map layers.
 */
export const QuickCityNav: React.FC<QuickCityNavProps> = ({
  activeLocationId,
  onSelectLocation,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const current =
    UK_QUICK_LOCATIONS.find((l) => l.id === activeLocationId) ?? UK_QUICK_LOCATIONS[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0" aria-label="Quick geographic navigation">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title="Jump to UK region or city (keeps simulation clock and active layers)"
        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer ${
          open
            ? 'bg-slate-100 text-slate-950'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
        <span className="max-w-[96px] truncate sm:max-w-[130px]">{current.shortLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Jump to UK region or city"
          className="absolute left-0 top-full z-50 mt-1.5 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl ring-1 ring-black/5"
        >
          <div className="border-b border-slate-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Jump to UK location
          </div>
          <div className="max-h-80 overflow-y-auto py-0.5">
            {UK_QUICK_LOCATIONS.map((loc) => {
              const active = loc.id === activeLocationId;
              return (
                <button
                  key={loc.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onSelectLocation(loc);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-100 text-slate-950'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                  }`}
                >
                  <div className="min-w-0 leading-tight">
                    <div className={`text-xs truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                      {loc.label}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                      {loc.description}
                    </div>
                  </div>
                  {active && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
