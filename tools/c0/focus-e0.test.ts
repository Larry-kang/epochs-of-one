// Focus vs life-table e0 MC (health-recovery fix). Paired seeds across strategies; ≥600 seeds per cell.
// Run: FE_N=600 FE_OUT=focus-e0.json npx vitest run -c tools/c0/vitest.config.ts tools/c0/focus-e0.test.ts
// FE_CASES='[["TWN",1990]]' FE_MODES=none,auto,work,family,health
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { runLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { Action, LifeState } from '../../src/engine/life/state.ts';
import { contentEvents as registry } from '../../src/engine/content/registry.ts';
import { annualTable, lifeExpectancy } from '../../src/engine/demography/lifeTable.ts';
it('focus-e0', () => {
  const data = loadBundleFromDisk();
  const N = Number(process.env.FE_N ?? 600);
  const cases = JSON.parse(process.env.FE_CASES ?? '[["TWN",1990],["USA",1990],["IND",1990],["NGA",1990],["TWN",2023]]') as [string, number][];
  const modes = (process.env.FE_MODES ?? 'none,auto,work,family,health').split(',');
  const W: Record<string, Record<string, number> | null> = { none: null, auto: null, work: { work: 1 }, family: { family: 1 }, health: { health: 1 }, balance: { balance: 1 } };
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const out: Record<string, unknown>[] = [];
  for (const [iso, year] of cases) {
    const d = data.demography(iso as never);
    const lt = (lifeExpectancy(annualTable(d, 'M', year)) + lifeExpectancy(annualTable(d, 'F', year))) / 2;
    const res: Record<string, number[]> = {}; const hAt: Record<string, Record<number, number[]>> = {};
    for (const m of modes) {
      res[m] = []; hAt[m] = { 40: [], 60: [], 70: [], 80: [] };
      for (let i = 0; i < N; i++) {
        const cfg: LifeConfig = { seed: 'fe-' + iso + year + '-' + i, era: { kind: 'past', year }, nowYear: 2026, engineVersion: 't', occ: true, l2: true, ...(m === 'auto' ? { autoFocus: true } : {}), constraints: { country: { kind: 'fixed', value: iso as never }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } };
        const w = W[m]; const actions = (w ? [{ t: 'focus', age: 6, w }] : []) as Action[];
        const s = runLife(data, cfg, registry, actions) as LifeState;
        res[m]!.push(s.death!.age + s.death!.frac);
        for (const a of [40, 60, 70, 80]) { const r = s.years.find((y) => y.age === a); if (r) hAt[m]![a]!.push(r.stats.health); }
      }
    }
    const none = res.none;
    for (const m of modes) {
      const e = mean(res[m]!);
      const diff = none ? res[m]!.map((x, i) => x - none[i]!) : [];
      const se = diff.length ? Math.sqrt(Math.max(0, mean(diff.map((x) => x * x)) - mean(diff) ** 2) / N) : 0;
      out.push({ iso, year, mode: m, N, lifeTable: +lt.toFixed(2), e0: +e.toFixed(2), errPct: +((e / lt - 1) * 100).toFixed(2), vsNone: none ? +mean(diff).toFixed(2) : null, vsNoneCI: +(1.96 * se).toFixed(2), vsNonePct: none ? +((e / mean(none) - 1) * 100).toFixed(2) : null, health: Object.fromEntries(Object.entries(hAt[m]!).map(([k, v]) => [k, v.length ? +mean(v).toFixed(1) : null])) });
    }
  }
  writeFileSync(process.env.FE_OUT ?? 'focus-e0.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log(JSON.stringify(r));
}, 3_600_000);
