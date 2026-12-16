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
let rateLimitTail: Promise<void> = Promise.resolve();
let nextRequestAt = 0;

const REQUEST_SPACING_MS = 1050; // stay below the API's 60 requests/minute key limit
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const MAX_ATTEMPTS = 4;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireRateSlot() {
  const turn = rateLimitTail.then(async () => {
    const now = Date.now();
    const startAt = Math.max(now, nextRequestAt);
    nextRequestAt = startAt + REQUEST_SPACING_MS;
    if (startAt > now) await sleep(startAt - now);
  });
  rateLimitTail = turn.catch(() => {});
  await turn;
}

function retryDelay(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 45_000);
  return Math.min(1000 * (2 ** attempt), 8000);
}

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
    try {
      let response: Response | null = null;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        await acquireRateSlot();
        response = await fetch(API_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${secret}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ url }),
          signal: AbortSignal.timeout(60_000),
        });
        if (!RETRYABLE_STATUSES.has(response.status) || attempt === MAX_ATTEMPTS - 1) break;
        const delay = retryDelay(response, attempt);
        console.warn(`[verify.server] Metadata verification returned HTTP ${response.status} for ${url}; retrying in ${Math.ceil(delay / 1000)}s.`);
        await response.arrayBuffer().catch(() => new ArrayBuffer(0));
        await sleep(delay);
      }
      if (!response || !response.ok) {
        console.warn(`[verify.server] Metadata verification returned HTTP ${response?.status || 0} for ${url}`);
        return null;
      }
      const result = await response.json() as VerifyResult;
      const metadata = normalizeVerifyResult(result, url);
      if (metadata) {
        // Build-time metadata is serialized into every page's HTML, so it
        // must stay small and descriptive. Content Credentials — the trust
        // verdict, provenance feed, and creator assertion — are stripped:
        // trust is verified live in the browser when the reader opens the
        // info panel, never baked into a static build.
        delete metadata.credentials;
        memoryCache.set(cacheKey, metadata);
        await persistCache();
      }
      return metadata;
    } catch (error) {
      console.warn(`[verify.server] Metadata verification failed for ${url}:`, error instanceof Error ? error.message : error);
      return null;
    }
  })().finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, request);
  return request;
}
