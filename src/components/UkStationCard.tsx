import React, { useEffect, useState } from 'react';
import { ExternalLink, Train, X } from 'lucide-react';
import {
  formatStationAccessibility,
  formatStationAnnualUsage,
  UK_RAIL_LAYER_MAP,
  type UkRailwayStation,
} from '../lib/ukRailClient';
import {
  getOrBuildUkCorridorGraph,
  getUkRailOperator,
  type UkRailOperatorMeta,
} from '../lib/ukRailOperators';
import { EUROSTAR_CONTINENTAL_CRS_SET } from '../lib/eurostarData';

export interface UkStationCardProps {
  station: UkRailwayStation;
  onClear: () => void;
  onSelectOperator?: (opCode: string) => void;
}

export const UkStationCard: React.FC<UkStationCardProps> = ({
  station,
  onClear,
  onSelectOperator,
}) => {
  const connectedTrack = station.connectedTrack;
  const connectedClassMeta = connectedTrack ? UK_RAIL_LAYER_MAP[connectedTrack.layerClass] : null;
  const isEurostarContinental = EUROSTAR_CONTINENTAL_CRS_SET.has(station.crs);
  const [servingOperators, setServingOperators] = useState<UkRailOperatorMeta[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!station.crs) {
      setServingOperators([]);
      return;
    }
    getOrBuildUkCorridorGraph()
      .then((graph) => {
        if (cancelled) return;
        const opCodes = graph.operatorsByStationCrs[station.crs] || [];
        setServingOperators(opCodes.map((code) => getUkRailOperator(code)));
      })
      .catch(() => {
        if (!cancelled) setServingOperators([]);
      });
    return () => {
      cancelled = true;
    };
  }, [station.crs]);

  return (
    <div
      className="rounded-lg border border-slate-200/95 bg-slate-50/85 p-2.5 space-y-2.5"
      data-testid="uk-rail-station-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div
            className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
              isEurostarContinental ? 'text-[#0B1F4B]' : 'text-rose-700'
            }`}
          >
            <Train
              className={`h-3 w-3 shrink-0 ${
                isEurostarContinental ? 'text-amber-500' : 'text-rose-600'
              }`}
              aria-hidden="true"
            />
            <span>
              {isEurostarContinental ? 'Eurostar International Hub' : 'Passenger Railway Station'} · {station.country}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`inline-flex h-4 min-w-[2.2rem] items-center justify-center rounded-[3px] px-1 font-mono text-[10px] font-bold shadow-xs ${
                isEurostarContinental
                  ? 'border border-[#FACC15] bg-[#0B1F4B] text-[#FACC15]'
                  : 'bg-rose-700 text-white'
              }`}
            >
              {station.crs}
            </span>
            <span
              className="text-sm font-bold text-slate-950 leading-tight break-words"
              data-testid="uk-rail-station-title"
            >
              {station.name}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">
            {station.localAuthority ? `${station.localAuthority} · ` : ''}
            {station.country}
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selected railway station"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <X className="h-2.5 w-2.5" aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>

      {/* Scheduled Serving Train Operators (Consistent Brand Colours) */}
      {servingOperators.length > 0 && (
        <div className="space-y-1 rounded-md border border-slate-200/80 bg-white px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Serving Train Operators ({servingOperators.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {servingOperators.map((op) => (
              <button
                key={op.code}
                type="button"
                onClick={() => onSelectOperator?.(op.code)}
                title={`${op.fullName} — Click to inspect operator network`}
                className={`inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 transition-colors ${
                  onSelectOperator ? 'hover:border-slate-400 hover:bg-slate-100 cursor-pointer' : ''
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-3.5 min-w-[1.4rem] items-center justify-center rounded-[2px] px-0.5 font-mono text-[8.5px] font-bold ${
                    op.code === 'ES' ? 'border border-[#FACC15]' : 'text-white'
                  }`}
                  style={{
                    backgroundColor: op.brandColour,
                    color: op.code === 'ES' ? op.secondaryColour : '#ffffff',
                  }}
                >
                  {op.code}
                </span>
                <span>{op.shortName}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="divide-y divide-slate-100 rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5 text-[10.5px]">
        {/* Station Code & Identifiers */}
        <div className="py-1.5 first:pt-0.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Station code (CRS)</span>
          <div className="text-right font-mono font-bold text-slate-900" data-testid="uk-station-crs">
            {station.crs}
            {station.tiploc && (
              <span className="ml-1 text-[9.5px] font-normal text-slate-500">
                (TIPLOC: {station.tiploc})
              </span>
            )}
          </div>
        </div>

        {/* Station Operator / Facility Owner */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Station facility owner</span>
          <span className="text-right font-medium text-slate-900" data-testid="uk-station-operator">
            {station.operator || 'National Rail'}
          </span>
        </div>

        {/* Country & Local Authority */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Local authority</span>
          <span className="text-right font-medium text-slate-900">
            {station.localAuthority || 'Unavailable in source'}
          </span>
        </div>

        {/* Coordinates */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Coordinates</span>
          <span className="text-right font-mono text-[10px] text-slate-700">
            {station.lat.toFixed(5)}, {station.lng.toFixed(5)}
          </span>
        </div>

        {/* Connected Railway Infrastructure */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Connected track</span>
          <div className="text-right">
            {connectedTrack ? (
              <>
                <div className="flex items-center justify-end gap-1 font-semibold text-slate-900">
                  {connectedClassMeta && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: connectedClassMeta.colour }}
                    />
                  )}
                  <span>{connectedTrack.lineName || `${connectedClassMeta?.label || 'Railway'}`}</span>
                </div>
                <div className="text-[9.5px] text-slate-500">
                  {connectedTrack.distanceMeters.toFixed(1)} m to track ·{' '}
                  <a
                    href={
                      isEurostarContinental
                        ? `https://www.openstreetmap.org/relation/${connectedTrack.wayId}`
                        : `https://www.openstreetmap.org/way/${connectedTrack.wayId}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-teal-700 underline hover:text-teal-900"
                  >
                    <span>
                      {isEurostarContinental
                        ? `OSM Relation ${connectedTrack.wayId}`
                        : `OSM Way ${connectedTrack.wayId}`}
                    </span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              </>
            ) : (
              <span className="text-amber-800">No active track within 250 m</span>
            )}
          </div>
        </div>

        {/* Annual Passenger Entries & Exits */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Annual passenger usage</span>
          <div className="text-right">
            <span
              className={`font-semibold ${
                station.annualEntriesExits ? 'text-slate-900' : 'text-slate-500'
              }`}
              data-testid="uk-station-usage"
            >
              {formatStationAnnualUsage(station)}
            </span>
            {station.interchanges != null && station.interchanges > 0 && (
              <div className="text-[9.5px] text-slate-500">
                {station.interchanges.toLocaleString('en-GB')} annual passenger interchanges
              </div>
            )}
          </div>
        </div>

        {/* Accessibility Information */}
        <div className="py-1.5 flex items-start justify-between gap-2">
          <span className="text-slate-500 shrink-0">Accessibility</span>
          <span className="text-right text-slate-700">
            {formatStationAccessibility(station)}
          </span>
        </div>

        {/* Data Source */}
        <div className="py-1.5 last:pb-0.5 flex items-start justify-between gap-2 text-[9.5px]">
          <span className="text-slate-400 shrink-0">Data source</span>
          <span className="text-right text-slate-500">{station.dataSource}</span>
        </div>
      </div>
    </div>
  );
};
