import { expect, test } from '@playwright/test';
import { playlist } from '../../src/data/playlist';

test('the idle player does not fetch audio before a playback gesture', async ({ page }) => {
  const requests: string[] = [];
  const trackPaths = new Set(playlist.map((track) => new URL(track.src, 'http://localhost').pathname));
  await page.route('**/*', async (route) => {
    if (trackPaths.has(new URL(route.request().url()).pathname)) {
      requests.push(route.request().url());
      await route.abort();
    } else await route.continue();
  });
  await page.goto('/about/');
  await expect(page.locator('[data-player-track]')).not.toHaveText('');
  expect(requests).toHaveLength(0);
  await page.locator('[data-player-toggle]').click();
  await page.locator('[data-player-record]').click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
});

test('only the latest query renders when index loading is delayed', async ({ page }) => {
  let release: (() => void) | undefined;
  let requests = 0;
  await page.route('**/search-index.json', async (route) => {
    requests += 1;
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        { id: 'a', url: '/posts/alpha/', title: 'alpha', text: 'alpha', paragraphs: ['alpha'], locked: false },
        { id: 'b', url: '/posts/beta/', title: 'beta', text: 'beta', paragraphs: ['beta'], locked: false },
      ]),
    });
  });
  await page.goto('/about/');
  expect(requests).toBe(0);
  await page.keyboard.press('Control+k');
  await expect.poll(() => requests).toBe(1);
  const input = page.getByRole('searchbox', { name: '搜索全站' });
  await input.fill('alpha');
  await input.fill('beta');
  release!();
  await expect(page.locator('[data-search-result]')).toHaveCount(1);
  await expect(page.locator('[data-search-result] strong')).toHaveText('beta');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  expect(requests).toBe(1);
});

test('clearing a query during index loading leaves results empty', async ({ page }) => {
  let release: (() => void) | undefined;
  await page.route('**/search-index.json', async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ id: 'a', url: '/posts/alpha/', title: 'alpha', text: 'alpha', paragraphs: ['alpha'] }]),
    });
  });
  await page.goto('/about/');
  await page.keyboard.press('Control+k');
  const input = page.getByRole('searchbox', { name: '搜索全站' });
  await input.fill('alpha');
  await input.fill('');
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  await expect(page.locator('[data-search-status]')).toHaveText('输入关键词开始搜索');
  await expect(page.locator('[data-search-result]')).toHaveCount(0);
});

test('reopening search resumes the retained query while its index is pending', async ({ page }) => {
  let release: (() => void) | undefined;
  await page.route('**/search-index.json', async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ id: 'a', url: '/posts/alpha/', title: 'alpha', text: 'alpha', paragraphs: ['alpha'] }]),
    });
  });
  await page.goto('/about/');
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox', { name: '搜索全站' }).fill('alpha');
  await page.getByRole('button', { name: '关闭搜索' }).click();
  await page.keyboard.press('Control+k');
  await expect.poll(() => Boolean(release)).toBe(true);
  release!();
  await expect(page.locator('[data-search-result]')).toHaveCount(1);
  await expect(page.locator('[data-search-result] strong')).toHaveText('alpha');
  await expect(page.locator('[data-search-status]')).toHaveText('找到 1 条结果');
});
