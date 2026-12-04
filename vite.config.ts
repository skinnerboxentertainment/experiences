import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { injectBoot } from './build/boot.js';
import { iconHref } from './build/icon.js';

const root = import.meta.dirname;

// Every folder in play/ that has an index.html becomes a page of the site.
const experiences = readdirSync(resolve(root, 'play'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((slug) => existsSync(resolve(root, 'play', slug, 'index.html')));

/** Adds the loading and error screens to every experience page, in dev and in the build. */
function bootScreens(): Plugin {
  return {
    name: 'experience-boot-screens',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        return context.path.replace(/\\/g, '/').startsWith('/play/') ? injectBoot(html) : html;
      },
    },
  };
}

/** Links the site icon from every page, relative to the page (see build/icon.ts). */
function siteIcon(): Plugin {
  return {
    name: 'experience-site-icon',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        return [{ tag: 'link', attrs: { rel: 'icon', href: iconHref(context.path) }, injectTo: 'head' }];
      },
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the site works from any path (GitHub Pages serves it under /experiences/).
  base: './',
  plugins: [bootScreens(), siteIcon()],
  // Stamped on title screens (engine/flow-view.ts) so a reload shows whether a new build arrived.
  define: process.env.VITEST ? {} : { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  build: {
    outDir: 'site',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        gallery: resolve(root, 'index.html'),
        ...Object.fromEntries(
          experiences.map((slug) => [slug, resolve(root, 'play', slug, 'index.html')]),
        ),
      },
    },
  },
});
