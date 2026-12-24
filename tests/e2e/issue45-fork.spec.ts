import { test, expect } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import { applyAction, advanceYear, newLife, pendingOffers, type LifeConfig } from '../../src/engine/life/sim.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import type { Action } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();
function fixture(target: string) {
  for (let n = 0; n < 40; n++) {
    const cfg: LifeConfig = {
      seed: 'issue45-fork-' + n, era: { kind: 'past', year: 1990 }, nowYear: 2026,
      engineVersion: '0.25.0', occ: true, l2: true, hr: true, sportsFrom: 0,
      constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' }, quintile: { kind: 'fixed', value: 4 } },
    };
    let s = newLife(data, cfg);
    if ('infeasible' in s) continue;
    const actions: Action[] = [];
    for (let age = 0; age <= 24 && !s.death; age++) {
      const offers = pendingOffers(data, s);
      if (offers[0]?.id === target) return { v: 1, cfg, years: age, paceMin: 30, speed: 8, actions };
      for (const o of offers) {
        const opt = o.id === 'school' ? 'school' : o.id === 'hs' ? 'academic' : o.id === 'uni' ? 'work' : undefined;
        if (opt && o.opts.includes(opt)) {
          const a: Action = { t: 'choice', age, id: o.id, opt };
          s = applyAction(data, s, a); actions.push(a);
        }
      }
      s = advanceYear(data, s, contentEvents);
    }
  }
  throw Error('No seed with ' + target);
}

for (const [target, skin, width] of [
  ['hs', 'classic', 1280], ['uni', 'pixel', 390], ['career', 'classic', 390], ['career', 'pixel', 1280],
] as const) {
  test('Issue #45: ' + target + ' comparison, ' + skin + ' ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(({ save, sk }) => {
      localStorage.setItem('epochs.save.v1', JSON.stringify(save));
      localStorage.setItem('epochs.lang.v1', 'en');
      localStorage.setItem('eoo-theme', sk);
    }, { save: fixture(target), sk: skin });
    await page.goto('./');
    await page.locator('#cont').click();
    const choice = page.locator('#choice[data-id="' + target + '"]:not([hidden])');
    await expect(choice).toBeVisible({ timeout: 25000 });
    if (skin === 'pixel') await expect(page.locator('html')).toHaveAttribute('data-skin', 'pixel');
    else await expect(page.locator('html')).not.toHaveAttribute('data-skin', 'pixel');
    const opts = choice.locator('.opt');
    expect(await opts.count()).toBeGreaterThanOrEqual(2);
    await expect(choice.locator('.fork-cmp')).toHaveCount(await opts.count());
    for (const opt of await opts.all()) {
      await expect(opt.locator('.fork-cmp')).toContainText('Est. starting annual pay');
      await expect(opt.locator('b').first()).not.toHaveText(await opt.getAttribute('data-opt') ?? '');
    }
    await expect(choice.locator('.fork-note')).toContainText('actual earnings may differ');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await choice.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.ISSUE45_SCREENSHOTS) await page.screenshot({ path: info.outputPath('fork.png') });
    await opts.first().click();
    await expect(choice).toBeHidden();
  });
}