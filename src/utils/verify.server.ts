import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveImageUri } from './api.js';
import { normalizeVerifyResult, type ImageMetadata, type VerifyResult } from './verify-result.js';

const API_URL = 'https://c2pa.creds.im/v1/verify?include=exif,iptc';
const CACHE_SCHEMA = 1;
const CACHE_FILE = join(process.cwd(), '.cache', 'c2pa-verify.json');
type CacheDocument = { schema: number; entries: Record<string, ImageMetadata> };

const memoryCache = new Map<string, ImageMetadata | null>();
const inflight = new Map<string, Promise<ImageMetadata | null>>();
let cacheLoad: Promise<void> | null = null;
let cacheWrite = Promise.resolve();
let missingKeyWarned = false;

async function loadCache() {
  if (cacheLoad) return cacheLoad;
  cacheLoad = (async () => {
    try {
      const parsed = JSON.parse(await readFile(CACHE_FILE, 'utf8')) as CacheDocument;
      if (parsed.schema !== CACHE_SCHEMA || !parsed.entries || typeof parsed.entries !== 'object') return;
      for (const [key, value] of Object.entries(parsed.entries)) {
        if (value && typeof value === 'object') memoryCache.set(key, value);
      }
    } catch {
      // A missing, stale, or malformed cache is a cold cache, not a build failure.
    }
  })();
  return cacheLoad;
}

function persistCache() {
  cacheWrite = cacheWrite.then(async () => {
    try {
      await mkdir(join(process.cwd(), '.cache'), { recursive: true });
      const entries: Record<string, ImageMetadata> = {};
      for (const [key, value] of memoryCache) if (value) entries[key] = value;
      const temporary = `${CACHE_FILE}.tmp`;
      await writeFile(temporary, JSON.stringify({ schema: CACHE_SCHEMA, entries } satisfies CacheDocument));
      await rename(temporary, CACHE_FILE);
    } catch (error) {
      console.warn('[verify.server] Could not persist descriptive metadata cache:', error instanceof Error ? error.message : error);
    }
  });
  return cacheWrite;
}

function canonicalUrl(imagePath: string): string {
  const resolved = resolveImageUri(imagePath);
  const url = new URL(resolved);
  url.hash = '';
  return url.href;
}

function cacheKeyFor(url: string): string {
  return `v${CACHE_SCHEMA}:${createHash('sha256').update(url).digest('hex')}`;
}

/** Server/build-time metadata fetch; caches only descriptive fields, never a trust verdict. */
export async function getImageMetadataServer(imagePath: string): Promise<ImageMetadata | null> {
  let url: string;
  try { url = canonicalUrl(imagePath); }
  catch { return null; }
  const cacheKey = cacheKeyFor(url);
  await loadCache();
  if (memoryCache.has(cacheKey)) return memoryCache.get(cacheKey) || null;
  if (inflight.has(cacheKey)) return inflight.get(cacheKey)!;

  const request = (async () => {
    const secret = process.env.CREDS_API_KEY;
    if (!secret) {
      if (!missingKeyWarned) {
        console.warn('[verify.server] CREDS_API_KEY is not configured; build-time image metadata will be omitted.');
        missingKeyWarned = true;
      }
      return null;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      if (!response.ok) {
        console.warn(`[verify.server] Metadata verification returned HTTP ${response.status} for ${url}`);
        return null;
      }
      const result = await response.json() as VerifyResult;
      const metadata = normalizeVerifyResult(result, url);
      if (metadata) {
        memoryCache.set(cacheKey, metadata);
        await persistCache();
      }
      return metadata;
    } catch (error) {
      console.warn(`[verify.server] Metadata verification failed for ${url}:`, error instanceof Error ? error.message : error);
      return null;
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, request);
  return request;
}
