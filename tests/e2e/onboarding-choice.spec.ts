import { test, expect } from '@playwright/test';

test('出生與語言切換在桌機及手機首屏，留在設定後方的提示仍可使用', async ({ page }) => {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('./');
    await expect(page.locator('#go')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.lang-sel')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  }
  await page.locator('.lang-sel').selectOption('en');
  await expect(page.locator('.lang-sel')).toBeFocused();
  await expect(page.locator('#go')).toBeInViewport({ ratio: 1 });
  await page.locator('details.advanced summary').click();
  await page.locator('input[name="seed"]').fill('bad seed');
  await page.locator('#go').click();
  await expect(page.locator('input[name="seed"]')).toBeFocused();
  await expect(page.locator('input[name="seed"]')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#errs')).not.toBeEmpty();
});

test('出生機率圖的單一國家與其他一律使用 0 至 100% 比例', async ({ page }) => {
  await page.goto('./');
  const rows = page.locator('.odds .bars li');
  await expect(rows.last()).toHaveClass('other');
  const values = await rows.evaluateAll((nodes) => nodes.map((row) => ({
    label: Number(row.querySelector('.pc')?.textContent?.replace('%', '')),
    width: Number.parseFloat(row.querySelector<HTMLElement>('.bar i')?.style.width ?? ''),
  })));
  expect(values.length).toBeGreaterThan(1);
  for (const row of values) expect(Math.abs(row.width - row.label)).toBeLessThan(0.06);
  expect(values.at(-1)!.width).toBeLessThan(100);
});

test('抉擇有可讀標題、Tab 不離開視窗、收合與選完皆有正確焦點', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('epochs.save.v1', JSON.stringify({
      v: 1,
      cfg: {
        seed: 'p01-c', era: { kind: 'past', year: 1995 }, nowYear: 2026, engineVersion: '0.6.0',
        constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'fixed', value: 'F' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } },
      },
      paceMin: 30, years: 14, speed: 8, actions: [],
    }));
  });
  await page.goto('./');
  await page.locator('#cont').click();
  const dialog = page.locator('#choice');
  const title = dialog.locator('#choice-title');
  await expect(title).toBeFocused({ timeout: 60_000 });
  const name = (await title.textContent())!;
  await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
  await expect(page.locator('#topbar')).toHaveAttribute('inert', '');
  await expect(page.getByRole('main')).toHaveCount(1);
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('#dec-min')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('.opt').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#restore')).toBeFocused();
  await expect(page.locator('#topbar')).not.toHaveAttribute('inert', '');
  await page.keyboard.press('Enter');
  await expect(title).toBeFocused();
  await dialog.locator('.opt').first().click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#pause')).toBeFocused();
  await expect(page.locator('#topbar')).not.toHaveAttribute('inert', '');
});
