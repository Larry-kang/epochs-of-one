import { expect, test, type Page } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import { advanceYear, newLife, rentalQuote, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { SaveV1 } from '../../src/storage/save.ts';

const data = loadBundleFromDisk();
function fixture(): SaveV1 {
  for (let i = 0; i < 80; i++) {
    const cfg: LifeConfig = { seed: 'rental-preview-' + i, era: { kind: 'past', year: 1965 }, nowYear: 2026,
      engineVersion: '0.10.0', occ: true, l2: true, hr: true,
      constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'USA' }, quintile: { kind: 'fixed', value: 5 } } };
    let s = newLife(data, cfg);
    if ('infeasible' in s) continue;
    for (let years = 0; years <= 50 && !s.death; years++) {
      if (s.age >= 30 && rentalQuote(data, s, 30).ok) return { v: 1, cfg, years, paceMin: 30, speed: 1 };
      s = advanceYear(data, s, contentEvents);
    }
  }
  throw Error('No eligible deterministic rental test life');
}
async function openRents(page: Page) {
  await page.locator('#spend').click();
  await page.locator('#spend-sheet').getByRole('tab', { name: '投資與貸款' }).click();
  await expect(page.locator('[data-fin="house"]')).toBeVisible();
  await page.locator('[data-fin="rentals"]').click();
  return page.getByRole('dialog', { name: '出租房' });
}
const stagedActions = (page: Page) => page.evaluate(() => {
  const value = localStorage.getItem('epochs.save.v1');
  return value ? (JSON.parse(value).actions ?? []).filter((a: { t: string }) => a.t === 'buyRental' || a.t === 'sellRental') : [];
});
for (const [width, height, skin] of [[390, 844, 'classic'], [1280, 844, 'classic'], [1280, 800, 'pixel']] as const) {
  test(`manual one-rental quote, confirmation, ownership reload, and sale at ${width}x${height} ${skin}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((s) => localStorage.setItem('eoo-theme', s), skin);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((save) => {
      if (!localStorage.getItem('epochs.save.v1')) localStorage.setItem('epochs.save.v1', JSON.stringify(save));
      localStorage.setItem('epochs.lang.v1', 'zh-TW');
    }, fixture());
    await page.goto('./');
    await page.locator('#cont').click();
    await expect(page.locator('#pause')).toBeVisible();
    let panel = await openRents(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByText('買完剩餘現金', { exact: true })).toBeVisible();
    await expect(panel.getByText('空置加大修', { exact: true })).toBeVisible();
    await panel.locator('#rental-term').selectOption('0');
    await expect(panel.locator('#rental-term')).toHaveValue('0');
    await panel.locator('#rental-term').selectOption('30');
    await panel.locator('#rental-buy').scrollIntoViewIfNeeded();
    const bottomRoom = await panel.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      const end = Math.max(...Array.from(el.querySelectorAll('.row button'), (b) => b.getBoundingClientRect().bottom));
      return el.getBoundingClientRect().bottom - end;
    });
    expect(bottomRoom).toBeGreaterThanOrEqual(22);
    await panel.locator('#rental-buy').click();
    await expect(panel.locator('#rental-review-title')).toBeFocused();
    await expect.poll(() => stagedActions(page)).toEqual([]);
    await panel.locator('#rental-back').click();
    await expect(panel.locator('#rental-buy')).toBeFocused();
    await panel.locator('#rental-buy').click();
    await panel.locator('#rental-confirm').click();
    await expect(panel.locator('#rental-equity')).toBeVisible();
    await expect(panel.locator('#rental-buy')).toHaveCount(0);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('#spend')).toBeFocused();
    await page.reload();
    await page.locator('#cont').click();
    panel = await openRents(page);
    await expect(panel.locator('#rental-equity')).toBeVisible();
    await panel.locator('#rental-sell').click();
    await panel.locator('#rental-back').click();
    await expect(panel.locator('#rental-sell')).toBeFocused();
    await panel.locator('#rental-sell').click();
    await panel.locator('#rental-confirm').click();
    await expect(panel.locator('#rental-equity')).toHaveCount(0);
    await expect.poll(() => stagedActions(page)).toEqual([expect.objectContaining({t:'buyRental', term:30}), expect.objectContaining({t:'sellRental'})]);
    expect(errors).toEqual([]);
  });
}

for (const width of [390, 1280]) for (const skin of ['classic', 'pixel']) {
  test(`rental management opt-in, cancellation, manual lock and reload at ${width} ${skin}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((save) => {
      if (!localStorage.getItem('epochs.save.v1')) localStorage.setItem('epochs.save.v1', JSON.stringify(save));
      localStorage.setItem('epochs.lang.v1', 'zh-TW');
    }, fixture());
    await page.addInitScript((value) => localStorage.setItem('eoo-theme', value), skin);
    await page.goto('./');
    await page.locator('#cont').click();
    await expect(page.locator('#pause')).toBeVisible();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.locator('#more').click();
    await page.locator('#auto-plan-m').click();
    const plan = page.locator('#auto-plan-sheet');
    await expect(plan.locator('#ar-enable')).not.toBeChecked();
    await expect(plan.locator('#ar-intro')).toContainText('60%');
    await expect(plan.locator('#ar-intro')).toContainText('自住房');
    await plan.locator('#ap-autoPlan').check();
    await expect(plan.locator('#ar-enable')).not.toBeChecked();
    await plan.locator('#ar-enable').check();
    await plan.locator('#ar-preference').selectOption('property');
    await expect(plan.locator('.ar-diagnostics')).toContainText(/下次可能檢查|已無合法買入檢查窗/);
    expect(await page.locator('html').getAttribute('data-skin')).toBe(skin === 'classic' ? null : 'pixel');
    await expect(plan.locator('.rental-status')).toContainText('自動管理中');
    expect(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await plan.locator('#auto-plan-close').click();
    let panel = await openRents(page);
    await expect(panel.getByText('長期預期年現金流', { exact: true })).toBeVisible();
    await expect(panel.getByText(/自動管理會按偏好及財務條件在年末買賣/)).toBeVisible();
    await expect(panel.locator('.rental-status')).toContainText('自動管理中');
    await panel.locator('#rental-buy').click();
    await panel.locator('#rental-back').click();
    await expect(panel.locator('.rental-status')).toContainText('自動管理中');
    await panel.locator('#rental-buy').click();
    await panel.locator('#rental-confirm').click();
    await expect(panel.locator('.rental-status')).toContainText('由我管理');
    await expect(panel.locator('#rental-equity')).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await panel.locator('#rental-close').click();
    await page.reload();
    await page.locator('#cont').click();
    panel = await openRents(page);
    await expect(panel.locator('.rental-status')).toContainText('由我管理');
    await panel.locator('#rental-sell').click();
    await panel.locator('#rental-confirm').click();
    await expect(panel.locator('.rental-status')).toContainText('由我管理');
    await expect(panel.getByText('目前未持有出租房，已由你接管，不會自動買房。')).toBeVisible();
    await panel.locator('#ar-control').click();
    await expect(panel.getByText('目前未持有出租房，已由你接管，不會自動買房。')).toHaveCount(0);
    await expect(panel.locator('.rental-status')).toContainText('自動管理中');
    await expect.poll(() => stagedActions(page)).toEqual([expect.objectContaining({t:'buyRental'}), expect.objectContaining({t:'sellRental'})]);
    expect(errors).toEqual([]);
  });
}
