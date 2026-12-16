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
        title="Jump to a UK region or city"
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
          open
            ? 'bg-slate-100 text-slate-950'
            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
        }`}
      >
        <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
        <span className="max-w-[96px] truncate sm:max-w-[130px]">{current.shortLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Jump to UK region or city"
          className="absolute left-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 py-1.5 shadow-[0_14px_34px_-10px_rgba(15,23,42,0.18)] backdrop-blur-xl"
        >
          <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-semibold text-slate-500">
            Locations
          </div>
          <div className="minimal-scroll max-h-80 overflow-y-auto py-1">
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
                  className={`flex w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-slate-100/90 text-slate-950'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                  }`}
                >
                  <div className="min-w-0 leading-snug">
                    <div className={`text-[12.5px] truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                      {loc.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate">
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
