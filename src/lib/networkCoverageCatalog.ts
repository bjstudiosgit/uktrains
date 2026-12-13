import type { UkRailManifest } from './ukRailClient';
import type { UkRoadManifest } from './ukRoadsClient';
import type { TubeNetworkMeta } from './londonTubeClient';
import type { LondonBusMeta } from './londonBusClient';
import type { UkMetroNetworkDataset, UkMetroSystemId } from './ukMetroTramsClient';
import type { TransitDatasetMeta } from './transitTypes';

export const KM_TO_MILES = 0.621371;

export interface UkRailTimetableManifest {
  generatedAt: string;
  sampleDate: string;
  sampleDateIso: string;
  feedDate: string;
  totals: {
    scheduledServices: number;
    gbServices: number;
    niServices: number;
    routeVariants: number;
    activeOperators: number;
    matchedStations: number;
    peakSimultaneousActiveTrains: number;
    peakTime: string;
    byCountry: Record<string, number>;
  };
}

export type CoverageTier = 'complete_uk' | 'complete_network' | 'partial_regional';
export type DataBasis = 'geography_only' | 'published_timetable' | 'modelled_schedule';

export interface NetworkCoverageEntry {
  readonly id: string;
  readonly name: string;
  readonly region: string;
  readonly operator: string;
  readonly color: string;
  readonly coverageTier: CoverageTier;
  readonly coverageLabel: string;
  readonly dataBasis: DataBasis;
  readonly dataBasisLabel: string;
  readonly stationsOrStops: number | null;
  readonly routesOrLines: string;
  readonly scheduledJourneys: number | null;
  readonly activeSimulated: number | null;
  readonly lengthKm: number | null;
  readonly publicationDate: string;
  readonly provider: string;
  readonly licence: string;
}

export interface CoverageDashboardInputs {
  ukRailManifest: UkRailManifest | null;
  ukRoadManifest: UkRoadManifest | null;
  ukRailTimetableManifest: UkRailTimetableManifest | null;
  tubeNetworkMeta: TubeNetworkMeta | null;
  londonBusMeta?: LondonBusMeta | null;
  ukMetroNetwork: UkMetroNetworkDataset | null;
  transitMeta: TransitDatasetMeta | null;
  activeUkTrains: number;
  activeTubeTrains: number;
  activeLondonBuses?: number;
  ukMetroSystemActiveCounts: Readonly<Record<string, number>>;
  activeMetrolinkTrams: number;
  activeGmBuses: number;
  trainSimVisible: boolean;
  tubeSimVisible: boolean;
  londonBusSimVisible?: boolean;
  ukMetroSimVisible: boolean;
  tramSimVisible: boolean;
  busSimVisible: boolean;
}

/**
 * Verified bundled baseline counts from the generated static manifests so the
 * Coverage Dashboard displays accurate figures even before lazy-loaded overlays
 * are activated, updating live whenever manifests or simulations load.
 */
const BUNDLED_METRO_BASELINE: Readonly<
  Record<
    UkMetroSystemId,
    {
      name: string;
      region: string;
      operator: string;
      color: string;
      stations: number;
      lines: number;
      trackKm: number;
      trips: number;
      source: string;
      licence: string;
      dataBasis: DataBasis;
      dataBasisLabel: string;
    }
  >
> = {
  'glasgow-subway': {
    name: 'Glasgow Subway',
    region: 'Glasgow, Scotland',
    operator: 'SPT',
    color: '#F58220',
    stations: 15,
    lines: 2,
    trackKm: 20.8,
    trips: 416,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'tyne-wear-metro': {
    name: 'Tyne and Wear Metro',
    region: 'Newcastle & Sunderland',
    operator: 'Nexus',
    color: '#EAB308',
    stations: 60,
    lines: 2,
    trackKm: 132.1,
    trips: 412,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'london-dlr': {
    name: 'Docklands Light Railway (DLR)',
    region: 'East & SE London',
    operator: 'TfL / KeolisAmey',
    color: '#00AFAD',
    stations: 45,
    lines: 1,
    trackKm: 41.2,
    trips: 1126,
    source: 'TfL Unified API & Geofabrik OSM',
    licence: 'TfL Open Data / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + TfL route/frequency',
  },
  'sheffield-supertram': {
    name: 'Sheffield Supertram',
    region: 'Sheffield & Rotherham',
    operator: 'South Yorkshire Future Trams',
    color: '#0072CE',
    stations: 51,
    lines: 4,
    trackKm: 52.8,
    trips: 584,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'nottingham-net': {
    name: 'Nottingham Express Transit (NET)',
    region: 'Nottinghamshire',
    operator: 'Tramlink Nottingham',
    color: '#009E49',
    stations: 50,
    lines: 2,
    trackKm: 37.8,
    trips: 556,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'west-midlands-metro': {
    name: 'West Midlands Metro',
    region: 'Birmingham & Wolverhampton',
    operator: 'Midland Metro Ltd (TfWM)',
    color: '#0075C9',
    stations: 32,
    lines: 1,
    trackKm: 23.0,
    trips: 312,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'edinburgh-trams': {
    name: 'Edinburgh Trams',
    region: 'Edinburgh, Scotland',
    operator: 'Edinburgh Trams',
    color: '#C8102E',
    stations: 23,
    lines: 1,
    trackKm: 18.6,
    trips: 322,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
  'london-trams': {
    name: 'London Trams',
    region: 'Croydon & South London',
    operator: 'TfL / TOL',
    color: '#6CBE45',
    stations: 39,
    lines: 2,
    trackKm: 25.5,
    trips: 935,
    source: 'TfL Unified API & Geofabrik OSM',
    licence: 'TfL Open Data / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + TfL route/frequency',
  },
  'blackpool-tramway': {
    name: 'Blackpool Tramway',
    region: 'Blackpool & Fleetwood',
    operator: 'Blackpool Transport',
    color: '#7C3AED',
    stations: 40,
    lines: 1,
    trackKm: 18.7,
    trips: 250,
    source: 'DfT NaPTAN 940 & Geofabrik OSM',
    licence: 'OGL v3.0 / ODbL 1.0',
    dataBasis: 'modelled_schedule',
    dataBasisLabel: 'Real track + Modelled weekday',
  },
};

export function buildNetworkCoverageRows(inputs: CoverageDashboardInputs): NetworkCoverageEntry[] {
  const {
    ukRailManifest,
    ukRoadManifest,
    ukRailTimetableManifest,
    tubeNetworkMeta,
    londonBusMeta = null,
    ukMetroNetwork,
    transitMeta,
    activeUkTrains,
    activeTubeTrains,
    activeLondonBuses = 0,
    ukMetroSystemActiveCounts,
    activeMetrolinkTrams,
    activeGmBuses,
    trainSimVisible,
    tubeSimVisible,
    londonBusSimVisible = false,
    ukMetroSimVisible,
    tramSimVisible,
    busSimVisible,
  } = inputs;

  const railPubDate =
    ukRailTimetableManifest?.feedDate ??
    ukRailManifest?.generatedAt?.slice(0, 10) ??
    '2026-11-19';
  const roadPubDate = ukRoadManifest?.osmReplicationIso?.slice(0, 10) ?? '2026-12-04';
  const tubePubDate = tubeNetworkMeta?.generatedAt?.slice(0, 10) ?? '2026-12-06';
  const londonBusPubDate = londonBusMeta?.feedDate ?? '2026-12-12';
  const metroPubDate = ukMetroNetwork?.generatedAt?.slice(0, 10) ?? '2026-12-06';
  const gmPubDate = transitMeta?.feedDate ?? '2026-11-28';

  const metroById = new Map(ukMetroNetwork?.systems.map((s) => [s.id, s]) ?? []);

  const metroIds: UkMetroSystemId[] = [
    'glasgow-subway',
    'tyne-wear-metro',
    'london-dlr',
    'sheffield-supertram',
    'nottingham-net',
    'west-midlands-metro',
    'edinburgh-trams',
    'london-trams',
    'blackpool-tramway',
  ];

  const metroRows: NetworkCoverageEntry[] = metroIds.map((id) => {
    const base = BUNDLED_METRO_BASELINE[id];
    const live = metroById.get(id);
    const stations = live?.stationCount ?? base.stations;
    const lines = live?.lineCount ?? base.lines;
    const trackKm = live?.trackKm ?? base.trackKm;
    const trips = live?.tripCount ?? base.trips;
    return {
      id,
      name: base.name,
      region: base.region,
      operator: base.operator,
      color: base.color,
      coverageTier: 'complete_network',
      coverageLabel: 'Complete network',
      dataBasis: base.dataBasis,
      dataBasisLabel: base.dataBasisLabel,
      stationsOrStops: stations,
      routesOrLines: `${lines} ${lines === 1 ? 'line' : 'lines'}`,
      scheduledJourneys: trips,
      activeSimulated: ukMetroSimVisible ? (ukMetroSystemActiveCounts[id] ?? 0) : null,
      lengthKm: trackKm,
      publicationDate: metroPubDate,
      provider: base.source,
      licence: base.licence,
    };
  });

  const rows: NetworkCoverageEntry[] = [
    {
      id: 'national-rail',
      name: 'National Rail (GB & NI)',
      region: 'United Kingdom (4 nations)',
      operator: `${ukRailTimetableManifest?.totals.activeOperators ?? 36} train operators`,
      color: '#be123c',
      coverageTier: 'complete_uk',
      coverageLabel: 'Complete UK',
      dataBasis: 'published_timetable',
      dataBasisLabel: 'Real track + Published timetable',
      stationsOrStops: 2629,
      routesOrLines: `${(ukRailTimetableManifest?.totals.routeVariants ?? 4345).toLocaleString('en-GB')} route variants`,
      scheduledJourneys: ukRailTimetableManifest?.totals.scheduledServices ?? 22732,
      activeSimulated: trainSimVisible ? activeUkTrains : null,
      lengthKm: ukRailManifest ? Math.round(ukRailManifest.totals.estimatedRouteLengthKm) : 20219,
      publicationDate: railPubDate,
      provider: 'Network Rail / RDG, Open Data NI, ORR, DfT NaPTAN & Geofabrik OSM',
      licence: 'OGL v3.0 / ODbL 1.0',
    },
    {
      id: 'london-underground',
      name: 'London Underground',
      region: 'Greater London',
      operator: 'Transport for London (TfL)',
      color: '#0019A8',
      coverageTier: 'complete_network',
      coverageLabel: 'Complete network',
      dataBasis: 'modelled_schedule',
      dataBasisLabel: 'Real track + TfL timetable/frequency',
      stationsOrStops: tubeNetworkMeta?.stationCount ?? 272,
      routesOrLines: `${tubeNetworkMeta?.lineCount ?? 11} lines`,
      scheduledJourneys: tubeNetworkMeta?.dailyTrips ?? 7212,
      activeSimulated: tubeSimVisible ? activeTubeTrains : null,
      lengthKm: tubeNetworkMeta ? Math.round(tubeNetworkMeta.totalRouteLengthKm) : 526,
      publicationDate: tubePubDate,
      provider: 'TfL Unified API & Geofabrik OSM',
      licence: 'TfL Open Data / ODbL 1.0',
    },
    // Insert Glasgow, Tyne & Wear, DLR right after London Underground
    metroRows[0],
    metroRows[1],
    metroRows[2],
    // Manchester Metrolink
    {
      id: 'manchester-metrolink',
      name: 'Manchester Metrolink',
      region: 'Greater Manchester',
      operator: 'TfGM / Bee Network',
      color: '#db2777',
      coverageTier: 'complete_network',
      coverageLabel: 'Complete network',
      dataBasis: 'published_timetable',
      dataBasisLabel: 'Real track + Published GTFS',
      stationsOrStops: transitMeta?.counts.tramStopsTotal ?? 199,
      routesOrLines: `${transitMeta?.counts.tramServices ?? 7} lines (${transitMeta?.counts.tramVariants ?? 93} variants)`,
      scheduledJourneys: 1940,
      activeSimulated: tramSimVisible ? activeMetrolinkTrams : null,
      lengthKm: 103,
      publicationDate: gmPubDate,
      provider: 'TfGM Bee Network GTFS & DfT NaPTAN',
      licence: 'OGL v3.0',
    },
    // Remaining 6 UK tram systems
    metroRows[3],
    metroRows[4],
    metroRows[5],
    metroRows[6],
    metroRows[7],
    metroRows[8],
    // London Buses (TfL) — Regional / Greater London complete bus network
    {
      id: 'london-buses',
      name: 'London Buses (TfL)',
      region: 'Greater London',
      operator: 'Transport for London (TfL)',
      color: '#DC241F',
      coverageTier: 'partial_regional',
      coverageLabel: 'Regional (Greater London)',
      dataBasis: 'modelled_schedule',
      dataBasisLabel: 'TfL stops + OSM streets + Modelled weekday',
      stationsOrStops: londonBusMeta?.stopCount ?? 20046,
      routesOrLines: `${(londonBusMeta?.routeCount ?? 678).toLocaleString('en-GB')} routes (${(londonBusMeta?.variantCount ?? 1348).toLocaleString('en-GB')} variants)`,
      scheduledJourneys: londonBusMeta?.dailyTrips ?? 100479,
      activeSimulated: londonBusSimVisible ? activeLondonBuses : null,
      lengthKm: londonBusMeta ? Math.round(londonBusMeta.totalRouteLengthKm) : 9738,
      publicationDate: londonBusPubDate,
      provider: 'TfL Open Data (Bus Sequences) & Geofabrik UK OSM',
      licence: 'TfL Open Data / ODbL 1.0',
    },
    // Greater Manchester Bee Network Buses (Explicitly Partial / Regional!)
    {
      id: 'gm-bee-buses',
      name: 'Greater Manchester Bee Network Buses',
      region: 'Greater Manchester only',
      operator: 'TfGM Bee Network',
      color: '#0284c7',
      coverageTier: 'partial_regional',
      coverageLabel: 'Regional (Greater Manchester)',
      dataBasis: 'published_timetable',
      dataBasisLabel: 'Real routes + Published GTFS',
      stationsOrStops: transitMeta?.counts.busStopsTotal ?? 12277,
      routesOrLines: `${transitMeta?.counts.busServices ?? 601} bus services`,
      scheduledJourneys: 122904,
      activeSimulated: busSimVisible ? activeGmBuses : null,
      lengthKm: null,
      publicationDate: gmPubDate,
      provider: 'TfGM Bee Network GTFS, TransXChange & DfT NaPTAN',
      licence: 'OGL v3.0',
    },
    // UK Road Networks (Geography only, complete UK)
    {
      id: 'uk-roads',
      name: 'United Kingdom Road Networks',
      region: 'United Kingdom (4 nations)',
      operator: 'National Highways / Local Authorities',
      color: '#15803d',
      coverageTier: 'complete_uk',
      coverageLabel: 'Complete UK',
      dataBasis: 'geography_only',
      dataBasisLabel: 'Actual geography (no road traffic sim)',
      stationsOrStops: null,
      routesOrLines: `${(ukRoadManifest?.totals.segments ?? 2358353).toLocaleString('en-GB')} OSM ways`,
      scheduledJourneys: null,
      activeSimulated: null,
      lengthKm: ukRoadManifest ? Math.round(ukRoadManifest.totals.totalLengthKm) : 455127,
      publicationDate: roadPubDate,
      provider: 'OpenStreetMap via Geofabrik UK',
      licence: 'ODbL 1.0',
    },
  ];

  return rows;
}
