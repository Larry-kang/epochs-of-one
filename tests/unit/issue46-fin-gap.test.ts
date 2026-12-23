// Issue #46 OC-1: fin-gap.ts unit tests (TDD: RED first)
import { describe, it, expect } from 'vitest';
import { MIN_INVEST_AGE } from '../../src/engine/finance/access.ts';
import { PARAMS } from '../../src/engine/params.ts';
import type { Avail } from '../../src/engine/finance/access.ts';
import type { DecisionQuote } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import type { Item } from '../../src/engine/life/spend.ts';
import { investGap, houseGap, loanGap, annuityGap, spendGap } from '../../src/ui/logic/fin-gap.ts';

const CREDIT_MIN_AGE = PARAMS.creditMinAge.value;
const ANNUITY_MIN_AGE = PARAMS.annuityMinAge.value;

function baseLifeState(overrides: Partial<LifeState> = {}): LifeState {
  return {
    v: 3,
    id: 'test',
    seed: 'test',
    engineVersion: 'test',
    dataVersion: 'test',
    mode: 'normal',
    sandbox: { on: false, reasons: [] },
    phase: 'life',
    born: { iso: 'TWN', year: 1990, urban: true, quintile: 3, sex: 'M', pct: 50, lifeTableYear: 2020, estimated: [] },
    cur: 'TWN',
    age: 25,
    stats: { health: 50, happy: 50, smart: 50, social: 50 },
    name: { given: 'Test', family: 'User', full: 'Test User' },
    family: { mother: { name: 'M', born: 1960 }, father: { name: 'F', born: 1958 }, siblings: [], children: [], parentsAlive: true, region: 'TWN' },
    career: { plan: 'tertiary', studyUntil: 22, entry: 22, track: 'stable', mult: 1, city: true, lastWage: 10000, promotions: 0 },
    econ: { cash: 100000, incomeReal: 50000, pct: 50, employed: true, earnSum: 0, earnN: 0, annuity: 0, retired: false },
    portfolio: { hold: {}, basis: {}, target: {}, rebalance: true, levBase: 'eqHome', levK: 2 },
    credit: { unsecuredDebt: 0, frozenUntil: undefined, defaults: 0 },
    loans: [],
    flags: {},
    actions: [],
    years: [],
    events: [],
    ...overrides,
  };
}

function baseDecisionQuote(overrides: { house?: Partial<DecisionQuote['house']>; loan?: Partial<DecisionQuote['loan']>; annuity?: Partial<DecisionQuote['annuity']> } = {}): DecisionQuote {
  const price = 1000000;
  const down = 300000;
  const loan = 700000;
  const rate = 0.03;
  const pmt = 40000;
  const needIncome = 100000;
  const needDown = down;
  const dsrMax = 0.4;
  const max = 500000;
  const per1000 = 50;

  return {
    house: {
      ok: true,
      price,
      down,
      loan,
      rate,
      pmt,
      est: false,
      term: 20,
      needIncome,
      needDown,
      dsrMax,
      ...overrides.house,
    },
    loan: {
      ok: true,
      max,
      rate: 0.05,
      src: 'proxy',
      note: '',
      noteKey: 'none',
      term: 5,
      bridgeNeed: 0,
      ...overrides.loan,
    },
    annuity: {
      ok: true,
      max: 100000,
      per1000,
      ...overrides.annuity,
    },
  };
}

function baseItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'test',
    from: 18,
    to: 80,
    price: 10000,
    fx: { happy: 5 },
    cd: 0,
    needs: [],
    kind: 'item',
    cat: 'fun',
    minCash: 1,
    bond: 0,
    ...overrides,
  };
}

describe('Issue #46 fin-gap.ts', () => {
  describe('investGap', () => {
    it('returns age gap when Avail.ok=false and why=age', () => {
      const av: Avail = { ok: false, why: 'age' };
      const age = 16;
      const result = investGap(av, age);
      expect(result).toEqual({ kind: 'age', minAge: MIN_INVEST_AGE, yearsLeft: MIN_INVEST_AGE - age });
    });

    it('returns other for nodata', () => {
      const av: Avail = { ok: false, why: 'nodata' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'nodata' });
    });

    it('returns other for noexchange', () => {
      const av: Avail = { ok: false, why: 'noexchange' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'noexchange' });
    });

    it('returns other for outbound', () => {
      const av: Avail = { ok: false, why: 'outbound' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'outbound' });
    });

    it('returns other for ban', () => {
      const av: Avail = { ok: false, why: 'ban' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'ban' });
    });

    it('returns other for frozen (signature lacks state)', () => {
      const av: Avail = { ok: false, why: 'frozen' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'frozen' });
    });

    it('returns other for cooldown when state is omitted', () => {
      const av: Avail = { ok: false, why: 'cooldown' };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'other', why: 'cooldown' });
    });

    it('returns frozen with untilYear when state has credit.frozenUntil', () => {
      const av: Avail = { ok: false, why: 'frozen' };
      const s = baseLifeState({ credit: { unsecuredDebt: 0, frozenUntil: 2030, defaults: 1 } });
      const result = investGap(av, 25, s);
      expect(result).toEqual({ kind: 'frozen', untilYear: 2030 });
    });

    it('returns cooldown with untilYear when state has portfolio.cooldownUntil', () => {
      const av: Avail = { ok: false, why: 'cooldown' };
      const s = baseLifeState({ portfolio: { hold: {}, basis: {}, target: {}, rebalance: true, levBase: 'eqHome', levK: 2, cooldownUntil: 2028 } });
      const result = investGap(av, 25, s);
      expect(result).toEqual({ kind: 'cooldown', untilYear: 2028 });
    });

    it('returns ok when Avail.ok=true', () => {
      const av: Avail = { ok: true };
      const result = investGap(av, 25);
      expect(result).toEqual({ kind: 'ok' });
    });

    it('yearsLeft is max(0, minAge - age)', () => {
      const av: Avail = { ok: false, why: 'age' };
      const result = investGap(av, MIN_INVEST_AGE);
      expect(result).toEqual({ kind: 'age', minAge: MIN_INVEST_AGE, yearsLeft: 0 });
      const result2 = investGap(av, MIN_INVEST_AGE + 5);
      expect(result2).toEqual({ kind: 'age', minAge: MIN_INVEST_AGE, yearsLeft: 0 });
    });
  });

  describe('houseGap', () => {
    it('returns ok when quote.ok=true', () => {
      const q = baseDecisionQuote();
      const s = baseLifeState();
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'ok' });
    });

    it('returns age gap when why=age', () => {
      const q = baseDecisionQuote({ house: { ok: false, why: 'age' } });
      const s = baseLifeState({ age: 18 });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'age', minAge: CREDIT_MIN_AGE, yearsLeft: CREDIT_MIN_AGE - 18 });
    });

    it('returns noincome when why=noincome', () => {
      const q = baseDecisionQuote({ house: { ok: false, why: 'noincome' } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, employed: false, incomeReal: 0 } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'noincome' });
    });

    it('returns cash shortfall when why=nodown', () => {
      const needDown = 60917;
      const cash = 5254;
      const q = baseDecisionQuote({ house: { ok: false, why: 'nodown', needDown } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, cash } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'cash', shortfall: needDown - cash });
    });

    it('returns income shortfall when why=dsr', () => {
      const needIncome = 120000;
      const incomeReal = 50000;
      const q = baseDecisionQuote({ house: { ok: false, why: 'dsr', needIncome } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, incomeReal, employed: true } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'income', shortfall: needIncome - incomeReal });
    });

    it('returns income shortfall with 0 income when unemployed for dsr', () => {
      const needIncome = 120000;
      const q = baseDecisionQuote({ house: { ok: false, why: 'dsr', needIncome } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, incomeReal: 50000, employed: false } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'income', shortfall: needIncome - 0 });
    });

    it('returns frozen with untilYear when why=frozen', () => {
      const frozenUntil = 2025;
      const q = baseDecisionQuote({ house: { ok: false, why: 'frozen' } });
      const s = baseLifeState({ credit: { ...baseLifeState().credit, frozenUntil } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'frozen', untilYear: frozenUntil });
    });

    it('returns other for nodata', () => {
      const q = baseDecisionQuote({ house: { ok: false, why: 'nodata' } });
      const s = baseLifeState();
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'other', why: 'nodata' });
    });

    it('returns other for owned', () => {
      const q = baseDecisionQuote({ house: { ok: false, why: 'owned' } });
      const s = baseLifeState({ house: { value: 1000000, price0: 800000, boughtYear: 2010, balance: 500000, termLeft: 15, missed: 0, est: false } });
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'other', why: 'owned' });
    });

    it('returns other for reserve', () => {
      const q = baseDecisionQuote({ house: { ok: false, why: 'reserve' } });
      const s = baseLifeState();
      const result = houseGap(q.house, s);
      expect(result).toEqual({ kind: 'other', why: 'reserve' });
    });
  });

  describe('loanGap', () => {
    it('returns ok when quote.ok=true', () => {
      const q = baseDecisionQuote();
      const s = baseLifeState();
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'ok' });
    });

    it('returns age gap when why=age', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'age' } });
      const s = baseLifeState({ age: 18 });
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'age', minAge: CREDIT_MIN_AGE, yearsLeft: CREDIT_MIN_AGE - 18 });
    });

    it('returns noincome when why=noincome', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'noincome' } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, employed: false, incomeReal: 0 } });
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'noincome' });
    });

    it('returns noincome when why=noincome and incomeY <= 0', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'noincome' } });
      const s = baseLifeState({ econ: { ...baseLifeState().econ, employed: true, incomeReal: -1000 } });
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'noincome' });
    });

    it('returns frozen with untilYear when why=frozen', () => {
      const frozenUntil = 2025;
      const q = baseDecisionQuote({ loan: { ok: false, why: 'frozen' } });
      const s = baseLifeState({ credit: { ...baseLifeState().credit, frozenUntil } });
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'frozen', untilYear: frozenUntil });
    });

    it('returns other for country', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'country' } });
      const s = baseLifeState();
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'other', why: 'country' });
    });

    it('returns other for minincome', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'minincome' } });
      const s = baseLifeState();
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'other', why: 'minincome' });
    });

    it('returns other for cap', () => {
      const q = baseDecisionQuote({ loan: { ok: false, why: 'cap' } });
      const s = baseLifeState();
      const result = loanGap(q.loan, s);
      expect(result).toEqual({ kind: 'other', why: 'cap' });
    });
  });

  describe('annuityGap', () => {
    it('returns ok when quote.ok=true', () => {
      const q = baseDecisionQuote();
      const s = baseLifeState({ age: 60 });
      const result = annuityGap(q.annuity, s);
      expect(result).toEqual({ kind: 'ok' });
    });

    it('returns age gap when why=age', () => {
      const q = baseDecisionQuote({ annuity: { ok: false, why: 'age' } });
      const s = baseLifeState({ age: 41 });
      const result = annuityGap(q.annuity, s);
      expect(result).toEqual({ kind: 'age', minAge: ANNUITY_MIN_AGE, yearsLeft: ANNUITY_MIN_AGE - 41 });
    });

    it('returns other for nocash', () => {
      const q = baseDecisionQuote({ annuity: { ok: false, why: 'nocash' } });
      const s = baseLifeState({ age: 60, econ: { ...baseLifeState().econ, cash: 0 } });
      const result = annuityGap(q.annuity, s);
      expect(result).toEqual({ kind: 'other', why: 'nocash' });
    });

    it('yearsLeft is max(0, minAge - age)', () => {
      const q = baseDecisionQuote({ annuity: { ok: false, why: 'age' } });
      const s = baseLifeState({ age: ANNUITY_MIN_AGE });
      const result = annuityGap(q.annuity, s);
      expect(result).toEqual({ kind: 'age', minAge: ANNUITY_MIN_AGE, yearsLeft: 0 });
    });
  });

  describe('spendGap', () => {
    it('returns ok when st.ok=true', () => {
      const st = { ok: true, price: 10000 };
      const it = baseItem();
      const budget = 20000;
      const result = spendGap(st, it, budget, 25);
      expect(result).toEqual({ kind: 'ok' });
    });

    it('returns cash shortfall when why=cash', () => {
      const price = 10000;
      const minCash = 2;
      const budget = 5000;
      const st = { ok: false, why: 'cash' as const, price };
      const it = baseItem({ price: 1, minCash }); // price is multiplier, actual price passed via st.price
      const result = spendGap(st, it, budget, 25);
      expect(result).toEqual({ kind: 'cash', shortfall: price * minCash - budget });
    });

    it('returns age gap when why=age and age < item.from', () => {
      const st = { ok: false, why: 'age' as const, price: 10000 };
      const it = baseItem({ from: 18, to: 80 });
      const result = spendGap(st, it, 20000, 10);
      expect(result).toEqual({ kind: 'age', minAge: 18, yearsLeft: 8 });
    });

    it('returns other for age when age > item.to', () => {
      const st = { ok: false, why: 'age' as const, price: 10000 };
      const it = baseItem({ from: 18, to: 80 });
      const result = spendGap(st, it, 20000, 85);
      expect(result).toEqual({ kind: 'other', why: 'age' });
    });

    it('returns other for need', () => {
      const st = { ok: false, why: 'need' as const, price: 10000 };
      const it = baseItem();
      const result = spendGap(st, it, 20000, 25);
      expect(result).toEqual({ kind: 'other', why: 'need' });
    });

    it('returns other for cooldown', () => {
      const st = { ok: false, why: 'cooldown' as const, price: 10000 };
      const it = baseItem();
      const result = spendGap(st, it, 20000, 25);
      expect(result).toEqual({ kind: 'other', why: 'cooldown' });
    });
  });
});
