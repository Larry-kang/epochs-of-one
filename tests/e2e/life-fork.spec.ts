import { expect, test } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { advanceYear, newLife, pendingOffers, type LifeConfig } from '../../src/engine/life/sim.ts';
import { ENGINE_VERSION } from '../../src/config.ts';

test('the mobile life-fork sheet compares a schooling alternative without replacing the active save', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = loadBundleFromDisk();
  const cfg: LifeConfig = { seed: 'playtest-a1', era: { kind: 'past', year: 1975 }, nowYear: 2026, engineVersion: ENGINE_VERSION,
    constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'fixed', value: 'F' },
      quintile: { kind: 'fixed', value: 5 }, urban: { kind: 'fixed', value: true } } };
  let state = newLife(data, cfg);
  if ('infeasible' in state) throw new Error('invalid life fixture');
  while (!state.death && state.age < 25 && !pendingOffers(data, state).some((o) => o.id === 'uni')) state = advanceYear(data, state, contentEvents);
  const age = state.age;
  expect(pendingOffers(data, state).some((o) => o.id === 'uni')).toBe(true);
  await page.addInitScript(({ cfg, age }) => {
    localStorage.setItem('epochs.save.v1', JSON.stringify({ v: 1, cfg, paceMin: 90, years: age + 1, speed: 1,
      actions: [{ t: 'choice', age, id: 'uni', opt: 'uni' }] }));
  }, { cfg, age });
  await page.goto('./');
  await page.locator('#cont').click();
  const pause = page.locator('#pause');
  await expect(pause).toBeVisible();
  // The fixture is one year beyond the anchor. Pause before taking the before/after snapshot.
  if ((await pause.getAttribute('aria-pressed')) !== 'true') await pause.click();
  const active = () => page.evaluate(() => localStorage.getItem('epochs.save.v1'));
  const before = await active();
  await page.locator('#more').click();
  await page.locator('#life-fork-m').click();
  const dialog = page.locator('#life-fork-sheet');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#fork-anchor option')).toHaveCount(1);
  await expect(dialog.locator('#fork-alternate option')).toHaveCount(1);
  await dialog.locator('#fork-compare').click();
  await expect(dialog.locator('#fork-output h3')).toHaveCount(2);
  await expect(dialog.locator('#fork-output')).toContainText(String(age + 10));
  const widths = await dialog.evaluate((el) => ({ viewport: innerWidth, body: document.documentElement.scrollWidth, modal: el.getBoundingClientRect().width }));
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.modal).toBeLessThanOrEqual(widths.viewport);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await active()).toBe(before);
});
