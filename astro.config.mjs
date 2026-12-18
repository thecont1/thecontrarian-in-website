// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import scaffold from './scripts/scaffold-integration.ts';
import stripNotebookHtml from './scripts/remark-strip-notebook-html.mjs';
import { lastmodForPath } from './scripts/lastmod.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://thecontrarian.in',
integrations: [
  react(),
  sitemap({
    serialize(item) {
      const lastmod = lastmodForPath(new URL(item.url).pathname);
      if (lastmod) item.lastmod = lastmod.toISOString();
      return item;
    },
  }),
  scaffold(),
],
  output: 'static',
  markdown: {
    processor: unified({
      remarkPlugins: [stripNotebookHtml],
    }),
  },
  build: {
    inlineStylesheets: 'auto'
  },
  vite: {
    build: {
      cssMinify: true,
      minify: 'esbuild' // Keep JS minification enabled
    }
  }
});
