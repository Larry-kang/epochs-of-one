import { expect, test, type Page } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import { advanceYear, applyAction, newLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { SaveV1 } from '../../src/storage/save.ts';
const cfg: LifeConfig = { seed: 'annual-policy', era: { kind: 'past', year: 1975 }, nowYear: 2026,
  engineVersion: '0.10.0', occ: true, l2: true, hr: true,
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' } } };
const data = loadBundleFromDisk();
async function openSaved(page: Page, save: SaveV1) {
  await page.addInitScript((v) => {
    const k = 'epochs.save.v1';
    if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(v));
    localStorage.setItem('epochs.lang.v1', 'zh-TW');
  }, save);
  await page.goto('./');
  await page.locator('#cont').click();
  await expect(page.locator('#pause')).toBeVisible();
}
test('old 390px save opts in explicitly, settings and keyboard focus survive reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSaved(page, { v: 1, cfg, years: 20, paceMin: 30, speed: 1 });
  const more = page.locator('#more');
  await more.click();
  await page.locator('#auto-plan-m').click();
  const plan = page.locator('#auto-plan-sheet');
  await expect(plan.locator('#ap-autoPlan')).not.toBeChecked();
  await plan.locator('#ap-autoPlan').check();
  await plan.locator('#ap-autoCareer').uncheck();
  await page.keyboard.press('Escape');
  await expect(plan).toBeHidden();
  await expect(more).toBeFocused();
  await page.reload();
  await page.locator('#cont').click();
  await more.click();
  await page.locator('#auto-plan-m').click();
  await expect(plan.locator('#ap-autoPlan')).toBeChecked();
  await expect(plan.locator('#ap-autoCareer')).not.toBeChecked();
});
for (const accept of [false, true]) {
  test((accept ? 'fast forward ' : 'reloaded offer ') + 'requires an explicit job decision', async ({ page }) => {
    const start = newLife(data, cfg);
    if ('infeasible' in start) throw Error('birth failed');
    const action = { t: 'life' as const, age: 0, key: 'autoPlan', value: 'on' };
    let s = applyAction(data, start, action);
    for (let i = 0; i < 55 && !s.death && !s.autoJob; i++) s = advanceYear(data, s, contentEvents);
    if (!s.autoJob) throw Error('fixture generated no job offer');
    await openSaved(page, { v: 1, cfg, years: s.years.length - Number(accept), paceMin: 30, speed: 1, actions: [action] });
    if (accept) { await page.locator('#more').click(); await page.locator('#skip').click(); }
    const offer = page.locator('#auto-job-sheet');
    await expect(offer).toBeVisible();
    const age = await page.locator('#age').innerText();
    await page.keyboard.press('Escape');
    await expect(offer).toBeVisible();
    await expect(page.locator('#age')).toHaveText(age);
    await offer.locator(accept ? '#auto-job-yes' : '#auto-job-no').click();
    await expect(offer).toBeHidden();
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('epochs.save.v1')!));
    expect(save.actions).toContainEqual({ t: 'autoJob', age: s.age, accept });
  });
}

test('toolbar auto integrates with annual plan, sub-toggles persist, and full-auto job runs cleanly with financial logs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const wealthyCfg: LifeConfig = {
    seed: 'e2e-auto-43', era: { kind: 'past', year: 1980 }, nowYear: 2026,
    engineVersion: '0.25.0', occ: true, l2: true, hr: true,
    constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' }, quintile: { kind: 'fixed', value: 4 } },
  };
  await openSaved(page, { v: 1, cfg: wealthyCfg, years: 22, paceMin: 30, speed: 1 });

  // Turning on toolbar Auto also activates annual auto-planning and its housing module.
  await page.locator('#auto').click();
  await expect(page.locator('#auto')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#more').click();
  await page.locator('#auto-plan-m').click();
  const plan = page.locator('#auto-plan-sheet');
  await expect(plan.locator('#ap-autoChoice')).toBeChecked();
  await expect(plan.locator('#ap-autoPlan')).toBeChecked();
  await expect(plan.locator('#ap-autoInvest')).toBeChecked();
  await expect(plan.locator('#ap-autoHouse')).toBeChecked();
  await expect(plan.locator('#ap-autoLifestyle')).toBeChecked();
  // PR #47 follow-up: with toolbar auto-choice on and autoJobAuto unset, job offers ARE auto-handled, so the box shows checked.
  await expect(plan.locator('#ap-autoJobAuto')).toBeChecked();

  // Enable optional full-auto job offer handling and verify persistence across reload.
  // The box is already shown checked (unset + auto-choice on = auto-handled), so record an explicit 'on':
  // switch it off and back on, which is what a player does to pin full-auto job handling.
  await plan.locator('#ap-autoJobAuto').uncheck();
  await expect(plan.locator('#ap-autoJobAuto')).not.toBeChecked();
  await plan.locator('#ap-autoJobAuto').check();
  await plan.locator('#auto-plan-close').click();
  await expect(plan).toBeHidden();

  await page.reload();
  await page.locator('#cont').click();
  await page.locator('#more').click();
  await page.locator('#auto-plan-m').click();
  await expect(plan.locator('#ap-autoJobAuto')).toBeChecked();
  await plan.locator('#auto-plan-close').click();

  // Verify active save persisted the autoPlan and autoJobAuto actions before life ends.
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('epochs.save.v1')!));
  expect(save.actions).toContainEqual(expect.objectContaining({ t: 'life', key: 'autoPlan', value: 'on' }));
  expect(save.actions).toContainEqual(expect.objectContaining({ t: 'life', key: 'autoJobAuto', value: 'on' }));

  // Fast-forward to end of life: full-auto job offers should not interrupt with #auto-job-sheet.
  await page.locator('#more').click();
  await page.locator('#skip').click();
  await expect(page.locator('#auto-job-sheet')).toBeHidden();
  await expect(page.locator('#ending')).toBeVisible();

  // Verify the rendered full life log contains readable auto financial decision records and no raw event IDs.
  const logText = await page.locator('#dp-log').textContent();
  expect(logText).toMatch(/自動調整投資配置|Auto-adjusted investment allocation/);
  expect(logText).not.toMatch(/\b(rt_\w+|autoInvest\w+|autoHouse\w+|autoLiving\w+)\b/);
});
