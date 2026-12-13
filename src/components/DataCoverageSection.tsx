import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Database } from 'lucide-react';
import { UK_RAIL_LAYERS, type UkRailManifest } from '../lib/ukRailClient';
import {
  UK_ROAD_CLASSES_ORDER,
  UK_ROAD_CLASS_META,
  type UkRoadManifest,
} from '../lib/ukRoadsClient';
import type { TubeNetworkMeta } from '../lib/londonTubeClient';
import type { LondonBusMeta } from '../lib/londonBusClient';
import type { UkMetroNetworkDataset } from '../lib/ukMetroTramsClient';
import type { TransitDatasetMeta } from '../lib/transitTypes';
import {
  buildNetworkCoverageRows,
  KM_TO_MILES,
  type UkRailTimetableManifest,
} from '../lib/networkCoverageCatalog';

export interface DataCoverageSectionProps {
  embedded?: boolean;
  ukRailManifest?: UkRailManifest | null;
  ukRoadManifest?: UkRoadManifest | null;
  ukRailTimetableManifest?: UkRailTimetableManifest | null;
  tubeNetworkMeta?: TubeNetworkMeta | null;
  londonBusMeta?: LondonBusMeta | null;
  ukMetroNetwork?: UkMetroNetworkDataset | null;
  transitMeta?: TransitDatasetMeta | null;
  activeUkTrains?: number;
  activeTubeTrains?: number;
  activeLondonBuses?: number;
  ukMetroSystemActiveCounts?: Readonly<Record<string, number>>;
  activeMetrolinkTrams?: number;
  activeGmBuses?: number;
  trainSimVisible?: boolean;
  tubeSimVisible?: boolean;
  londonBusSimVisible?: boolean;
  ukMetroSimVisible?: boolean;
  tramSimVisible?: boolean;
  busSimVisible?: boolean;
  onViewNetwork?: (networkId: string) => void;
}

export function DataCoverageSection({
  embedded = false,
  ukRailManifest = null,
  ukRoadManifest = null,
  ukRailTimetableManifest = null,
  tubeNetworkMeta = null,
  londonBusMeta = null,
  ukMetroNetwork = null,
  transitMeta = null,
  activeUkTrains = 0,
  activeTubeTrains = 0,
  activeLondonBuses = 0,
  ukMetroSystemActiveCounts = {},
  activeMetrolinkTrams = 0,
  activeGmBuses = 0,
  trainSimVisible = false,
  tubeSimVisible = false,
  londonBusSimVisible = false,
  ukMetroSimVisible = false,
  tramSimVisible = false,
  busSimVisible = false,
  onViewNetwork,
}: DataCoverageSectionProps) {
  const [sectionOpen, setSectionOpen] = useState(embedded);
  const [activeTab, setActiveTab] = useState<'networks' | 'infrastructure'>('networks');

  const networkRows = useMemo(
    () =>
      buildNetworkCoverageRows({
        ukRailManifest,
        ukRoadManifest,
        ukRailTimetableManifest,
        tubeNetworkMeta,
        londonBusMeta,
        ukMetroNetwork,
        transitMeta,
        activeUkTrains,
        activeTubeTrains,
        activeLondonBuses,
        ukMetroSystemActiveCounts,
        activeMetrolinkTrams,
        activeGmBuses,
        trainSimVisible,
        tubeSimVisible,
        londonBusSimVisible,
        ukMetroSimVisible,
        tramSimVisible,
        busSimVisible,
      }),
    [
      ukRailManifest,
      ukRoadManifest,
      ukRailTimetableManifest,
      tubeNetworkMeta,
      londonBusMeta,
      ukMetroNetwork,
      transitMeta,
      activeUkTrains,
      activeTubeTrains,
      activeLondonBuses,
      ukMetroSystemActiveCounts,
      activeMetrolinkTrams,
      activeGmBuses,
      trainSimVisible,
      tubeSimVisible,
      londonBusSimVisible,
      ukMetroSimVisible,
      tramSimVisible,
      busSimVisible,
    ]
  );

  const summary = useMemo(() => {
    let totalStops = 0;
    let totalBusStops = 0;
    let totalRailMetroStops = 0;
    let totalScheduledJourneys = 0;
    let totalActiveSimulated = 0;
    for (const row of networkRows) {
      if (row.stationsOrStops !== null) {
        totalStops += row.stationsOrStops;
        if (row.id === 'london-buses' || row.id === 'gm-bee-buses') {
          totalBusStops += row.stationsOrStops;
        } else {
          totalRailMetroStops += row.stationsOrStops;
        }
      }
      if (row.scheduledJourneys !== null) totalScheduledJourneys += row.scheduledJourneys;
      if (row.activeSimulated !== null) totalActiveSimulated += row.activeSimulated;
    }
    const railPhysicalKm = ukRailManifest?.totals.physicalTrackLengthKm ?? 39267;
    const railRouteKm = ukRailManifest?.totals.estimatedRouteLengthKm ?? 20219;
    const roadKm = ukRoadManifest?.totals.totalLengthKm ?? 455127;
    return {
      networkCount: networkRows.length,
      railOperators: ukRailTimetableManifest?.totals.activeOperators ?? 36,
      totalStops,
      totalBusStops,
      totalRailMetroStops,
      totalScheduledJourneys,
      totalActiveSimulated,
      railPhysicalKm: Math.round(railPhysicalKm),
      railPhysicalMiles: Math.round(railPhysicalKm * KM_TO_MILES),
      railRouteKm: Math.round(railRouteKm),
      railRouteMiles: Math.round(railRouteKm * KM_TO_MILES),
      roadKm: Math.round(roadKm),
      roadMiles: Math.round(roadKm * KM_TO_MILES),
    };
  }, [networkRows, ukRailManifest, ukRoadManifest, ukRailTimetableManifest]);

  const innerContent = (
    <div className="space-y-3" data-testid="dynamic-coverage-dashboard">
      {/* Summary KPI Grid — strictly computed from loaded / bundled datasets */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-2.5 py-2">
          <div className="text-[10px] text-slate-500">Transport networks</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-950 tabular-nums">
            {summary.networkCount}
          </div>
          <div className="text-[9.5px] text-slate-500">
            {summary.railOperators} rail TOCs · 11 urban · 2 bus
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-2.5 py-2">
          <div className="text-[10px] text-slate-500">Stations &amp; stops</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-950 tabular-nums">
            {summary.totalStops.toLocaleString('en-GB')}
          </div>
          <div className="text-[9.5px] text-slate-500">
            {summary.totalRailMetroStops.toLocaleString('en-GB')} rail/metro ·{' '}
            {summary.totalBusStops.toLocaleString('en-GB')} bus
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-2.5 py-2">
          <div className="text-[10px] text-slate-500">Scheduled journeys</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-950 tabular-nums">
            {summary.totalScheduledJourneys.toLocaleString('en-GB')}
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            {summary.totalActiveSimulated > 0
              ? `${summary.totalActiveSimulated.toLocaleString('en-GB')} simulated active now`
              : 'Weekday timetable baseline'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-2.5 py-2">
          <div className="text-[10px] text-slate-500">UK rail &amp; road length</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-950 tabular-nums">
            {summary.roadMiles.toLocaleString('en-GB')} mi
          </div>
          <div className="text-[9.5px] text-slate-500 tabular-nums">
            Roads · {summary.railRouteMiles.toLocaleString('en-GB')} mi rail route
          </div>
        </div>
      </div>

      {/* View Switcher: 15-Network Coverage Matrix vs UK Rail & Road Breakdown */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Coverage dashboard section"
          className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'networks'}
            onClick={() => setActiveTab('networks')}
            className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              activeTab === 'networks'
                ? 'bg-white font-semibold text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All {summary.networkCount} Networks
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'infrastructure'}
            onClick={() => setActiveTab('infrastructure')}
            className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              activeTab === 'infrastructure'
                ? 'bg-white font-semibold text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            UK Rail &amp; Roads Detail
          </button>
        </div>

        <span className="text-[10px] text-slate-500 hidden sm:inline">
          No extrapolated national bus figures
        </span>
      </div>

      {activeTab === 'networks' && (
        <div className="space-y-2">
          <p className="text-[10.5px] leading-relaxed text-slate-600">
            Every figure below is taken directly from the loaded datasets. National Rail, UK Roads,
            London Underground, and all 10 UK urban metro/tram networks have complete network
            coverage; local bus coverage currently spans{' '}
            <strong className="font-semibold text-slate-800">Greater London (TfL)</strong> and{' '}
            <strong className="font-semibold text-slate-800">Greater Manchester (TfGM Bee Network)</strong>{' '}
            only, with no extrapolated national UK bus totals.
          </p>

          <div className="overflow-hidden rounded-lg border border-slate-200 divide-y divide-slate-100">
            {networkRows.map((row) => (
              <div
                key={row.id}
                className="px-2.5 py-2 bg-white hover:bg-slate-50/70 transition-colors space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: row.color }}
                    />
                    <div className="min-w-0 leading-tight">
                      <div className="text-[11.5px] font-semibold text-slate-900 truncate">
                        {row.name}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {row.region} · {row.operator}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 leading-tight">
                    <div
                      className={`text-[10px] font-semibold ${
                        row.coverageTier === 'partial_regional'
                          ? 'text-amber-700'
                          : 'text-teal-700'
                      }`}
                    >
                      {row.coverageLabel}
                    </div>
                    <div className="text-[9.5px] text-slate-500">{row.dataBasisLabel}</div>
                  </div>
                </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-4.5 text-[10px] text-slate-600 font-mono tabular-nums">
                    <span>
                      {row.stationsOrStops !== null
                        ? `${row.stationsOrStops.toLocaleString('en-GB')} stops`
                        : row.routesOrLines}
                      {row.stationsOrStops !== null ? ` · ${row.routesOrLines}` : ''}
                      {row.lengthKm !== null
                        ? ` · ${row.lengthKm.toLocaleString('en-GB')} km (${Math.round(row.lengthKm * KM_TO_MILES).toLocaleString('en-GB')} mi)`
                        : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">
                        {row.scheduledJourneys !== null
                          ? `${row.scheduledJourneys.toLocaleString('en-GB')} trips/day`
                          : 'Infrastructure'}
                        {row.activeSimulated !== null ? ` · ${row.activeSimulated} active` : ''}
                        {` · ${row.publicationDate}`}
                      </span>
                      {onViewNetwork && (
                        <button
                          type="button"
                          onClick={() => onViewNetwork(row.id)}
                          className={`rounded-md border px-2 py-0.5 font-sans text-[10px] font-semibold transition-colors cursor-pointer ${
                            row.activeSimulated !== null
                              ? 'border-teal-600/30 bg-teal-50 text-teal-800 hover:bg-teal-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950'
                          }`}
                        >
                          {row.activeSimulated !== null ? 'View on map' : 'Show on map'}
                        </button>
                      )}
                    </div>
                  </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'infrastructure' && (
        <div className="space-y-3">
          {/* National Road Network Coverage (UK — Geofabrik OpenStreetMap) */}
          <div
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5 text-[10px] text-slate-700"
            data-testid="uk-road-coverage-audit"
          >
            <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
              <span>UK Road Network (Geofabrik OpenStreetMap)</span>
              <span className="text-sky-700 font-mono font-semibold tabular-nums">
                {summary.roadKm.toLocaleString('en-GB')} km · {summary.roadMiles.toLocaleString('en-GB')} mi
              </span>
            </div>
            <p className="leading-snug text-slate-600">
              Genuine OpenStreetMap road ways extracted from Geofabrik United Kingdom (
              {ukRoadManifest?.licence ?? 'ODbL 1.0'}) across England, Scotland, Wales, and Northern
              Ireland.
            </p>
            {ukRoadManifest && (
              <>
                <div className="grid grid-cols-2 gap-1 pt-0.5 font-mono text-[9.5px] tabular-nums">
                  {(['England', 'Scotland', 'Wales', 'Northern Ireland'] as const).map(
                    (countryName) => {
                      const c = ukRoadManifest.byCountry[countryName];
                      if (!c) return null;
                      return (
                        <div
                          key={countryName}
                          className="bg-white border border-slate-200 rounded px-1.5 py-1"
                        >
                          <div className="text-slate-500 font-sans">{countryName}</div>
                          <strong className="text-slate-900">
                            {Math.round(c.totalLengthKm).toLocaleString('en-GB')} km (
                            {Math.round(c.totalLengthKm * KM_TO_MILES).toLocaleString('en-GB')} mi)
                          </strong>
                          <div className="text-[8.5px] text-slate-500 font-sans">
                            {c.segmentCount.toLocaleString('en-GB')} OSM ways
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
                <div className="space-y-0.5 pt-0.5">
                  {UK_ROAD_CLASSES_ORDER.map((clsId) => {
                    const st = ukRoadManifest.classes[clsId];
                    const meta = UK_ROAD_CLASS_META[clsId];
                    if (!st || !meta) return null;
                    return (
                      <div
                        key={clsId}
                        className="flex items-center justify-between gap-2 rounded bg-white border border-slate-200/80 px-1.5 py-0.5 text-[9.5px]"
                      >
                        <span className="flex items-center gap-1.5 min-w-0 font-semibold text-slate-800 truncate">
                          <span
                            aria-hidden="true"
                            className="h-2 w-3 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: meta.colour }}
                          />
                          <span className="truncate">{meta.label}</span>
                        </span>
                        <span className="font-mono text-slate-700 shrink-0 tabular-nums">
                          {Math.round(st.totalLengthKm).toLocaleString('en-GB')} km ·{' '}
                          {Math.round(st.totalLengthKm * KM_TO_MILES).toLocaleString('en-GB')} mi
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="text-[9px] text-slate-500 font-mono tabular-nums pt-0.5">
                  Extracted: {ukRoadManifest.osmReplicationIso.slice(0, 10)} ·{' '}
                  {ukRoadManifest.totals.spatialTiles.toLocaleString('en-GB')} spatial tiles
                </div>
              </>
            )}
          </div>

          {/* National Railway Infrastructure Coverage */}
          <div
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5 text-[10px] text-slate-700"
            data-testid="uk-rail-coverage-audit"
          >
            <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
              <span>UK Railway Infrastructure (Geofabrik OSM)</span>
              <span className="text-teal-700 font-mono font-semibold tabular-nums">
                {summary.railRouteKm.toLocaleString('en-GB')} km route · {summary.railRouteMiles.toLocaleString('en-GB')} mi
              </span>
            </div>
            <p className="leading-snug text-slate-600">
              Physical track totals ({summary.railPhysicalKm.toLocaleString('en-GB')} km /{' '}
              {summary.railPhysicalMiles.toLocaleString('en-GB')} mi) count parallel tracks
              individually; route corridor length deduplicates multi-track alignments.
            </p>
            {ukRailManifest && (
              <>
                <div className="grid grid-cols-2 gap-1 pt-0.5 font-mono text-[9.5px] tabular-nums">
                  {(['England', 'Scotland', 'Wales', 'Northern Ireland'] as const).map(
                    (countryName) => {
                      const c = ukRailManifest.totals.byCountry[countryName];
                      return (
                        <div
                          key={countryName}
                          className="bg-white border border-slate-200 rounded px-1.5 py-1"
                        >
                          <div className="text-slate-500 font-sans">{countryName}</div>
                          <strong className="text-slate-900">
                            {Math.round(c.estimatedRouteLengthKm).toLocaleString('en-GB')} km route
                          </strong>
                          <div className="text-[8.5px] text-slate-500 font-sans">
                            {Math.round(c.physicalTrackLengthKm).toLocaleString('en-GB')} km track ·{' '}
                            {c.featureCount.toLocaleString('en-GB')} ways
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
                <div className="space-y-0.5 pt-0.5">
                  {UK_RAIL_LAYERS.map((layer) => {
                    const st = ukRailManifest.classes[layer.id];
                    if (!st) return null;
                    return (
                      <div
                        key={layer.id}
                        className="flex items-center justify-between gap-2 rounded bg-white border border-slate-200/80 px-1.5 py-0.5 text-[9.5px]"
                      >
                        <span className="flex items-center gap-1.5 min-w-0 font-semibold text-slate-800 truncate">
                          <span
                            aria-hidden="true"
                            className="h-2 w-3 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: layer.colour }}
                          />
                          <span className="truncate">{layer.label}</span>
                        </span>
                        <span className="font-mono text-slate-700 shrink-0 tabular-nums">
                          {Math.round(st.physicalTrackLengthKm).toLocaleString('en-GB')} km track ·{' '}
                          {Math.round(st.estimatedRouteLengthKm).toLocaleString('en-GB')} km route
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* National Railway Stations */}
          <div
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5 text-[10px] text-slate-700"
            data-testid="uk-rail-stations-coverage-audit"
          >
            <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
              <span>UK Passenger Railway Stations</span>
              <span className="text-rose-700 font-mono font-semibold tabular-nums">
                2,629 active stations
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 font-mono text-[9.5px] tabular-nums">
              <div className="bg-white border border-slate-200 rounded px-1.5 py-1">
                <div className="text-slate-500 font-sans">England</div>
                <strong className="text-slate-900">1,994</strong>
              </div>
              <div className="bg-white border border-slate-200 rounded px-1.5 py-1">
                <div className="text-slate-500 font-sans">Scotland</div>
                <strong className="text-slate-900">360</strong>
              </div>
              <div className="bg-white border border-slate-200 rounded px-1.5 py-1">
                <div className="text-slate-500 font-sans">Wales</div>
                <strong className="text-slate-900">219</strong>
              </div>
              <div className="bg-white border border-slate-200 rounded px-1.5 py-1">
                <div className="text-slate-500 font-sans">N. Ireland</div>
                <strong className="text-slate-900">56</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return innerContent;
  }

  return (
    <section aria-label="Transport network data coverage" className="border-t border-slate-200 pt-2.5">
      <button
        type="button"
        aria-expanded={sectionOpen}
        onClick={() => setSectionOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-slate-50 cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Database className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
          <div className="min-w-0 leading-tight">
            <h2 className="text-xs font-bold tracking-tight text-slate-900">Data coverage</h2>
            <p className="text-[10.5px] text-slate-500 truncate">
              {summary.networkCount} networks · UK rail, roads, metros, trams &amp; London/GM buses
            </p>
          </div>
        </div>
        {sectionOpen ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        )}
      </button>

      {sectionOpen && <div className="mt-2">{innerContent}</div>}
    </section>
  );
}
