// v0.24.0 health recovery: adult health mean-reverts toward a set point, and the focus health→hazard link is centred on the
// health expected at that age, so lives with a focus keep the life-table e0 on average (health focus keeps a modest bonus).
import { describe, it, expect } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { runLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { Action, LifeState } from '../../src/engine/life/state.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { healthHazard, expectedHealth, healthRecovery } from '../../src/engine/life/focus.ts';

describe('health recovery and age-centred health hazard', () => {
  it('adults recover toward the set point; children and the set point itself do not move', () => {
    expect(healthRecovery(30, 40)).toBeGreaterThan(0);
    expect(healthRecovery(98, 40)).toBeLessThan(0);
    expect(healthRecovery(30, 12)).toBe(0);
    expect(healthRecovery(30, 40)).toBeGreaterThan(healthRecovery(60, 40));
  });
  it('expected health for the age gives a neutral multiplier (mean adult life unchanged)', () => {
    for (const a of [20, 40, 50, 60, 70, 85, 100]) expect(healthHazard(expectedHealth(a), a)).toBeCloseTo(1, 10);
    for (let a = 50; a < 100; a++) expect(expectedHealth(a + 1)).toBeLessThanOrEqual(expectedHealth(a));
    expect(expectedHealth(80)).toBeGreaterThan(50);
  });

  it('MC: work focus keeps the no-focus e0 (≤1.5%), health focus adds a modest bonus, old-age health stays plausible', () => {
    const data = loadBundleFromDisk();
    const N = 300, iso = 'TWN', year = 2023;
    const mk = (i: number, w: Record<string, number> | null) => {
      const cfg: LifeConfig = { seed: 'hr-' + i, era: { kind: 'past', year }, nowYear: 2026, engineVersion: 't', occ: true, l2: true, constraints: { country: { kind: 'fixed', value: iso as never }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } };
      return runLife(data, cfg, contentEvents, (w ? [{ t: 'focus', age: 6, w }] : []) as Action[]) as LifeState;
    };
    const age = (s: LifeState) => s.death!.age + s.death!.frac;
    let none = 0, work = 0, health = 0; const h70: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = mk(i, null); none += age(a); work += age(mk(i, { work: 1 })); health += age(mk(i, { health: 1 }));
      const r = a.years.find((y) => y.age === 70); if (r) h70.push(r.stats.health);
    }
    none /= N; work /= N; health /= N;
    expect(Math.abs(work / none - 1)).toBeLessThanOrEqual(0.015);
    expect(health - none).toBeGreaterThan(0);
    expect(health - none).toBeLessThanOrEqual(3);
    expect(h70.reduce((x, y) => x + y, 0) / h70.length).toBeGreaterThan(45);
  }, 300_000);
});
