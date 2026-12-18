#!/usr/bin/env node
/**
 * Emit markdown twins of the homepage and content pages into dist/ so AI
 * agents can request `Accept: text/markdown` (served by functions/_middleware.js).
 * Runs as `postbuild`.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as yaml from "js-yaml";

const AUTHOR = {
  name: "Mahesh Shantaram",
  email: "ms@thecontrarian.in",
  phoneDisplay: "+91 99801 29770",
  whatsapp: "https://wa.me/919980129770",
};

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DIST = join(ROOT, "dist");
const SITE = "https://thecontrarian.in";

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  let data = {};
  try { data = yaml.load(m[1]) || {}; } catch { data = {}; }
  return { data, body: m[2] };
}

function fmtDate(d) {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function writeMd(relPath, content) {
  const out = join(DIST, relPath);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, content.trim() + "\n");
  console.log(`[build-markdown] ${relPath}`);
}

function contentHeader(data, url) {
  const lines = [`# ${data.title}`, ""];
  if (data.subtitle) lines.push(`> ${data.subtitle}`, "");
  const published = fmtDate(data.date);
  const updated = fmtDate(data.updated);
  const meta = [];
  if (published) meta.push(`Published: ${published}`);
  if (updated) meta.push(`Updated: ${updated}`);
  meta.push(`Author: ${data.author || AUTHOR.name}`);
  meta.push(`URL: ${url}`);
  lines.push(meta.join("  \n"), "", "---", "");
  return lines.join("\n");
}

const COLLECTIONS = ["post", "essay", "longform", "photogallery", "datastory", "code"];

function buildContent() {
  for (const type of COLLECTIONS) {
    const dir = join(ROOT, "content", type);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
      const slug = file.replace(/\.md$/, "");
      const { data, body } = parseFrontmatter(readFileSync(join(dir, file), "utf8"));
      if (data.status !== "published") continue;
      const url = `${SITE}/${type}/${slug}`;
      writeMd(`${type}/${slug}.md`, contentHeader(data, url) + "\n" + body);
    }
  }
}

function buildHomepage() {
  const md = `# Mahesh Shantaram — Visual Artist, Data Scientist

> Documentary photographer, visual artist, and data scientist based in Bangalore, India. Personal and subjective photo series studying complex systems, societies, and institutions.

Mahesh Shantaram is a Bangalore-based data scientist working in the public interest, with an earlier career as an independent documentary photographer. For over a decade his long-form projects examined Indian society, politics and institutions — exhibited at Photoquai (Paris), PhotoPhnomPenh, Delhi Photo Festival, Addis Photo Festival, Chobi Mela and Angkor Photo Festival. He now works at the intersection of data analysis, visualisation and storytelling.

## Key projects
- [Matrimania](https://thecontrarian.in/photogallery/matrimania-series) — a fictional photo series through one night at an Indian wedding; class, aspiration and consumption. Photobook published by Hatje Cantz, 2018.
- [The African Portraits](https://thecontrarian.in/photogallery/the-african-portraits) — portraits of African migrants in India confronting racism; exhibited across five cities, 2016–2017.
- [Bond & Bondage](https://thecontrarian.in/essay/matrimania-bond-and-bondage) — a 2018 essay following four women's wedding days.
- [Documentary photography on social issues](https://thecontrarian.in/documentary-photography-social-issues) — overview of the photo projects with dates and exhibition history.

## Data stories
- [NammaMetro: The Conspiracy Theory](https://thecontrarian.in/datastory/bangalore-metro-conspiracy-theory)
- [NammaMetro: Phenomena Inspector](https://thecontrarian.in/datastory/bangalore-metro-phenomena-inspector)
- [Traffic Monitor Lizard](https://thecontrarian.in/datastory/traffic-monitor-lizard)
- [SoLExS Solar Flare Explorer](https://thecontrarian.in/datastory/aditya-L1-solar-explorer)
- [The R³S² Metric](https://thecontrarian.in/datastory/rolling-relative-route-scoring-system)

## Commissioning
A small number of public-interest collaborations each year: data stories and visualisations, editorial writing, and licensing of existing photographs. There is no public rate card — every project is quoted individually after a brief. As of December 2026, enquiries start at ${AUTHOR.email}.

## Frequently asked questions
- **What does Mahesh Shantaram do?** Data science and documentary photography on Indian society and public systems.
- **Can I commission a project?** Yes — email ${AUTHOR.email} with your subject, timeline and audience.
- **How much does a commission cost?** Quoted per project; no public rate card.
- **Are the photobooks available?** MATRIMANIA (Hatje Cantz, 2018) and A Portrait of Racism in India; email for availability.
- **Can I license an image?** Write to ${AUTHOR.email} with the image URL and intended use. Images carry C2PA Content Credentials.

## Get in touch
- Email: ${AUTHOR.email}
- Phone / WhatsApp: ${AUTHOR.phoneDisplay} (${AUTHOR.whatsapp})
- Location: Bangalore, India (IST, UTC+5:30)
- URL: ${SITE}/
`;
  writeMd("index.md", md);
}

buildHomepage();
buildContent();
console.log("[build-markdown] done");