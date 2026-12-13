#!/usr/bin/env node
/**
 * Incremental, memory- and disk-safe Geofabrik regional/county PBF extractor for UK Railways.
 *
 * Processes ONE Geofabrik extract at a time:
 *   1. Checks available disk space and RAM before downloading.
 *   2. Fetches official `.osm.pbf.md5` and HTTP `Content-Length`, then downloads via bounded streams.
 *   3. Verifies exact byte size and MD5 checksum.
 *   4. Runs compiled C++ `extract_osm_rail` (low-memory 2-pass PBF parser using libz.so.1)
 *      preserving exact OSM way IDs, tags, node refs, and 1e-7 deg coordinates.
 *   5. Streams NDJSON to validate way/node integrity, compute feature/vertex/length metrics,
 *      compress to `.cache/national-sources/uk-rail/extracts/<id>.ways.ndjson.gz`,
 *      and save `.validated.json` checkpoint.
 *   6. Immediately removes temporary `.osm.pbf` and uncompressed intermediates before next extract.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import readline from 'node:readline';
import zlib from 'node:zlib';

const CACHE_DIR = path.resolve('.cache/national-sources/uk-rail');
const TMP_DIR = path.join(CACHE_DIR, 'tmp');
const EXTRACTS_DIR = path.join(CACHE_DIR, 'extracts');
const BIN_PATH = path.join(CACHE_DIR, 'extract_osm_rail');

export const ENGLAND_COUNTY_SLUGS = [
  'bedfordshire',
  'berkshire',
  'bristol',
  'buckinghamshire',
  'cambridgeshire',
  'cheshire',
  'cornwall',
  'cumbria',
  'derbyshire',
  'devon',
  'dorset',
  'durham',
  'east-sussex',
  'east-yorkshire-with-hull',
  'essex',
  'gloucestershire',
  'greater-london',
  'greater-manchester',
  'hampshire',
  'herefordshire',
  'hertfordshire',
  'isle-of-wight',
  'kent',
  'lancashire',
  'leicestershire',
  'lincolnshire',
  'merseyside',
  'norfolk',
  'north-yorkshire',
  'northamptonshire',
  'northumberland',
  'nottinghamshire',
  'oxfordshire',
  'rutland',
  'shropshire',
  'somerset',
  'south-yorkshire',
  'staffordshire',
  'suffolk',
  'surrey',
  'tyne-and-wear',
  'warwickshire',
  'west-midlands',
  'west-sussex',
  'west-yorkshire',
  'wiltshire',
  'worcestershire',
];

export const EXTRACTS_CATALOG = [
  {
    id: 'wales',
    countryGroup: 'Wales',
    label: 'Wales',
    url: 'https://download.geofabrik.de/europe/united-kingdom/wales/wales-latest.osm.pbf',
  },
  {
    id: 'scotland',
    countryGroup: 'Scotland',
    label: 'Scotland',
    url: 'https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-latest.osm.pbf',
  },
  {
    id: 'northern-ireland',
    countryGroup: 'Northern Ireland',
    label: 'Ireland & Northern Ireland (filtered to NI boundary)',
    url: 'https://download.geofabrik.de/europe/ireland-and-northern-ireland/ireland-and-northern-ireland-latest.osm.pbf',
  },
  ...ENGLAND_COUNTY_SLUGS.map((slug) => ({
    id: `england-${slug}`,
    countryGroup: 'England',
    label: `England · ${slug}`,
    url: `https://download.geofabrik.de/europe/united-kingdom/england/${slug}/${slug}-latest.osm.pbf`,
  })),
];

function ensureDirs() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.mkdirSync(EXTRACTS_DIR, { recursive: true });
}

function getSystemResources() {
  let freeBytes = 0;
  try {
    const st = fs.statfsSync(CACHE_DIR);
    freeBytes = Number(st.bavail) * Number(st.bsize);
  } catch {
    freeBytes = 0;
  }

  let memAvailMb = 0;
  try {
    const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
    const m = meminfo.match(/MemAvailable:\s+(\d+)\s+kB/);
    if (m) memAvailMb = Math.round(Number(m[1]) / 1024);
  } catch {
    memAvailMb = 0;
  }
  return { freeBytes, memAvailMb };
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function resolveRemoteInfo(pbfUrl) {
  let md5Expected = null;
  try {
    const md5Res = await fetch(`${pbfUrl}.md5`, { redirect: 'follow' });
    if (md5Res.ok) {
      const text = (await md5Res.text()).trim();
      const token = text.split(/\s+/)[0];
      if (/^[a-f0-9]{32}$/i.test(token)) {
        md5Expected = token.toLowerCase();
      }
    }
  } catch {
    // Optional if network doesn't return .md5
  }

  const headRes = await fetch(pbfUrl, { method: 'HEAD', redirect: 'follow' });
  if (!headRes.ok) {
    throw new Error(`HEAD ${pbfUrl} failed with HTTP ${headRes.status}`);
  }
  const contentLength = Number(headRes.headers.get('content-length') || '0');
  const acceptRanges = (headRes.headers.get('accept-ranges') || '').toLowerCase() === 'bytes';
  const finalUrl = headRes.url || pbfUrl;
  return { finalUrl, contentLength, acceptRanges, md5Expected };
}

async function downloadPbfSingleTarget(info, destPath) {
  const { finalUrl, contentLength, acceptRanges } = info;
  // Write directly to destPath using bounded range streams (zero part-file duplication!)
  const fd = fs.openSync(destPath, 'w');
  try {
    if (acceptRanges && contentLength > 20 * 1024 * 1024) {
      fs.ftruncateSync(fd, contentLength);
      const numStreams = contentLength > 100 * 1024 * 1024 ? 8 : 6;
      const chunkSize = Math.ceil(contentLength / numStreams);
      const workers = [];
      for (let i = 0; i < numStreams; i++) {
        const start = i * chunkSize;
        const end = Math.min(contentLength - 1, (i + 1) * chunkSize - 1);
        if (start > end) continue;
        workers.push(
          (async () => {
            const res = await fetch(finalUrl, {
              headers: { Range: `bytes=${start}-${end}` },
            });
            if (!res.ok || !res.body) {
              throw new Error(`Range ${start}-${end} HTTP ${res.status}`);
            }
            let offset = start;
            const reader = res.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              fs.writeSync(fd, value, 0, value.byteLength, offset);
              offset += value.byteLength;
            }
            if (offset !== end + 1) {
              throw new Error(`Short range read ${offset - start} != ${end - start + 1}`);
            }
          })()
        );
      }
      await Promise.all(workers);
    } else {
      const res = await fetch(finalUrl);
      if (!res.ok || !res.body) {
        throw new Error(`GET ${finalUrl} HTTP ${res.status}`);
      }
      let offset = 0;
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fs.writeSync(fd, value, 0, value.byteLength, offset);
        offset += value.byteLength;
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

async function computeFileMd5AndSize(filePath) {
  const st = fs.statSync(filePath);
  const hash = crypto.createHash('md5');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return { size: st.size, md5: hash.digest('hex').toLowerCase() };
}

async function compressAndValidateNdjson(ndjsonPath, gzOutPath, metaInfo) {
  let wayCount = 0;
  let vertexCount = 0;
  let physicalLengthM = 0;
  const byRailway = {};
  const byUsage = {};
  const byService = {};

  const gzip = zlib.createGzip({ level: 6 });
  const outStream = fs.createWriteStream(gzOutPath);
  gzip.pipe(outStream);

  const outFinish = new Promise((resolve, reject) => {
    outStream.on('finish', resolve);
    outStream.on('error', reject);
    gzip.on('error', reject);
  });

  const rl = readline.createInterface({
    input: fs.createReadStream(ndjsonPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line);
    wayCount++;
    const coords = obj.coords || [];
    vertexCount += coords.length;
    for (let i = 1; i < coords.length; i++) {
      physicalLengthM += haversineMeters(
        coords[i - 1][0],
        coords[i - 1][1],
        coords[i][0],
        coords[i][1]
      );
    }
    const rw = obj.tags?.railway || 'unknown';
    const us = obj.tags?.usage || '(none)';
    const sv = obj.tags?.service || '(none)';
    byRailway[rw] = (byRailway[rw] || 0) + 1;
    byUsage[us] = (byUsage[us] || 0) + 1;
    byService[sv] = (byService[sv] || 0) + 1;

    if (!gzip.write(line + '\n')) {
      await new Promise((r) => gzip.once('drain', r));
    }
  }

  gzip.end();
  await outFinish;

  return {
    ...metaInfo,
    wayCount,
    vertexCount,
    physicalLengthKm: Number((physicalLengthM / 1000).toFixed(2)),
    byRailway,
    byUsage,
    byService,
    gzBytes: fs.statSync(gzOutPath).size,
    processedAt: new Date().toISOString(),
  };
}

function cleanTmpFor(id) {
  for (const suffix of ['.osm.pbf', '.meta.json', '.ways.ndjson']) {
    const p = path.join(TMP_DIR, `${id}${suffix}`);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

async function processOneExtract(entry) {
  const doneJsonPath = path.join(EXTRACTS_DIR, `${entry.id}.validated.json`);
  const doneGzPath = path.join(EXTRACTS_DIR, `${entry.id}.ways.ndjson.gz`);
  if (fs.existsSync(doneJsonPath) && fs.existsSync(doneGzPath)) {
    return { skipped: true, summary: JSON.parse(fs.readFileSync(doneJsonPath, 'utf8')) };
  }

  cleanTmpFor(entry.id);
  const t0 = Date.now();
  const resBefore = getSystemResources();
  if (resBefore.memAvailMb > 0 && resBefore.memAvailMb < 500) {
    throw new Error(`Insufficient free RAM (${resBefore.memAvailMb} MB) before ${entry.id}`);
  }

  const info = await resolveRemoteInfo(entry.url);
  if (info.contentLength > 0 && resBefore.freeBytes > 0 && resBefore.freeBytes < info.contentLength * 3 + 512 * 1024 * 1024) {
    throw new Error(
      `Insufficient disk space (${Math.round(resBefore.freeBytes / 1048576)} MB free) for ${entry.id} (${Math.round(info.contentLength / 1048576)} MB)`
    );
  }

  const pbfPath = path.join(TMP_DIR, `${entry.id}.osm.pbf`);
  const tmpPrefix = path.join(TMP_DIR, entry.id);

  await downloadPbfSingleTarget(info, pbfPath);

  const actual = await computeFileMd5AndSize(pbfPath);
  if (info.contentLength > 0 && actual.size !== info.contentLength) {
    cleanTmpFor(entry.id);
    throw new Error(`Size mismatch for ${entry.id}: got ${actual.size}, expected ${info.contentLength}`);
  }
  if (info.md5Expected && actual.md5 !== info.md5Expected) {
    cleanTmpFor(entry.id);
    throw new Error(`MD5 mismatch for ${entry.id}: got ${actual.md5}, expected ${info.md5Expected}`);
  }

  // Extract railways using compiled C++ multi-threaded low-RAM extractor
  execFileSync(BIN_PATH, [pbfPath, tmpPrefix], { stdio: ['ignore', 'pipe', 'pipe'] });

  // Delete raw PBF immediately after extraction!
  if (fs.existsSync(pbfPath)) fs.unlinkSync(pbfPath);

  const cppMeta = JSON.parse(fs.readFileSync(`${tmpPrefix}.meta.json`, 'utf8'));
  const tmpGzPath = `${doneGzPath}.tmp`;
  const summary = await compressAndValidateNdjson(`${tmpPrefix}.ways.ndjson`, tmpGzPath, {
    id: entry.id,
    countryGroup: entry.countryGroup,
    label: entry.label,
    sourceUrl: entry.url,
    resolvedUrl: info.finalUrl,
    pbfBytes: actual.size,
    pbfMd5: actual.md5,
    osmReplicationTimestamp: cppMeta.osmReplicationTimestamp,
    waysExtracted: cppMeta.waysExtracted,
    uniqueNodesReferenced: cppMeta.uniqueNodesReferenced,
    uniqueNodesResolved: cppMeta.uniqueNodesResolved,
    unresolvedNodes: cppMeta.uniqueNodesReferenced - cppMeta.uniqueNodesResolved,
    elapsedMs: Date.now() - t0,
  });

  if (summary.unresolvedNodes > 0) {
    throw new Error(`Integrity check failed for ${entry.id}: ${summary.unresolvedNodes} unresolved nodes`);
  }

  fs.renameSync(tmpGzPath, doneGzPath);
  fs.writeFileSync(doneJsonPath, JSON.stringify(summary, null, 2));
  cleanTmpFor(entry.id);

  return { skipped: false, summary };
}

function printStatus() {
  let done = 0;
  let totalWays = 0;
  let totalKm = 0;
  let totalGz = 0;
  const pending = [];
  for (const e of EXTRACTS_CATALOG) {
    const p = path.join(EXTRACTS_DIR, `${e.id}.validated.json`);
    if (fs.existsSync(p)) {
      done++;
      const s = JSON.parse(fs.readFileSync(p, 'utf8'));
      totalWays += s.wayCount || 0;
      totalKm += s.physicalLengthKm || 0;
      totalGz += s.gzBytes || 0;
    } else {
      pending.push(e.id);
    }
  }
  const sys = getSystemResources();
  console.log(
    JSON.stringify(
      {
        completed: done,
        total: EXTRACTS_CATALOG.length,
        pendingCount: pending.length,
        pendingFirst10: pending.slice(0, 10),
        accumulatedWaysBeforeDedup: totalWays,
        accumulatedPhysicalKmBeforeDedup: Number(totalKm.toFixed(1)),
        cachedExtractsSizeMb: Number((totalGz / 1048576).toFixed(2)),
        freeDiskGb: Number((sys.freeBytes / 1073741824).toFixed(1)),
        freeMemMb: sys.memAvailMb,
      },
      null,
      2
    )
  );
}

async function main() {
  ensureDirs();
  if (!fs.existsSync(BIN_PATH)) {
    console.error(`Missing compiled extractor binary at ${BIN_PATH}`);
    process.exit(1);
  }

  const args = process.argv.slice(2);
  if (args.includes('--status')) {
    printStatus();
    return;
  }

  const onlyArg = args.find((a) => a.startsWith('--only='))?.slice('--only='.length);
  const maxSecsArg = Number(args.find((a) => a.startsWith('--max-seconds='))?.slice('--max-seconds='.length) || '25');
  const limitArg = Number(args.find((a) => a.startsWith('--limit='))?.slice('--limit='.length) || '999');

  const startMs = Date.now();
  let targets = EXTRACTS_CATALOG;
  if (onlyArg) {
    const wanted = new Set(onlyArg.split(',').map((s) => s.trim()));
    targets = EXTRACTS_CATALOG.filter((e) => wanted.has(e.id) || wanted.has(e.countryGroup.toLowerCase()));
    if (targets.length === 0) {
      console.error(`No catalog entries matched --only=${onlyArg}`);
      process.exit(1);
    }
  }

  let processedNow = 0;
  for (const entry of targets) {
    const doneJsonPath = path.join(EXTRACTS_DIR, `${entry.id}.validated.json`);
    if (fs.existsSync(doneJsonPath)) continue;
    if (processedNow >= limitArg) break;
    if (processedNow > 0 && (Date.now() - startMs) / 1000 >= maxSecsArg) {
      console.log(`Stopping batch cleanly at ${(Date.now() - startMs) / 1000}s time budget.`);
      break;
    }

    const res = await processOneExtract(entry);
    processedNow++;
    const s = res.summary;
    console.log(
      `[OK] ${s.id}: ${s.wayCount} ways, ${s.vertexCount} vertices, ${s.physicalLengthKm} km, MD5=${s.pbfMd5.slice(0, 8)}, gz=${(s.gzBytes / 1024).toFixed(0)} KB, ${(s.elapsedMs / 1000).toFixed(1)}s`
    );
  }

  printStatus();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  main().catch((err) => {
    console.error('EXTRACT_ERR:', err);
    process.exit(1);
  });
}
