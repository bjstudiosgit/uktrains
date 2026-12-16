import React from 'react';
import { Bus, ChevronDown, ChevronUp, Compass, Train, TramFront, X } from 'lucide-react';

export type WelcomePresetId = 'uk-rail' | 'london-tube' | 'london-buses' | 'uk-metros';

export interface WelcomePanelProps {
  isOpen: boolean;
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  onDismiss: () => void;
  onApplyPreset: (preset: WelcomePresetId) => void;
  onOpenSources: () => void;
}

/**
 * Collapsible Public Beta v0.2 welcome panel explaining what BJStudio UK Transport Map
 * visualises while keeping the map canvas the dominant focal point.
 */
export const WelcomePanel: React.FC<WelcomePanelProps> = ({
  isOpen,
  isCollapsed,
  onToggleCollapsed,
  onDismiss,
  onApplyPreset,
  onOpenSources,
}) => {
  if (!isOpen) return null;

  if (isCollapsed) {
    return (
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 hidden md:flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-1.5 shadow-[0_4px_14px_-4px_rgba(15,23,42,0.12)] backdrop-blur-xl">
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 transition-colors cursor-pointer"
        >
          <Compass className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          <span>About this map</span>
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Hide welcome button"
          className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Welcome to BJStudio UK Transport Map"
      className="pointer-events-auto absolute bottom-20 left-3 right-3 z-20 max-w-[388px] rounded-2xl border border-slate-200/80 bg-white/92 p-5 shadow-[0_18px_42px_-12px_rgba(15,23,42,0.18)] backdrop-blur-xl md:bottom-3.5 md:left-3.5 md:right-auto"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-teal-700">
            Public Beta v0.2 · The Open Source Mapping Update
          </div>
          <h2 className="mt-1 text-[15px] font-semibold tracking-tight text-slate-950">
            UK Transport Map
          </h2>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleCollapsed}
            title="Collapse welcome panel"
            aria-label="Collapse welcome panel"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100/90 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            title="Dismiss welcome panel"
            aria-label="Dismiss welcome panel"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100/90 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <p className="mt-2.5 text-[12.5px] leading-relaxed text-slate-600">
        Explore Britain&apos;s railways, London Underground, London buses, 9 city metro networks,
        and Greater Manchester services on one 24-hour timetable clock.
      </p>

      <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
        Moving vehicles follow <span className="font-medium text-slate-700">published schedules</span>{' '}
        rather than live GPS.
      </p>

      {/* Quick-start views */}
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onApplyPreset('uk-rail')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-left transition-all duration-150 hover:border-slate-300/90 hover:bg-white hover:shadow-xs cursor-pointer"
        >
          <Train className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          <div className="min-w-0 leading-snug">
            <div className="text-[12px] font-semibold text-slate-900 truncate">UK Rail</div>
            <div className="text-[10.5px] text-slate-500 truncate">36 UK + Eurostar</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onApplyPreset('london-tube')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-left transition-all duration-150 hover:border-slate-300/90 hover:bg-white hover:shadow-xs cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[2.5px] border-[#DC241F]"
          >
            <span className="h-[2px] w-4 bg-[#0019A8]" />
          </span>
          <div className="min-w-0 leading-snug">
            <div className="text-[12px] font-semibold text-slate-900 truncate">London Tube</div>
            <div className="text-[10.5px] text-slate-500 truncate">11 lines</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onApplyPreset('london-buses')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-left transition-all duration-150 hover:border-slate-300/90 hover:bg-white hover:shadow-xs cursor-pointer"
        >
          <Bus className="h-4 w-4 shrink-0 text-[#DC241F]" aria-hidden="true" />
          <div className="min-w-0 leading-snug">
            <div className="text-[12px] font-semibold text-slate-900 truncate">London Buses</div>
            <div className="text-[10.5px] text-slate-500 truncate">678 routes</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onApplyPreset('uk-metros')}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-left transition-all duration-150 hover:border-slate-300/90 hover:bg-white hover:shadow-xs cursor-pointer"
        >
          <TramFront className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <div className="min-w-0 leading-snug">
            <div className="text-[12px] font-semibold text-slate-900 truncate">City Metros</div>
            <div className="text-[10.5px] text-slate-500 truncate">9 UK cities</div>
          </div>
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
        <button
          type="button"
          onClick={onOpenSources}
          className="text-[11.5px] font-medium text-teal-700 hover:text-teal-900 transition-colors cursor-pointer"
        >
          Sources &amp; methodology
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          Start exploring
        </button>
      </div>
    </section>
  );
};
