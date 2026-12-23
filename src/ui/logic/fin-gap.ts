// Financial gap / unlock helpers for the finance panels.
// Pure functions: derive unlock conditions and gaps from engine quotes, state, and engine constants.
// Age thresholds come only from MIN_INVEST_AGE / PARAMS (never hardcoded 18 / 20 / 55).
import type { Avail } from '../../engine/finance/access.ts';
import { MIN_INVEST_AGE } from '../../engine/finance/access.ts';
import { PARAMS } from '../../engine/params.ts';
import type { DecisionQuote } from '../../engine/life/sim.ts';
import type { LifeState } from '../../engine/life/state.ts';
import type { Item } from '../../engine/life/spend.ts';

export type Gap =
  | { kind: 'ok' }
  | { kind: 'age'; minAge: number; yearsLeft: number }
  | { kind: 'noincome' }
  | { kind: 'cash'; shortfall: number }
  | { kind: 'income'; shortfall: number }
  | { kind: 'frozen'; untilYear: number }
  | { kind: 'cooldown'; untilYear: number }
  | { kind: 'other'; why: string };

/** Years remaining until an age threshold is reached (never negative). */
function ageYearsLeft(minAge: number, age: number): number {
  return Math.max(0, minAge - age);
}

export function investGap(av: Avail, age: number, s?: Pick<LifeState, 'credit' | 'portfolio'>): Gap {
  if (av.ok) return { kind: 'ok' };
  switch (av.why) {
    case 'age': return { kind: 'age', minAge: MIN_INVEST_AGE, yearsLeft: ageYearsLeft(MIN_INVEST_AGE, age) };
    case 'frozen': {
      const until = s?.credit.frozenUntil;
      return until !== undefined ? { kind: 'frozen', untilYear: until } : { kind: 'other', why: 'frozen' };
    }
    case 'cooldown': {
      const until = s?.portfolio.cooldownUntil;
      return until !== undefined ? { kind: 'cooldown', untilYear: until } : { kind: 'other', why: 'cooldown' };
    }
    default: return { kind: 'other', why: av.why ?? 'unknown' };
  }
}

export function houseGap(q: DecisionQuote['house'], s: LifeState): Gap {
  if (q.ok) return { kind: 'ok' };
  switch (q.why) {
    case 'age': return { kind: 'age', minAge: PARAMS.creditMinAge.value, yearsLeft: ageYearsLeft(PARAMS.creditMinAge.value, s.age) };
    case 'frozen': {
      const until = s.credit.frozenUntil;
      if (until === undefined) return { kind: 'other', why: 'frozen' };
      return { kind: 'frozen', untilYear: until };
    }
    case 'noincome': return { kind: 'noincome' };
    case 'nodown': return { kind: 'cash', shortfall: Math.max(0, q.needDown - s.econ.cash) };
    case 'dsr': return { kind: 'income', shortfall: Math.max(0, q.needIncome - (s.econ.employed ? s.econ.incomeReal : 0)) };
    default: return { kind: 'other', why: q.why ?? 'unknown' };
  }
}

export function loanGap(q: DecisionQuote['loan'], s: LifeState): Gap {
  if (q.ok) return { kind: 'ok' };
  switch (q.why) {
    case 'age': return { kind: 'age', minAge: PARAMS.creditMinAge.value, yearsLeft: ageYearsLeft(PARAMS.creditMinAge.value, s.age) };
    case 'frozen': {
      const until = s.credit.frozenUntil;
      if (until === undefined) return { kind: 'other', why: 'frozen' };
      return { kind: 'frozen', untilYear: until };
    }
    case 'noincome': return { kind: 'noincome' };
    default: return { kind: 'other', why: q.why ?? 'unknown' };
  }
}

export function annuityGap(q: DecisionQuote['annuity'], s: LifeState): Gap {
  if (q.ok) return { kind: 'ok' };
  switch (q.why) {
    case 'age': return { kind: 'age', minAge: PARAMS.annuityMinAge.value, yearsLeft: ageYearsLeft(PARAMS.annuityMinAge.value, s.age) };
    default: return { kind: 'other', why: q.why ?? 'unknown' };
  }
}

export function spendGap(st: { ok: boolean; why?: string; price: number }, it: Item, budget: number, age: number): Gap {
  if (st.ok) return { kind: 'ok' };
  if (st.why === 'cash') return { kind: 'cash', shortfall: Math.max(0, st.price * it.minCash - budget) };
  if (st.why === 'age' && age < it.from) return { kind: 'age', minAge: it.from, yearsLeft: ageYearsLeft(it.from, age) };
  return { kind: 'other', why: st.why ?? 'unknown' };
}
