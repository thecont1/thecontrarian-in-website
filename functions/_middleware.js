/**
 * Cloudflare Pages middleware: serve a markdown twin when the client asks for
 * `Accept: text/markdown`. Falls through to the normal HTML response otherwise.
 * Markdown files are emitted into dist/ by scripts/build-markdown.mjs.
 */
export async function onRequest(context) {
  const { request, env, next } = context;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return next();
  }

  const accept = request.headers.get("Accept") || "";
  if (!accept.includes("text/markdown")) {
    return next();
  }

  const url = new URL(request.url);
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
      const res = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
      const ctype = res.headers.get("content-type") || "";
      if (res.status === 200 && !ctype.includes("text/html")) {
        const headers = new Headers(res.headers);
        headers.set("content-type", "text/markdown; charset=utf-8");
        headers.set("vary", "Accept");
        headers.set("cache-control", "no-cache");
        return new Response(request.method === "HEAD" ? null : res.body, { status: 200, headers });
      }
    }
  } catch {
    // fall through to HTML
  }

  return next();
}