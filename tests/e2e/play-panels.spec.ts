import { expect, test } from '@playwright/test';
import { toBirth } from './auto.ts';

test('fresh mobile play shows the year desk before dense context', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await toBirth(page, 'b2-order', { country: 'TWN', year: 1990 });
  await page.locator('#begin').click();
  const desk = page.getByRole('heading', { name: '今年要做什麼' });
  await expect(desk).toBeInViewport();
  await expect(page.locator('#pause')).toBeInViewport();
  await expect(page.locator('#idcard')).toBeHidden();
  await page.locator('.identity-fold > summary').click();
  await expect(page.locator('#idcard')).toBeVisible();
  await page.locator('.identity-fold > summary').click();
  await expect(page.locator('#idcard')).toBeHidden();
  await expect(page.locator('.logcard')).toBeVisible();
  await page.locator('.context-fold > summary').click();
  await expect(page.locator('#lifemap')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('finance shows settled figures and explicit estimates; opening a second panel does not advance the life', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('epochs.lang.v1', 'zh-TW');
    localStorage.setItem('epochs.notice.v1', '1');
    localStorage.setItem('epochs.save.v1', JSON.stringify({ v: 1, cfg: { seed: 'demo68', era: { kind: 'past', year: 1965 }, nowYear: 2026, engineVersion: '0.5.0' }, paceMin: 30, years: 29, speed: 1, actions: [] }));
  });
  await page.goto('./');
  await page.getByRole('button', { name: '繼續上次的人生' }).click();
  await page.locator('#spend').click();
  const finance = page.locator('#spend-sheet');
  await expect(finance.locator('#ledger-cash')).toBeVisible();
  await expect(finance.locator('#ledger-net')).toContainText('去年稅後收入');
  await expect(finance.locator('#ledger-fixed')).toContainText('預估');
  await finance.locator('#spend-tab-spend').focus();
  await page.keyboard.press('ArrowRight');
  await expect(finance.locator('#spend-tab-fin')).toBeFocused();
  const age = await page.locator('#age').textContent();
  await finance.locator('[data-fin="rentals"]').click();
  const rental = page.locator('#rental-sheet');
  await expect(rental.locator('#rental-reserve-months')).toContainText('購後現金可支撐');
  await rental.locator('#back-finance').click();
  await expect(finance.locator('#spend-tab-fin')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#age')).toHaveText(age!);
});
