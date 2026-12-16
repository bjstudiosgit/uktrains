import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { UkRailManifest } from '../lib/ukRailClient';
import type { TubeNetworkMeta } from '../lib/londonTubeClient';
import type { LondonBusMeta } from '../lib/londonBusClient';
import type { UkMetroNetworkDataset } from '../lib/ukMetroTramsClient';
import type { TransitDatasetMeta } from '../lib/transitTypes';
import type { UkRailTimetableManifest } from '../lib/networkCoverageCatalog';

export interface SourcesMethodologyModalProps {
  isOpen: boolean;
  onClose: () => void;
  ukRailManifest: UkRailManifest | null;
  ukRailTimetableManifest: UkRailTimetableManifest | null;
  tubeNetworkMeta: TubeNetworkMeta | null;
  londonBusMeta?: LondonBusMeta | null;
  ukMetroNetwork: UkMetroNetworkDataset | null;
  transitMeta: TransitDatasetMeta | null;
}

interface DatasetDocRow {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly licence: string;
  readonly licenceUrl?: string;
  readonly coverage: string;
  readonly date: string;
  readonly classification: 'Actual Geography' | 'Published Timetable' | 'Modelled Schedule';
  readonly notes: string;
  readonly sourceUrl?: string;
}

export const SourcesMethodologyModal: React.FC<SourcesMethodologyModalProps> = ({
  isOpen,
  onClose,
  ukRailManifest,
  ukRailTimetableManifest,
  tubeNetworkMeta,
  londonBusMeta = null,
  ukMetroNetwork,
  transitMeta,
}) => {
  if (!isOpen) return null;

  const datasets: DatasetDocRow[] = [
    {
      id: 'uk-rail-infra',
      name: 'United Kingdom Railway Infrastructure',
      provider: 'OpenStreetMap via Geofabrik UK',
      licence: 'ODbL 1.0',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      coverage: 'Complete UK (England, Scotland, Wales, Northern Ireland)',
      date: ukRailManifest?.generatedAt?.slice(0, 10) ?? '2026-12-04',
      classification: 'Actual Geography',
      notes: `${(ukRailManifest?.totals.featureCount ?? 103770).toLocaleString('en-GB')} track segments (${Math.round(ukRailManifest?.totals.estimatedRouteLengthKm ?? 20219).toLocaleString('en-GB')} km route corridor / ${Math.round(ukRailManifest?.totals.physicalTrackLengthKm ?? 39267).toLocaleString('en-GB')} km physical track) split across Main, Branch, Freight, Sidings, Heritage, and Other tracks.`,
      sourceUrl: 'https://download.geofabrik.de/europe/united-kingdom.html',
    },
    {
      id: 'uk-rail-stations',
      name: 'UK Active Passenger Railway Stations',
      provider: 'ORR (Table 1410), DfT NaPTAN & Open Data NI',
      licence: 'Open Government Licence v3.0',
      licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      coverage: 'Complete UK (2,629 stations across GB & NI)',
      date: '2026-12-04',
      classification: 'Actual Geography',
      notes: '1,994 England, 360 Scotland, 219 Wales, and 56 Northern Ireland stations. Multiple station entrances deduplicated; 99.9% matched to the OSM rail network.',
      sourceUrl: 'https://dataportal.orr.gov.uk/',
    },
    {
      id: 'uk-rail-timetable',
      name: 'National Rail Passenger Timetable Simulation',
      provider: 'Network Rail / Rail Delivery Group (GB) & Translink NIR (Open Data NI)',
      licence: 'OGL v3.0 / National Rail Open Data',
      licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      coverage: 'Complete UK (36 train operators)',
      date: ukRailTimetableManifest?.feedDate ?? '2026-11-19',
      classification: 'Published Timetable',
      notes: `${((ukRailTimetableManifest?.totals.scheduledServices ?? 22782) - 50).toLocaleString('en-GB')} weekday scheduled passenger journeys (representative date: ${ukRailTimetableManifest?.sampleDate ?? 'Wed 25 Nov 2026'}) snapped to curved OSM track paths across ${((ukRailTimetableManifest?.totals.routeVariants ?? 4353) - 8).toLocaleString('en-GB')} route variants. Timetable simulation only — not live Darwin/GPS feeds.`,
    },
    {
      id: 'eurostar-international',
      name: 'Eurostar International Passenger Services (HS1 & Channel Tunnel)',
      provider: 'OpenStreetMap (Relations 2905896 & 8214799) & Published Eurostar Weekday Timetables',
      licence: 'ODbL 1.0 (Track Geometry) / Published Service Pattern',
      licenceUrl: 'https://www.openstreetmap.org/copyright',
      coverage: 'London St Pancras International, Lille Europe, Paris Gare du Nord, Brussels-Midi, Rotterdam Centraal & Amsterdam Centraal',
      date: '2026-12-15',
      classification: 'Modelled Schedule',
      notes: '50 bidirectional weekday international services across HS1, the Channel Tunnel, LGV Nord, HSL 1, HSL 4 and HSL-Zuid (811 km corridor). Departures and durations are modelled from published Eurostar 2025/2026 weekday patterns normalised to UK clock (GMT) for synchronised playback — not live GPS telemetry.',
      sourceUrl: 'https://www.openstreetmap.org/relation/2905896',
    },
    {
      id: 'london-tube',
      name: 'London Underground (Tube)',
      provider: 'Transport for London (TfL) Unified API & Geofabrik OSM',
      licence: 'TfL Open Data / ODbL 1.0',
      licenceUrl: 'https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service',
      coverage: 'Complete Network (11 lines · 272 stations)',
      date: tubeNetworkMeta?.generatedAt?.slice(0, 10) ?? '2026-12-06',
      classification: 'Modelled Schedule',
      notes: `Official TfL station locations and route sequences snapped to curved OSM subway tracks (${Math.round(tubeNetworkMeta?.totalRouteLengthKm ?? 526)} km). ${(tubeNetworkMeta?.dailyTrips ?? 7212).toLocaleString('en-GB')} typical weekday trips derived from TfL operating hours and peak/off-peak frequencies — not live Trackernet positions.`,
      sourceUrl: 'https://api.tfl.gov.uk/',
    },
    {
      id: 'uk-metro-trams',
      name: 'UK Urban Metros & Tramways (9 Networks)',
      provider: 'DfT NaPTAN 940, TfL Unified API & Geofabrik OSM',
      licence: 'OGL v3.0 / TfL Open Data / ODbL 1.0',
      licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      coverage: 'Complete Networks: Glasgow Subway, Tyne & Wear Metro, London DLR, Sheffield Supertram, Nottingham NET, West Midlands Metro, Edinburgh Trams, London Trams, Blackpool Tramway',
      date: ukMetroNetwork?.generatedAt?.slice(0, 10) ?? '2026-12-06',
      classification: 'Modelled Schedule',
      notes: `${ukMetroNetwork?.summary.stationCount ?? 355} official stops across ${ukMetroNetwork?.summary.lineCount ?? 16} lines (${ukMetroNetwork?.summary.totalTrackKm ?? 370.5} km, 100% snapped to curved OSM track alignments). ${(ukMetroNetwork?.summary.tripCount ?? 4913).toLocaleString('en-GB')} representative weekday trips generated from published operating hours and line frequencies.`,
      sourceUrl: 'https://naptan.api.dft.gov.uk/',
    },
    {
      id: 'london-buses',
      name: 'London Buses (TfL)',
      provider: 'Transport for London (TfL) Open Data & Geofabrik UK OSM',
      licence: 'TfL Open Data / ODbL 1.0',
      licenceUrl: 'https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service',
      coverage: `Greater London (${(londonBusMeta?.routeCount ?? 678).toLocaleString('en-GB')} routes · ${(londonBusMeta?.stopCount ?? 20046).toLocaleString('en-GB')} NaPTAN bus stops)`,
      date: londonBusMeta?.feedDate ?? '2026-12-12',
      classification: 'Modelled Schedule',
      notes: `Official TfL bus stop sequences (${londonBusMeta?.byCategory.day ?? 459} Day, ${londonBusMeta?.byCategory['24hour'] ?? 79} 24-Hour, ${londonBusMeta?.byCategory.superloop ?? 9} Superloop, ${londonBusMeta?.byCategory.night ?? 62} Night, and ${londonBusMeta?.byCategory.school ?? 69} School routes) snapped ${londonBusMeta?.osmSnapRatePct ?? 99.4}% to OpenStreetMap London streets (${(londonBusMeta?.totalRouteLengthKm ?? 9738).toLocaleString('en-GB')} km total corridor). ${(londonBusMeta?.dailyTrips ?? 100479).toLocaleString('en-GB')} modelled weekday trips (peak ${(londonBusMeta?.peakSimultaneousBuses ?? 5354).toLocaleString('en-GB')} simultaneous buses at ${londonBusMeta?.peakTime ?? '08:15'}) — not live TfL iBus/Countdown GPS tracking.`,
      sourceUrl: 'https://tfl.gov.uk/info-for/open-data-users/',
    },
    {
      id: 'gm-bee-network',
      name: 'Greater Manchester Metrolink & Bee Network Buses',
      provider: 'Transport for Greater Manchester (TfGM) & DfT NaPTAN',
      licence: 'Open Government Licence v3.0',
      licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      coverage: 'Greater Manchester only (7 Metrolink lines, 601 bus services, 12,277 bus stops)',
      date: transitMeta?.feedDate ?? '2026-11-28',
      classification: 'Published Timetable',
      notes: 'Official TfGM GTFS schedules, calendar exceptions, and published route geometry (shapes.txt / TransXChange). Local bus coverage is limited to Greater London and Greater Manchester and is not extrapolated nationally. Live SIRI-VM GPS feeds are not connected.',
      sourceUrl: 'https://odata.tfgm.com/',
    },
    {
      id: 'airports-boundaries',
      name: 'UK Reference Boundaries & Regional Airports',
      provider: 'ONS, NRS, NISRA & UK Aeronautical Information Publication (AIP)',
      licence: 'Open Government Licence v3.0',
      licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
      coverage: 'UK Regions (19) & Counties (97); Manchester & Barton Airports',
      date: '2026-12-01',
      classification: 'Actual Geography',
      notes: 'Official ONS, National Records of Scotland, and NISRA digital boundaries for geographic context alongside verified UK AIP aerodrome coordinates.',
      sourceUrl: 'https://geoportal.statistics.gov.uk/',
    },
  ];

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Sources and Methodology"
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[86dvh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl md:inset-x-auto md:bottom-auto md:top-1/2 md:left-1/2 md:w-[min(46rem,calc(100vw-2rem))] md:max-h-[84vh] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:border"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-950">
              Sources &amp; Methodology
            </h2>
            <p className="text-[11px] text-slate-500">
              BJStudio UK Transport Map · Public Beta v0.2 (The Open Source Mapping Update) data provenance, licences &amp; simulation notes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sources and Methodology"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 space-y-4 text-xs text-slate-600">
          {/* Methodology Summary */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/75 p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-900">
              How vehicle positions are calculated (Timetable Simulation vs. Live GPS)
            </h3>
            <p className="text-[11.5px] leading-relaxed text-slate-600">
              Every animated train, Tube train, tram, and bus on this map is driven by a{' '}
              <strong className="font-semibold text-slate-800">
                synchronised 24-hour timetable simulation
              </strong>{' '}
              interpolated smoothly along real published track and road geometries between scheduled
              station stop times.{' '}
              <strong className="font-semibold text-slate-800">
                Live GPS, Darwin real-time rail feeds, TfL Trackernet, and SIRI-VM bus tracking are
                not connected in Public Beta v0.2.
              </strong>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
              <div className="rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5">
                <div className="font-semibold text-slate-900">Actual Geography</div>
                <div className="text-[10.5px] text-slate-500">
                  Real OSM rail tracks, NaPTAN stops &amp; ONS/NRS/NISRA boundaries.
                </div>
              </div>
              <div className="rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5">
                <div className="font-semibold text-teal-800">Published Timetable</div>
                <div className="text-[10.5px] text-slate-500">
                  Official National Rail &amp; TfGM GTFS stop-by-stop schedules.
                </div>
              </div>
              <div className="rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5">
                <div className="font-semibold text-amber-800">Modelled Schedule</div>
                <div className="text-[10.5px] text-slate-500">
                  Representative weekday frequencies on real TfL/NaPTAN urban tracks.
                </div>
              </div>
            </div>
          </div>

          {/* Dataset Registry */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Datasets, Licences &amp; Coverage
            </h3>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 overflow-hidden">
              {datasets.map((ds) => (
                <div key={ds.id} className="p-3 bg-white space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-semibold text-slate-900 text-xs">{ds.name}</div>
                    <div className="flex items-center gap-2 text-[10.5px] font-medium">
                      <span
                        className={
                          ds.classification === 'Published Timetable'
                            ? 'text-teal-700'
                            : ds.classification === 'Modelled Schedule'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                        }
                      >
                        {ds.classification}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono text-slate-500 tabular-nums">{ds.date}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500">
                    <span>
                      Provider: <strong className="font-medium text-slate-700">{ds.provider}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Licence:{' '}
                      {ds.licenceUrl ? (
                        <a
                          href={ds.licenceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-teal-700 hover:underline"
                        >
                          {ds.licence}
                        </a>
                      ) : (
                        <strong className="font-medium text-slate-700">{ds.licence}</strong>
                      )}
                    </span>
                    {ds.sourceUrl && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={ds.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-medium text-teal-700 hover:underline"
                        >
                          <span>Source</span>
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      </>
                    )}
                  </div>
                  <div className="text-[10.5px] text-slate-600">
                    <span className="font-medium text-slate-700">Coverage:</span> {ds.coverage}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600">{ds.notes}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Mandatory Attribution Block */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/75 p-3 space-y-1 text-[10.5px] leading-relaxed text-slate-600">
            <h3 className="text-xs font-semibold text-slate-900">
              Required Map &amp; Transport Data Attribution
            </h3>
            <p>
              Map rendering powered by{' '}
              <a
                href="https://maplibre.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-teal-700 hover:underline"
              >
                MapLibre GL JS
              </a>
              . Vector basemap tiles provided by{' '}
              <a
                href="https://openfreemap.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-teal-700 hover:underline"
              >
                OpenFreeMap
              </a>{' '}
              using OpenMapTiles schema &copy;{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-teal-700 hover:underline"
              >
                OpenStreetMap contributors
              </a>{' '}
              (ODbL 1.0). Satellite basemap layer uses Sentinel-2 cloudless 2024 by{' '}
              <a
                href="https://s2maps.eu/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-teal-700 hover:underline"
              >
                EOX IT Services GmbH
              </a>{' '}
              (contains modified Copernicus Sentinel data 2024, CC BY 4.0). Railway vector
              geometry &copy; OpenStreetMap contributors (ODbL 1.0) via Geofabrik GmbH. Powered by
              TfL Open Data (London Underground, London Buses, DLR &amp; London Trams). Contains
              National Rail / Rail Delivery Group timetable data, DfT NaPTAN, Office of Rail and
              Road (ORR), Transport for Greater Manchester (TfGM Bee Network), Open Data NI
              (Translink NIR), and ONS / NRS / NISRA statistical boundaries &copy; Crown copyright
              and database right, licensed under the Open Government Licence v3.0.
            </p>
          </div>
        </div>
      </section>
    </>
  );
};
