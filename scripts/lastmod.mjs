/**
 * Honest last-modified dates, derived from git history at build time.
 * Falls back to file mtime for files not yet committed.
 */
import { execSync } from "node:child_process";
import { statSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

function gitDate(paths) {
  try {
    const out = execSync(`git log -1 --format=%cI -- ${paths.join(" ")}`, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out ? new Date(out) : null;
  } catch {
    return null;
  }
}

function mtime(path) {
  try {
    return statSync(join(ROOT, path)).mtime;
  } catch {
    return null;
  }
}

function newest(dates) {
  const valid = dates.filter(Boolean);
  if (valid.length === 0) return null;
  return new Date(Math.max(...valid.map((d) => d.getTime())));
}

const COLLECTIONS = ["post", "essay", "longform", "photogallery", "datastory", "code", "project"];

function contentFiles(type) {
  const dir = join(ROOT, "content", type);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => `content/${type}/${f}`);
}

const HOMEPAGE_SOURCES = [
  "src/pages/index.astro",
  "src/components/home",
  "src/components/SiteHeader.astro",
  "src/components/SiteFooter.astro",
  "src/data",
  "content",
];

export function homepageLastmod() {
  return newest([gitDate(HOMEPAGE_SOURCES), mtime("src/pages/index.astro")]);
}

/** Map a URL pathname to the source files whose history determines its lastmod. */
export function lastmodForPath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";

  if (clean === "/") return homepageLastmod();

  const segments = clean.split("/").filter(Boolean);
  const [first, second] = segments;

  if (COLLECTIONS.includes(first)) {
    if (second) {
      const file = `content/${first}/${second}.md`;
      return newest([gitDate([file]), mtime(file)]);
    }
    const files = contentFiles(first);
    return newest([gitDate(files.length ? files : [`content/${first}`]), mtime(`src/pages/${first}/index.astro`)]);
  }

  const pageFile = `src/pages/${segments.join("/")}.astro`;
  const pageDirIndex = `src/pages/${segments.join("/")}/index.astro`;
  return newest([gitDate([pageFile, pageDirIndex]), mtime(pageFile), mtime(pageDirIndex)]);
}