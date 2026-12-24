import { test, expect, type Page } from '@playwright/test';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import type { LifeConfig } from '../../src/engine/life/sim.ts';

const cfg: LifeConfig = {
  seed: 'p0', era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: '0.25.0',
  occ: true, l2: true, hr: true, sportsFrom: 0,
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' } },
};
async function resume(page: Page, years: number, skin: string, speed = 1) {
  await page.addInitScript(({ cfg, years, skin, speed }) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('epochs.save.v1', JSON.stringify({ v: 1, cfg, years, paceMin: 30, speed, actions: [] }));
      sessionStorage.setItem('seeded', '1');
    }
    localStorage.setItem('epochs.lang.v1', 'en');
    localStorage.setItem('eoo-theme', skin);
  }, { cfg, years, skin, speed });
  await page.goto('./');
  await page.locator('#cont').click();
  await expect(page.locator('#log')).toBeVisible();
}
for (const [skin, width] of [['classic',1280], ['pixel',390]] as const) {
  test('Issue #45 childhood milestones, ' + skin, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await resume(page, 3, skin);
    await page.locator('#pause').click();
    const lines = page.locator('#log .ev-child');
    await expect(lines).toHaveCount(3);
    await expect(lines.locator('button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.ISSUE45_SCREENSHOTS) await page.screenshot({ path: info.outputPath('feedback.png') });
    await page.reload();
    await page.locator('#cont').click();
    await expect(lines).toHaveCount(3);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('epochs.save.v1')!).actions)).toEqual([]);
  });
  test('Issue #45 real decision delta after academic choice and reload, ' + skin, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await resume(page, 15, skin, 8);
    const choice = page.locator('#choice[data-id="hs"]:not([hidden])');
    await expect(choice).toBeVisible({ timeout: 25000 });
    await expect(page.locator('[data-k="15:ch_hs_academic"] .ev-delta')).toHaveCount(0);
    await choice.locator('[data-opt="academic"]').click();
    const delta = page.locator('[data-k="15:ch_hs_academic"] .ev-delta');
    await expect(delta).toContainText('+4', { timeout: 25000 });
    if (process.env.ISSUE45_SCREENSHOTS) await page.screenshot({ path: info.outputPath('delta.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.reload();
    await page.locator('#cont').click();
    await expect(delta).toContainText('+4');
  });
}
test('Issue #45 age zero includes only two childhood notes, no age three spoilers', async ({ page }, info) => {
  await resume(page, 0, 'classic');
  await expect(page.locator('#log .ev-child')).toHaveCount(2);
  if (process.env.ISSUE45_SCREENSHOTS) await page.screenshot({ path: info.outputPath('age-zero.png') });
});