import { expect, test } from '@playwright/test';

test.use(process.env.PLAYWRIGHT_USE_SYSTEM_CHROME ? { channel: 'chrome' } : {});

test('guestbook reveals its frame without waiting for the comments service', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/twikoo.min.js', async (route) => {
    await gate;
    await route.abort();
  });
  try {
    await page.goto('/guestbook/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#page-loader')).toBeHidden({ timeout: 8_000 });
    await expect(page.locator('[data-twikoo-comments]')).toHaveAttribute('data-twikoo-state', 'loading');
    await expect(page.locator('[data-twikoo-status]')).toBeVisible();
  } finally { release(); }
});

for (const clipped of [true, false]) {
  test(`${clipped ? 'ignores clipped' : 'waits for visible'} first-screen images`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/readiness-probe.png', async (route) => {
      await gate;
      await route.abort();
    });
    await page.addInitScript((isClipped) => {
      document.addEventListener('DOMContentLoaded', () => {
        const frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;left:30px;top:100px;width:40px;height:40px;overflow:hidden';
        const image = new Image();
        image.id = 'readiness-probe';
        image.src = '/readiness-probe.png';
        image.style.cssText = `position:absolute;left:${isClipped ? 100 : 0}px;top:0;width:30px;height:30px`;
        frame.append(image);
        document.body.append(frame);
      }, { once: true });
    }, clipped);
    try {
      await page.goto('/about/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#readiness-probe')).toBeAttached();
      if (clipped) {
        await expect(page.locator('#page-loader')).toBeHidden({ timeout: 8_000 });
      } else {
        await page.waitForTimeout(1_000);
        await expect(page.locator('#page-loader')).toBeVisible();
        release();
        await expect(page.locator('#page-loader')).toBeHidden();
      }
    } finally { release(); }
  });
}

test('keeps the guestbook covered until its CSS frame is decoded', async ({ page }) => {
  let release!: () => void;
  let requested = false;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => /\/assets\/guestbook\/terminal-frame(?:-display-v\d+)?\./.test(url.pathname), async (route) => {
    requested = true;
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/guestbook/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => requested).toBe(true);
    await page.waitForTimeout(1_000);
    await expect(page.locator('#page-loader')).toBeVisible();
    release();
    await expect(page.locator('#page-loader')).toBeHidden();
  } finally { release(); }
});

test('a stalled home image fails without exposing an incomplete character', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/home/character-parts/foot_L.webp', async (route) => {
    await gate;
    await route.continue();
  });
  await page.clock.install();
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-char-rig]')).toHaveAttribute('data-character-state', 'loading');
    await page.clock.runFor(31_000);
    await expect(page.locator('[data-char-rig]')).toHaveAttribute('data-character-state', 'error');
    await expect(page.locator('#page-loader')).toBeHidden();
    expect(await page.locator('.char-canvas').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  } finally { release(); await page.clock.resume(); }
});

test('the initial home fallback works even when application modules never load', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') {
      await gate;
      await route.abort();
    } else await route.continue();
  });
  await page.clock.install();
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('[data-char-rig]')).toBeAttached();
    await expect(page.locator('#page-loader')).toBeVisible();
    await page.clock.runFor(31_000);
    await expect(page.locator('html')).toHaveAttribute('data-initial-page-loader', 'expired');
    await expect(page.locator('#page-loader')).toBeHidden();
    expect(await page.locator('.char-canvas').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  } finally { release(); await page.clock.resume(); }
});
