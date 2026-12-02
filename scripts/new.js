// Creates play/<slug>/ from templates/starter.
// Usage: npm run new -- <slug> "<Title>" "<One-line description>"
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const [slug, title, description] = process.argv.slice(2);
if (!slug || !title || !description) {
  fail('Usage: npm run new -- <slug> "<Title>" "<One-line description>"');
}
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  fail(`Slug "${slug}" must be lowercase letters, digits and single hyphens, such as neon-runner.`);
}

const root = resolve(import.meta.dirname, '..');
const target = resolve(root, 'play', slug);
if (existsSync(target)) fail(`play/${slug} already exists.`);

cpSync(resolve(root, 'templates', 'starter'), target, { recursive: true });

const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const fill = (file, replacements) => {
  let text = readFileSync(resolve(target, file), 'utf8');
  for (const [placeholder, value] of Object.entries(replacements)) {
    text = text.replaceAll(placeholder, value);
  }
  writeFileSync(resolve(target, file), text);
};
fill('index.html', { __TITLE__: escapeHtml(title) });
fill('main.ts', { __SLUG__: slug });

const added = new Date().toISOString().slice(0, 10);
writeFileSync(
  resolve(target, 'meta.json'),
  `${JSON.stringify({ title, description, added }, null, 2)}\n`,
);

console.log(`Created play/${slug}/. Edit main.ts, then run: npm run check`);
