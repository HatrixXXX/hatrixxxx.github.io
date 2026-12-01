import { expect, test } from '@playwright/test';

test.use(process.env.PLAYWRIGHT_USE_SYSTEM_CHROME ? { channel: 'chrome' } : {});

test('closed project details do not download gallery originals or animated clones', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/assets/project-images/')) requests.push(request.url());
  });
  await page.goto('/creation/');
  await expect(page.locator('#page-loader')).toBeHidden();
  await expect(page.locator('[data-project-dialog]')).toBeHidden();
  expect(requests).toEqual([]);
  await page.locator('[data-project-badge="2"]').click();
  const selected = page.locator('[data-project-detail="2"]');
  await expect(selected).toBeVisible();
  await expect.poll(() => selected.locator('[data-carousel-slide] img').first().evaluate((image: HTMLImageElement) =>
    image.complete && image.naturalWidth > 0)).toBe(true);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.some((url) => /robomaster-0[67]/.test(url))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-project-dialog]')).toBeHidden();
  await page.locator('[data-project-badge="2"]').click();
  await expect(selected.locator('[data-carousel-slide] img').first()).toHaveAttribute('src', /project-images/);
});

test('lab scripts use independently cacheable modules and survive return navigation', async ({ page }) => {
  const response = await page.goto('/playground/');
  const html = await response!.text();
  expect(html).not.toContain('id="lab-engine"');
  expect(html.length).toBeLessThan(200_000);
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#page-loader')).toBeHidden();
  await page.locator('.desktop-nav a[href="/friends/"]').click();
  await expect(page.locator('#page-loader')).toBeHidden();
  await page.locator('.desktop-nav a[href="/playground/"]').click();
  await expect(page.locator('#scene')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('#page-loader')).toBeHidden();
});

test('project motion plays only in the open carousel and preserves its original timing', async ({ page }) => {
  const motionRequests: string[] = [];
  page.on('request', (request) => {
    if (/robomaster-0[67]/.test(request.url())) motionRequests.push(request.url());
  });
  await page.goto('/creation/');
  await expect(page.locator('#page-loader')).toBeHidden();
  expect(motionRequests).toEqual([]);
  await page.locator('[data-project-badge="1"]').click();
  const videos = page.locator('[data-project-detail="1"] video');
  await expect.poll(() => videos.evaluateAll((elements) => elements.some((element) => {
    const video = element as HTMLVideoElement;
    return !video.paused && video.currentTime > 0 && video.videoWidth === 720;
  }))).toBe(true);
  const durations = await videos.evaluateAll((elements) => elements.map((element) =>
    (element as HTMLVideoElement).duration).filter(Number.isFinite));
  expect(durations.every((duration) => Math.abs(duration - 10.5) < 0.08 || Math.abs(duration - 11.69) < 0.08)).toBe(true);
  expect(motionRequests.some((url) => /robomaster-0[67]\.webp/.test(url))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-project-dialog]')).toBeHidden();
  expect(await videos.evaluateAll((elements) => elements.every((element) => (element as HTMLVideoElement).paused))).toBe(true);
});
