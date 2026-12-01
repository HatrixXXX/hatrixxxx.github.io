import { expect, test } from '@playwright/test';

test.use(process.env.PLAYWRIGHT_USE_SYSTEM_CHROME ? { channel: 'chrome' } : {});

test('production article navigation does not wait for a stalled statistics script', async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_PRODUCTION !== '1', 'Requires the production build with statistics enabled');
  let release!: () => void;
  let requests = 0;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route('https://events.vercount.one/js', async (route) => {
    requests += 1;
    await gate;
    await route.abort();
  });
  try {
    await page.goto('/blogs/');
    await expect(page.locator('#page-loader')).toBeHidden();
    expect(requests).toBe(0);
    const articleLink = page.locator('a[href^="/posts/"]').first();
    await articleLink.focus();
    await articleLink.press('Enter');
    await page.waitForURL('**/posts/**');
    await expect.poll(() => requests).toBe(1);
    await expect(page.locator('#page-loader')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('[data-site-footer]')).toBeAttached();
    await page.locator('.desktop-nav a[href="/about/"]').click();
    await expect(page.locator('#page-loader')).toBeHidden();
    expect(requests).toBe(1);
  } finally { release(); }
});
