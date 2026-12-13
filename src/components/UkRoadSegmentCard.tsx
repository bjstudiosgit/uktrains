import React from 'react';
import { Crosshair, X } from 'lucide-react';
import {
  UK_ROAD_CLASS_META,
  type UkRoadManifest,
  type UkRoadSegmentRecord,
} from '../lib/ukRoadsClient';

export interface UkRoadSegmentCardProps {
  road: UkRoadSegmentRecord;
  manifest?: UkRoadManifest | null;
  onClear: () => void;
  onZoomToRoad?: (road: UkRoadSegmentRecord) => void;
}

const HIGHWAY_TAG_LABELS: Record<string, string> = {
  motorway: 'Motorway Carriageway',
  motorway_link: 'Motorway Slip Road / Connector',
  trunk: 'Trunk Strategic Route',
  trunk_link: 'Trunk Slip Road / Connector',
  primary: 'Primary A-Road Route',
  primary_link: 'Primary A-Road Slip Road',
  secondary: 'Secondary / B-Road Route',
  secondary_link: 'Secondary / B-Road Slip Road',
  tertiary: 'Tertiary Distributor Road',
  tertiary_link: 'Tertiary Connector',
  unclassified: 'Unclassified Minor Road',
  residential: 'Residential Street',
  living_street: 'Living Street / Shared Surface',
};

export const UkRoadSegmentCard: React.FC<UkRoadSegmentCardProps> = ({
  road,
  manifest,
  onClear,
  onZoomToRoad,
}) => {
  const clsMeta = UK_ROAD_CLASS_META[road.cls] ?? UK_ROAD_CLASS_META.minor_roads;
  const hwLabel = HIGHWAY_TAG_LABELS[road.hw] ?? `OSM highway=${road.hw}`;
  const displayTitle =
    road.name ||
    (road.ref ? `${road.ref} (${hwLabel})` : `${hwLabel} · Way #${road.id}`);
  const badgeCode = road.ref || clsMeta.shortLabel.toUpperCase();
  const lengthFormatted =
    road.lengthM >= 1000
      ? `${(road.lengthM / 1000).toLocaleString('en-GB', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} km (${road.lengthM.toLocaleString('en-GB')} m)`
      : `${road.lengthM.toLocaleString('en-GB')} m`;

  return (
    <div
      className="rounded-lg border border-slate-200/95 bg-slate-50/80 p-2.5 space-y-2.5 shadow-2xs"
      data-testid="selected-uk-road-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
            Geofabrik UK OSM Road Way · {road.country}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span
              className="inline-flex shrink-0 items-center justify-center rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-tight border shadow-2xs"
              style={{
                backgroundColor: clsMeta.badgeBg,
                color: clsMeta.badgeText,
                borderColor: clsMeta.colour,
              }}
            >
              {badgeCode}
            </span>
            <span className="text-sm font-bold text-slate-950 leading-tight truncate">
              {displayTitle}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selected road segment"
          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Close</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5 text-[10px]">
        <div>
          <span className="text-slate-500">Layer Classification</span>
          <div className="font-semibold text-slate-900">{clsMeta.label}</div>
        </div>
        <div>
          <span className="text-slate-500">OSM Highway Tag</span>
          <div className="font-mono font-semibold text-slate-900">
            highway={road.hw}
          </div>
        </div>
        <div>
          <span className="text-slate-500">Reference Number</span>
          <div className="font-mono font-semibold text-slate-900">
            {road.ref || 'Unnumbered'}
          </div>
        </div>
        <div>
          <span className="text-slate-500">Segment Length</span>
          <div className="font-mono font-semibold text-slate-900 tabular-nums">
            {lengthFormatted}
          </div>
        </div>
        <div>
          <span className="text-slate-500">Speed Limit (maxspeed)</span>
          <div className="font-mono font-semibold text-slate-900">
            {road.maxspeed || 'National / Untagged'}
          </div>
        </div>
        <div>
          <span className="text-slate-500">Lanes & Direction</span>
          <div className="font-semibold text-slate-900">
            {road.lanes ? `${road.lanes} lanes` : 'Standard'} ·{' '}
            {road.oneway === 'yes'
              ? 'One-way'
              : road.oneway === '-1'
                ? 'One-way (reverse)'
                : 'Two-way'}
          </div>
        </div>
        <div>
          <span className="text-slate-500">Surface & Structure</span>
          <div className="font-semibold text-slate-900 truncate">
            {road.surface || 'Paved'}
            {road.bridge ? ` · Bridge (${road.bridge})` : ''}
            {road.tunnel ? ` · Tunnel (${road.tunnel})` : ''}
          </div>
        </div>
        <div>
          <span className="text-slate-500">OSM Way ID & Nodes</span>
          <div className="font-mono font-semibold text-slate-900 tabular-nums">
            #{road.id} · {road.nodeCount} vertices
          </div>
        </div>
        {road.operator && (
          <div className="col-span-2">
            <span className="text-slate-500">Highway Authority / Operator</span>
            <div className="font-semibold text-slate-900 truncate">{road.operator}</div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-500">
        <span className="truncate">
          Source: Geofabrik UK OpenStreetMap (ODbL)
          {manifest?.osmReplicationIso
            ? ` · Extracted ${manifest.osmReplicationIso.slice(0, 10)}`
            : ''}
        </span>
        {onZoomToRoad && (
          <button
            type="button"
            onClick={() => onZoomToRoad(road)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 cursor-pointer"
          >
            <Crosshair className="h-2.5 w-2.5 text-sky-700" aria-hidden="true" />
            <span>Fit segment</span>
          </button>
        )}
      </div>
    </div>
  );
};
