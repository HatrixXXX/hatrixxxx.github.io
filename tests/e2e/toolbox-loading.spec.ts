import { expect, test } from '@playwright/test';
import perspective from '../../src/config/toolbox-perspective.json' with { type: 'json' };

test('loads only the active layout and shares the shell URL with the DOM', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => { requests.push(request.url()); });
  await page.goto('/toolbox/');
  const root = page.locator('[data-tool-cube]');
  await expect(root).toHaveAttribute('data-cube-layout', 'landscape');
  expect(requests.some((url) => url.includes(perspective.portrait.model))).toBe(false);
  expect(requests.some((url) => url.includes(perspective.portrait.asset))).toBe(false);
  const shellUrls = requests.filter((url) => url.includes(perspective.landscape.asset));
  expect(new Set(shellUrls).size).toBe(1);
  expect(shellUrls[0]).toBe(await page.locator('.tool-deck__image img').evaluate((image: HTMLImageElement) => image.currentSrc));

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(root).toHaveAttribute('data-cube-layout', 'portrait');
  await expect(root).toHaveAttribute('data-cube-ready', '');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(root).toHaveAttribute('data-cube-layout', 'landscape');
  for (const layout of [perspective.landscape, perspective.portrait]) {
    expect(requests.filter((url) => url.includes(layout.model))).toHaveLength(1);
  }
});

test('a late layout load does not replace a newer viewport selection', async ({ page }) => {
  let release: (() => void) | undefined;
  await page.route(`**/${perspective.portrait.model}?*`, async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.continue();
  });
  await page.goto('/toolbox/');
  const root = page.locator('[data-tool-cube]');
  await expect(root).toHaveAttribute('data-cube-layout', 'landscape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(root).toHaveAttribute('data-cube-ready', '');
  const response = page.waitForResponse((result) => result.url().includes(perspective.portrait.model));
  release!();
  await response;
  // Let the loader's promise and its animation-frame publication settle.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(root).toHaveAttribute('data-cube-layout', 'landscape');
  await expect(page.locator('[data-cube-trigger]').first()).toBeEnabled();
});

test('resizing during inspection preserves the dialog and restores the new layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/toolbox/');
  await page.locator('[data-cube-trigger]').first().click();
  await expect(page.locator('[data-cube-dialog]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('[data-cube-dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tool-cube]')).toHaveAttribute('data-cube-layout', 'portrait');
  await expect(page.locator('[data-tool-cube]')).toHaveAttribute('data-cube-ready', '');
  await expect(page.locator('[data-cube-preview] [data-cube-canvas]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a pending layout may finish after client navigation without reviving the scene', async ({ page }) => {
  let release: (() => void) | undefined;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(`**/${perspective.portrait.model}?*`, async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.continue();
  });
  await page.goto('/toolbox/');
  await expect(page.locator('[data-tool-cube]')).toHaveAttribute('data-cube-ready', '');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('[data-tool-cube]')).toHaveAttribute('data-cube-ready', '');
  await page.locator('.desktop-nav a[href="/about/"]').click();
  await expect(page).toHaveURL('/about/');
  const response = page.waitForResponse((result) => result.url().includes(perspective.portrait.model));
  release!();
  await response;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.locator('[data-cube-canvas]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
