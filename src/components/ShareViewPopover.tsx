import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';

export interface ShareViewPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  shareUrl: string;
  locationLabel: string;
  zoom: number;
  activeLayerCount: number;
  activeNetworkSummary: string;
  simTimeLabel: string;
  simSpeed: number;
}

export const ShareViewPopover: React.FC<ShareViewPopoverProps> = ({
  isOpen,
  onClose,
  shareUrl,
  locationLabel,
  zoom,
  activeLayerCount,
  activeNetworkSummary,
  simTimeLabel,
  simSpeed,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) setCopied(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const input = document.createElement('textarea');
        input.value = shareUrl;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Share current map view"
        className="fixed inset-x-3 bottom-4 z-50 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl md:inset-x-auto md:bottom-auto md:top-14 md:right-4 md:w-[390px] md:rounded-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-700 text-white">
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-950 leading-tight">
                Share this map view
              </h2>
              <p className="text-[11px] text-slate-500">
                Opens directly in any browser — no account required
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean unboxed metadata summary of preserved state */}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-slate-100 py-3 text-[11px]">
          <div>
            <dt className="text-slate-500">Location &amp; zoom</dt>
            <dd className="font-medium text-slate-900 truncate tabular-nums">
              {locationLabel} · z{zoom.toFixed(1)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Simulation clock</dt>
            <dd className="font-mono font-medium text-slate-900 tabular-nums">
              {simTimeLabel} · {simSpeed}×
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Enabled layers</dt>
            <dd className="font-medium text-slate-900 tabular-nums">
              {activeLayerCount} {activeLayerCount === 1 ? 'layer' : 'layers'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Selected networks</dt>
            <dd className="font-medium text-slate-900 truncate" title={activeNetworkSummary}>
              {activeNetworkSummary}
            </dd>
          </div>
        </dl>

        {/* URL input & primary Copy action */}
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              readOnly
              aria-label="Shareable view URL"
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                copied
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>
    </>
  );
};
