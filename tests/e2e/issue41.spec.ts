import { test, expect } from '@playwright/test';
import { toBirth } from './auto.ts';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { newLife, advanceYear, decisionQuote, type LifeConfig } from '../../src/engine/life/sim.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { currencyOf } from '../../src/ui/i18n.ts';
const data = loadBundleFromDisk();
const rate = currencyOf('TWN').rate;
for (const kind of ['loan', 'annuity'] as const) {
  test('Taiwan ' + kind + ' accepts local currency and stores internal units', async ({ page }) => {
    let fixture: { cfg: LifeConfig; years: number; max: number } | undefined;
    for (let i = 0; i < 100 && !fixture; i++) {
      const cfg: LifeConfig = { seed: 'finance41-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: '0.10.0',
        occ: true, l2: true, hr: true, sportsFrom: 0, constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 5 }, urban: { kind: 'fixed', value: true } } };
      let s = newLife(data, cfg);
      if ('infeasible' in s) continue;
      for (let years = 0; years < 80 && !s.death; years++) {
        const q = decisionQuote(data, s)[kind];
        if (q.ok && q.max > 100) { fixture = { cfg, years, max: q.max }; break; }
        s = advanceYear(data, s, contentEvents);
      }
    }
    if (!fixture) throw Error('No eligible fixture');
    await page.addInitScript(f => {
      localStorage.setItem('epochs.lang.v1', 'zh-TW');
      localStorage.setItem('epochs.save.v1', JSON.stringify({ v: 1, cfg: f.cfg, years: f.years, paceMin: 90, speed: 1 }));
    }, fixture);
    await page.goto('./');
    await page.locator('#cont').click();
    await page.locator('#pause').click();
    await page.locator('#' + kind).click();
    const panel = page.locator('#panel');
    const input = panel.locator(kind === 'loan' ? '#l-amt' : '#a-amt');
    const max = Math.floor(fixture.max * rate);
    await expect(input).toHaveAttribute('max', String(max));
    await expect(input.locator('..')).toContainText('NT$');
    if (kind === 'loan') await expect(panel.locator('#l-max')).toContainText('NT$' + max.toLocaleString('zh-TW'));
    else await expect(panel.locator('#a-rate')).toContainText('NT$10,000');
    await input.fill(String(max + 1));
    await panel.locator('#p-ok').click();
    await expect(panel.locator('#p-errs')).toContainText('NT$');
    await input.fill('1000');
    await panel.locator('#p-ok').click();
    await expect(panel).toBeHidden();
    const acts = await page.evaluate(() => JSON.parse(localStorage.getItem('epochs.save.v1')!).actions);
    expect(acts.find((a: { t: string }) => a.t === kind).amount).toBeCloseTo(1000 / rate, 8);
  });
}

for (const skin of ['classic', 'pixel']) {
  test('390x844 skipped choice never covers scene: ' + skin, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(s => localStorage.setItem('eoo-theme', s), skin);
    await toBirth(page, 'skipdec-1', { country: 'TWN', year: 1995 });
    await page.locator('#begin').click();
    await expect(page.locator('#scene')).toBeVisible({ timeout: 30_000 });
    if (skin === 'pixel') await expect(page.locator('html')).toHaveAttribute('data-skin', 'pixel');
    else await expect(page.locator('html')).not.toHaveAttribute('data-skin', 'pixel');
    const choice = page.locator('#choice');
    for (let i = 0; i < 8 && !(await choice.isVisible()); i++) {
      await page.locator('#more').click();
      await page.locator('#skip-dec-m').click();
      await expect.poll(async () => await choice.isVisible() || await page.locator('#toast').isVisible(), { timeout: 30_000 }).toBe(true);
    }
    await expect(choice).toBeVisible();
    await expect(page.locator('#toast')).toHaveText(/停下來了/);
    // The expanded card already tells the player why time stopped; keep the redundant toast hidden.
    await expect(page.locator('#toast')).toBeHidden({ timeout: 500 });
    const geometry = await page.evaluate(() => {
      const scene = document.querySelector('#scene')!.getBoundingClientRect();
      const toast = document.querySelector<HTMLElement>('#toast')!;
      const r = toast.getBoundingClientRect();
      return { overlap: getComputedStyle(toast).display !== 'none' && r.width > 0 && r.height > 0 && r.top < scene.bottom && r.bottom > scene.top && r.left < scene.right && r.right > scene.left,
        overflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    expect(geometry).toEqual({ overlap: false, overflow: false });
  });
}
