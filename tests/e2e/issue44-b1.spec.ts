import { expect, test, type Page } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import { newLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { SaveV1 } from '../../src/storage/save.ts';

const cfg: LifeConfig = {
  seed: 'e2e-auto-43', era: { kind: 'past', year: 1980 }, nowYear: 2026,
  engineVersion: '0.25.0', occ: true, l2: true, hr: true,
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' }, quintile: { kind: 'fixed', value: 4 } },
};
const data = loadBundleFromDisk();

async function openSaved(page: Page, actions: SaveV1['actions'] = [], years = 22) {
  const start = newLife(data, cfg);
  if ('infeasible' in start) throw Error('birth failed');
  const save: SaveV1 = { v: 1, cfg, years, paceMin: 30, speed: 1, actions };
  await page.addInitScript((v) => {
    if (!localStorage.getItem('epochs.save.v1')) localStorage.setItem('epochs.save.v1', JSON.stringify(v));
    localStorage.setItem('epochs.lang.v1', 'zh-TW');
  }, save);
  await page.goto('./');
  await page.locator('#cont').click();
  await expect(page.locator('#pause')).toBeVisible();
  await page.locator('#pause').click();
}
async function openPlan(page: Page) {
  await page.locator('#more').click();
  await page.locator('#auto-plan-m').click();
  const plan = page.locator('#auto-plan-sheet');
  await expect(plan).toBeVisible();
  return plan;
}
const savedActions = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('epochs.save.v1')!).actions ?? []) as { t: string; key?: string; value?: string }[]);

test.describe('PR #47 follow-up: autoJobAuto checkbox mirrors runtime job handling', () => {
  test('toolbar #auto on + autoJobAuto unset → checkbox shown checked, nothing written to the save', async ({ page }) => {
    await openSaved(page);
    await page.locator('#auto').click();
    await expect(page.locator('#auto')).toHaveAttribute('aria-pressed', 'true');
    const plan = await openPlan(page);
    await expect(plan.locator('#ap-autoPlan')).toBeChecked();
    await expect(plan.locator('#ap-autoJobAuto')).toBeChecked();
    expect((await savedActions(page)).some((a) => a.key === 'autoJobAuto')).toBe(false);
  });

  test("explicit 'off' with #auto on → unchecked and stays unchecked after reload", async ({ page }) => {
    await openSaved(page);
    await page.locator('#auto').click();
    let plan = await openPlan(page);
    await plan.locator('#ap-autoJobAuto').uncheck();
    await expect(plan.locator('#ap-autoJobAuto')).not.toBeChecked();
    expect(await savedActions(page)).toContainEqual(expect.objectContaining({ t: 'life', key: 'autoJobAuto', value: 'off' }));
    await plan.locator('#auto-plan-close').click();
    await page.reload();
    await page.locator('#cont').click();
    plan = await openPlan(page);
    await expect(plan.locator('#ap-autoChoice')).toBeChecked();
    await expect(plan.locator('#ap-autoJobAuto')).not.toBeChecked();
  });

  test('#auto off + autoJobAuto unset → unchecked; explicit on → checked', async ({ page }) => {
    await openSaved(page, [{ t: 'life', age: 0, key: 'autoPlan', value: 'on' }]);
    let plan = await openPlan(page);
    await expect(plan.locator('#ap-autoChoice')).not.toBeChecked();
    await expect(plan.locator('#ap-autoJobAuto')).not.toBeChecked();
    await plan.locator('#ap-autoJobAuto').check();
    await plan.locator('#auto-plan-close').click();
    plan = await openPlan(page);
    await expect(plan.locator('#ap-autoJobAuto')).toBeChecked();
  });
});

test.describe('Issue #44c: age-0 學識 explains its starting value', () => {
  test('a fresh life at age 0 shows the 家庭資源與起點基礎 note without any click; gone after infancy starts', async ({ page }) => {
    await page.goto('./');
    await page.locator('[data-pace="30"]').click();
    await page.locator('details.advanced summary').click();
    await page.locator('input[name=seed]').fill('e2e-issue44-age0');
    await page.locator('#go').click();
    await expect(page.locator('#begin')).toBeVisible({ timeout: 10000 });
    await page.locator('#begin').click();
    await expect(page.locator('#age')).toHaveText('0 歲');
    await page.locator('#pause').click();
    const note = page.locator('#smart-start-note');
    await expect(note).toBeVisible();
    await expect(note).toContainText('家庭資源與起點基礎');
    await expect(page.locator('details.explain')).toContainText('家庭資源與起點基礎');
  });
});
