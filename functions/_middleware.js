/**
 * Cloudflare Pages middleware: serve a markdown twin when the client asks for
 * `Accept: text/markdown`. Falls through to the normal HTML response otherwise.
 * Markdown files are emitted into dist/ by scripts/build-markdown.mjs.
 *
 * Negotiated responses must not be edge-cached: Pages otherwise caches one
 * variant and serves it to every Accept value (which once served markdown to
 * browsers). CDN-Cache-Control: no-store forces the Function to run per request
 * so each client gets the representation it asked for.
 */
export async function onRequest(context) {
  const { request, env, next } = context;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return next();
  }

  const accept = request.headers.get("Accept") || "";
  const wantsMarkdown = accept.includes("text/markdown");

  const url = new URL(request.url);
  if (wantsMarkdown) {
    const candidates = [];
    if (url.pathname === "/" || url.pathname === "") {
      candidates.push("/index.md");
    } else if (url.pathname.endsWith("/")) {
      candidates.push(url.pathname + "index.md");
      candidates.push(url.pathname.slice(0, -1) + ".md");
    } else {
      candidates.push(url.pathname + ".md");
      candidates.push(url.pathname + "/index.md");
    }

    try {
      for (const mdPath of candidates) {
        const assetUrl = new URL(mdPath, url.origin);
        let res;
        try {
          res = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
        } catch {
          res = await fetch(assetUrl, { method: "GET" });
        }
        const ctype = res.headers.get("content-type") || "";
        if (res.status === 200 && !ctype.includes("text/html")) {
          const headers = new Headers(res.headers);
          headers.set("content-type", "text/markdown; charset=utf-8");
          headers.set("vary", "Accept");
          headers.set("cache-control", "no-cache");
          headers.set("cdn-cache-control", "no-store");
          headers.set("cloudflare-cdn-cache-control", "no-store");
          return new Response(request.method === "HEAD" ? null : res.body, { status: 200, headers });
        }
      }
    } catch {
      // fall through to HTML
    }
  }

  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("cdn-cache-control", "no-store");
  headers.set("cloudflare-cdn-cache-control", "no-store");
  headers.set("vary", "Accept");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}