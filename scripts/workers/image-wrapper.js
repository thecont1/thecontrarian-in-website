/**
 * Cloudflare Worker: Image Wrapper
 *
 * Routes library image requests:
 *   - image and raw requests       -> R2 bytes (image transformations disabled)
 *   - document navigations         -> OG metadata shell redirecting to c2pa.creds.im/app/
 *
 * C2PA verification is server-only via env.C2PA_API_KEY. No browser-facing
 * verification proxy endpoints or local viewer UI are hosted by this worker.
 */

const CDN_ORIGIN = "https://library.thecontrarian.in";
const VERIFY_API = "https://c2pa.creds.im/v1/verify?include=exif,iptc";
const VIEWER_ORIGIN = "https://c2pa.creds.im";

const ALLOWED_REFERER_PATTERNS = [
  /(?:^|\.)thecontrarian\.in$/i,
  /(?:^|\.)apps\.thecontrarian\.in$/i,
  /^localhost$/i,
  /^127\.0\.0\.1$/i,
];

const MIME_BY_EXT = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
};

const ogInflight = new Map();

function refererHost(request) {
  const referer = request.headers.get("Referer") || "";
  if (!referer) return "";
  try { return new URL(referer).hostname.toLowerCase(); }
  catch { return ""; }
}

function isAllowedReferer(request) {
  const host = refererHost(request);
  return !!host && ALLOWED_REFERER_PATTERNS.some((pattern) => pattern.test(host));
}

function sanitizePath(raw) {
  if (!raw) return null;
  let path;
  try { path = decodeURIComponent(raw.split("?")[0].split("#")[0]).replace(/^\/+/, ""); }
  catch { return null; }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(path) || path.includes("\0") || /[\x00-\x1F\x7F]/.test(path)) return null;
  if (!/^[0-9A-Za-z._/\-]+$/.test(path)) return null;
  const ext = path.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase();
  return ext && MIME_BY_EXT[ext] ? path : null;
}

function mimeForPath(path) {
  const ext = path.match(/\.([A-Za-z0-9]+)$/)?.[1]?.toLowerCase();
  return ext ? (MIME_BY_EXT[ext] || "application/octet-stream") : "application/octet-stream";
}

function publicUrl(path) {
  return `${CDN_ORIGIN}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function escHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function proxyRawImage(path, env, ctx) {
  // Edge-cache the original bytes so repeat visitors skip the worker + R2
  // round-trip. The bytes are identical for every request variant (raw=1,
  // legacy w/q/f params, image vs fetch), so one cache entry serves them all.
  const cache = caches.default;
  const cacheKey = new Request(publicUrl(path));
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const object = await env.BUCKET.get(path);
  if (!object) {
    return new Response("Image not found.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const headers = new Headers();
  headers.set("Content-Type", object.httpMetadata?.contentType || mimeForPath(path));
  headers.set("Cache-Control", "public, max-age=604800");
  headers.set("X-Robots-Tag", "noindex");
  headers.set("ETag", object.httpEtag || "");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  const response = new Response(object.body, { status: 200, headers });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

function authorName(author) {
  if (!author) return "";
  if (typeof author === "string") return author;
  if (Array.isArray(author)) return author.map(authorName).filter(Boolean).join(", ");
  if (Array.isArray(author.author)) return author.author.map(authorName).filter(Boolean).join(", ");
  return typeof author.name === "string" ? author.name : "";
}

function labelValue(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return typeof value.label === "string" ? value.label : "";
}

function positiveDimension(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function ogFromVerifyResult(result) {
  const metadata = result?.metadata || {};
  const photography = metadata.photography || {};
  const exif = metadata.exif || {};
  const iptc = metadata.iptc || {};
  const manifest = result?.active_manifest || {};
  const dimensions = metadata.dimensions || {};
  const asset = result?.asset || {};
  return {
    title: String(iptc.title || photography.title || ""),
    description: String(iptc.description || iptc.caption || photography.description || ""),
    width: positiveDimension(dimensions.width || asset.width),
    height: positiveDimension(dimensions.height || asset.height),
    creator: authorName(manifest.author) || String(photography.artist || exif.Artist || ""),
    source: labelValue(manifest.digital_source_type),
    date: String(photography.date_original || photography.date_taken || exif.DateTimeOriginal || ""),
  };
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fetchOGMetadata(imageUrl, env, ctx) {
  const empty = { title: "", description: "", width: 0, height: 0, creator: "", source: "", date: "" };
  if (!env.C2PA_API_KEY) return empty;

  const cache = caches.default;
  const cacheHash = await sha256Hex(imageUrl);
  const cacheKey = new Request(`${CDN_ORIGIN}/__og-metadata/v2/${cacheHash}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    try { return { ...empty, ...(await cached.json()) }; }
    catch { /* discard malformed cache and fetch again */ }
  }

  if (!ogInflight.has(imageUrl)) {
    const request = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(VERIFY_API, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "authorization": `Bearer ${env.C2PA_API_KEY}`,
          },
          body: JSON.stringify({ url: imageUrl }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`C2PA Verify returned HTTP ${response.status}`);
        const og = ogFromVerifyResult(await response.json());
        const stored = new Response(JSON.stringify(og), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=2592000" },
        });
        ctx.waitUntil(cache.put(cacheKey, stored));
        return og;
      } finally {
        clearTimeout(timer);
      }
    })().finally(() => ogInflight.delete(imageUrl));
    ogInflight.set(imageUrl, request);
  }
  try { return await ogInflight.get(imageUrl); }
  catch (error) {
    console.warn("[image-wrapper] Could not retrieve descriptive C2PA metadata:", error instanceof Error ? error.message : error);
    return empty;
  }
}

function viewerShell(imageUrl, path, og = {}) {
  const filename = path.split("/").pop() || "Image";
  const title = og.title || (og.creator ? `${og.creator} — ${filename}` : `thecontrarian.in — ${filename}`);
  const description = [
    og.description || "From thecontrarian.in archive.",
    og.creator && !og.title ? `By ${og.creator}` : "",
    og.source,
    og.date,
  ].filter(Boolean).join(" · ");
  const ogImageUrl = new URL(imageUrl);
  ogImageUrl.searchParams.set("raw", "1");
  const viewerUrl = `${VIEWER_ORIGIN}/app/?uri=${encodeURIComponent(imageUrl)}`;
  const dimensions = `${og.width ? `\n  <meta property="og:image:width" content="${og.width}" />` : ""}${og.height ? `\n  <meta property="og:image:height" content="${og.height}" />` : ""}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <meta http-equiv="refresh" content="0;url=${escHtml(viewerUrl)}" />
  <link rel="canonical" href="${escHtml(viewerUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escHtml(title)}" />
  <meta property="og:description" content="${escHtml(description)}" />
  <meta property="og:url" content="${escHtml(viewerUrl)}" />
  <meta property="og:image" content="${escHtml(ogImageUrl.href)}" />
  <meta property="og:image:secure_url" content="${escHtml(ogImageUrl.href)}" />${dimensions}
  <meta property="og:image:alt" content="${escHtml(filename)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(title)}" />
  <meta name="twitter:description" content="${escHtml(description)}" />
  <meta name="twitter:image" content="${escHtml(ogImageUrl.href)}" />
  <title>${escHtml(title)}</title>
</head>
<body>
  <p>Opening the <a href="${escHtml(viewerUrl)}">C2PA Content Credentials viewer</a>…</p>
</body>
</html>`;
}

async function responseFromCache(cache, key) {
  try { return await cache.match(key); }
  catch { return null; }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Retired compatibility endpoints intentionally return 404; all verification
    // is now served by c2pa.creds.im using a publishable browser key or secret key.
    if (/^\/api\/(?:c2pa_mini|c2pa_metadata|exif_metadata)(?:\/|$)/.test(pathname)) {
      return new Response("Not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }

    let imagePath = "";
    let isOriginals = false;
    if (pathname.startsWith("/library/originals/")) {
      imagePath = pathname.slice("/library/originals/".length);
      isOriginals = true;
    } else if (pathname.startsWith("/library/")) {
      imagePath = pathname.slice("/library/".length);
    } else if (url.hostname === "library.thecontrarian.in" && pathname.startsWith("/originals/")) {
      imagePath = pathname.slice("/originals/".length);
      isOriginals = true;
    } else if (url.hostname === "library.thecontrarian.in") {
      imagePath = pathname.slice(1);
      isOriginals = imagePath.startsWith("originals/");
    } else {
      return fetch(request);
    }

    const path = sanitizePath(imagePath);
    if (!path) {
      return new Response("Invalid image path.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    const r2Key = isOriginals ? `originals/${path}` : path;
    const imageUrl = publicUrl(r2Key);

    // Non-original library assets remain direct R2 images.
    if (!isOriginals) return proxyRawImage(r2Key, env, ctx);

    // Preserve explicit raw-image retrieval for OG crawlers and download links.
    if (url.searchParams.get("raw") === "1") return proxyRawImage(r2Key, env, ctx);

    const destination = (request.headers.get("Sec-Fetch-Dest") || "").toLowerCase();
    if (destination !== "document") {
      const refHost = refererHost(request);
      const selfReferer = refHost === "library.thecontrarian.in";
      const imageFetch = destination === "image";
      const acceptsImage = (request.headers.get("Accept") || "").startsWith("image/");
      if (isAllowedReferer(request) || selfReferer || imageFetch || acceptsImage) {
        // Transformation params (w/q/f) are intentionally ignored: transforms
        // are disabled, so image fetches always serve the original bytes.
        return proxyRawImage(r2Key, env, ctx);
      }
    }

    // Cache a versioned HTML document shell separately from image bytes. The
    // v2 cache key invalidates the retired full-screen local viewer.
    const cache = caches.default;
    const cacheKey = new Request(`${CDN_ORIGIN}/__viewer-shell/v2/${encodeURIComponent(r2Key)}`);
    const cached = await responseFromCache(cache, cacheKey);
    if (cached) return cached;

    let og = {};
    try { og = await fetchOGMetadata(imageUrl, env, ctx); }
    catch (error) {
      console.warn("[image-wrapper] OG metadata lookup failed:", error instanceof Error ? error.message : error);
    }
    const html = viewerShell(imageUrl, r2Key, og);
    const response = new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "Vary": "Sec-Fetch-Dest",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
