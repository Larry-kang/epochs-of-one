import { seriesAt } from '../../engine/data/types.ts';
import { EDU_PREMIUM, experienceFactor, gradAge, premiumNorm, type Edu } from '../../engine/economy/household.ts';
import { incomeAt } from '../../engine/economy/income.ts';
import type { ChoiceOffer } from '../../engine/life/choices.ts';
import { occById, occWageF, occName } from '../../engine/life/occupation.ts';
import { incomeDist, type DataBundle } from '../../engine/life/sim.ts';
import type { LifeState } from '../../engine/life/state.ts';
import { PARAMS } from '../../engine/params.ts';
import { money, t, tMaybe, getLang } from '../i18n.ts';

export interface ForkRow {
  /** Which option of the offer this row describes. */
  opt: string;
  /** Short display label for the option. */
  label: string;
  /** Keyed comparison items, e.g. `{ k: 'forkStartPay', v: 'NT$…' }`. */
  items: { k: string; v: string }[];
}

type Item = { k: string; v: string };

/** Compare the near-term consequences of a schooling / career fork for the current life. */
export function forkCompare(data: DataBundle, s: LifeState, offer: ChoiceOffer): ForkRow[] | null {
  const id = offer.id;
  if (id !== 'hs' && id !== 'uni' && id !== 'grad' && id !== 'career') return null;

  const label = (opt: string) => tMaybe('o_' + id + '_' + opt) || occName(opt, getLang(), s.born.iso);
  const c = data.country(s.cur);
  const calYear = s.born.year + s.age;
  const base = incomeAt(incomeDist(c, calYear).d, s.econ.pct);
  const norm = premiumNorm(c, s.born.year);
  const entry = s.career.entry;
  const gdp = seriesAt(c.series.gdpPcPpp, calYear).v;
  const startPay = (plan: Edu, factor = 1) =>
    base * (EDU_PREMIUM[plan] / norm) * experienceFactor(0) * s.career.mult * factor;
  const partTime = PARAMS.studentWork.value * base * experienceFactor(0) * 0.75;

  if (id === 'hs') {
    return offer.opts.map((opt): ForkRow => {
      const plan: Edu = opt === 'academic' ? 'secondary' : opt === 'vocational' ? 'vocational' : s.career.plan === 'none' ? 'none' : 'primary';
      const workFrom = opt === 'work' ? 15 : gradAge(plan, entry);
      const studyYears = Math.max(0, workFrom - 15);
      const items: Item[] = [
        { k: 'forkWorkFrom', v: t('forkAgeUnit', { n: workFrom }) },
        { k: 'forkStudyYears', v: t('forkYearsUnit', { n: studyYears }) },
        { k: 'forkStartPay', v: money(startPay(plan), s.born.iso) },
        { k: 'forkPartTime', v: opt === 'work' ? '—' : money(partTime, s.born.iso) },
      ];
      return { opt, label: label(opt), items };
    });
  }

  if (id === 'uni') {
    return offer.opts.map((opt): ForkRow => {
      const plan: Edu = opt === 'uni' ? 'tertiary' : s.career.plan;
      const workFrom = opt === 'uni' ? gradAge('tertiary', entry) : s.age;
      const studyYears = Math.max(0, workFrom - s.age);
      const items: Item[] = [
        { k: 'forkWorkFrom', v: t('forkAgeUnit', { n: workFrom }) },
        { k: 'forkStudyYears', v: t('forkYearsUnit', { n: studyYears }) },
        { k: 'forkStartPay', v: money(startPay(plan), s.born.iso) },
        { k: 'forkPartTime', v: opt === 'uni' ? money(partTime, s.born.iso) : '—' },
      ];
      return { opt, label: label(opt), items };
    });
  }

  if (id === 'grad') {
    return offer.opts.map((opt): ForkRow => {
      const plan: Edu = opt === 'grad' ? 'graduate' : s.career.plan;
      const workFrom = opt === 'grad' ? gradAge('graduate', entry) : s.age;
      const studyYears = Math.max(0, workFrom - s.age);
      const items: Item[] = [
        { k: 'forkWorkFrom', v: t('forkAgeUnit', { n: workFrom }) },
        { k: 'forkStudyYears', v: t('forkYearsUnit', { n: studyYears }) },
        { k: 'forkStartPay', v: money(startPay(plan), s.born.iso) },
        { k: 'forkPartTime', v: opt === 'grad' ? money(partTime, s.born.iso) : '—' },
      ];
      return { opt, label: label(opt), items };
    });
  }

  // id === 'career'
  return offer.opts.map((opt): ForkRow => {
    const o = occById(opt);
    if (o) {
      const pay = startPay(s.career.plan, occWageF(opt, 0, gdp, s.career.plan, s.born.iso));
      const ratio = o.ladder.at(-1)![1] / o.ladder[0]![1];
      const items: Item[] = [
        { k: 'forkStartPay', v: money(pay, s.born.iso) },
        { k: 'forkTopPay', v: `×${ratio.toFixed(2)}` },
        o.group === 'startup'
          ? { k: 'forkSwing', v: '✓' }
          : { k: 'forkUnemp', v: `×${Number(o.risk.unemp.toFixed(2))}` },
      ];
      return { opt, label: label(opt), items };
    }
    const tf = ({ stable: 0.95, private: 1, startup: 1, informal: 0.7 } as Record<string, number>)[opt] ?? 1;
    const unemp = ({ stable: 0.5, private: 1, informal: 0.6 } as Record<string, number>)[opt] ?? 1;
    const items: Item[] = [
      { k: 'forkStartPay', v: money(startPay(s.career.plan, tf), s.born.iso) },
      opt === 'startup' ? { k: 'forkSwing', v: '✓' } : { k: 'forkUnemp', v: `×${unemp}` },
    ];
    return { opt, label: label(opt), items };
  });
}
