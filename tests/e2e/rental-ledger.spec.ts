import { expect, test } from '@playwright/test';

test('rentals quote, buy, manage and individual sale on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('rental-test')) return;
    sessionStorage.setItem('rental-test', '1');
    localStorage.setItem('epochs.lang.v1', 'zh-TW');
    localStorage.setItem('epochs.notice.v1', '1');
    localStorage.setItem('epochs.save.v1', JSON.stringify({ v: 1, cfg: { seed: 'demo68', era: { kind: 'past', year: 1965 }, nowYear: 2026, engineVersion: '0.5.0' }, paceMin: 30, years: 29, speed: 1, actions: [] }));
  });
  await page.goto('./');
  await page.getByRole('button', { name: '繼續上次的人生' }).click();
  await page.locator('#pause').click();
  await page.locator('#spend').click();
  await page.locator('[data-tab="fin"]').click();
  await page.locator('[data-fin="rentals"]').click();
  const dlg = page.locator('#rental-sheet');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('少租 2 個月且升息 2 個百分點');
  const save = await page.evaluate(() => localStorage.getItem('epochs.save.v1'));
  await expect(dlg.locator('#rental-reserve-months')).toBeVisible();
  await expect(dlg.locator('#rental-normal')).toBeVisible();
  await expect(dlg.locator('#rental-stress')).toBeVisible();
  await dlg.locator('#rental-preview').click();
  await expect(dlg.locator('#rental-comparison')).toContainText('不買出租房');
  if (await dlg.locator('#rental-vs-equity').count()) {
    await dlg.locator('#rental-vs-equity').click();
    await expect(dlg.locator('#rental-comparison')).toContainText('繼續租屋＋買股');
    await expect(dlg.locator('#rental-comparison')).toContainText('65%');
  }
  expect(await page.evaluate(() => localStorage.getItem('epochs.save.v1'))).toBe(save);
  await dlg.locator('details > summary').click();
  await expect(dlg.getByText('頭期款（40%）')).toBeVisible();
  await expect(dlg.locator('#rental-buy')).toBeEnabled();
  await dlg.locator('#rental-buy').click();
  await expect(dlg.locator('[data-manage]')).toHaveCount(1);
  await dlg.locator('[data-manage]').selectOption('agent');
  await expect(dlg.locator('[data-manage]')).toHaveValue('agent');
  await dlg.locator('[data-sell-rental]').click();
  await expect(dlg.locator('#rental-confirm-sell')).toBeVisible();
  await dlg.locator('[data-cancel-rental]').click();
  await expect(dlg.locator('[data-manage]')).toHaveCount(1);
  await dlg.locator('[data-sell-rental]').click();
  await dlg.locator('#rental-confirm-sell').click();
  await expect(dlg.locator('[data-manage]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
