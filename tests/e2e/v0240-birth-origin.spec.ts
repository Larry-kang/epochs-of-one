// v0.24.0: random birthplace keeps its by-births weighting; the birth card says so on a random start only.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1', 'zh-TW'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('random start shows the by-births origin line', async ({ page }) => {
  await page.goto('./');
  await page.locator('details.advanced summary').click();
  await expect(page.locator('#country')).toHaveValue('');
  await page.locator('input[name=seed]').fill('v024-origin');
  await page.locator('#go').click();
  await page.locator('#begin').waitFor();
  await expect(page.locator('#b-origin')).toHaveText('你的出生地依全球出生數隨機抽出');
  if (process.env.SHOTS_DIR) await page.locator('#cert').screenshot({ path: process.env.SHOTS_DIR + '/birth-random.png' });
});

test('manually picked country hides the origin line', async ({ page }) => {
  await page.goto('./');
  await page.locator('details.advanced summary').click();
  await page.locator('#country').selectOption('JPN');
  await page.locator('input[name=seed]').fill('v024-origin');
  await page.locator('#go').click();
  await page.locator('#begin').waitFor();
  await expect(page.locator('#b-country')).toContainText('JPN');
  await expect(page.locator('#b-origin')).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.locator('#cert').screenshot({ path: process.env.SHOTS_DIR + '/birth-manual.png' });
});

test('origin line is translated (en)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1', 'en'));
  await page.goto('./');
  await page.locator('details.advanced summary').click();
  await page.locator('input[name=seed]').fill('v024-origin');
  await page.locator('#go').click();
  await page.locator('#begin').waitFor();
  await expect(page.locator('#b-origin')).toContainText('births');
});
