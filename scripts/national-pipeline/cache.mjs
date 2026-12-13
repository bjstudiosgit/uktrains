import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './registry.mjs';

const MANIFEST_PATH = path.join(CACHE_DIR, 'manifest.json');

export function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function readCacheManifest() {
  ensureDir(CACHE_DIR);
  if (!fs.existsSync(MANIFEST_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return {};
  }
}

export function writeCacheManifest(manifest) {
  ensureDir(CACHE_DIR);
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Downloads an authoritative national dataset and caches it locally with provenance metadata
 * (sourceUrl, publishedDate, fetchedAt, sha256, byteSize).
 */
export async function fetchAndCacheFile({
  key,
  fileName,
  url,
  publishedDate = null,
  forceRefresh = false,
  timeoutMs = 120000,
}) {
  ensureDir(CACHE_DIR);
  const destPath = path.join(CACHE_DIR, fileName);
  const manifest = readCacheManifest();

  if (!forceRefresh && fs.existsSync(destPath) && manifest[key]?.sourceUrl === url) {
    return {
      filePath: destPath,
      fromCache: true,
      meta: manifest[key],
    };
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'UKInNumbers-NationalPipeline/1.0 (+https://geoportal.statistics.gov.uk/)',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${url}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(destPath, buf);
      const lastModifiedHeader = res.headers.get('last-modified');
      let resolvedPublished = publishedDate;
      if (!resolvedPublished && lastModifiedHeader) {
        const dt = new Date(lastModifiedHeader);
        if (Number.isFinite(dt.getTime())) {
          resolvedPublished = dt.toISOString().slice(0, 10);
        }
      }
      const meta = {
        key,
        fileName,
        sourceUrl: url,
        publishedDate: resolvedPublished,
        fetchedAt: new Date().toISOString(),
        sha256: sha256Buffer(buf),
        byteSize: buf.length,
      };
      manifest[key] = meta;
      writeCacheManifest(manifest);
      return { filePath: destPath, fromCache: false, meta };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export async function fetchJsonWithRetry(url, { timeoutMs = 60000, retries = 3, init = {} } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': 'UKInNumbers-NationalPipeline/1.0',
          ...(init.headers || {}),
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export async function fetchTextWithRetry(url, { timeoutMs = 90000, retries = 3 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'UKInNumbers-NationalPipeline/1.0' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export function recordDerivedSourceMeta(key, meta) {
  const manifest = readCacheManifest();
  manifest[key] = {
    key,
    ...meta,
    fetchedAt: new Date().toISOString(),
  };
  writeCacheManifest(manifest);
}
