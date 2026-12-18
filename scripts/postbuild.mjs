#!/usr/bin/env node
/**
 * Post-build: emit markdown twins and publish a flat /sitemap.xml alias.
 */
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DIST = join(ROOT, "dist");

execSync("node scripts/build-markdown.mjs", { cwd: ROOT, stdio: "inherit" });

const src = join(DIST, "sitemap-0.xml");
if (existsSync(src)) {
  copyFileSync(src, join(DIST, "sitemap.xml"));
  console.log("[postbuild] sitemap.xml written");
}