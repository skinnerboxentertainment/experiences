import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { classicButtonLayout, dpadArea } from '../engine/index.js';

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
    await expect(page.locator('.xp-boot')).toHaveCount(0);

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

test('the loading screen shows the title until the first frame', async ({ page }) => {
  // Hold the engine back so the loading screen can be seen.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/engine-.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  // 'commit': the load event cannot fire while the engine is held.
  await page.goto('./play/touch-demo/', { waitUntil: 'commit' });
  await expect(page.locator('.xp-boot-title')).toHaveText('Touch demo');
  await expect(page.locator('.xp-boot-spin')).toBeVisible();
  release();
  await expect(page.locator('.xp-boot')).toHaveCount(0, { timeout: 10_000 });
});

test('an uncaught error shows the error screen, which can be dismissed', async ({ page }) => {
  await page.goto('./play/touch-demo/');
  await expect(page.locator('.xp-boot')).toHaveCount(0, { timeout: 10_000 });
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('planted failure');
    });
  });
  const screen = page.locator('.xp-error');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('planted failure');
  await expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
  await screen.getByRole('button', { name: 'Keep playing' }).tap();
  await expect(screen).toHaveCount(0);
});

test('control hints show on the first visit for a touch screen, and not again', async ({ page }) => {
  await page.goto('./play/touch-demo/');
  const hints = page.locator('.xp-hints');
  await expect(hints).toBeVisible({ timeout: 10_000 });
  await expect(hints).toContainText('Left thumb: move');
  await expect(hints).toContainText('Tap a sphere to switch it');
  await expect(page.locator('.xp-hint-ring')).toHaveText('Move');

  // Acting dismisses them once they have been up for a moment.
  const box = await page.locator('canvas.xp-canvas').boundingBox();
  if (!box) throw new Error('canvas has no size');
  await page.waitForTimeout(1600);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 3);
  await expect(hints).toBeHidden();
  await expect(page.locator('.xp-hint-ring')).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.xp-boot')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1000);
  await expect(hints).toBeHidden();
});

test('hints wait for play to start in a game with a start screen', async ({ page }) => {
  await page.goto('./play/coin-rush/');
  const start = page.locator('.xp-flow-button');
  await expect(start).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('.xp-hints')).toBeHidden();
  await start.tap();
  await expect(page.locator('.xp-hints')).toContainText('Left thumb: move');
});

test('the Tuning panel opens from the options panel, groups its settings and keeps changes', async ({ page }) => {
  const errors = watchErrors(page);
  const options = page.getByRole('dialog', { name: 'Options' });
  // Hidden from players until ?tune has been in the address.
  await page.goto('./play/gem-clicker/');
  await expect(page.locator('.xp-flow-button')).toBeVisible({ timeout: 10_000 });
  await page.locator('.xp-gear').tap();
  await expect(options).toBeVisible();
  await expect(options.locator('div', { hasText: 'Tuning' })).toHaveCount(0);

  await page.goto('./play/gem-clicker/?tune');
  const start = page.locator('.xp-flow-button');
  await expect(start).toBeVisible({ timeout: 10_000 });
  await start.tap();
  await expect(page.locator('.xp-bar .xp-button', { hasText: 'Tuning' })).toHaveCount(0);
  const tuning = page.getByRole('dialog', { name: 'Tuning' });
  await expect(tuning).toBeHidden();

  await page.locator('.xp-gear').tap();
  const row = options.locator('div', { hasText: 'Tuning' });
  await expect(row.locator('svg.xp-icon')).toHaveCount(1);
  await row.getByRole('button', { name: 'Open' }).tap();
  await expect(tuning).toBeVisible();
  await expect(options).toBeHidden();
  await expect(page.locator('.xp-flow')).toBeHidden();
  for (const group of ['Feel', 'Flow', 'Juice']) {
    await expect(tuning.locator('strong', { hasText: new RegExp(`^${group}$`) })).toHaveCount(1);
  }

  const shake = tuning.getByRole('checkbox', { name: 'Screen shake' });
  await expect(shake).toBeChecked();
  await shake.uncheck();
  await tuning.getByRole('button', { name: 'Close' }).tap();
  await expect(tuning).toBeHidden();

  // Changes are saved, and the address can override them.
  const reopen = async (query: string) => {
    await page.goto(`./play/gem-clicker/${query}`);
    await expect(page.locator('.xp-flow-button')).toBeVisible({ timeout: 10_000 });
    await page.locator('.xp-flow-button').tap();
    await page.locator('.xp-gear').tap();
    await options.locator('div', { hasText: 'Tuning' }).getByRole('button', { name: 'Open' }).tap();
    await expect(tuning).toBeVisible();
  };
  const readout = (label: string) => tuning.locator('label', { hasText: label }).locator('output');
  await reopen('');
  await expect(shake).not.toBeChecked();
  await reopen('?tune=shake=on,beatWindow=0.12');
  await expect(shake).toBeChecked();
  await expect(readout('Beat window')).toHaveText('0.12');
  await reopen('?tune=hum=off');
  await expect(readout('Beat window')).toHaveText('0.12');
  await expect(tuning.getByRole('checkbox', { name: 'Tuning hum' })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('Resonance: with the turnable shield on, a drag on the shield turns it and a drag off it does not', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./play/gem-clicker/?tune=shield=on,drift=0');
  await expect(page.locator('.xp-flow-button')).toBeVisible({ timeout: 10_000 });
  await page.locator('.xp-flow-button').tap();
  const box = await page.locator('canvas.xp-canvas').boundingBox();
  if (!box) throw new Error('canvas has no size');
  const aligned = page.locator('.xp-stat', { hasText: 'Aligned' }).locator('.xp-stat-value');
  await expect(aligned).toHaveText('41%');
  // Wait for play to begin: the title screen gone and a frame or two drawn.
  await expect(page.locator('.xp-flow')).toBeHidden();
  await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const drag = async (y = cy) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 60, y }] });
    for (let i = 1; i <= 20; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 60 + i * 6, y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // A drag in the empty space below the shield turns the camera, which leaves the
  // alignment alone.
  await drag(cy + box.height * 0.3);
  await page.waitForTimeout(800);
  await expect(aligned).toHaveText('41%');
  // Turning the shield changes how well the gem lines up with it. A slow machine can
  // drop the first drag while play is still starting, so allow a few.
  await expect(async () => {
    await drag();
    await expect(aligned).not.toHaveText('41%', { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('retro pad: D-pad slides between directions, buttons press while held, layouts switch', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./play/retro-pad/?smoke');
  await expect(page.locator('.xp-boot')).toHaveCount(0, { timeout: 10_000 });
  const box = await page.locator('canvas.xp-canvas').boundingBox();
  if (!box) throw new Error('canvas has no size');
  const view = { width: box.width, height: box.height };
  const pad = dpadArea(view, 'left');
  const primary = classicButtonLayout(4, view, 'right')[0];
  if (!primary) throw new Error('no button layout');
  const reach = pad.radius * 0.6;
  const dpad = { x: box.x + pad.x, y: box.y + pad.y };
  const buttonA = { x: box.x + primary.x, y: box.y + primary.y };
  const padStat = page.locator('.xp-stat', { hasText: 'Pad' }).locator('.xp-stat-value');
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  };

  await touch('touchStart', [{ x: dpad.x + reach, y: dpad.y - reach }]);
  await expect(padStat).toHaveText('↗');
  await touch('touchMove', [{ x: dpad.x, y: dpad.y - reach }]);
  await expect(padStat).toHaveText('↑');
  await touch('touchStart', [{ x: dpad.x, y: dpad.y - reach }, buttonA]);
  await expect(padStat).toHaveText('↑ A');
  await touch('touchEnd', []);
  await expect(padStat).toHaveText('·');

  await page.getByRole('button', { name: '8-WAY' }).tap();
  await expect(page.getByRole('button', { name: '4-WAY' })).toBeVisible();
  await touch('touchStart', [{ x: dpad.x + reach, y: dpad.y - reach * 0.85 }]);
  await expect(padStat).toHaveText('→');
  await touch('touchEnd', []);

  await page.getByRole('button', { name: '4 BTN' }).tap();
  await expect(page).toHaveURL(/buttons=2/);
  await expect(page.getByRole('button', { name: '2 BTN' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: '4-WAY' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Resonance: the Resonance meter shows at the top from the title screen on', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./play/gem-clicker/');
  await expect(page.locator('.xp-flow-button')).toBeVisible({ timeout: 10_000 });
  const meter = page.locator('.xp-stat-meter');
  await expect(meter).toContainText('Resonance');
  await expect(meter.locator('.xp-stat-value')).toHaveText('0%');
  await expect(meter.locator('.xp-meter-fill')).toHaveCount(1);
  expect(errors).toEqual([]);
});
