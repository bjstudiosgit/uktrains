import React from 'react';
import { ExternalLink, TrainFront, X } from 'lucide-react';
import {
  formatRailElectrification,
  formatRailGauge,
  formatRailLength,
  formatRailOwnerOperator,
  formatRailStructureStatus,
  UK_RAIL_LAYER_MAP,
  type UkRailSegmentRecord,
} from '../lib/ukRailClient';

export interface UkRailSegmentCardProps {
  segment: UkRailSegmentRecord;
  onClear: () => void;
}

export const UkRailSegmentCard: React.FC<UkRailSegmentCardProps> = ({
  segment,
  onClear,
}) => {
  const layerMeta = UK_RAIL_LAYER_MAP[segment.cls];
  const displayTitle =
    segment.name ||
    (segment.ref ? `Route ${segment.ref}` : `Unnamed ${layerMeta.shortLabel} segment`);

  const osmTagSummary = [
    `railway=${segment.railway}`,
    segment.usage ? `usage=${segment.usage}` : null,
    segment.service ? `service=${segment.service}` : null,
    segment.highspeed === 'yes' ? 'highspeed=yes' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const speedLabel = segment.maxspeed
    ? segment.maxspeed
    : 'Unavailable in OSM source';
  const tracksLabel = segment.tracks
    ? segment.tracks === '1'
      ? '1 track'
      : `${segment.tracks} tracks`
    : 'Unavailable in OSM source';

  return (
    <div
      className="rounded-lg border border-slate-200/95 bg-slate-50/85 p-2.5 space-y-2.5"
      data-testid="uk-rail-segment-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
            <TrainFront className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
            <span>UK Railway Segment · {segment.country}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-3.5 shrink-0 rounded-[2px] ring-1 ring-black/15"
              style={{ backgroundColor: layerMeta.colour }}
            />
            <span
              className="text-sm font-bold text-slate-950 leading-tight break-words"
              data-testid="uk-rail-segment-title"
            >
              {displayTitle}
            </span>
          </div>
          {!segment.name && (
            <div className="mt-0.5 text-[10px] text-slate-500">
              Railway name unavailable in OpenStreetMap source
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selected railway segment"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>

      <div className="divide-y divide-slate-100 rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5 text-[10.5px]">
        <div className="py-1.5 first:pt-0.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Classification</span>
          <div className="text-right">
            <div className="font-semibold text-slate-900" data-testid="uk-rail-segment-class">
              {layerMeta.label}
            </div>
            <div className="font-mono text-[9.5px] text-slate-500">{osmTagSummary}</div>
          </div>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Track gauge</span>
          <span
            className={`text-right font-medium ${
              segment.gauge ? 'text-slate-900 font-mono' : 'text-slate-400'
            }`}
          >
            {formatRailGauge(segment.gauge)}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Electrification</span>
          <span
            className={`text-right font-medium ${
              segment.electrified ? 'text-slate-900' : 'text-slate-400'
            }`}
          >
            {formatRailElectrification(segment)}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Maximum speed</span>
          <span
            className={`text-right font-medium ${
              segment.maxspeed ? 'text-slate-900 font-mono' : 'text-slate-400'
            }`}
          >
            {speedLabel}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Number of tracks</span>
          <span
            className={`text-right font-medium ${
              segment.tracks ? 'text-slate-900 font-mono' : 'text-slate-400'
            }`}
          >
            {tracksLabel}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Bridge / tunnel</span>
          <span
            className={`text-right font-medium ${
              (segment.bridge && segment.bridge !== 'no') ||
              (segment.tunnel && segment.tunnel !== 'no')
                ? 'text-slate-900'
                : 'text-slate-500'
            }`}
          >
            {formatRailStructureStatus(segment)}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Operator / owner</span>
          <span
            className={`text-right font-medium ${
              segment.operator || segment.owner ? 'text-slate-900' : 'text-slate-400'
            }`}
          >
            {formatRailOwnerOperator(segment)}
          </span>
        </div>

        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Segment length</span>
          <span className="text-right font-mono font-semibold text-slate-900 tabular-nums">
            {formatRailLength(segment.lengthM)} ({segment.nodeCount.toLocaleString('en-GB')} nodes)
          </span>
        </div>

        <div className="py-1.5 last:pb-0.5 flex items-center justify-between gap-2">
          <span className="text-slate-500 shrink-0">Source ID</span>
          <a
            href={`https://www.openstreetmap.org/way/${segment.id}`}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="uk-rail-segment-osm-id"
            className="inline-flex items-center gap-1 font-mono font-semibold text-teal-800 hover:underline"
          >
            <span>OSM Way {segment.id}</span>
            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="text-[9.5px] text-slate-500 leading-snug">
        Source: OpenStreetMap (ODbL) via Geofabrik · Missing fields reflect absence in OSM tags rather than zero values.
      </div>
    </div>
  );
};
