// Fails when any page of the built site would download more JavaScript than the budget.
// Measures what a player's phone fetches: every script and module preload the page links,
// gzipped. Run after `vite build`. Override the budget with SIZE_BUDGET_KB for a trial.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

// 360 KB: one double-sided 5¼" floppy. Raised from 180 (one side) as Resonance grew.
const BUDGET_KB = Number(process.env.SIZE_BUDGET_KB ?? 360);
const root = resolve(import.meta.dirname, '..', 'site');

if (!existsSync(root)) {
  console.error('No site/ folder. Run `vite build` first.');
  process.exit(1);
}

function pages(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = resolve(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name === 'index.html' ? [path] : [];
  });
}

const gzipped = new Map();
function gzipKb(file) {
  if (!gzipped.has(file)) gzipped.set(file, gzipSync(readFileSync(file), { level: 9 }).length / 1024);
  return gzipped.get(file);
}

let failed = false;
const rows = [];
for (const page of pages(root)) {
  const html = readFileSync(page, 'utf8');
  const scripts = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+\.js)"/g)) {
    const url = match[1];
    if (/^[a-z]+:\/\//i.test(url)) continue;
    scripts.add(resolve(dirname(page), url));
  }
  const total = [...scripts].reduce((sum, file) => sum + gzipKb(file), 0);
  const over = total > BUDGET_KB;
  failed ||= over;
  rows.push(`${over ? 'OVER' : '  ok'}  ${total.toFixed(1).padStart(7)} KB  ${relative(root, page).replaceAll('\\', '/')}`);
}

console.log(`JavaScript per page, gzipped (budget ${BUDGET_KB} KB):`);
for (const row of rows) console.log(row);
if (failed) {
  console.error(`\nA page is over the ${BUDGET_KB} KB budget. Move rarely used code behind a dynamic import().`);
  process.exit(1);
}
