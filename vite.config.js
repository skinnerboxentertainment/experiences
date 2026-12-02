import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;

// Every folder in play/ that has an index.html becomes a page of the site.
const experiences = readdirSync(resolve(root, 'play'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((slug) => existsSync(resolve(root, 'play', slug, 'index.html')));

export default defineConfig({
  // Relative asset URLs, so the site works from any path (GitHub Pages serves it under /experiences/).
  base: './',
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
