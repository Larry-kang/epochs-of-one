// Fast home: the home screen (with #go) must be usable while markets.json is still loading,
// but the birth certificate (#begin) must wait for the finance data.
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });

test('home renders while markets.json is held, but #begin waits for it', async ({ page }) => {
  let release!: () => void;
  const marketsGate = new Promise<void>((resolve) => { release = resolve; });
  let marketsRequests = 0;
  await page.route('**/data/markets/markets.json', async (route) => {
    marketsRequests++;
    await marketsGate;
    await route.continue();
  });
  try {
    await page.goto('./');
    await expect(page.locator('.home')).toBeVisible();
    await expect(page.locator('#go')).toBeVisible();
    await page.locator('details.advanced summary').click();
    await page.locator('input[name=seed]').fill('home-loading-1');
    await page.locator('#go').click();
    await expect(page.locator('#begin')).not.toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator('#begin')).toBeVisible({ timeout: 30_000 });
  expect(marketsRequests).toBe(1);
});

// An unavailable optional fetch must not strand a playable home or leave the CTA disabled.
test('a failed finance request leaves the same seed available for retry', async ({ page }) => {
  let retryCount = 0;
  let failFirst!: () => void;
  const failed = new Promise<void>((resolve) => { failFirst = resolve; });
  await page.route('**/data/markets/markets.json', async (route) => {
    if (retryCount++ === 0) {
      await failed;
      await route.fulfill({ status: 503, body: 'temporarily unavailable' });
    } else {
      await route.continue();
    }
  });
  try {
    await page.goto('./');
    await page.locator('details.advanced summary').click();
    await page.locator('input[name=seed]').fill('home-loading-retry');
    await page.locator('#go').click();
    await expect(page.locator('#go')).toBeDisabled();
  } finally {
    failFirst();
  }
  await expect(page.locator('#errs li')).toBeVisible();
  await expect(page.locator('#go')).toBeEnabled();
  await expect(page.locator('input[name=seed]')).toHaveValue('home-loading-retry');
  await page.locator('#go').click();
  await expect(page.locator('#begin')).toBeVisible({ timeout: 30_000 });
  expect(retryCount).toBe(2);
});

test('birth odds bars use the displayed percentage, including the other group', async ({ page }) => {
  await page.goto('./');
  const rows = page.locator('#odds .bars li');
  await expect(rows.first()).toBeVisible();
  const bars = await rows.evaluateAll((items) => items.map((row) => ({
    width: parseFloat((row.querySelector('.bar i') as HTMLElement).style.width),
    percentage: parseFloat(row.querySelector('.pc')?.textContent?.replace('<', '') ?? ''),
  })));
  expect(bars.length).toBeGreaterThan(1);
  for (const { width, percentage } of bars) {
    expect(Math.abs(width - percentage)).toBeLessThanOrEqual(0.1);
  }
});
