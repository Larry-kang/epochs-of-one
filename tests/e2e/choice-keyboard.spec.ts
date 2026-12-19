import { test, expect } from '@playwright/test';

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
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('#dec-min')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('.opt').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator('#dec-min')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#restore')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title).toBeFocused();
  await dialog.locator('.opt').first().click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#pause')).toBeFocused();
});
