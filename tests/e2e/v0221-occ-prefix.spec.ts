// v0.22.1: startup occupations ("창업: …", "Startup: …", "創業：…") must not double the prefix in the death story or the life log.
import { test, expect } from '@playwright/test';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { runLife, type LifeConfig } from '../../src/engine/life/sim.ts';

const mk = (seed: string, iso: string): LifeConfig => ({ seed, era: { kind: 'past', year: 1970 }, nowYear: 2026, engineVersion: '0.10.0', occ: true, l2: true,
  constraints: { country: { kind: 'fixed', value: iso }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } });
function past(seed: string, iso: string) {
  const cfg = mk(seed, iso); const s = runLife(loadBundleFromDisk(), cfg);
  if (!('death' in s) || !s.death || !/_su$/.test(s.career.occ ?? '')) throw new Error('fixture must end as a startup owner');
  return { id: 'occ-' + seed, seed, iso, name: 'x', year: 1970, age: s.death.age, netWorth: 1, at: 1970 + s.death.age, cfg, years: 200, actions: [], paceMin: 30 };
}
for (const [lang, seed, iso, work] of [['ko', 'v0221su9', 'KOR', /직업: [^:\n]+\(창업\)\./], ['en', 'v0221su81', 'USA', /Work: [^:\n]+ \(startup\)\./], ['zh-TW', 'v0221su9', 'KOR', /工作是[^：\n]+（創業）。/], ['ja', 'v0221su81', 'USA', /仕事は[^：\n]+（起業）でした。/]] as const) {
  test(`startup occupation reads naturally in story and log (${lang})`, async ({ page }) => {
    const p = past(seed, iso);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./');
    await page.evaluate(([pl, l]) => { localStorage.clear(); localStorage.setItem('epochs.lang.v1', l as string); localStorage.setItem('epochs.notice.v1', '1'); localStorage.setItem('epochs.lives.v1', JSON.stringify([pl])); }, [p, lang] as const);
    await page.goto('./');
    await page.locator('.past-open').first().click();
    await page.locator('#record').waitFor({ timeout: 60000 });
    const body = await page.innerText('body');
    expect(body).toMatch(work);
    expect(body).not.toMatch(/(창업|Startup|創業|起業)[:：]\s*\S*[^\n]{0,40}?(창업|Startup|創業|起業)[:：]/);
    expect(body).not.toMatch(/(직업|Work|First job|첫 직업|第一份工作|初めての仕事)[:：] ?(창업|Startup|創業|起業)[:：]/);
  });
}
