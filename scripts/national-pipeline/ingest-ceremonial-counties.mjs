import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import yauzl from 'yauzl';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = path.join(ROOT_DIR, 'public/data');

const OS_CEREMONIAL_ZIP_URL =
  'https://1897589978-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FcNpJpLP8RROUaWVQo5ea%2Fuploads%2FW6dG0SQbHWSQNZa8v3Y3%2Fboundary-line-ceremonial-counties-shp.zip?alt=media&token=9b6827ca-a2f7-4f3f-8d68-a19c4891dc25';

const OSNI_COUNTIES_GEOJSON_URL =
  'https://admin.opendatani.gov.uk/dataset/d0385f2d-6beb-4aff-87dc-f1bf357d792d/resource/108d8567-3ec7-4403-8912-bcc6233bf361/download/osni_open_data_largescale_boundaries_county_boundaries.geojson';

const OS_BOUNDARY_LINE_SOURCE =
  'Ordnance Survey Boundary-Line Supplementary Ceremonial Counties';
const OS_BOUNDARY_LINE_VINTAGE = 'OS Boundary-Line Supplementary (July 2015)';
const OS_BOUNDARY_LINE_ATTRIBUTION =
  'Contains OS data © Crown copyright and database right (UK OGL v3.0)';

const OSNI_SOURCE =
  'Ordnance Survey Northern Ireland (LPS) Open Data — Largescale County Boundaries';
const OSNI_VINTAGE = 'OSNI Largescale Boundaries (November 2025)';
const OSNI_ATTRIBUTION =
  'Contains OSNI data © Crown copyright and database right (UK OGL v3.0 / LPS)';

const ENGLISH_CEREMONIAL_NAME_MAP = {
  Bedfordshire: 'Bedfordshire',
  Berkshire: 'Berkshire',
  Bristol: 'Bristol',
  Buckinghamshire: 'Buckinghamshire',
  Cambridgeshire: 'Cambridgeshire',
  Cheshire: 'Cheshire',
  'City and County of the City of London': 'City of London',
  Cornwall: 'Cornwall',
  Cumbria: 'Cumbria',
  Derbyshire: 'Derbyshire',
  Devon: 'Devon',
  Dorset: 'Dorset',
  Durham: 'Durham',
  'East Riding of Yorkshire': 'East Riding of Yorkshire',
  'East Sussex': 'East Sussex',
  Essex: 'Essex',
  Gloucestershire: 'Gloucestershire',
  'Greater London': 'Greater London',
  'Greater Manchester': 'Greater Manchester',
  Hampshire: 'Hampshire',
  Herefordshire: 'Herefordshire',
  Hertfordshire: 'Hertfordshire',
  'Isle of Wight': 'Isle of Wight',
  Kent: 'Kent',
  Lancashire: 'Lancashire',
  Leicestershire: 'Leicestershire',
  Lincolnshire: 'Lincolnshire',
  Merseyside: 'Merseyside',
  Norfolk: 'Norfolk',
  'North Yorkshire': 'North Yorkshire',
  Northamptonshire: 'Northamptonshire',
  Northumberland: 'Northumberland',
  Nottinghamshire: 'Nottinghamshire',
  Oxfordshire: 'Oxfordshire',
  Rutland: 'Rutland',
  Shropshire: 'Shropshire',
  Somerset: 'Somerset',
  'South Yorkshire': 'South Yorkshire',
  Staffordshire: 'Staffordshire',
  Suffolk: 'Suffolk',
  Surrey: 'Surrey',
  'Tyne & Wear': 'Tyne and Wear',
  Warwickshire: 'Warwickshire',
  'West Midlands': 'West Midlands',
  'West Sussex': 'West Sussex',
  'West Yorkshire': 'West Yorkshire',
  Wiltshire: 'Wiltshire',
  Worcestershire: 'Worcestershire',
};

const WELSH_PRESERVED_NAME_MAP = {
  Clwyd: 'Clwyd',
  Dyfed: 'Dyfed',
  Gwent: 'Gwent',
  Gwynedd: 'Gwynedd',
  'Mid Glamorgan': 'Mid Glamorgan',
  Powys: 'Powys',
  'South Glamorgan': 'South Glamorgan',
  'West Glamorgan': 'West Glamorgan',
};

const SCOTTISH_LIEUTENANCY_NAME_MAP = {
  Aberdeenshire: 'Aberdeenshire',
  Angus: 'Angus',
  'Argyll and Bute': 'Argyll and Bute',
  'Ayrshire and Arran': 'Ayrshire and Arran',
  Banffshire: 'Banffshire',
  Berwickshire: 'Berwickshire',
  Caithness: 'Caithness',
  'City of Aberdeen': 'City of Aberdeen',
  'City of Dundee': 'City of Dundee',
  'City of Edinburgh': 'City of Edinburgh',
  'City of Glasgow': 'City of Glasgow',
  Clackmannan: 'Clackmannan',
  Dumfries: 'Dumfries',
  Dunbartonshire: 'Dunbartonshire',
  'East Lothian': 'East Lothian',
  Fife: 'Fife',
  Inverness: 'Inverness',
  Kincardineshire: 'Kincardineshire',
  Lanarkshire: 'Lanarkshire',
  Midlothian: 'Midlothian',
  Moray: 'Moray',
  Nairn: 'Nairn',
  Orkney: 'Orkney',
  'Perth and Kinross': 'Perth and Kinross',
  Renfrewshire: 'Renfrewshire',
  'Ross and Cromarty': 'Ross and Cromarty',
  'Roxburgh, Ettrick and Lauderdale': 'Roxburgh, Ettrick and Lauderdale',
  Shetland: 'Shetland',
  'Stirling and Falkirk': 'Stirling and Falkirk',
  Sutherland: 'Sutherland',
  'The Stewartry of Kirkcudbright': 'The Stewartry of Kirkcudbright',
  Tweeddale: 'Tweeddale',
  'West Lothian': 'West Lothian',
  'Western Isles': 'Western Isles',
  Wigtown: 'Wigtown',
};

const NI_TRADITIONAL_NAME_MAP = {
  ANTRIM: 'Antrim',
  ARMAGH: 'Armagh',
  DOWN: 'Down',
  FERMANAGH: 'Fermanagh',
  LONDONDERRY: 'Londonderry',
  TYRONE: 'Tyrone',
};

const PALETTE = [
  '#7c3aed', // Purple
  '#0d9488', // Teal
  '#ea580c', // Orange
  '#2563eb', // Blue
  '#dc2626', // Red
  '#16a34a', // Green
  '#db2777', // Pink
  '#d97706', // Amber
  '#4f46e5', // Indigo
  '#0891b2', // Cyan
  '#65a30d', // Olive/Lime
  '#9333ea', // Violet
];

function osgb36ToWgs84(E, N) {
  const a = 6377563.396;
  const b = 6356256.909;
  const F0 = 0.9996012717;
  const lat0 = (49.0 * Math.PI) / 180;
  const lon0 = (-2.0 * Math.PI) / 180;
  const N0 = -100000.0;
  const E0 = 400000.0;
  const e2 = 1.0 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n * n * n;

  let lat = lat0;
  let M = 0.0;
  while (true) {
    lat = (N - N0 - M) / (a * F0) + lat;
    const Ma = (1.0 + n + 1.25 * n2 + 1.25 * n3) * (lat - lat0);
    const Mb = (3.0 * n + 3.0 * n2 + 2.625 * n3) * Math.sin(lat - lat0) * Math.cos(lat + lat0);
    const Mc = (1.875 * n2 + 1.875 * n3) * Math.sin(2.0 * (lat - lat0)) * Math.cos(2.0 * (lat + lat0));
    const Md = (35.0 / 24.0) * n3 * Math.sin(3.0 * (lat - lat0)) * Math.cos(3.0 * (lat + lat0));
    M = b * F0 * (Ma - Mb + Mc - Md);
    if (Math.abs(N - N0 - M) < 1e-4) break;
  }

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);
  const nu = (a * F0) / Math.sqrt(1.0 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1.0 - e2)) / Math.pow(1.0 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1.0;

  const VII = tanLat / (2.0 * rho * nu);
  const VIII =
    (tanLat / (24.0 * rho * nu ** 3)) *
    (5.0 + 3.0 * tanLat ** 2 + eta2 - 9.0 * tanLat ** 2 * eta2);
  const IX =
    (tanLat / (720.0 * rho * nu ** 5)) *
    (61.0 + 90.0 * tanLat ** 2 + 45.0 * tanLat ** 4);
  const secLat = 1.0 / cosLat;
  const X = secLat / nu;
  const XI = (secLat / (6.0 * nu ** 3)) * (nu / rho + 2.0 * tanLat ** 2);
  const XII = (secLat / (120.0 * nu ** 5)) * (5.0 + 28.0 * tanLat ** 2 + 24.0 * tanLat ** 4);
  const XIIA =
    (secLat / (5040.0 * nu ** 7)) *
    (61.0 + 662.0 * tanLat ** 2 + 1320.0 * tanLat ** 4 + 720.0 * tanLat ** 6);

  const dE = E - E0;
  const latOsgb = lat - VII * dE ** 2 + VIII * dE ** 4 - IX * dE ** 6;
  const lonOsgb = lon0 + X * dE - XI * dE ** 3 + XII * dE ** 5 - XIIA * dE ** 7;

  const sinP = Math.sin(latOsgb);
  const cosP = Math.cos(latOsgb);
  const nu1 = a / Math.sqrt(1.0 - e2 * sinP ** 2);
  const x1 = nu1 * cosP * Math.cos(lonOsgb);
  const y1 = nu1 * cosP * Math.sin(lonOsgb);
  const z1 = (1.0 - e2) * nu1 * sinP;

  const tx = 446.448;
  const ty = -125.157;
  const tz = 542.06;
  const s = -20.4894e-6;
  const rx = (0.1502 / 3600.0) * (Math.PI / 180);
  const ry = (0.247 / 3600.0) * (Math.PI / 180);
  const rz = (0.8421 / 3600.0) * (Math.PI / 180);

  const x2 = tx + (1.0 + s) * x1 - rz * y1 + ry * z1;
  const y2 = ty + rz * x1 + (1.0 + s) * y1 - rx * z1;
  const z2 = tz - ry * x1 + rx * y1 + (1.0 + s) * z1;

  const a2 = 6378137.0;
  const b2 = 6356752.314140356;
  const e2Wgs = 1.0 - (b2 * b2) / (a2 * a2);
  const p = Math.hypot(x2, y2);
  let latW = Math.atan2(z2, p * (1.0 - e2Wgs));
  for (let i = 0; i < 8; i++) {
    const nu2 = a2 / Math.sqrt(1.0 - e2Wgs * Math.sin(latW) ** 2);
    latW = Math.atan2(z2 + e2Wgs * nu2 * Math.sin(latW), p);
  }
  const lonW = Math.atan2(y2, x2);
  return [
    Math.round(((latW * 180) / Math.PI) * 1e5) / 1e5,
    Math.round(((lonW * 180) / Math.PI) * 1e5) / 1e5,
  ];
}

const UK_REF_LAT = 54.5;
const UK_REF_LNG = -3.0;
const UK_KX = 111320 * Math.cos((UK_REF_LAT * Math.PI) / 180);
const UK_KY = 111132;

function wgsToUkMeters(lat, lng) {
  return [(lng - UK_REF_LNG) * UK_KX, (lat - UK_REF_LAT) * UK_KY];
}

const NI_REF_LAT = 54.65;
const NI_REF_LNG = -6.7;
const NI_KX = 111320 * Math.cos((NI_REF_LAT * Math.PI) / 180);
const NI_KY = 111132;

function niLngLatToMeters([lng, lat]) {
  return [(lng - NI_REF_LNG) * NI_KX, (lat - NI_REF_LAT) * NI_KY];
}

function niMetersToLatLng([x, y]) {
  return [
    Math.round((NI_REF_LAT + y / NI_KY) * 1e5) / 1e5,
    Math.round((NI_REF_LNG + x / NI_KX) * 1e5) / 1e5,
  ];
}

function dpSimplify(pts, tol) {
  if (pts.length <= 4) return pts;
  const stack = [[0, pts.length - 1]];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const tol2 = tol * tol;

  while (stack.length > 0) {
    const [s, e] = stack.pop();
    if (e - s <= 1) continue;
    const [ax, ay] = pts[s];
    const [bx, by] = pts[e];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD2 = -1;
    let idx = s;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = pts[i];
      let d2;
      if (len2 === 0) {
        d2 = (px - ax) ** 2 + (py - ay) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        const qx = ax + t * dx;
        const qy = ay + t * dy;
        d2 = (px - qx) ** 2 + (py - qy) ** 2;
      }
      if (d2 > maxD2) {
        maxD2 = d2;
        idx = i;
      }
    }
    if (maxD2 > tol2) {
      keep[idx] = 1;
      stack.push([s, idx]);
      stack.push([idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function ringSignedArea(pts) {
  let area = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  return 0.5 * area;
}

function pip(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distPtSeg2(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
}

function poleOfInaccessibility(outerRing, holeRings) {
  let minx = Infinity;
  let maxx = -Infinity;
  let miny = Infinity;
  let maxy = -Infinity;
  for (const [x, y] of outerRing) {
    if (x < minx) minx = x;
    if (x > maxx) maxx = x;
    if (y < miny) miny = y;
    if (y > maxy) maxy = y;
  }
  let bestX = (minx + maxx) / 2;
  let bestY = (miny + maxy) / 2;
  let bestD2 = -1;
  const allRings = [outerRing, ...holeRings];

  const evalPt = (x, y) => {
    if (!pip(x, y, outerRing)) return -1;
    for (const hr of holeRings) {
      if (pip(x, y, hr)) return -1;
    }
    let minD2 = Infinity;
    for (const r of allRings) {
      for (let i = 0; i < r.length - 1; i++) {
        const d2 = distPtSeg2(x, y, r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]);
        if (d2 < minD2) minD2 = d2;
      }
    }
    return minD2;
  };

  for (let gx = 0; gx < 25; gx++) {
    const x = minx + ((maxx - minx) * (gx + 0.5)) / 25;
    for (let gy = 0; gy < 25; gy++) {
      const y = miny + ((maxy - miny) * (gy + 0.5)) / 25;
      const d2 = evalPt(x, y);
      if (d2 > bestD2) {
        bestD2 = d2;
        bestX = x;
        bestY = y;
      }
    }
  }
  const stepX = (maxx - minx) / 25;
  const stepY = (maxy - miny) / 25;
  const cx = bestX;
  const cy = bestY;
  for (let gx = -8; gx <= 8; gx++) {
    const x = cx + stepX * (gx / 8);
    for (let gy = -8; gy <= 8; gy++) {
      const y = cy + stepY * (gy / 8);
      const d2 = evalPt(x, y);
      if (d2 > bestD2) {
        bestD2 = d2;
        bestX = x;
        bestY = y;
      }
    }
  }
  return [bestX, bestY];
}

function extractZipToBuffers(zipBuffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipBuffer, { lazyEntries: true }, (err, zipfile) => {
      if (err) return reject(err);
      const files = {};
      zipfile.readEntry();
      zipfile.on('entry', (entry) => {
        if (/\.shp$|\.dbf$/i.test(entry.fileName)) {
          zipfile.openReadStream(entry, (err2, stream) => {
            if (err2) return reject(err2);
            const chunks = [];
            stream.on('data', (c) => chunks.push(c));
            stream.on('end', () => {
              const ext = entry.fileName.toLowerCase().endsWith('.shp') ? 'shp' : 'dbf';
              files[ext] = Buffer.concat(chunks);
              zipfile.readEntry();
            });
            stream.on('error', reject);
          });
        } else {
          zipfile.readEntry();
        }
      });
      zipfile.on('end', () => resolve(files));
      zipfile.on('error', reject);
    });
  });
}

function parseDbfRecords(dbfBuf) {
  const numRec = dbfBuf.readUInt32LE(4);
  const headerLen = dbfBuf.readUInt16LE(8);
  const recLen = dbfBuf.readUInt16LE(10);
  const fields = [];
  let offset = 32;
  while (offset < headerLen - 1) {
    if (dbfBuf[offset] === 0x0d) break;
    const rawName = dbfBuf.subarray(offset, offset + 11);
    const nullIdx = rawName.indexOf(0);
    const name = rawName.subarray(0, nullIdx >= 0 ? nullIdx : 11).toString('ascii');
    const len = dbfBuf[offset + 16];
    fields.push({ name, len });
    offset += 32;
  }
  const rows = [];
  for (let i = 0; i < numRec; i++) {
    const recStart = headerLen + i * recLen;
    let pos = recStart + 1;
    const row = {};
    for (const f of fields) {
      row[f.name] = dbfBuf.subarray(pos, pos + f.len).toString('latin1').trim();
      pos += f.len;
    }
    rows.push(row);
  }
  return rows;
}

function classifyOsBoundaryLineRecord(rawName) {
  if (ENGLISH_CEREMONIAL_NAME_MAP[rawName]) {
    return {
      country: 'England',
      classification: 'Ceremonial County',
      designation: 'English Ceremonial County',
      codePrefix: 'os-ceremonial',
      name: ENGLISH_CEREMONIAL_NAME_MAP[rawName],
    };
  }
  if (WELSH_PRESERVED_NAME_MAP[rawName]) {
    return {
      country: 'Wales',
      classification: 'Preserved County',
      designation: 'Welsh Preserved County',
      codePrefix: 'os-preserved',
      name: WELSH_PRESERVED_NAME_MAP[rawName],
    };
  }
  if (SCOTTISH_LIEUTENANCY_NAME_MAP[rawName]) {
    return {
      country: 'Scotland',
      classification: 'Lieutenancy Area',
      designation: 'Scottish Lieutenancy Area',
      codePrefix: 'os-lieutenancy',
      name: SCOTTISH_LIEUTENANCY_NAME_MAP[rawName],
    };
  }
  return null;
}

function computeLatLngBounds(wgsRings) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const ring of wgsRings) {
    for (const [lat, lng] of ring) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }
  return { minLat, minLng, maxLat, maxLng };
}

function assignAdjacencyColors(records) {
  const projected = records.map((r) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const mRings = r.rings.map((ring) =>
      ring.map(([lat, lng]) => {
        const [x, y] = wgsToUkMeters(lat, lng);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        return [x, y];
      })
    );
    return { code: r.code, mRings, bbox: [minX, minY, maxX, maxY] };
  });

  const adj = new Map(records.map((r) => [r.code, new Set()]));
  const PAD = 550;
  const THRESH2 = 450 * 450;

  for (let i = 0; i < projected.length; i++) {
    const a = projected[i];
    const [ax0, ay0, ax1, ay1] = a.bbox;
    for (let j = i + 1; j < projected.length; j++) {
      const b = projected[j];
      const [bx0, by0, bx1, by1] = b.bbox;
      if (ax1 + PAD < bx0 || bx1 + PAD < ax0 || ay1 + PAD < by0 || by1 + PAD < ay0) continue;

      const ix0 = Math.max(ax0, bx0) - PAD;
      const iy0 = Math.max(ay0, by0) - PAD;
      const ix1 = Math.min(ax1, bx1) + PAD;
      const iy1 = Math.min(ay1, by1) + PAD;

      const subA = [];
      for (const ring of a.mRings) {
        for (const [x, y] of ring) {
          if (x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1) subA.push([x, y]);
        }
      }
      const subB = [];
      for (const ring of b.mRings) {
        for (const [x, y] of ring) {
          if (x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1) subB.push([x, y]);
        }
      }

      let touch = false;
      for (const [px, py] of subA) {
        for (const [qx, qy] of subB) {
          if ((px - qx) ** 2 + (py - qy) ** 2 <= THRESH2) {
            touch = true;
            break;
          }
        }
        if (touch) break;
      }

      if (touch) {
        adj.get(a.code).add(b.code);
        adj.get(b.code).add(a.code);
      }
    }
  }

  const order = [...records].sort((a, b) => adj.get(b.code).size - adj.get(a.code).size);
  const colors = new Map();
  for (const r of order) {
    const used = new Set([...adj.get(r.code)].map((nb) => colors.get(nb)).filter(Boolean));
    const picked = PALETTE.find((c) => !used.has(c)) ?? PALETTE[0];
    colors.set(r.code, picked);
  }
  return { colors, adj };
}

async function ingestOsBoundaryLineGb() {
  console.log('1) Ingesting OS Boundary-Line Supplementary Ceremonial Counties (England, Wales & Scotland)...');
  const cachedShp = '/tmp/cc/Boundary-line-ceremonial-counties_region.shp';
  const cachedDbf = '/tmp/cc/Boundary-line-ceremonial-counties_region.dbf';

  let shpBuf;
  let dbfBuf;
  if (fs.existsSync(cachedShp) && fs.existsSync(cachedDbf)) {
    shpBuf = fs.readFileSync(cachedShp);
    dbfBuf = fs.readFileSync(cachedDbf);
  } else {
    const res = await fetch(OS_CEREMONIAL_ZIP_URL);
    if (!res.ok) throw new Error(`OS Boundary-Line HTTP ${res.status}`);
    const zipBuf = Buffer.from(await res.arrayBuffer());
    const extracted = await extractZipToBuffers(zipBuf);
    shpBuf = extracted.shp;
    dbfBuf = extracted.dbf;
  }

  const dbfRows = parseDbfRecords(dbfBuf);
  const records = [];
  let cursor = 100;
  let recIdx = 0;

  while (cursor + 8 <= shpBuf.length) {
    const contentLenWords = shpBuf.readUInt32BE(cursor + 4);
    const contentStart = cursor + 8;
    const contentEnd = contentStart + contentLenWords * 2;
    const row = dbfRows[recIdx] || {};
    recIdx++;
    cursor = contentEnd;

    const rawName = row.NAME || '';
    const meta = classifyOsBoundaryLineRecord(rawName);
    if (!meta) {
      throw new Error(`Unexpected OS Boundary-Line record NAME="${rawName}" at #${recIdx}`);
    }

    const stype = shpBuf.readUInt32LE(contentStart);
    if (stype !== 5) continue;

    const nparts = shpBuf.readUInt32LE(contentStart + 36);
    const npts = shpBuf.readUInt32LE(contentStart + 40);
    const parts = [];
    for (let p = 0; p < nparts; p++) {
      parts.push(shpBuf.readUInt32LE(contentStart + 44 + 4 * p));
    }
    const ptsOffset = contentStart + 44 + 4 * nparts;
    const allPts = new Array(npts);
    for (let i = 0; i < npts; i++) {
      allPts[i] = [
        shpBuf.readDoubleLE(ptsOffset + 16 * i),
        shpBuf.readDoubleLE(ptsOffset + 16 * i + 8),
      ];
    }

    let rawNetSignedArea = 0;
    const bngRings = [];
    for (let pi = 0; pi < nparts; pi++) {
      const start = parts[pi];
      const end = pi + 1 < nparts ? parts[pi + 1] : npts;
      const ring = allPts.slice(start, end);
      const area = ringSignedArea(ring);
      rawNetSignedArea += area;
      const tol = Math.abs(area) < 400_000_000 ? 15.0 : 65.0;
      let simp = dpSimplify(ring, tol);
      if (simp.length < 4) simp = ring;
      if (Math.abs(area) < 25_000 && bngRings.length > 0) continue;
      bngRings.push({ ring: simp, area });
    }

    const outers = bngRings.filter((r) => r.area < 0);
    const holes = bngRings.filter((r) => r.area > 0).map((r) => r.ring);
    const mainOuter = outers.reduce((best, cur) => (cur.area < best.area ? cur : best), outers[0]).ring;
    const [lxBng, lyBng] = poleOfInaccessibility(mainOuter, holes);
    const labelCenter = osgb36ToWgs84(lxBng, lyBng);
    const areaKm2 = Math.round((Math.abs(rawNetSignedArea) / 1_000_000) * 10) / 10;

    const wgsRings = bngRings.map(({ ring }) => ring.map(([e, n]) => osgb36ToWgs84(e, n)));
    const slug = meta.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    records.push({
      code: `${meta.codePrefix}-${slug}`,
      sourceId: `OS BL #${recIdx} · ${rawName}`,
      name: meta.name,
      officialName: rawName,
      country: meta.country,
      classification: meta.classification,
      designation: meta.designation,
      vintage: OS_BOUNDARY_LINE_VINTAGE,
      source: OS_BOUNDARY_LINE_SOURCE,
      attribution: OS_BOUNDARY_LINE_ATTRIBUTION,
      areaKm2,
      labelCenter,
      bounds: computeLatLngBounds(wgsRings),
      rings: wgsRings,
    });
  }

  return records;
}

async function ingestOsniNorthernIreland() {
  console.log('2) Ingesting OSNI Open Data Largescale Boundaries — Northern Ireland County Boundaries (6 Traditional Counties)...');
  const res = await fetch(OSNI_COUNTIES_GEOJSON_URL);
  if (!res.ok) throw new Error(`OSNI GeoJSON HTTP ${res.status}`);
  const fc = await res.json();
  if (!Array.isArray(fc.features)) throw new Error('Invalid OSNI GeoJSON features');

  const records = [];
  for (const feat of fc.features) {
    const props = feat.properties || {};
    const rawName = String(props.CountyName || '').trim();
    const displayName = NI_TRADITIONAL_NAME_MAP[rawName];
    if (!displayName) {
      throw new Error(`Unexpected OSNI CountyName="${rawName}"`);
    }

    const countyId = props.COUNTY_ID ?? '';
    const objectId = props.OBJECTID ?? '';
    const rawAreaSqKm = Number(props.Area_SqKM);
    const areaKm2 = Number.isFinite(rawAreaSqKm) ? Math.round(rawAreaSqKm * 10) / 10 : null;

    const geom = feat.geometry;
    const rawPolygons =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : [];

    const polyInfos = [];
    const allSimplifiedLatLngRings = [];

    for (const polyCoords of rawPolygons) {
      const mOuter = polyCoords[0].map(niLngLatToMeters);
      const outerArea = Math.abs(ringSignedArea(mOuter));
      if (outerArea < 25_000 && rawPolygons.length > 1) continue;
      const tol = outerArea < 400_000_000 ? 20.0 : 65.0;
      let simpOuter = dpSimplify(mOuter, tol);
      if (simpOuter.length < 4) simpOuter = mOuter;

      const mHoles = [];
      for (let hi = 1; hi < polyCoords.length; hi++) {
        const mh = polyCoords[hi].map(niLngLatToMeters);
        const hArea = Math.abs(ringSignedArea(mh));
        if (hArea < 25_000) continue;
        let simpH = dpSimplify(mh, 20.0);
        if (simpH.length < 4) simpH = mh;
        mHoles.push(simpH);
      }

      polyInfos.push({ outer: simpOuter, holes: mHoles, outerArea });
      allSimplifiedLatLngRings.push(simpOuter.map(niMetersToLatLng));
      for (const mh of mHoles) {
        allSimplifiedLatLngRings.push(mh.map(niMetersToLatLng));
      }
    }

    const mainPoly = polyInfos.reduce(
      (best, cur) => (cur.outerArea > best.outerArea ? cur : best),
      polyInfos[0]
    );
    const [lxM, lyM] = poleOfInaccessibility(mainPoly.outer, mainPoly.holes);
    const labelCenter = niMetersToLatLng([lxM, lyM]);
    const slug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    records.push({
      code: `osni-county-${slug}`,
      sourceId: `OSNI COUNTY_ID ${countyId} · OBJECTID ${objectId}`,
      name: displayName,
      officialName: rawName,
      country: 'Northern Ireland',
      classification: 'Traditional County',
      designation: 'Northern Ireland Traditional County',
      vintage: OSNI_VINTAGE,
      source: OSNI_SOURCE,
      attribution: OSNI_ATTRIBUTION,
      areaKm2,
      labelCenter,
      bounds: computeLatLngBounds(allSimplifiedLatLngRings),
      rings: allSimplifiedLatLngRings,
    });
  }

  return records;
}

async function run() {
  const gbRecords = await ingestOsBoundaryLineGb();
  const niRecords = await ingestOsniNorthernIreland();
  const allRecords = [...gbRecords, ...niRecords];

  const byCountry = {
    England: allRecords.filter((r) => r.country === 'England').length,
    Wales: allRecords.filter((r) => r.country === 'Wales').length,
    Scotland: allRecords.filter((r) => r.country === 'Scotland').length,
    'Northern Ireland': allRecords.filter((r) => r.country === 'Northern Ireland').length,
  };

  console.log('Validated UK County-level counts:', byCountry, 'Total:', allRecords.length);

  if (
    byCountry.England !== 48 ||
    byCountry.Wales !== 8 ||
    byCountry.Scotland !== 35 ||
    byCountry['Northern Ireland'] !== 6 ||
    allRecords.length !== 97
  ) {
    throw new Error(`Expected 48+8+35+6=97 records, got ${JSON.stringify(byCountry)}`);
  }

  const { colors, adj } = assignAdjacencyColors(allRecords);

  // Verify zero adjacent colour conflicts
  let conflicts = 0;
  for (const r of allRecords) {
    const c = colors.get(r.code);
    for (const nb of adj.get(r.code)) {
      if (colors.get(nb) === c) conflicts++;
    }
  }
  console.log(`Adjacency graph-colouring complete (${conflicts} neighbour colour conflicts).`);

  // Verify every labelCenter is inside its polygon rings
  let pipFailures = 0;
  for (const r of allRecords) {
    const [lat, lng] = r.labelCenter;
    let hits = 0;
    for (const ring of r.rings) {
      if (pip(lat, lng, ring)) hits++;
    }
    if (hits % 2 !== 1) {
      console.error(`PIP failed for ${r.country} / ${r.name} (${r.code}) at ${r.labelCenter}`);
      pipFailures++;
    }
  }
  if (pipFailures > 0) {
    throw new Error(`${pipFailures} labelCenter point-in-polygon failures detected`);
  }
  console.log('Verified all 97/97 labelCenter points lie strictly inside their polygons.');

  const finalRecords = allRecords
    .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))
    .map((r) => ({
      ...r,
      color: colors.get(r.code),
    }));

  const ukOutPath = path.join(DATA_DIR, 'uk-counties.json.gz');
  fs.writeFileSync(ukOutPath, zlib.gzipSync(JSON.stringify(finalRecords), { level: 9 }));
  console.log(`Saved ${finalRecords.length} UK county/lieutenancy areas to ${ukOutPath}`);

  // Also refresh en-ceremonial-counties.json.gz (48 English ceremonial counties) for backward reference
  const enOnly = finalRecords.filter((r) => r.country === 'England');
  const enOutPath = path.join(DATA_DIR, 'en-ceremonial-counties.json.gz');
  fs.writeFileSync(enOutPath, zlib.gzipSync(JSON.stringify(enOnly), { level: 9 }));
  console.log(`Refreshed ${enOnly.length} English Ceremonial Counties at ${enOutPath}`);
}

run().catch((err) => {
  console.error('Error ingesting UK counties:', err);
  process.exit(1);
});
