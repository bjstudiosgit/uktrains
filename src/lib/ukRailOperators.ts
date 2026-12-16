import {
  fetchUkRailVariants,
  type UkRailVariant,
} from './ukRailClient';

import {
  EUROSTAR_DAILY_SERVICE_COUNT,
  EUROSTAR_UNIQUE_CORRIDOR_KM,
} from './eurostarData';

export type UkOperatorCategory =
  | 'Passenger TOC'
  | 'Open-Access Operator'
  | 'Airport Express'
  | 'Sleeper Service'
  | 'Urban Rapid Transit'
  | 'Island Service'
  | 'Cross-Border Operator'
  | 'International Operator';

export interface UkRailOperatorMeta {
  readonly code: string;
  readonly shortName: string;
  readonly fullName: string;
  readonly brandColour: string;
  readonly secondaryColour: string;
  readonly line: string; // Compatibility alias
  readonly selected: string;
  readonly textColor: string;
  readonly bgClass: string;
  readonly serviceClassification: string;
  readonly scheduledDailyServices: number;
  readonly stationsServed: number;
  readonly uniqueCorridorKm: number;
  readonly geographicCoverage: string;
  readonly category: UkOperatorCategory;
  readonly primaryHubs: readonly string[];
  readonly parentGroup: string;
}

export const UK_RAIL_OPERATOR_REGISTRY: Readonly<Record<string, UkRailOperatorMeta>> = {
  VT: {
    code: 'VT',
    shortName: 'Avanti',
    fullName: 'Avanti West Coast',
    brandColour: '#004746',
    secondaryColour: '#f97316',
    line: '#004746',
    selected: '#003332',
    textColor: 'text-teal-900',
    bgClass: 'bg-teal-50',
    serviceClassification: 'Intercity Express Passenger (WCML)',
    scheduledDailyServices: 317,
    stationsServed: 46,
    uniqueCorridorKm: 2047,
    geographicCoverage: 'England, Scotland & Wales (West Coast Main Line & North Wales)',
    category: 'Passenger TOC',
    primaryHubs: ['London Euston', 'Birmingham New Street', 'Manchester Piccadilly', 'Liverpool Lime Street', 'Glasgow Central'],
    parentGroup: 'FirstGroup (70%) / Trenitalia (30%)',
  },
  GR: {
    code: 'GR',
    shortName: 'LNER',
    fullName: 'London North Eastern Railway',
    brandColour: '#ce0e2d',
    secondaryColour: '#111827',
    line: '#ce0e2d',
    selected: '#991b1b',
    textColor: 'text-red-700',
    bgClass: 'bg-red-50',
    serviceClassification: 'Intercity Express Passenger (ECML)',
    scheduledDailyServices: 204,
    stationsServed: 49,
    uniqueCorridorKm: 1837,
    geographicCoverage: 'England & Scotland (East Coast Main Line)',
    category: 'Passenger TOC',
    primaryHubs: ["London King's Cross", 'York', 'Leeds', 'Newcastle', 'Edinburgh Waverley', 'Aberdeen'],
    parentGroup: 'DfT OLR Holdings (Public Sector)',
  },
  GW: {
    code: 'GW',
    shortName: 'GWR',
    fullName: 'Great Western Railway',
    brandColour: '#0a493e',
    secondaryColour: '#d97706',
    line: '#0a493e',
    selected: '#064e3b',
    textColor: 'text-emerald-900',
    bgClass: 'bg-emerald-50',
    serviceClassification: 'High-Speed Intercity, Regional & Suburban Passenger',
    scheduledDailyServices: 1735,
    stationsServed: 261,
    uniqueCorridorKm: 3808,
    geographicCoverage: 'South West England, Thames Valley & South Wales',
    category: 'Passenger TOC',
    primaryHubs: ['London Paddington', 'Reading', 'Bristol Temple Meads', 'Cardiff Central', 'Plymouth', 'Penzance'],
    parentGroup: 'FirstGroup',
  },
  SR: {
    code: 'SR',
    shortName: 'ScotRail',
    fullName: 'ScotRail',
    brandColour: '#002664',
    secondaryColour: '#38bdf8',
    line: '#002664',
    selected: '#1e3a8a',
    textColor: 'text-blue-950',
    bgClass: 'bg-blue-50',
    serviceClassification: 'National Regional Express & Commuter Passenger',
    scheduledDailyServices: 2291,
    stationsServed: 361,
    uniqueCorridorKm: 3576,
    geographicCoverage: 'Scotland (National Rail Network)',
    category: 'Passenger TOC',
    primaryHubs: ['Glasgow Central', 'Glasgow Queen Street', 'Edinburgh Waverley', 'Aberdeen', 'Inverness'],
    parentGroup: 'Scottish Government (Scottish Rail Holdings)',
  },
  AW: {
    code: 'AW',
    shortName: 'TfW',
    fullName: 'Transport for Wales',
    brandColour: '#e11d48',
    secondaryColour: '#1e293b',
    line: '#e11d48',
    selected: '#be123c',
    textColor: 'text-rose-800',
    bgClass: 'bg-rose-50',
    serviceClassification: 'National Regional, Intercity & Commuter Passenger',
    scheduledDailyServices: 1072,
    stationsServed: 277,
    uniqueCorridorKm: 2608,
    geographicCoverage: 'Wales, English Marches & Cross-Border',
    category: 'Passenger TOC',
    primaryHubs: ['Cardiff Central', 'Swansea', 'Newport', 'Shrewsbury', 'Chester', 'Holyhead'],
    parentGroup: 'Welsh Government (Transport for Wales)',
  },
  NT: {
    code: 'NT',
    shortName: 'Northern',
    fullName: 'Northern Trains',
    brandColour: '#2563eb',
    secondaryColour: '#f59e0b',
    line: '#2563eb',
    selected: '#1d4ed8',
    textColor: 'text-blue-800',
    bgClass: 'bg-blue-50',
    serviceClassification: 'Regional, Suburban & Rural Passenger',
    scheduledDailyServices: 2755,
    stationsServed: 518,
    uniqueCorridorKm: 4308,
    geographicCoverage: 'North West, North East, Yorkshire & Humber',
    category: 'Passenger TOC',
    primaryHubs: ['Manchester Victoria', 'Manchester Piccadilly', 'Leeds', 'Liverpool Lime Street', 'Newcastle', 'Sheffield', 'Preston'],
    parentGroup: 'DfT OLR Holdings (Public Sector)',
  },
  TP: {
    code: 'TP',
    shortName: 'TransPennine',
    fullName: 'TransPennine Express',
    brandColour: '#06b6d4',
    secondaryColour: '#4338ca',
    line: '#06b6d4',
    selected: '#0891b2',
    textColor: 'text-cyan-800',
    bgClass: 'bg-cyan-50',
    serviceClassification: 'Trans-Pennine & Anglo-Scottish Intercity Express',
    scheduledDailyServices: 324,
    stationsServed: 88,
    uniqueCorridorKm: 2146,
    geographicCoverage: 'Northern England & Southern Scotland',
    category: 'Passenger TOC',
    primaryHubs: ['Manchester Piccadilly', 'Manchester Airport', 'Leeds', 'York', 'Newcastle', 'Liverpool Lime Street', 'Edinburgh Waverley', 'Glasgow Central'],
    parentGroup: 'DfT OLR Holdings (Public Sector)',
  },
  XC: {
    code: 'XC',
    shortName: 'CrossCountry',
    fullName: 'CrossCountry',
    brandColour: '#881337',
    secondaryColour: '#e11d48',
    line: '#881337',
    selected: '#701a75',
    textColor: 'text-rose-900',
    bgClass: 'bg-rose-50',
    serviceClassification: 'Long-Distance Cross-Country Intercity Passenger',
    scheduledDailyServices: 281,
    stationsServed: 112,
    uniqueCorridorKm: 3723,
    geographicCoverage: 'England, Scotland & Wales (Great Britain-wide)',
    category: 'Passenger TOC',
    primaryHubs: ['Birmingham New Street', 'Manchester Piccadilly', 'Bristol Temple Meads', 'Reading', 'Newcastle', 'Edinburgh Waverley', 'Cardiff Central'],
    parentGroup: 'Arriva UK Trains (I Squared Capital)',
  },
  EM: {
    code: 'EM',
    shortName: 'EMR',
    fullName: 'East Midlands Railway',
    brandColour: '#581c87',
    secondaryColour: '#f97316',
    line: '#581c87',
    selected: '#3b0764',
    textColor: 'text-purple-950',
    bgClass: 'bg-purple-50',
    serviceClassification: 'Intercity Express & Regional Passenger (MML)',
    scheduledDailyServices: 508,
    stationsServed: 137,
    uniqueCorridorKm: 2100,
    geographicCoverage: 'East Midlands, South Yorkshire & London (St Pancras)',
    category: 'Passenger TOC',
    primaryHubs: ['London St Pancras International', 'Nottingham', 'Leicester', 'Derby', 'Sheffield', 'Lincoln'],
    parentGroup: 'Transport UK Group',
  },
  LE: {
    code: 'LE',
    shortName: 'Greater Anglia',
    fullName: 'Greater Anglia',
    brandColour: '#d62828',
    secondaryColour: '#475569',
    line: '#d62828',
    selected: '#991b1b',
    textColor: 'text-red-800',
    bgClass: 'bg-red-50',
    serviceClassification: 'Main Line Intercity, Suburban & Rural Passenger',
    scheduledDailyServices: 1321,
    stationsServed: 143,
    uniqueCorridorKm: 1596,
    geographicCoverage: 'East Anglia, Essex, Cambridgeshire & London (Liverpool St)',
    category: 'Passenger TOC',
    primaryHubs: ['London Liverpool Street', 'Norwich', 'Ipswich', 'Cambridge', 'Colchester', 'Stansted Airport'],
    parentGroup: 'Transport UK Group',
  },
  SE: {
    code: 'SE',
    shortName: 'Southeastern',
    fullName: 'Southeastern',
    brandColour: '#0284c7',
    secondaryColour: '#1e3a8a',
    line: '#0284c7',
    selected: '#0369a1',
    textColor: 'text-sky-800',
    bgClass: 'bg-sky-50',
    serviceClassification: 'High-Speed (HS1), Commuter & Coastway Passenger',
    scheduledDailyServices: 1825,
    stationsServed: 179,
    uniqueCorridorKm: 1665,
    geographicCoverage: 'Kent, East Sussex, South East London',
    category: 'Passenger TOC',
    primaryHubs: ['London St Pancras International', 'London Charing Cross', 'London Victoria', 'London Cannon Street', 'Ashford International'],
    parentGroup: 'DfT OLR Holdings (Public Sector)',
  },
  SN: {
    code: 'SN',
    shortName: 'Southern',
    fullName: 'Southern',
    brandColour: '#15803d',
    secondaryColour: '#ca8a04',
    line: '#15803d',
    selected: '#166534',
    textColor: 'text-green-800',
    bgClass: 'bg-green-50',
    serviceClassification: 'Suburban Commuter & Coastway Regional Passenger',
    scheduledDailyServices: 1702,
    stationsServed: 194,
    uniqueCorridorKm: 1385,
    geographicCoverage: 'South London, Surrey, Sussex & Hampshire',
    category: 'Passenger TOC',
    primaryHubs: ['London Victoria', 'London Bridge', 'Brighton', 'Gatwick Airport', 'Eastbourne', 'Portsmouth Harbour'],
    parentGroup: 'Govia Thameslink Railway (Keolis / Go-Ahead)',
  },
  TL: {
    code: 'TL',
    shortName: 'Thameslink',
    fullName: 'Thameslink',
    brandColour: '#d946ef',
    secondaryColour: '#0284c7',
    line: '#d946ef',
    selected: '#a21caf',
    textColor: 'text-fuchsia-800',
    bgClass: 'bg-fuchsia-50',
    serviceClassification: 'Cross-London High-Capacity Commuter & Airport Express',
    scheduledDailyServices: 652,
    stationsServed: 139,
    uniqueCorridorKm: 972,
    geographicCoverage: 'Bedfordshire, Cambridgeshire, Hertfordshire, London, Surrey, Sussex & Kent',
    category: 'Passenger TOC',
    primaryHubs: ['London St Pancras International', 'London Bridge', 'Bedford', 'Brighton', 'Gatwick Airport', 'Cambridge', 'Peterborough'],
    parentGroup: 'Govia Thameslink Railway (Keolis / Go-Ahead)',
  },
  SW: {
    code: 'SW',
    shortName: 'SWR',
    fullName: 'South Western Railway',
    brandColour: '#0f172a',
    secondaryColour: '#0284c7',
    line: '#0f172a',
    selected: '#020617',
    textColor: 'text-slate-900',
    bgClass: 'bg-slate-100',
    serviceClassification: 'South Western Main Line, Suburban & Regional Passenger',
    scheduledDailyServices: 1618,
    stationsServed: 196,
    uniqueCorridorKm: 1941,
    geographicCoverage: 'South West London, Surrey, Hampshire, Dorset, Devon & Somerset',
    category: 'Passenger TOC',
    primaryHubs: ['London Waterloo', 'Clapham Junction', 'Woking', 'Southampton Central', 'Portsmouth Harbour', 'Bournemouth', 'Exeter St Davids'],
    parentGroup: 'FirstGroup (70%) / MTR Corporation (30%)',
  },
  CC: {
    code: 'CC',
    shortName: 'c2c',
    fullName: 'c2c',
    brandColour: '#be185d',
    secondaryColour: '#0284c7',
    line: '#be185d',
    selected: '#9d174d',
    textColor: 'text-pink-800',
    bgClass: 'bg-pink-50',
    serviceClassification: 'Essex Thameside High-Frequency Commuter Passenger',
    scheduledDailyServices: 368,
    stationsServed: 26,
    uniqueCorridorKm: 226,
    geographicCoverage: 'London (Fenchurch St) to Southend Central & Shoeburyness',
    category: 'Passenger TOC',
    primaryHubs: ['London Fenchurch Street', 'Barking', 'Upminster', 'Basildon', 'Southend Central', 'Shoeburyness'],
    parentGroup: 'Trenitalia UK',
  },
  CH: {
    code: 'CH',
    shortName: 'Chiltern',
    fullName: 'Chiltern Railways',
    brandColour: '#0369a1',
    secondaryColour: '#e11d48',
    line: '#0369a1',
    selected: '#075985',
    textColor: 'text-sky-900',
    bgClass: 'bg-sky-50',
    serviceClassification: 'Chiltern Main Line Intercity & Commuter Passenger',
    scheduledDailyServices: 353,
    stationsServed: 60,
    uniqueCorridorKm: 643,
    geographicCoverage: 'London (Marylebone), Buckinghamshire, Oxfordshire & West Midlands',
    category: 'Passenger TOC',
    primaryHubs: ['London Marylebone', 'Birmingham Moor Street', 'Oxford', 'Aylesbury', 'High Wycombe', 'Banbury'],
    parentGroup: 'Arriva UK Trains (I Squared Capital)',
  },
  ME: {
    code: 'ME',
    shortName: 'Merseyrail',
    fullName: 'Merseyrail',
    brandColour: '#eab308',
    secondaryColour: '#1e293b',
    line: '#eab308',
    selected: '#ca8a04',
    textColor: 'text-amber-800',
    bgClass: 'bg-amber-50',
    serviceClassification: 'Urban Electric Rapid Transit Passenger',
    scheduledDailyServices: 622,
    stationsServed: 69,
    uniqueCorridorKm: 200,
    geographicCoverage: 'Liverpool City Region, Wirral, Cheshire & West Lancashire',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Liverpool Central', 'Liverpool Lime Street Low Level', 'Moorfields', 'Southport', 'Chester', 'West Kirby'],
    parentGroup: 'Serco-Abellio / Merseytravel',
  },
  XR: {
    code: 'XR',
    shortName: 'Elizabeth line',
    fullName: 'Elizabeth line',
    brandColour: '#6950a1',
    secondaryColour: '#ffffff',
    line: '#6950a1',
    selected: '#581c87',
    textColor: 'text-purple-800',
    bgClass: 'bg-purple-50',
    serviceClassification: 'High-Capacity Cross-London Regional Metro Passenger',
    scheduledDailyServices: 702,
    stationsServed: 43,
    uniqueCorridorKm: 318,
    geographicCoverage: 'Reading, Heathrow Airport, Central London, Shenfield & Abbey Wood',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Paddington', 'Liverpool Street', 'Farringdon', 'Reading', 'Heathrow Terminal 5', 'Shenfield', 'Abbey Wood'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Windrush': {
    code: 'LO-Windrush',
    shortName: 'Windrush',
    fullName: 'London Overground (Windrush)',
    brandColour: '#dc2626',
    secondaryColour: '#ffffff',
    line: '#dc2626',
    selected: '#b91c1c',
    textColor: 'text-red-800',
    bgClass: 'bg-red-50',
    serviceClassification: 'East London Orbital Passenger',
    scheduledDailyServices: 585,
    stationsServed: 30,
    uniqueCorridorKm: 70,
    geographicCoverage: 'Highbury & Islington to New Cross, Clapham Junction, Crystal Palace & West Croydon',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Highbury & Islington', 'Dalston Junction', 'Whitechapel', 'New Cross Gate', 'Clapham Junction'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Lioness': {
    code: 'LO-Lioness',
    shortName: 'Lioness',
    fullName: 'London Overground (Lioness)',
    brandColour: '#f59e0b',
    secondaryColour: '#111827',
    line: '#f59e0b',
    selected: '#d97706',
    textColor: 'text-amber-800',
    bgClass: 'bg-amber-50',
    serviceClassification: 'Watford DC Suburban Commuter Passenger',
    scheduledDailyServices: 148,
    stationsServed: 19,
    uniqueCorridorKm: 28,
    geographicCoverage: 'London (Euston) to Watford Junction',
    category: 'Urban Rapid Transit',
    primaryHubs: ['London Euston', 'Willesden Junction', 'Harrow & Wealdstone', 'Watford Junction'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Mildmay': {
    code: 'LO-Mildmay',
    shortName: 'Mildmay',
    fullName: 'London Overground (Mildmay)',
    brandColour: '#2563eb',
    secondaryColour: '#ffffff',
    line: '#2563eb',
    selected: '#1d4ed8',
    textColor: 'text-blue-800',
    bgClass: 'bg-blue-50',
    serviceClassification: 'North London & West London Orbital Passenger',
    scheduledDailyServices: 350,
    stationsServed: 28,
    uniqueCorridorKm: 49,
    geographicCoverage: 'Stratford to Richmond & Clapham Junction',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Stratford', 'Highbury & Islington', 'Camden Road', 'Willesden Junction', 'Richmond', 'Clapham Junction'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Weaver': {
    code: 'LO-Weaver',
    shortName: 'Weaver',
    fullName: 'London Overground (Weaver)',
    brandColour: '#854d0e',
    secondaryColour: '#ffffff',
    line: '#854d0e',
    selected: '#713f12',
    textColor: 'text-amber-950',
    bgClass: 'bg-amber-50',
    serviceClassification: 'Lea Valley Suburban Commuter Passenger',
    scheduledDailyServices: 315,
    stationsServed: 25,
    uniqueCorridorKm: 45,
    geographicCoverage: 'London (Liverpool St) to Enfield Town, Cheshunt & Chingford',
    category: 'Urban Rapid Transit',
    primaryHubs: ['London Liverpool Street', 'Bethnal Green', 'Hackney Downs', 'Enfield Town', 'Cheshunt', 'Chingford'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Suffragette': {
    code: 'LO-Suffragette',
    shortName: 'Suffragette',
    fullName: 'London Overground (Suffragette)',
    brandColour: '#16a34a',
    secondaryColour: '#ffffff',
    line: '#16a34a',
    selected: '#15803d',
    textColor: 'text-green-800',
    bgClass: 'bg-green-50',
    serviceClassification: 'Gospel Oak to Barking Line Passenger',
    scheduledDailyServices: 141,
    stationsServed: 13,
    uniqueCorridorKm: 23,
    geographicCoverage: 'Gospel Oak to Barking Riverside',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Gospel Oak', 'Blackhorse Road', 'Barking', 'Barking Riverside'],
    parentGroup: 'Transport for London (TfL)',
  },
  'LO-Liberty': {
    code: 'LO-Liberty',
    shortName: 'Liberty',
    fullName: 'London Overground (Liberty)',
    brandColour: '#475569',
    secondaryColour: '#ffffff',
    line: '#475569',
    selected: '#334155',
    textColor: 'text-slate-800',
    bgClass: 'bg-slate-100',
    serviceClassification: 'Romford to Upminster Shuttle Passenger',
    scheduledDailyServices: 64,
    stationsServed: 3,
    uniqueCorridorKm: 5,
    geographicCoverage: 'Romford to Upminster (East London / Havering)',
    category: 'Urban Rapid Transit',
    primaryHubs: ['Romford', 'Emerson Park', 'Upminster'],
    parentGroup: 'Transport for London (TfL)',
  },
  CS: {
    code: 'CS',
    shortName: 'Caledonian',
    fullName: 'Caledonian Sleeper',
    brandColour: '#115e59',
    secondaryColour: '#e2e8f0',
    line: '#115e59',
    selected: '#134e4a',
    textColor: 'text-teal-950',
    bgClass: 'bg-teal-50',
    serviceClassification: 'Overnight First & Standard Class Sleeper Passenger',
    scheduledDailyServices: 14,
    stationsServed: 49,
    uniqueCorridorKm: 1797,
    geographicCoverage: 'London (Euston) to Edinburgh, Glasgow, Aberdeen, Inverness & Fort William',
    category: 'Sleeper Service',
    primaryHubs: ['London Euston', 'Edinburgh Waverley', 'Glasgow Central', 'Inverness', 'Aberdeen', 'Fort William'],
    parentGroup: 'Scottish Government (Scottish Rail Holdings)',
  },
  GC: {
    code: 'GC',
    shortName: 'Grand Central',
    fullName: 'Grand Central',
    brandColour: '#18181b',
    secondaryColour: '#f97316',
    line: '#18181b',
    selected: '#09090b',
    textColor: 'text-zinc-900',
    bgClass: 'bg-zinc-100',
    serviceClassification: 'Open-Access Intercity Express Passenger',
    scheduledDailyServices: 20,
    stationsServed: 17,
    uniqueCorridorKm: 538,
    geographicCoverage: "London (King's Cross) to Bradford Interchange & Sunderland",
    category: 'Open-Access Operator',
    primaryHubs: ["London King's Cross", 'York', 'Bradford Interchange', 'Sunderland', 'Hartlepool'],
    parentGroup: 'Arriva UK Trains (I Squared Capital)',
  },
  HT: {
    code: 'HT',
    shortName: 'Hull Trains',
    fullName: 'Hull Trains',
    brandColour: '#be185d',
    secondaryColour: '#1e3a8a',
    line: '#be185d',
    selected: '#9d174d',
    textColor: 'text-pink-900',
    bgClass: 'bg-pink-50',
    serviceClassification: 'Open-Access Intercity Express Passenger',
    scheduledDailyServices: 15,
    stationsServed: 10,
    uniqueCorridorKm: 362,
    geographicCoverage: "London (King's Cross) to Hull Paragon & Beverley",
    category: 'Open-Access Operator',
    primaryHubs: ["London King's Cross", 'Doncaster', 'Hull Paragon Interchange', 'Beverley'],
    parentGroup: 'FirstGroup',
  },
  LD: {
    code: 'LD',
    shortName: 'Lumo',
    fullName: 'Lumo (East Coast)',
    brandColour: '#2563eb',
    secondaryColour: '#f59e0b',
    line: '#2563eb',
    selected: '#1d4ed8',
    textColor: 'text-blue-800',
    bgClass: 'bg-blue-50',
    serviceClassification: 'All-Electric Open-Access Intercity Express',
    scheduledDailyServices: 12,
    stationsServed: 8,
    uniqueCorridorKm: 827,
    geographicCoverage: "London (King's Cross) to Newcastle, Edinburgh Waverley & Glasgow Queen Street",
    category: 'Open-Access Operator',
    primaryHubs: ["London King's Cross", 'Stevenage', 'Newcastle', 'Morpeth', 'Edinburgh Waverley', 'Glasgow Queen Street'],
    parentGroup: 'FirstGroup',
  },
  LF: {
    code: 'LF',
    shortName: 'Lumo WC',
    fullName: 'Lumo (West Coast / Stirling)',
    brandColour: '#0284c7',
    secondaryColour: '#f59e0b',
    line: '#0284c7',
    selected: '#0369a1',
    textColor: 'text-sky-800',
    bgClass: 'bg-sky-50',
    serviceClassification: 'Open-Access Intercity Express (WCML / Stirling)',
    scheduledDailyServices: 10,
    stationsServed: 12,
    uniqueCorridorKm: 747,
    geographicCoverage: 'London (Euston) to Preston, Carlisle & Stirling',
    category: 'Open-Access Operator',
    primaryHubs: ['London Euston', 'Milton Keynes Central', 'Preston', 'Carlisle', 'Stirling'],
    parentGroup: 'FirstGroup',
  },
  GX: {
    code: 'GX',
    shortName: 'Gatwick Exp',
    fullName: 'Gatwick Express',
    brandColour: '#dc2626',
    secondaryColour: '#1e293b',
    line: '#dc2626',
    selected: '#991b1b',
    textColor: 'text-red-800',
    bgClass: 'bg-red-50',
    serviceClassification: 'Dedicated Non-Stop Airport Express Passenger',
    scheduledDailyServices: 72,
    stationsServed: 7,
    uniqueCorridorKm: 102,
    geographicCoverage: 'London (Victoria) to Gatwick Airport & Brighton',
    category: 'Airport Express',
    primaryHubs: ['London Victoria', 'Gatwick Airport', 'Brighton'],
    parentGroup: 'Govia Thameslink Railway',
  },
  HX: {
    code: 'HX',
    shortName: 'Heathrow Exp',
    fullName: 'Heathrow Express',
    brandColour: '#4c1d95',
    secondaryColour: '#d97706',
    line: '#4c1d95',
    selected: '#3b0764',
    textColor: 'text-purple-950',
    bgClass: 'bg-purple-50',
    serviceClassification: 'Dedicated Non-Stop Airport Express Passenger',
    scheduledDailyServices: 152,
    stationsServed: 3,
    uniqueCorridorKm: 26,
    geographicCoverage: 'London (Paddington) to Heathrow Central & Terminal 5',
    category: 'Airport Express',
    primaryHubs: ['London Paddington', 'Heathrow Central', 'Heathrow Terminal 5'],
    parentGroup: 'Heathrow Airport Holdings',
  },
  GN: {
    code: 'GN',
    shortName: 'Great Northern',
    fullName: 'Great Northern',
    brandColour: '#7c3aed',
    secondaryColour: '#0284c7',
    line: '#7c3aed',
    selected: '#6d28d9',
    textColor: 'text-violet-800',
    bgClass: 'bg-violet-50',
    serviceClassification: 'East Coast Suburban Commuter Passenger',
    scheduledDailyServices: 403,
    stationsServed: 54,
    uniqueCorridorKm: 380,
    geographicCoverage: "London (King's Cross & Moorgate), Hertfordshire & Cambridgeshire",
    category: 'Passenger TOC',
    primaryHubs: ["London King's Cross", 'Moorgate', 'Finsbury Park', 'Welwyn Garden City', 'Stevenage', 'Cambridge', "King's Lynn"],
    parentGroup: 'Govia Thameslink Railway',
  },
  LM: {
    code: 'LM',
    shortName: 'West Midlands',
    fullName: 'West Midlands Railway',
    brandColour: '#ea580c',
    secondaryColour: '#0f766e',
    line: '#ea580c',
    selected: '#c2410c',
    textColor: 'text-orange-800',
    bgClass: 'bg-orange-50',
    serviceClassification: 'West Midlands Commuter & London Northwestern Semi-Fast Passenger',
    scheduledDailyServices: 1315,
    stationsServed: 178,
    uniqueCorridorKm: 1547,
    geographicCoverage: 'London (Euston), West Midlands, Shropshire & Staffordshire',
    category: 'Passenger TOC',
    primaryHubs: ['Birmingham New Street', 'Birmingham Snow Hill', 'London Euston', 'Milton Keynes Central', 'Coventry', 'Wolverhampton', 'Crewe', 'Liverpool Lime Street'],
    parentGroup: 'Transport UK Group',
  },
  IL: {
    code: 'IL',
    shortName: 'Island Line',
    fullName: 'Island Line',
    brandColour: '#dc2626',
    secondaryColour: '#ca8a04',
    line: '#dc2626',
    selected: '#991b1b',
    textColor: 'text-red-800',
    bgClass: 'bg-red-50',
    serviceClassification: 'Island Passenger Service (Isle of Wight)',
    scheduledDailyServices: 66,
    stationsServed: 5,
    uniqueCorridorKm: 11,
    geographicCoverage: 'Isle of Wight (Ryde Pier Head to Shanklin)',
    category: 'Island Service',
    primaryHubs: ['Ryde Pier Head', 'Ryde Esplanade', 'Shanklin'],
    parentGroup: 'South Western Railway (FirstGroup / MTR)',
  },
  NIR: {
    code: 'NIR',
    shortName: 'NI Railways',
    fullName: 'Translink NI Railways',
    brandColour: '#059669',
    secondaryColour: '#0284c7',
    line: '#059669',
    selected: '#047857',
    textColor: 'text-emerald-800',
    bgClass: 'bg-emerald-50',
    serviceClassification: 'Northern Ireland National Passenger Rail Network',
    scheduledDailyServices: 370,
    stationsServed: 53,
    uniqueCorridorKm: 367,
    geographicCoverage: 'Northern Ireland (Belfast, Derry~Londonderry, Bangor, Larne, Portadown)',
    category: 'Passenger TOC',
    primaryHubs: ['Belfast Grand Central', 'Belfast Lanyon Place', 'Derry~Londonderry', 'Bangor', 'Larne Harbour', 'Portadown', 'Coleraine', 'Portrush'],
    parentGroup: 'Northern Ireland Transport Holding Company (Translink)',
  },
  ENT: {
    code: 'ENT',
    shortName: 'Enterprise',
    fullName: 'Translink / Iarnród Éireann Enterprise',
    brandColour: '#831843',
    secondaryColour: '#059669',
    line: '#831843',
    selected: '#701a75',
    textColor: 'text-pink-900',
    bgClass: 'bg-pink-50',
    serviceClassification: 'Cross-Border Intercity Express (Belfast – Dublin)',
    scheduledDailyServices: 30,
    stationsServed: 8,
    uniqueCorridorKm: 174,
    geographicCoverage: 'Northern Ireland & Republic of Ireland (Cross-Border)',
    category: 'Cross-Border Operator',
    primaryHubs: ['Belfast Grand Central', 'Newry', 'Dundalk', 'Drogheda', 'Dublin Connolly'],
    parentGroup: 'Translink (NIR) & Iarnród Éireann (Irish Rail)',
  },
  ES: {
    code: 'ES',
    shortName: 'Eurostar',
    fullName: 'Eurostar International',
    brandColour: '#0B1F4B',
    secondaryColour: '#FACC15',
    line: '#0B1F4B',
    selected: '#FACC15',
    textColor: 'text-slate-900',
    bgClass: 'bg-amber-50',
    serviceClassification: 'International High-Speed Passenger (HS1 & Channel Tunnel · Modelled Weekday)',
    scheduledDailyServices: EUROSTAR_DAILY_SERVICE_COUNT,
    stationsServed: 6,
    uniqueCorridorKm: EUROSTAR_UNIQUE_CORRIDOR_KM,
    geographicCoverage:
      'United Kingdom, France, Belgium & Netherlands (London St Pancras – Lille – Paris / Brussels – Rotterdam – Amsterdam)',
    category: 'International Operator',
    primaryHubs: [
      'London St Pancras International',
      'Lille Europe',
      'Paris Gare du Nord',
      'Brussels-Midi',
      'Rotterdam Centraal',
      'Amsterdam Centraal',
    ],
    parentGroup: 'Eurostar Group (SNCF, CDPQ, SNCB/NMBS, Federated Hermes)',
  },
};

export const ALL_UK_OPERATOR_CODES: readonly string[] = Object.keys(UK_RAIL_OPERATOR_REGISTRY);

export function getUkRailOperator(code: string | null | undefined): UkRailOperatorMeta {
  if (!code) return UK_RAIL_OPERATOR_REGISTRY.VT;
  const upper = code.trim();
  if (UK_RAIL_OPERATOR_REGISTRY[upper]) return UK_RAIL_OPERATOR_REGISTRY[upper];
  for (const [k, v] of Object.entries(UK_RAIL_OPERATOR_REGISTRY)) {
    if (k.toLowerCase() === upper.toLowerCase()) return v;
  }
  return UK_RAIL_OPERATOR_REGISTRY.VT;
}

export function getAllUkRailOperators(): UkRailOperatorMeta[] {
  return Object.values(UK_RAIL_OPERATOR_REGISTRY);
}

// ============================================================================
// Railway Corridor Graph & Stitched Multi-Operator Topology
// ============================================================================

export interface UkCorridorEdge {
  readonly id: string;
  readonly p1: readonly [number, number];
  readonly p2: readonly [number, number];
  readonly operators: readonly string[];
  readonly tripCount: number;
  readonly variantIds: readonly string[];
}

export interface UkCorridorChain {
  readonly id: string;
  readonly path: ReadonlyArray<readonly [number, number]>;
  readonly operators: readonly string[];
  readonly tripCount: number;
  readonly variantIds: readonly string[];
  readonly bounds: {
    readonly minLat: number;
    readonly maxLat: number;
    readonly minLng: number;
    readonly maxLng: number;
  };
}

export interface UkRailCorridorSelection {
  readonly id: string;
  readonly title: string;
  readonly lat: number;
  readonly lng: number;
  readonly operators: readonly UkRailOperatorMeta[];
  readonly operatorServiceCounts: Record<string, number>;
  readonly totalDailyServices: number;
  readonly sampleOrigins: readonly string[];
  readonly sampleDestinations: readonly string[];
  readonly path: ReadonlyArray<readonly [number, number]>;
}

export interface UkOperatorNetworkSummary {
  readonly operator: UkRailOperatorMeta;
  readonly variants: UkRailVariant[];
  readonly totalRoutes: number;
  readonly originCrsList: string[];
  readonly destCrsList: string[];
  readonly servedStationCrsList: string[];
  readonly boundingBox: { minLat: number; maxLat: number; minLng: number; maxLng: number };
}

export interface UkCorridorGraph {
  readonly chains: readonly UkCorridorChain[];
  readonly edges: readonly UkCorridorEdge[];
  readonly edgesByOperator: Readonly<Record<string, UkCorridorEdge[]>>;
  readonly operatorSummaries: Readonly<Record<string, UkOperatorNetworkSummary>>;
  readonly operatorsByStationCrs: Readonly<Record<string, readonly string[]>>;
  readonly totalUniqueEdges: number;
  readonly totalSharedEdges: number;
}

function snapCoord(pt: readonly [number, number]): [number, number] {
  return [Math.round(pt[0] * 10000) / 10000, Math.round(pt[1] * 10000) / 10000];
}

function ptKey(p: readonly [number, number]): string {
  return `${p[0]},${p[1]}`;
}

let cachedGraph: UkCorridorGraph | null = null;
let graphPromise: Promise<UkCorridorGraph> | null = null;

export async function getOrBuildUkCorridorGraph(): Promise<UkCorridorGraph> {
  if (cachedGraph) return cachedGraph;
  if (!graphPromise) {
    graphPromise = fetchUkRailVariants().then((variantsMap) => {
      const variants = Object.values(variantsMap);
      const edgeMap = new Map<
        string,
        {
          p1: [number, number];
          p2: [number, number];
          ops: Set<string>;
          variantIds: Set<string>;
          trips: number;
        }
      >();

      const opVariantsMap: Record<string, UkRailVariant[]> = {};
      const opOriginsMap: Record<string, Set<string>> = {};
      const opDestsMap: Record<string, Set<string>> = {};
      const opStationsMap: Record<string, Set<string>> = {};
      const stationOpsMap: Record<string, Set<string>> = {};
      const opBBoxMap: Record<
        string,
        { minLat: number; maxLat: number; minLng: number; maxLng: number }
      > = {};

      for (const v of variants) {
        if (!opVariantsMap[v.op]) {
          opVariantsMap[v.op] = [];
          opOriginsMap[v.op] = new Set();
          opDestsMap[v.op] = new Set();
          opStationsMap[v.op] = new Set();
          opBBoxMap[v.op] = { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 };
        }
        opVariantsMap[v.op].push(v);
        if (v.originCrs) opOriginsMap[v.op].add(v.originCrs);
        if (v.destCrs) opDestsMap[v.op].add(v.destCrs);
        if (v.callingPoints) {
          for (const cp of v.callingPoints) {
            if (cp.crs) {
              opStationsMap[v.op].add(cp.crs);
              if (!stationOpsMap[cp.crs]) stationOpsMap[cp.crs] = new Set();
              stationOpsMap[cp.crs].add(v.op);
            }
          }
        }

        const path = v.path || [];
        const bbox = opBBoxMap[v.op];
        for (let i = 0; i < path.length; i++) {
          const lat = path[i][0];
          const lng = path[i][1];
          if (lat < bbox.minLat) bbox.minLat = lat;
          if (lat > bbox.maxLat) bbox.maxLat = lat;
          if (lng < bbox.minLng) bbox.minLng = lng;
          if (lng > bbox.maxLng) bbox.maxLng = lng;

          if (i < path.length - 1) {
            const p1 = snapCoord(path[i]);
            const p2 = snapCoord(path[i + 1]);
            const k1 = ptKey(p1);
            const k2 = ptKey(p2);
            if (k1 === k2) continue;
            const forward = k1 < k2;
            const edgeKey = forward ? `${k1}|${k2}` : `${k2}|${k1}`;
            let entry = edgeMap.get(edgeKey);
            if (!entry) {
              entry = {
                p1: forward ? p1 : p2,
                p2: forward ? p2 : p1,
                ops: new Set<string>(),
                variantIds: new Set<string>(),
                trips: 0,
              };
              edgeMap.set(edgeKey, entry);
            }
            entry.ops.add(v.op);
            entry.variantIds.add(v.variantId);
            entry.trips += v.tripCount;
          }
        }
      }

      const allEdges: UkCorridorEdge[] = [];
      const edgesByOp: Record<string, UkCorridorEdge[]> = {};
      const bySignature = new Map<
        string,
        { ops: string[]; edges: UkCorridorEdge[] }
      >();
      let sharedCount = 0;

      for (const [key, raw] of edgeMap.entries()) {
        const ops = Array.from(raw.ops).sort();
        const edge: UkCorridorEdge = {
          id: key,
          p1: raw.p1,
          p2: raw.p2,
          operators: ops,
          tripCount: raw.trips,
          variantIds: Array.from(raw.variantIds),
        };
        allEdges.push(edge);
        if (ops.length > 1) sharedCount++;

        for (const op of ops) {
          if (!edgesByOp[op]) edgesByOp[op] = [];
          edgesByOp[op].push(edge);
        }

        const sig = ops.join(',');
        let sigGrp = bySignature.get(sig);
        if (!sigGrp) {
          sigGrp = { ops, edges: [] };
          bySignature.set(sig, sigGrp);
        }
        sigGrp.edges.push(edge);
      }

      // Stitch connected edges with identical operator compositions into continuous polylines
      const chains: UkCorridorChain[] = [];
      let chainSeq = 0;

      for (const grp of bySignature.values()) {
        const adj = new Map<
          string,
          Array<{ idx: number; otherKey: string; otherPt: readonly [number, number] }>
        >();
        const unvisited = new Set<number>();

        for (let idx = 0; idx < grp.edges.length; idx++) {
          const e = grp.edges[idx];
          unvisited.add(idx);
          const k1 = ptKey(e.p1);
          const k2 = ptKey(e.p2);
          if (!adj.has(k1)) adj.set(k1, []);
          if (!adj.has(k2)) adj.set(k2, []);
          adj.get(k1)!.push({ idx, otherKey: k2, otherPt: e.p2 });
          adj.get(k2)!.push({ idx, otherKey: k1, otherPt: e.p1 });
        }

        for (let idx = 0; idx < grp.edges.length; idx++) {
          if (!unvisited.has(idx)) continue;
          unvisited.delete(idx);

          const startEdge = grp.edges[idx];
          const pathPts: Array<readonly [number, number]> = [startEdge.p1, startEdge.p2];
          const variantIdSet = new Set<string>(startEdge.variantIds);
          let maxTrips = startEdge.tripCount;

          // Extend forward from p2 across degree-2 vertices
          let curKey = ptKey(startEdge.p2);
          while (true) {
            const neighbors = adj.get(curKey);
            if (!neighbors || neighbors.length !== 2) break;
            const next = neighbors.find((n) => unvisited.has(n.idx));
            if (!next) break;
            unvisited.delete(next.idx);
            const nextEdge = grp.edges[next.idx];
            pathPts.push(next.otherPt);
            for (const vid of nextEdge.variantIds) variantIdSet.add(vid);
            if (nextEdge.tripCount > maxTrips) maxTrips = nextEdge.tripCount;
            curKey = next.otherKey;
          }

          // Extend backward from p1 across degree-2 vertices
          curKey = ptKey(startEdge.p1);
          while (true) {
            const neighbors = adj.get(curKey);
            if (!neighbors || neighbors.length !== 2) break;
            const prev = neighbors.find((n) => unvisited.has(n.idx));
            if (!prev) break;
            unvisited.delete(prev.idx);
            const prevEdge = grp.edges[prev.idx];
            pathPts.unshift(prev.otherPt);
            for (const vid of prevEdge.variantIds) variantIdSet.add(vid);
            if (prevEdge.tripCount > maxTrips) maxTrips = prevEdge.tripCount;
            curKey = prev.otherKey;
          }

          let minLat = 90;
          let maxLat = -90;
          let minLng = 180;
          let maxLng = -180;
          for (let p = 0; p < pathPts.length; p++) {
            const lat = pathPts[p][0];
            const lng = pathPts[p][1];
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
          }

          chains.push({
            id: `corridor-${++chainSeq}`,
            path: pathPts,
            operators: grp.ops,
            tripCount: maxTrips,
            variantIds: Array.from(variantIdSet),
            bounds: { minLat, maxLat, minLng, maxLng },
          });
        }
      }

      const summaries: Record<string, UkOperatorNetworkSummary> = {};
      for (const op of ALL_UK_OPERATOR_CODES) {
        const meta = getUkRailOperator(op);
        summaries[op] = {
          operator: meta,
          variants: opVariantsMap[op] || [],
          totalRoutes: (opVariantsMap[op] || []).length,
          originCrsList: Array.from(opOriginsMap[op] || []),
          destCrsList: Array.from(opDestsMap[op] || []),
          servedStationCrsList: Array.from(opStationsMap[op] || []),
          boundingBox: opBBoxMap[op] || { minLat: 50, maxLat: 59, minLng: -8, maxLng: 2 },
        };
      }

      const operatorsByStationCrs: Record<string, readonly string[]> = {};
      for (const [crs, opSet] of Object.entries(stationOpsMap)) {
        operatorsByStationCrs[crs] = Array.from(opSet).sort();
      }

      const graph: UkCorridorGraph = {
        chains,
        edges: allEdges,
        edgesByOperator: edgesByOp,
        operatorSummaries: summaries,
        operatorsByStationCrs,
        totalUniqueEdges: allEdges.length,
        totalSharedEdges: sharedCount,
      };

      cachedGraph = graph;
      return graph;
    });
  }
  return graphPromise;
}

function distToSegmentSquared(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
  if (l2 === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return (
    (px - (x1 + t * (x2 - x1))) * (px - (x1 + t * (x2 - x1))) +
    (py - (y1 + t * (y2 - y1))) * (py - (y1 + t * (y2 - y1)))
  );
}

export function findNearestCorridor(
  graph: UkCorridorGraph,
  variantsMap: Record<string, UkRailVariant>,
  lat: number,
  lng: number,
  activeOperators?: readonly string[],
  maxSearchDeg: number = 0.012
): UkRailCorridorSelection | null {
  if (activeOperators && activeOperators.length === 0) {
    return null;
  }

  const filterSet =
    activeOperators && !activeOperators.includes('ALL')
      ? new Set(activeOperators)
      : null;

  const maxDistSq = maxSearchDeg * maxSearchDeg;
  let bestDistSq = maxDistSq;
  let bestChain: UkCorridorChain | null = null;
  let bestLat = lat;
  let bestLng = lng;

  for (let i = 0; i < graph.chains.length; i++) {
    const chain = graph.chains[i];
    if (filterSet && !chain.operators.some((op) => filterSet.has(op))) {
      continue;
    }
    const b = chain.bounds;
    if (
      lat < b.minLat - maxSearchDeg ||
      lat > b.maxLat + maxSearchDeg ||
      lng < b.minLng - maxSearchDeg ||
      lng > b.maxLng + maxSearchDeg
    ) {
      continue;
    }

    const pts = chain.path;
    for (let j = 0; j < pts.length - 1; j++) {
      const p1 = pts[j];
      const p2 = pts[j + 1];
      const dSq = distToSegmentSquared(lat, lng, p1[0], p1[1], p2[0], p2[1]);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestChain = chain;
        bestLat = (p1[0] + p2[0]) / 2;
        bestLng = (p1[1] + p2[1]) / 2;
      }
    }
  }

  if (!bestChain) return null;

  const activeOpsOnChain = filterSet
    ? bestChain.operators.filter((op) => filterSet.has(op))
    : bestChain.operators;

  const operators = activeOpsOnChain.map((code) => getUkRailOperator(code));
  const operatorServiceCounts: Record<string, number> = {};
  const originSet = new Set<string>();
  const destSet = new Set<string>();

  for (const vId of bestChain.variantIds) {
    const v = variantsMap[vId];
    if (v && (!filterSet || filterSet.has(v.op))) {
      operatorServiceCounts[v.op] = (operatorServiceCounts[v.op] || 0) + v.tripCount;
      if (v.origin) originSet.add(v.origin);
      if (v.destination) destSet.add(v.destination);
    }
  }

  let title = 'Railway Corridor';
  if (operators.length === 1) {
    title = `${operators[0].fullName} Corridor`;
  } else {
    title = `Shared Corridor (${operators.length} Operators: ${operators.map((o) => o.shortName).join(' · ')})`;
  }

  return {
    id: bestChain.id,
    title,
    lat: bestLat,
    lng: bestLng,
    operators,
    operatorServiceCounts,
    totalDailyServices: bestChain.tripCount,
    sampleOrigins: Array.from(originSet).slice(0, 6),
    sampleDestinations: Array.from(destSet).slice(0, 6),
    path: bestChain.path,
  };
}
