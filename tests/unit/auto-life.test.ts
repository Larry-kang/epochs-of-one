import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { advanceYear, applyAction, newLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import type { LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();
const cfg: LifeConfig = { seed: 'annual-policy', era: { kind: 'past', year: 1975 }, nowYear: 2026, engineVersion: '0.10.0',
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' } } };
function fixture(): LifeState {
  let s = newLife(data, cfg);
  if ('infeasible' in s) throw Error('birth failed');
  for (let i = 0; i < 32 && !s.death; i++) s = advanceYear(data, s);
  if (s.death) throw Error('fixture died');
  return s;
}
const set = (s: LifeState, key: string, value = 'on') => applyAction(data, s, { t: 'life', age: s.age, key, value });
describe('standalone annual auto life', () => {
  it('opts in per saved life without modifying unconfigured years', () => {
    const base = fixture();
    expect(advanceYear(data, base).flags.autoProfileSmart).toBeUndefined();
    const enabled = set(base, 'autoPlan');
    expect(enabled.years).toEqual(base.years);
    expect(enabled.actions.at(-1)).toMatchObject({ key: 'autoPlan', value: 'on', age: base.age });
    expect(advanceYear(data, enabled).flags.autoProfileSmart).toEqual(expect.any(Number));
    expect(advanceYear(data, enabled)).toEqual(advanceYear(data, enabled));
  });
  it('respects an allocation made before enabling and allows explicit hand-back', () => {
    const base = fixture();
    const custom = applyAction(data, base, { t: 'alloc', age: base.age, target: { eqWorld: 0.2 } });
    const enabled = set(custom, 'autoPlan');
    expect(enabled.flags.autoInvestManual).toBe(true);
    expect(set(enabled, 'autoInvestManual', 'off').flags.autoInvestManual).toBe(false);
    const active = { ...enabled, flags: { ...enabled.flags, autoInvestManual: false, autoPortfolio: true }, portfolio: { ...enabled.portfolio, rebalance: true } };
    expect(set(active, 'autoInvest', 'off').portfolio).toMatchObject({ rebalance: false, target: {} });
    expect(applyAction(data, active, { t: 'alloc', age: active.age, target: { gold: 0.1 } }).flags.autoInvestManual).toBe(true);
  });
  it('replays a real generated job offer and never hires before acceptance', () => {
    let s = set(fixture(), 'autoPlan');
    const initialCareer = s.career.mult;
    let previous = s;
    for (let i = 0; i < 24 && !s.autoJob && !s.death; i++) {
      previous = s;
      s = advanceYear(data, s);
    }
    expect(s.autoJob).toBeDefined();
    expect(s.flags.autoJobHiredAge).toBeUndefined();
    expect(initialCareer).toBeGreaterThan(0);
    expect(advanceYear(data, previous)).toEqual(s);
    const offerAge = s.age;
    const after = applyAction(data, s, { t: 'autoJob', age: offerAge, accept: true });
    expect(after.flags.autoJobHiredAge).toBe(offerAge);
    expect(after.autoJob).toBeUndefined();
  });

  it('keeps job offers explicit, age-bound, one-use, and a refusal does not change career', () => {
    const base = set(fixture(), 'autoPlan');
    const withOffer = { ...base, autoJob: { age: base.age, wage: 22000, currentWage: 19500, quality: 75, currentQuality: 60, multiplier: 1.12 } };
    const attempt = applyAction(data, withOffer, { t: 'autoJob', age: base.age - 1, accept: true });
    expect(attempt).toEqual(withOffer);
    const no = applyAction(data, withOffer, { t: 'autoJob', age: base.age, accept: false });
    expect(no.career).toEqual(base.career);
    expect(no.autoJob).toBeUndefined();
    const yes = applyAction(data, withOffer, { t: 'autoJob', age: base.age, accept: true });
    expect(yes.career.mult).toBeCloseTo(base.career.mult * 1.12);
    expect(yes.actions.at(-1)?.t).toBe('autoJob');
    expect(applyAction(data, yes, { t: 'autoJob', age: base.age, accept: true })).toEqual(yes);
    expect(set(withOffer, 'autoPlan', 'off').autoJob).toBeUndefined();
  });
});
