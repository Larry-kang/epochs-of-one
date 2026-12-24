import { describe, it, expect } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { seriesAt } from '../../src/engine/data/types.ts';
import { EDU_PREMIUM, experienceFactor, gradAge, premiumNorm, type Edu } from '../../src/engine/economy/household.ts';
import { incomeAt } from '../../src/engine/economy/income.ts';
import type { ChoiceOffer } from '../../src/engine/life/choices.ts';
import { occById, occWageF, occName } from '../../src/engine/life/occupation.ts';
import { incomeDist, newLife } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import { PARAMS } from '../../src/engine/params.ts';
import { money, t, tMaybe, setLang, getLang } from '../../src/ui/i18n.ts';
import { forkCompare, type ForkRow } from '../../src/ui/logic/fork-compare.ts';

const data = loadBundleFromDisk();

function makeLife(age: number, plan: Edu, studyUntil = age): LifeState {
  const s = newLife(data, { seed: 't', era: { kind: 'past', year: 1990 }, nowYear: 2026, engineVersion: 't' });
  if ('infeasible' in s) throw new Error('infeasible life');
  s.born.iso = 'TWN';
  s.cur = 'TWN';
  s.age = age;
  s.career.entry = 6;
  s.career.plan = plan;
  s.career.studyUntil = studyUntil;
  s.career.mult = 1;
  return s;
}

const offer = (id: string, opts: string[]): ChoiceOffer => ({ id, opts, weights: opts.map(() => 1) });

function baseOf(s: LifeState) {
  const c = data.country(s.cur);
  const calYear = s.born.year + s.age;
  const base = incomeAt(incomeDist(c, calYear).d, s.econ.pct);
  const norm = premiumNorm(c, s.born.year);
  return { c, calYear, base, norm };
}

function rowBy(rows: ForkRow[] | null, opt: string): ForkRow {
  const r = rows?.find((x) => x.opt === opt);
  if (!r) throw new Error('missing row ' + opt);
  return r;
}

function val(rows: ForkRow[] | null, opt: string, k: string): string | undefined {
  return rowBy(rows, opt).items.find((i) => i.k === k)?.v;
}

function startPayOf(base: number, norm: number, plan: Edu, factor = 1): number {
  return base * (EDU_PREMIUM[plan] / norm) * experienceFactor(0) * factor;
}

describe('issue45 fork comparison', () => {
  it('hs: three rows with work-from / study-years / start-pay / part-time', () => {
    const s = makeLife(15, 'primary');
    const rows = forkCompare(data, s, offer('hs', ['academic', 'vocational', 'work']));
    expect(rows?.length).toBe(3);

    const { base, norm } = baseOf(s);
    const partTime = money(PARAMS.studentWork.value * base * experienceFactor(0) * 0.75, 'TWN');

    // work row: starts at 15, no study years, no part-time pay
    expect(val(rows, 'work', 'forkWorkFrom')).toBe(t('forkAgeUnit', { n: 15 }));
    expect(val(rows, 'work', 'forkStudyYears')).toBe(t('forkYearsUnit', { n: 0 }));
    expect(val(rows, 'work', 'forkPartTime')).toBe('—');

    // academic row: studies to gradAge('secondary', 6), draws part-time while studying
    expect(val(rows, 'academic', 'forkWorkFrom')).toBe(t('forkAgeUnit', { n: gradAge('secondary', 6) }));
    expect(val(rows, 'academic', 'forkPartTime')).toBe(partTime);
    expect(val(rows, 'academic', 'forkStartPay')).toBe(money(startPayOf(base, norm, 'secondary'), 'TWN'));
  });

  it('uni: two rows', () => {
    const s = makeLife(18, 'secondary');
    const rows = forkCompare(data, s, offer('uni', ['uni', 'work']));
    expect(rows?.length).toBe(2);

    const { base, norm } = baseOf(s);
    expect(EDU_PREMIUM.tertiary / EDU_PREMIUM.secondary).toBeCloseTo(1.55);
    expect(val(rows, 'uni', 'forkStartPay')).toBe(money(startPayOf(base, norm, 'tertiary'), 'TWN'));
    expect(val(rows, 'uni', 'forkWorkFrom')).toBe(t('forkAgeUnit', { n: gradAge('tertiary', 6) }));
    expect(val(rows, 'uni', 'forkPartTime')).toBe(money(PARAMS.studentWork.value * base * experienceFactor(0) * 0.75, 'TWN'));
    expect(val(rows, 'work', 'forkPartTime')).toBe('—');
  });

  it('grad: two rows', () => {
    const s = makeLife(22, 'tertiary');
    const rows = forkCompare(data, s, offer('grad', ['grad', 'work']));
    expect(rows?.length).toBe(2);
    expect(val(rows, 'grad', 'forkWorkFrom')).toBe(t('forkAgeUnit', { n: gradAge('graduate', 6) }));
  });

  it('career: occupation rows carry start/top pay and risk or swing', () => {
    const s = makeLife(22, 'tertiary');
    const rows = forkCompare(data, s, offer('career', ['office_clerk', 'tech_su']));
    expect(rows?.length).toBe(2);

    const { base, norm, calYear, c } = baseOf(s);
    const gdp = seriesAt(c.series.gdpPcPpp, calYear).v;
    const occ = occById('office_clerk')!;
    const pay = base * (EDU_PREMIUM.tertiary / norm) * experienceFactor(0) * occWageF('office_clerk', 0, gdp, 'tertiary', 'TWN');

    expect(val(rows, 'office_clerk', 'forkStartPay')).toBe(money(pay, 'TWN'));
    expect(val(rows, 'office_clerk', 'forkTopPay')).toBe('×' + (occ.ladder.at(-1)![1] / occ.ladder[0]![1]).toFixed(2));
    expect(val(rows, 'office_clerk', 'forkUnemp')).toBe('×' + Number(occ.risk.unemp.toFixed(2)));

    expect(val(rows, 'tech_su', 'forkSwing')).toBe('✓');
    expect(val(rows, 'tech_su', 'forkUnemp')).toBeUndefined();
  });

  it('career: legacy groups use swing for startup and unemp elsewhere', () => {
    const s = makeLife(22, 'tertiary');
    const rows = forkCompare(data, s, offer('career', ['stable', 'private', 'startup', 'informal']));
    expect(rows?.length).toBe(4);
    expect(val(rows, 'startup', 'forkSwing')).toBe('✓');
    expect(val(rows, 'stable', 'forkUnemp')).toBeDefined();
    expect(val(rows, 'private', 'forkUnemp')).toBeDefined();
    expect(val(rows, 'informal', 'forkUnemp')).toBeDefined();
  });

  it('non-fork offers return null', () => {
    const s = makeLife(25, 'tertiary');
    expect(forkCompare(data, s, offer('marry', ['marry', 'single']))).toBeNull();
  });

  it('no fabricated tuition key', () => {
    const s = makeLife(18, 'secondary');
    const rows = forkCompare(data, s, offer('uni', ['uni', 'work']))!;
    for (const r of rows) expect(r.items.every((i) => (i.k as string) !== 'tuition')).toBe(true);
  });
});

describe('Issue #45 localized labels', () => {
  it('uses the same localized labels as choice cards in all four translated languages', () => {
    const original = getLang();
    try {
      for (const lang of ['zh-TW', 'en', 'ja', 'ko'] as const) {
        setLang(lang);
        const s = makeLife(15, 'primary');
        const rows = forkCompare(data, s, offer('hs', ['academic', 'vocational', 'work']))!;
        for (const row of rows) expect(row.label).toBe(tMaybe('o_hs_' + row.opt));
        const career = forkCompare(data, s, offer('career', ['office_clerk']))!;
        expect(career[0]!.label).toBe(occName('office_clerk', lang, s.born.iso));
      }
    } finally { setLang(original); }
  });
});