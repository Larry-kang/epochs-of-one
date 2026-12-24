// Issue #45 (Batch 2) Task 2: numeric feedback after an answered choice, derived by deterministic replay (display-only).
import { describe, it, expect } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { newLife, advanceYear, applyAction, pendingOffers, type LifeConfig } from '../../src/engine/life/sim.ts';
import { contentEvents as registry } from '../../src/engine/content/registry.ts';
import type { LifeState, Action } from '../../src/engine/life/state.ts';
import { money, setMoneyCountry } from '../../src/ui/i18n.ts';
import { choiceDeltas, choiceDeltasAtYearStart, deltaParts, type ChoiceDelta } from '../../src/ui/logic/choice-delta.ts';
import v07 from '../fixtures/v07-storage.json';

const data = loadBundleFromDisk();
type Choice = Extract<Action, { t: 'choice' }>;
const cfg = (seed: string, iso: string, year: number, occ = true, extra: Partial<LifeConfig> = {}): LifeConfig => ({
  seed, era: { kind: 'past', year }, nowYear: 2026, engineVersion: 't', ...(occ ? { occ: true } : {}),
  constraints: { country: { kind: 'fixed', value: iso as never }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } }, ...extra,
} as LifeConfig);

/** Play a life to death; every offer is answered with a recorded {t:'choice'} action (as the UI does). */
function play(c: LifeConfig, pick: (o: { id: string; opts: string[] }, s: LifeState) => string = (o) => o.opts[0]!, pre: Action[] = [], record = true) {
  let s = newLife(data, c) as LifeState;
  let turned = false;
  while (!s.death) {
    if (!turned && s.age === 18 && pre.length) { for (const a of pre) s = applyAction(data, s, a); turned = true; }
    if (record) for (const o of pendingOffers(data, s)) s = applyAction(data, s, { t: 'choice', age: s.age, id: o.id, opt: pick(o, s) });
    s = advanceYear(data, s, registry);
  }
  return s;
}
const acts = (s: LifeState) => s.actions.filter((a) => 'age' in a);
const choices = (s: LifeState) => s.actions.filter((a) => a.t === 'choice') as Choice[];
const find = (ds: ChoiceDelta[], age: number, eventId: string) => ds.find((d) => d.age === age && d.eventId === eventId);
const label = (k: string) => ({ health: '健康', happy: '快樂', smart: '學識', social: '人際', liquid: '現金' } as Record<string, string>)[k] ?? k;
const autoOn = [{ t: 'life', age: 18, key: 'autoPlan', value: 'on' } as Action];

describe('Issue #45 choice deltas: stat and cash changes of the answered choice', () => {
  it('hs academic at 15 → 學識 +4', () => {
    const c = cfg('p0', 'TWN', 1960);
    const s = play(c, (o) => (o.id === 'hs' ? 'academic' : o.opts[0]!));
    expect(s.events.some((e) => e.age === 15 && e.id === 'ch_hs_academic')).toBe(true);
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), 15, 'ch_hs_academic');
    expect(d).toBeDefined();
    expect(d!.d).toEqual({ smart: 4 });
    expect(d!.cash).toBe(0);
    expect(deltaParts(d!, label, money)).toEqual(['學識 +4']);
  });

  it('vaccine go at 1 (low-GDP country) → 健康 +6', () => {
    const c = cfg('p3', 'NGA', 1972);
    const s = play(c, (o) => (o.id === 'vaccine' ? 'go' : o.opts[0]!));
    expect(s.events.some((e) => e.age === 1 && e.id === 'ch_vaccine_go')).toBe(true);
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), 1, 'ch_vaccine_go');
    expect(d!.d).toEqual({ health: 6 });
  });

  it('marry → cash negative, equal to −cost on the log event, formatted as 現金 −… with money()', () => {
    const c = cfg('p0', 'TWN', 1960);
    const s = play(c, (o) => (o.id === 'marry' ? 'marry' : o.opts[0]!));
    const ev = s.events.find((e) => e.id === 'ch_marry_marry')!;
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), ev.age, 'ch_marry_marry')!;
    expect(d.cash).toBeLessThan(0);
    expect(d.cash).toBe(-(ev.vars!.cost as number));
    // TWN p0 marries at 29 with happy 99 at the start of the year → +10 is clamped to a visible +1
    expect(ev.age).toBe(29);
    expect(s.years.find((y) => y.age === ev.age - 1)!.stats.happy).toBe(99);
    expect(d.d).toEqual({ happy: 1, social: 4 });
    setMoneyCountry('TWN');
    const parts = deltaParts(d, label, money);
    expect(parts).toContain(`現金 −${money(ev.vars!.cost as number)}`);
    expect(parts.join(' ')).not.toContain('淨資產');
    setMoneyCountry(null);
  });

  it('clamps to the visible 0–100 range: marry with happy already 100 shows no happy gain', () => {
    const c = cfg('p2', 'USA', 1968);
    const s = play(c, (o) => (o.id === 'marry' ? 'marry' : o.opts[0]!));
    const ev = s.events.find((e) => e.id === 'ch_marry_marry')!;
    expect(s.years.find((y) => y.age === ev.age - 1)!.stats.happy).toBe(100);
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), ev.age, 'ch_marry_marry')!;
    expect(d.d.happy ?? 0).toBe(0);
  });

  it('clamps partial overflow: marry with happy 97 → 快樂 +3', () => {
    const c = cfg('p5', 'USA', 1980);
    const s = play(c, (o) => (o.id === 'marry' ? 'marry' : o.opts[0]!));
    expect(s.events.some((e) => e.id === 'ch_marry_marry' && e.age === 27)).toBe(true);
    expect(s.years.find((y) => y.age === 26)!.stats.happy).toBe(97);
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), 27, 'ch_marry_marry')!;
    expect(d.d.happy).toBe(3);
  });
});

describe('Issue #45 choice deltas: effect of the choice only, not the year-end diff', () => {
  it('uni work at 18 changes no stat, even though the year-end happy drifted from other events', () => {
    const c = cfg('p4', 'TWN', 1976);
    const s = play(c, (o) => (o.id === 'uni' ? 'work' : o.opts[0]!));
    const a = choices(s).find((x) => x.id === 'uni')!;
    expect(a.opt).toBe('work');
    const prev = s.years.find((y) => y.age === a.age - 1)!.stats, end = s.years.find((y) => y.age === a.age)!.stats;
    expect(end.happy).not.toBe(prev.happy); // the trap: year-end diff is non-zero
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), a.age, 'ch_uni_work')!;
    expect(d).toBeDefined();
    expect(d.d).toEqual({});
    expect(d.cash).toBe(0);
    expect(deltaParts(d, label, money)).toEqual([]);
  });
});

describe('Issue #45 choice deltas: cash cross-check against cost recorded by the engine', () => {
  const lives: { name: string; c: LifeConfig; pre: Action[] }[] = [];
  for (const iso of ['TWN', 'USA', 'JPN', 'NGA', 'IND']) for (let i = 0; i < 15; i++) {
    lives.push({ name: `${iso} p${i}`, c: cfg('p' + i, iso, 1960 + (i * 4) % 40), pre: [] });
    lives.push({ name: `${iso} p${i} auto`, c: cfg('p' + i, iso, 1960 + (i * 4) % 40), pre: autoOn });
  }
  // JPN x19 marries at 28: float noise made the raw diff −7423.000000000001 instead of the recorded −7423
  lives.push({ name: 'JPN x19', c: cfg('x19', 'JPN', 1955 + (19 * 3) % 45, true, { l2: true, hr: true }), pre: [] });
  it('every treat and marry cash delta equals −vars.cost of the emitted ch_treat_* / ch_marry_marry event', () => {
    let treat = 0, marry = 0; const bad: string[] = [];
    for (const L of lives) {
      const s = play(L.c, (o, st) => (o.id === 'marry' ? 'marry' : o.opts[(o.opts.length + (L.name === 'JPN x19' ? st.age + 19 : L.name.length)) % o.opts.length]!), L.pre);
      const ds = choiceDeltas(data, L.c, acts(s), s.years.length);
      for (const e of s.events) {
        if (!/^ch_treat_(treat|basic)$/.test(e.id) && e.id !== 'ch_marry_marry') continue;
        if (!choices(s).some((a) => a.age === e.age && e.id === `ch_${a.id}_${a.opt}`)) continue;
        const d = find(ds, e.age, e.id);
        const want = -(e.vars!.cost as number);
        if (e.id.startsWith('ch_treat')) treat++; else marry++;
        if (!d || d.cash !== want) bad.push(`${L.name} ${e.age}:${e.id} engine=${want} delta=${d?.cash}`);
      }
    }
    expect(treat).toBeGreaterThan(10);
    expect(marry).toBeGreaterThan(10);
    expect(bad).toEqual([]);
  });
});

describe('Issue #45 choice deltas: occupation-system and legacy career choices', () => {
  it('occupation career pick is keyed oc_enter and has no numeric change', () => {
    const c = cfg('p0', 'TWN', 1960);
    const s = play(c);
    const ev = s.events.find((e) => e.id === 'oc_enter')!;
    expect(ev).toBeDefined();
    expect(choices(s).some((a) => a.age === ev.age && a.id === 'career')).toBe(true);
    const ds = choiceDeltas(data, c, acts(s), s.years.length);
    const d = find(ds, ev.age, 'oc_enter')!;
    expect(d).toBeDefined();
    expect(d.d).toEqual({});
    expect(d.cash).toBe(0);
    expect(ds.some((x) => x.eventId.startsWith('ch_career_'))).toBe(false);
  });

  it('legacy (non-occupation) career pick is keyed ch_career_<opt>', () => {
    const c = cfg('p0', 'TWN', 1980, false);
    const s = play(c, (o) => o.opts[o.opts.length - 1]!);
    const ev = s.events.find((e) => e.id.startsWith('ch_career_'))!;
    expect(ev).toBeDefined();
    const d = find(choiceDeltas(data, c, acts(s), s.years.length), ev.age, ev.id);
    expect(d).toBeDefined();
  });

  it('illicit join / leave are keyed oc_illicit_*', () => {
    const c = cfg('q51', 'NGA', 1985, true, { constraints: { country: { kind: 'fixed', value: 'NGA' as never }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 1 }, urban: { kind: 'random' } } });
    const s = play(c, (o) => (o.id === 'illicit' ? 'accept' : o.id === 'illicit_exit' ? 'leave' : o.opts[0]!));
    const ds = choiceDeltas(data, c, acts(s), s.years.length);
    const join = s.events.find((e) => e.id === 'oc_illicit_join');
    expect(join).toBeDefined();
    expect(find(ds, join!.age, 'oc_illicit_join')!.d).toEqual({ happy: -6, social: -4 });
    const leave = s.events.find((e) => e.id === 'oc_illicit_leave');
    expect(leave).toBeDefined();
    // NGA q51 leaves at 43 with happy 97 → +4 is clamped to a visible +3
    expect(s.years.find((y) => y.age === leave!.age - 1)!.stats.happy).toBe(97);
    expect(find(ds, leave!.age, 'oc_illicit_leave')!.d).toEqual({ happy: 3 });
  });
});

describe('Issue #45 choice deltas: which answers get a line', () => {
  it('answers produced only by the default policy (no recorded action) get no delta', () => {
    const c = cfg('p0', 'TWN', 1960);
    const s = play(c, undefined, [], false);
    expect(s.events.some((e) => e.id.startsWith('ch_'))).toBe(true);
    expect(choiceDeltas(data, c, acts(s), s.years.length)).toEqual([]);
  });

  it('only years already simulated are included (years = completed year count)', () => {
    const c = cfg('p0', 'TWN', 1960);
    const s = play(c, (o) => (o.id === 'hs' ? 'academic' : o.opts[0]!));
    expect(choiceDeltas(data, c, acts(s), 15).some((d) => d.age === 15)).toBe(false);
    expect(choiceDeltas(data, c, acts(s), 16).some((d) => d.age === 15)).toBe(true);
  });
});

describe('Issue #45 choice deltas: determinism and old-save compatibility', () => {
  it('same input → identical output; inputs are not mutated', () => {
    const c = cfg('p1', 'TWN', 1964);
    const s = play(c);
    const a = acts(s);
    const before = JSON.stringify({ c, a });
    const x = choiceDeltas(data, c, a, s.years.length);
    const y = choiceDeltas(data, c, structuredClone(a), s.years.length);
    expect(JSON.stringify(y)).toBe(JSON.stringify(x));
    expect(JSON.stringify({ c, a })).toBe(before);
    expect(x.length).toBeGreaterThan(0);
  });

  it('old v0.7 save recipe (no occ / l2 markers) replays without error and matches the recorded choice events', () => {
    const rec = (v07 as unknown as { 'epochs.lives.v1': { cfg: LifeConfig; years: number; actions: Action[] }[] })['epochs.lives.v1'][0]!;
    const ds = choiceDeltas(data, rec.cfg, rec.actions, rec.years);
    expect(ds).toEqual([]);
    // replay the same old recipe answering every offer, to prove deltas line up with its log ids
    let s = newLife(data, rec.cfg) as LifeState;
    while (!s.death) {
      for (const o of pendingOffers(data, s)) s = applyAction(data, s, { t: 'choice', age: s.age, id: o.id, opt: o.opts[0]! });
      s = advanceYear(data, s, registry);
    }
    const ds2 = choiceDeltas(data, rec.cfg, acts(s), s.years.length);
    expect(ds2.length).toBeGreaterThan(0);
    for (const d of ds2) expect(s.events.some((e) => e.age === d.age && e.id === d.eventId)).toBe(true);
  });
});

describe('Issue #45 incremental feedback', () => {
  it('matches replay of completed years and does not mutate live state', () => {
    const c = cfg('p0', 'TWN', 1960);
    let s = newLife(data, c) as LifeState;
    const accumulated: ChoiceDelta[] = [];
    while (!s.death && s.age < 35) {
      for (const o of pendingOffers(data, s)) s = applyAction(data, s, { t: 'choice', age: s.age, id: o.id, opt: o.opts[0]! });
      const before = JSON.stringify(s);
      accumulated.push(...choiceDeltasAtYearStart(data, s));
      expect(JSON.stringify(s)).toBe(before);
      s = advanceYear(data, s, registry);
    }
    expect(accumulated).toEqual(choiceDeltas(data, c, acts(s), s.years.length));
    expect(accumulated.length).toBeGreaterThan(0);
  });
});
