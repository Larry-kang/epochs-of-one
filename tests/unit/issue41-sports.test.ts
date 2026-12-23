import { describe, it, expect } from 'vitest';
import { offersAt, migrateSportsCfg } from '../../src/engine/life/choices.ts';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { newLife } from '../../src/engine/life/sim.ts';
import { cfgFrom, payloadFrom } from '../../src/ui/logic/replay-link.ts';
import type { LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();
const s = newLife(data, { seed: 'sports', era: { kind: 'past', year: 2018 }, nowYear: 2026, engineVersion: 'test',
  constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } }) as LifeState;
function ids(year: number, legacy = false) {
  const seen = new Set<string>();
  for (let i = 0; i < 1200; i++) {
    const st: LifeState = { ...s, age: 8, seed: 'sports-' + i, flags: legacy ? { sportsFrom: 9 } : {} };
    for (const o of offersAt({ s: st, c: data.country('TWN'), calYear: year, meanIncome: 10000 })) seen.add(o.id);
  }
  return seen;
}
describe('sports choices follow the event calendar', () => {
  it.each([1964, 2016, 2021, 2024, 2028, 2032, 2036])('offers Summer Olympics in %i', year => {
    expect(ids(year)).toContain('d_olympics_watch');
  });
  it.each([2019, 2020, 2022, 2026, 2034, 2037])('does not offer Summer Olympics in %i', year => {
    expect(ids(year)).not.toContain('d_olympics_watch');
  });
  it.each([1970, 2018, 2022, 2026, 2030, 2034, 2038])('offers World Cup in %i', year => {
    expect(ids(year)).toContain('d_worldcup');
  });
  it.each([1969, 2021, 2024, 2032, 2037])('does not offer World Cup in %i', year => {
    expect(ids(year)).not.toContain('d_worldcup');
  });
  it('preserves saved migration age and share-link round trip', () => {
    const cfg = { seed: 'sports', era: { kind: 'past' as const, year: 2018 }, nowYear: 2026, engineVersion: 'test' };
    const migrated = migrateSportsCfg({ ...cfg } as typeof cfg & { sportsFrom?: number }, 12);
    expect(migrated.sportsFrom).toBe(12);
    expect(migrateSportsCfg(migrated, 20).sportsFrom).toBe(12);
    expect(migrateSportsCfg({ ...cfg, sportsFrom: 0 }, 20).sportsFrom).toBe(0);
    expect(cfgFrom(payloadFrom(migrated, 60, [], 'v'), 2026, 'test')).toEqual(migrated);
  });
  it('replays the old candidate pool for already simulated years', () => {
    expect(ids(2034, true)).toContain('d_olympics_watch');
    expect(ids(2037, true)).toContain('d_worldcup');
  });
});
