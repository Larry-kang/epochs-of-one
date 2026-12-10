// v0.24.0 save compatibility: a life saved before the health-recovery change (no hr marker) replays its recorded years with the
// old health dynamics (no recovery, hazard centred on 70) and only uses the new ones from the age it resumes at.
import { describe, it, expect } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { runLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { payloadFrom, cfgFrom } from '../../src/ui/logic/replay-link.ts';
import { healthHazard, healthRecovery, expectedHealth, migrateSaveCfgHR } from '../../src/engine/life/focus.ts';

const base: LifeConfig = { seed: 'golden-1', era: { kind: 'now' }, nowYear: 2026, engineVersion: 'g' };
describe('health recovery save migration', () => {
  it('marks only unmarked saves, from the resume age', () => {
    expect(migrateSaveCfgHR(base, 40)).toEqual({ ...base, hrFrom: 40 });
    expect(migrateSaveCfgHR({ ...base, hr: true }, 40)).toEqual({ ...base, hr: true });
    expect(migrateSaveCfgHR({ ...base, hrFrom: 30 }, 40)).toEqual({ ...base, hrFrom: 30 });
  });
  it('legacy years: no recovery and the hazard centred on 70; new dynamics from hrFrom on', () => {
    expect(healthRecovery(30, 40, { hrFrom: 50 })).toBe(0);
    expect(healthRecovery(30, 60, { hrFrom: 50 })).toBeGreaterThan(0);
    expect(healthHazard(70, 40, undefined, { hrFrom: 50 })).toBe(1);
    expect(healthHazard(expectedHealth(60), 60, undefined, { hrFrom: 50 })).toBeCloseTo(1, 10);
  });
  it('a fully legacy life keeps its pre-v0.24 event history (golden-1 had a treatment at 46)', () => {
    const data = loadBundleFromDisk();
    const ev = (c: LifeConfig) => (runLife(data, c, contentEvents) as LifeState).events.map((e) => e.age + ':' + e.id);
    expect(ev({ ...base, hrFrom: 200 })).toContain('46:ch_treat_treat');
    expect(ev(base)).not.toContain('46:ch_treat_treat');
  });
  it('replay links keep the health marker / legacy age', () => {
    const c = { ...base, hrFrom: 33 };
    expect(cfgFrom(payloadFrom(c, 60, [], 'v'), 2026, 'g')).toEqual(c);
    expect(cfgFrom(payloadFrom({ ...base, hr: true }, 60, [], 'v'), 2026, 'g')).toEqual({ ...base, hr: true });
  });
});
