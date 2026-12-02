import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const playDir = resolve(import.meta.dirname, '..', 'play');
const slugs = readdirSync(playDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(resolve(playDir, entry.name, 'index.html')))
  .map((entry) => entry.name);

/** Collects uncaught exceptions and console errors from the page. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

/**
 * Number of distinct colours in a 32 x 32 sample of the canvas. A canvas that failed
 * to draw is one flat colour. Needs `?smoke`, which keeps the last frame readable.
 */
async function canvasColours(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas.xp-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) return 0;
    const sample = document.createElement('canvas');
    sample.width = 32;
    sample.height = 32;
    const context = sample.getContext('2d');
    if (!context) return 0;
    context.drawImage(canvas, 0, 0, 32, 32);
    const { data } = context.getImageData(0, 0, 32, 32);
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      // Quantized so antialiasing noise does not count as content.
      colours.add(((data[i] ?? 0) >> 4) * 256 + ((data[i + 1] ?? 0) >> 4) * 16 + ((data[i + 2] ?? 0) >> 4));
    }
    return colours.size;
  });
}

test('the gallery lists every experience', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  const links = page.locator('#list a');
  await expect(links).toHaveCount(slugs.length);
  const hrefs = await links.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
  expect(hrefs.sort()).toEqual(slugs.map((slug) => `./play/${slug}/`).sort());
  expect(errors).toEqual([]);
});

for (const slug of slugs) {
  test(`${slug} renders, starts and survives input`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`./play/${slug}/?smoke`);
    const canvas = page.locator('canvas.xp-canvas');
    await expect(canvas).toBeVisible();
    await expect.poll(() => canvasColours(page), { timeout: 10_000 }).toBeGreaterThan(2);

    // Start the game if it has a start screen.
    const start = page.locator('.xp-flow-button');
    if (await start.isVisible()) {
      await start.tap();
      await expect(start).toBeHidden();
    }

    // Taps across the screen and a drag, the way a player would poke at it.
    const box = await canvas.boundingBox();
    if (!box) throw new Error('canvas has no size');
    for (const [fx, fy] of [
      [0.5, 0.35],
      [0.3, 0.3],
      [0.7, 0.4],
      [0.15, 0.8],
    ] as const) {
      await page.touchscreen.tap(box.x + box.width * fx, box.y + box.height * fy);
    }
    await page.waitForTimeout(1500);

    await expect.poll(() => canvasColours(page)).toBeGreaterThan(2);
    expect(errors).toEqual([]);
  });
}
