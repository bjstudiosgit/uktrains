import type { LatLngPoint } from './greaterManchesterBoundary';
import type { AccessPlaceOption } from '../lib/transitAccessTypes';

export type GreaterManchesterAirportId = 'manchester-airport' | 'barton-airport';

export interface AirportRunway {
  designation: string;
  lengthM: number;
  widthM: number;
  surface: string;
  note?: string;
  /** Exact UK AIP threshold coordinates [start, end] */
  endpoints: [LatLngPoint, LatLngPoint];
}

export interface GreaterManchesterAirport {
  id: GreaterManchesterAirportId;
  name: string;
  shortName: string;
  iata: string | null;
  icao: string;
  category: 'International Airport' | 'General Aviation Aerodrome';
  borough: string;
  locality: string;
  operator: string;
  openedYear: number;
  elevationFt: number;
  elevationM: number;
  /** Aerodrome reference / main visual pin location */
  center: LatLngPoint;
  /** Public transport entrance / station hub for travel-time heat map routing */
  accessPoint: LatLngPoint;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  summary: string;
  transitLinks: readonly string[];
  runways: readonly AirportRunway[];
  officialUrl: string;
}

/**
 * Greater Manchester licensed airports with verified UK AIP coordinates and runway thresholds:
 * 1. Manchester Airport (MAN / EGCC) — Ringway, Manchester
 * 2. City Airport / Manchester Barton Aerodrome (EGCB) — Barton / Eccles, Salford
 */
export const GREATER_MANCHESTER_AIRPORTS: readonly GreaterManchesterAirport[] = [
  {
    id: 'manchester-airport',
    name: 'Manchester Airport',
    shortName: 'Manchester Airport',
    iata: 'MAN',
    icao: 'EGCC',
    category: 'International Airport',
    borough: 'Manchester',
    locality: 'Ringway',
    operator: 'Manchester Airports Group (MAG)',
    openedYear: 1938,
    elevationFt: 257,
    elevationM: 78,
    center: { lat: 53.3619, lng: -2.2729 },
    accessPoint: { lat: 53.3653, lng: -2.2728 },
    bounds: {
      north: 53.372,
      south: 53.329,
      east: -2.253,
      west: -2.316,
    },
    summary:
      'UK\'s third-busiest international airport with two full-length parallel runways, three passenger terminals, and an integrated rail, Metrolink, and bus interchange.',
    transitLinks: [
      'National Rail (MIA · Northern, TransPennine Express, Transport for Wales)',
      'Metrolink Navy Line terminus',
      'Bee Network bus & coach station',
    ],
    runways: [
      {
        designation: '05L / 23R',
        lengthM: 3048,
        widthM: 45,
        surface: 'Concrete / Asphalt',
        endpoints: [
          { lat: 53.3475, lng: -2.28783 },
          { lat: 53.36133, lng: -2.25933 },
        ],
      },
      {
        designation: '05R / 23L',
        lengthM: 3050,
        widthM: 45,
        surface: 'Concrete / Grooved Asphalt',
        endpoints: [
          { lat: 53.332, lng: -2.31067 },
          { lat: 53.34817, lng: -2.27717 },
        ],
      },
    ],
    officialUrl: 'https://www.manchesterairport.co.uk/',
  },
  {
    id: 'barton-airport',
    name: 'City Airport (Manchester Barton)',
    shortName: 'Barton Airport',
    iata: null,
    icao: 'EGCB',
    category: 'General Aviation Aerodrome',
    borough: 'Salford',
    locality: 'Barton / Eccles',
    operator: 'City Airport Ltd',
    openedYear: 1930,
    elevationFt: 73,
    elevationM: 22,
    center: { lat: 53.47167, lng: -2.38972 },
    accessPoint: { lat: 53.4709, lng: -2.3887 },
    bounds: {
      north: 53.477,
      south: 53.467,
      east: -2.38,
      west: -2.399,
    },
    summary:
      'Historic licensed general aviation aerodrome opened in 1930 with Britain\'s first purpose-built municipal airport control tower, four grass runways, flight schools, and helicopter operations.',
    transitLinks: [
      'Bee Network buses on Liverpool Road (A57)',
      'Eccles Metrolink & Patricroft Rail nearby',
    ],
    runways: [
      {
        designation: '08L / 26R',
        lengthM: 641,
        widthM: 30,
        surface: 'Grass',
        endpoints: [
          { lat: 53.4715, lng: -2.39533 },
          { lat: 53.47217, lng: -2.38583 },
        ],
      },
      {
        designation: '08R / 26L',
        lengthM: 626,
        widthM: 32,
        surface: 'Grass',
        endpoints: [
          { lat: 53.47117, lng: -2.39433 },
          { lat: 53.472, lng: -2.385 },
        ],
      },
      {
        designation: '02 / 20',
        lengthM: 518,
        widthM: 32,
        surface: 'Grass',
        endpoints: [
          { lat: 53.47, lng: -2.3895 },
          { lat: 53.474, lng: -2.38783 },
        ],
      },
      {
        designation: '14 / 32',
        lengthM: 398,
        widthM: 32,
        surface: 'Grass',
        note: 'Restricted / auxiliary',
        endpoints: [
          { lat: 53.47367, lng: -2.389 },
          { lat: 53.47117, lng: -2.38467 },
        ],
      },
    ],
    officialUrl: 'https://www.visitcityairport.co.uk/',
  },
] as const;

export const GREATER_MANCHESTER_AIRPORTS_BY_ID: Record<
  GreaterManchesterAirportId,
  GreaterManchesterAirport
> = {
  'manchester-airport': GREATER_MANCHESTER_AIRPORTS[0],
  'barton-airport': GREATER_MANCHESTER_AIRPORTS[1],
};

export function airportToAccessPlace(airport: GreaterManchesterAirport): AccessPlaceOption {
  const codeLabel = airport.iata ? `${airport.iata} / ${airport.icao}` : airport.icao;
  return {
    id: `airport:${airport.id}`,
    label: airport.name,
    subtitle: `${codeLabel} · ${airport.locality}, ${airport.borough}`,
    kind: 'airport',
    lat: airport.accessPoint.lat,
    lng: airport.accessPoint.lng,
  };
}
