import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from './image-wrapper.js';

if (!globalThis.crypto?.subtle) {
  const { webcrypto } = await import('node:crypto');
  globalThis.crypto = webcrypto;
}

test('image wrapper preserves image routes and emits a safe hosted-viewer shell', async () => {
  const previousFetch = globalThis.fetch;
  const previousCaches = globalThis.caches;
  const cacheEntries = new Map();
  const fetchCalls = [];
  const bucketCalls = [];
  const verifyResult = {
    status: 'trusted',
    active_manifest: {
      author: { name: 'Mahesh Shantaram' },
      digital_source_type: { label: 'Digital capture' },
    },
    metadata: {
      dimensions: { width: 1280, height: 960 },
      photography: { date_original: '2021-10-13' },
      iptc: { title: '<img onerror="alert(1)">', description: 'A & B' },
      exif: {},
    },
    asset: { mime: 'image/jpeg' },
  };

  globalThis.caches = {
    default: {
      async match(request) {
        const key = typeof request === 'string' ? request : request.url;
        return cacheEntries.get(key)?.clone() || null;
      },
      async put(request, response) {
        const key = typeof request === 'string' ? request : request.url;
        cacheEntries.set(key, response.clone());
      },
    },
  };
  const transformCalls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    fetchCalls.push(url.href);
    if (url.origin === 'https://c2pa.creds.im') {
      return new Response(JSON.stringify(verifyResult), { headers: { 'content-type': 'application/json' } });
    }
    if (url.searchParams.get('raw') === '1' && init?.cf?.image) {
      transformCalls.push(init.cf.image);
      return new Response('transformed-image-bytes', { headers: { 'content-type': 'image/webp' } });
    }
    throw new Error(`Unexpected worker subrequest: ${url.href}`);
  };

  const env = {
    C2PA_API_KEY: 'worker-test-only',
    BUCKET: {
      async get(key) {
        bucketCalls.push(key);
        return {
          body: new Response('raw-image-bytes').body,
          httpMetadata: { contentType: 'image/jpeg' },
          httpEtag: 'test-etag',
        };
      },
    },
  };
  const pending = [];
  const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); } };
  const request = (url, headers = {}) => new Request(url, { headers });

  try {
    const embedded = await worker.fetch(request('https://library.thecontrarian.in/originals/photo.jpg', { 'Sec-Fetch-Dest': 'image' }), env, ctx);
    assert.equal(embedded.status, 200);
    assert.equal(embedded.headers.get('content-type'), 'image/jpeg');
    assert.equal(embedded.headers.get('access-control-allow-origin'), '*');
    assert.equal(embedded.headers.get('cross-origin-resource-policy'), 'cross-origin');
    // Image bytes no longer vary on Sec-Fetch-Dest, so one edge entry serves
    // every request variant.
    assert.equal(embedded.headers.get('vary'), null);
    assert.equal(await embedded.text(), 'raw-image-bytes');
    await Promise.all(pending.splice(0));

    // raw=1, legacy w/q/f params, and a plain image fetch all resolve to the
    // same original bytes and must be served from the edge cache, not R2.
    const raw = await worker.fetch(request('https://library.thecontrarian.in/originals/photo.jpg?raw=1', { 'Sec-Fetch-Dest': 'document' }), env, ctx);
    assert.equal(raw.status, 200);
    assert.equal(raw.headers.get('content-type'), 'image/jpeg');
    assert.equal(await raw.text(), 'raw-image-bytes');

    const transformed = await worker.fetch(request('https://library.thecontrarian.in/originals/photo.jpg?w=640&q=75&f=webp', {
      'Sec-Fetch-Dest': 'image',
      Accept: 'image/webp',
    }), env, ctx);
    assert.equal(transformed.status, 200);
    assert.equal(transformed.headers.get('content-type'), 'image/jpeg');
    assert.equal(await transformed.text(), 'raw-image-bytes');
    assert.equal(transformCalls.length, 0);

    const verificationFetch = await worker.fetch(request('https://library.thecontrarian.in/originals/photo.jpg', {
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    }), env, ctx);
    assert.equal(verificationFetch.status, 200);
    assert.equal(verificationFetch.headers.get('content-type'), 'image/jpeg');
    assert.equal(await verificationFetch.text(), 'raw-image-bytes');
    assert.equal(bucketCalls.length, 1);

    const page = await worker.fetch(request('https://library.thecontrarian.in/originals/unsafe.jpg', {
      'Sec-Fetch-Dest': 'document',
      Accept: 'text/html',
    }), env, ctx);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /http-equiv="refresh"/);
    assert.match(html, /https:\/\/c2pa\.creds\.im\/app\/\?uri=/);
    assert.ok(html.includes(encodeURIComponent('https://library.thecontrarian.in/originals/unsafe.jpg')));
    assert.match(html, /og:image:width" content="1280"/);
    assert.match(html, /og:image:height" content="960"/);
    assert.match(html, /og:image" content="https:\/\/library\.thecontrarian\.in\/originals\/unsafe\.jpg\?raw=1"/);
    assert.match(html, /&lt;img onerror=&quot;alert\(1\)&quot;&gt;/);
    assert.doesNotMatch(html, /<img onerror=/);
    assert.doesNotMatch(html, /<script\b/i);
    await Promise.all(pending.splice(0));

    const crawler = await worker.fetch(request('https://library.thecontrarian.in/originals/crawler.jpg', { Accept: '*/*' }), env, ctx);
    assert.equal(crawler.status, 200);
    assert.match(await crawler.text(), /og:image/);
    await Promise.all(pending.splice(0));

    const retired = await worker.fetch(request('https://library.thecontrarian.in/api/c2pa_mini?uri=x'), env, ctx);
    assert.equal(retired.status, 404);
    // One R2 hit: the first image fetch populates the edge cache; raw=1, the
    // w/q/f-carrying URL, and the accept-header fetch all reuse it. The two
    // document navigations (unsafe.jpg, crawler.jpg) take the OG-shell path.
    assert.equal(bucketCalls.length, 1);
    assert.equal(fetchCalls.filter((url) => url.startsWith('https://c2pa.creds.im/v1/verify')).length, 2);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousCaches === undefined) delete globalThis.caches;
    else globalThis.caches = previousCaches;
  }
});
