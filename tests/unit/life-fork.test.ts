import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { contentEvents } from '../../src/engine/content/registry.ts';
import { compareFork, compareLiveFork, FORK_YEARS, listForkAnchors } from '../../src/engine/life/lifeFork.ts';
import { advanceYear, applyAction, decisionQuote, newLife, pendingOffers, tableFor, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { EventSystem } from '../../src/engine/life/events.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import { bondOf } from '../../src/engine/life/spend.ts';

const data = loadBundleFromDisk();
function cfg(seed = 'playtest-a1'): LifeConfig {
  return { seed, era: { kind: 'past', year: 1975 }, nowYear: 2026, engineVersion: 'fork-test',
    constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'fixed', value: 'F' }, quintile: { kind: 'fixed', value: 5 }, urban: { kind: 'fixed', value: true } } };
}
function birth(c: LifeConfig): LifeState {
  const s = newLife(data, c);
  if ('infeasible' in s) throw new Error('infeasible fixture');
  return s;
}
function until(s: LifeState, age: number): LifeState {
  while (!s.death && s.age < age) s = advanceYear(data, s, contentEvents);
  return s;
}

describe('read-only checkpoints', () => {
  it('rebuilds the original 10-year ledger, allows a different schooling decision and keeps the live life unchanged', () => {
    const c = cfg();
    let s = birth(c), decisionAge = -1;
    while (!s.death && s.age < 25) {
      const offer = pendingOffers(data, s).find((o) => o.id === 'uni' && o.opts.includes('uni') && o.opts.includes('work'));
      if (offer) { decisionAge = s.age; s = applyAction(data, s, { t: 'choice', age: s.age, id: offer.id, opt: 'uni' }); break; }
      s = advanceYear(data, s, contentEvents);
    }
    expect(decisionAge).toBeGreaterThanOrEqual(15);
    // A known second decision should be replayed only in a branch where the offer still exists.
    s = until(s, decisionAge + 4);
    const grad = pendingOffers(data, s).find((o) => o.id === 'grad');
    expect(grad).toBeDefined();
    s = applyAction(data, s, { t: 'choice', age: s.age, id: 'grad', opt: 'grad' });
    s = until(s, decisionAge + FORK_YEARS);
    const before = structuredClone(s);
    const anchors = listForkAnchors(data, c, s, contentEvents);
    expect(anchors.map((a) => a.age)).toEqual([decisionAge + 4, decisionAge]);
    const anchor = anchors[1]!;
    expect(anchor.alternatives).toEqual([{ t: 'choice', age: decisionAge, id: 'uni', opt: 'work' }]);
    const result = compareFork(data, c, s, anchor.index, anchor.alternatives[0]!, contentEvents);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result).toEqual(compareFork(data, c, s, anchor.index, anchor.alternatives[0]!, contentEvents));
    expect(result.age).toBe(result.targetAge);
    expect(result.projected).toBe(false);
    expect(result.original).toEqual({ cash: s.years.at(-1)?.cash, netWorth: s.years.at(-1)?.netWorth, health: s.stats.health, bond: bondOf(s) });
    expect(result.alternate.netWorth).not.toBe(result.original.netWorth);
    expect(result.skippedAlternateActions).toBe(1);
    expect(s).toEqual(before);
    expect(compareFork(data, c, s, anchor.index, { t: 'choice', age: decisionAge, id: 'uni', opt: 'bad' }, contentEvents))
      .toEqual({ ok: false, reason: 'alternative' });
    expect(listForkAnchors(data, cfg('not-the-same-life'), s, contentEvents)).toEqual([]);
  });

  it('can compare buying a home vs skipping while still at the live decision', () => {
    const s = until(birth(cfg()), 30);
    const checkpoint = { ...s, econ: { ...s.econ, cash: 1e7, employed: true, incomeReal: 1e6 } };
    const copy = structuredClone(checkpoint);
    const buy = { t: 'buyHouse' as const, age: s.age, term: 30 };
    expect(decisionQuote(data, checkpoint, 30).house.ok).toBe(true);
    const result = compareLiveFork(data, checkpoint, buy, null, contentEvents);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projected).toBe(true);
    expect(result.age).toBe(s.age + 10);
    expect(result.original.netWorth).not.toBe(result.alternate.netWorth);
    expect(checkpoint).toEqual(copy);
  });

  it('does not sell the wrong rental if a skipped purchase changes same-age property ordinals', () => {
    const c = cfg(), age = 30;
    const eventSystem: EventSystem = { run(ctx) {
      const out = contentEvents.run(ctx);
      if (ctx.age === age - 1) out.cash += 1e7;
      return out;
    } };
    let s = birth(c);
    while (!s.death && s.age < age) s = advanceYear(data, s, eventSystem);
    s = applyAction(data, s, { t: 'buyRental', age, term: 0, management: 'self' });
    s = applyAction(data, s, { t: 'buyRental', age, term: 0, management: 'self' });
    expect(s.rentals?.map((r) => r.id)).toEqual(['R30-1', 'R30-2']);
    s = applyAction(data, s, { t: 'sellRental', age, id: 'R30-1' });
    s = applyAction(data, s, { t: 'manageRental', age, id: 'R30-2', management: 'agent' });
    const anchor = listForkAnchors(data, c, s, eventSystem).find((a) => a.index === 0);
    expect(anchor?.alternatives).toEqual([null]);
    const result = compareFork(data, c, s, 0, null, eventSystem);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skippedAlternateActions).toBe(1); // only the intentionally omitted property's sale
    expect(result.alternate.netWorth).toBeGreaterThan(result.original.netWorth);
  });

  it('compares the last common full year before a death, not partial-year metrics', () => {
    const s = until(birth(cfg()), 30);
    const checkpoint = { ...s, econ: { ...s.econ, cash: 1e7, employed: true, incomeReal: 1e6 } };
    const probs = tableFor(data, checkpoint).p;
    const i = s.age + 2, original = probs[i]!;
    try {
      probs[i] = 1; // force death after two full years, independent of both branches
      const result = compareLiveFork(data, checkpoint, { t: 'buyHouse', age: s.age, term: 30 }, null, contentEvents);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result).toMatchObject({ age: i, targetAge: s.age + 10, deaths: { original: i, alternate: i } });
      expect(Number.isFinite(result.original.netWorth)).toBe(true);
      expect(result.alternate.netWorth).not.toBe(result.original.netWorth);
    } finally { probs[i] = original; }
  });
});
