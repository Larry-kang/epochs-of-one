// Task 3 (Issue #52): rental reserve floor integrated into NEW autonomous investment only.
// Normal rebalance runs first; only discretionary incremental purchases are withheld.
// Manual / classic / paused plans and leveraged positions are never given extra sales.
import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import {
  AUTO_RENTAL_LIFE_KEYS,
  AUTO_RENTAL_OPT_IN_VALUE,
  AUTO_RENTAL_YEAR_END_FLAGS,
  advanceYear,
  applyAction,
  newLife,
  rentalQuote,
  type LifeConfig,
} from '../../src/engine/life/sim.ts';
import {
  nextFutureRentalReviewAge,
  rentalReserveAfterDecision,
  type AutoRentalInput,
  type RentalQuoteCandidate,
} from '../../src/engine/life/autoRental.ts';
import {
  capRentalReservePurchases,
  investedValue,
  type Portfolio,
} from '../../src/engine/finance/portfolio.ts';
import { RENTAL, type Rental } from '../../src/engine/finance/rental.ts';
import { pmt } from '../../src/engine/finance/credit.ts';
import { lendingRate } from '../../src/engine/finance/returns.ts';
import { seriesAt } from '../../src/engine/data/types.ts';
import { PARAMS } from '../../src/engine/params.ts';
import type { LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();

const cashQuote = (price = 1_000_000): RentalQuoteCandidate => ({ ok: true, price, down: price, loan: 0, rate: 0, pmt: 0 });
const loanQuote = (price = 1_000_000, pmtv = 20_000, rate = 0.05): RentalQuoteCandidate =>
  ({ ok: true, price, down: price * 0.4, loan: price * 0.6, rate, pmt: pmtv });

type PolicyOver = Partial<AutoRentalInput> & {
  hasRental?: boolean; rentalValue?: number; nextRentalPayment?: number;
};
const policyInput = (over: PolicyOver = {}): AutoRentalInput & PolicyOver => ({
  age: 33, retireAge: 65, employed: true, retired: false,
  grossWorkIncome: 400_000, afterTaxWorkIncome: 320_000,
  actualCons: 200_000, nonRentalSvc: 20_000,
  cash: 600_000, netWorth: 4_000_000,
  unsecuredDebt: 0, dueMissed: false, creditFrozen: false, sameAgeTrade: false,
  seed: 'test-seed', preference: 'property', risk: 'low',
  quote0: cashQuote(), quote30: loanQuote(),
  mode: 'auto', reviewOffset: 0,
  ...over,
});

describe('nextFutureRentalReviewAge (strictly after the completed year)', () => {
  it('skips a completed review age and the buy-age floor', () => {
    expect(nextFutureRentalReviewAge({ age: 35, retireAge: 65, reviewOffset: 0 })).toBe(40);
    expect(nextFutureRentalReviewAge({ age: 34, retireAge: 65, reviewOffset: 0 })).toBe(35);
    expect(nextFutureRentalReviewAge({ age: 33, retireAge: 65, reviewOffset: 0 })).toBe(35);
    expect(nextFutureRentalReviewAge({ age: 27, retireAge: 65, reviewOffset: 3 })).toBe(28);
    expect(nextFutureRentalReviewAge({ age: 27, retireAge: 65, reviewOffset: 0 })).toBe(30);
    expect(nextFutureRentalReviewAge({ age: 59, retireAge: 65, reviewOffset: 4 })).toBeNull(); // 59 completed, 64 outside
    expect(nextFutureRentalReviewAge({ age: 58, retireAge: 65, reviewOffset: 0 })).toBeNull();
    expect(nextFutureRentalReviewAge({ age: NaN, retireAge: 65, reviewOffset: 0 })).toBeNull();
  });

  it('skips windows still inside the 3-year sale cooldown', () => {
    // Sale at 34: window 35 is 1y after sale (cooldown), next eligible is 40.
    expect(nextFutureRentalReviewAge({ age: 34, retireAge: 65, reviewOffset: 0, lastSaleAge: 34 })).toBe(40);
    // Sale at 32: window 35 is exactly 3y after sale -> eligible.
    expect(nextFutureRentalReviewAge({ age: 33, retireAge: 65, reviewOffset: 0, lastSaleAge: 32 })).toBe(35);
    expect(nextFutureRentalReviewAge({ age: 33, retireAge: 65, reviewOffset: 5, lastSaleAge: 32 })).toBeNull();
  });
});

describe('rentalReserveAfterDecision: holding buffer B', () => {
  const held = (over: PolicyOver = {}) => rentalReserveAfterDecision(policyInput({
    hasRental: true, rentalValue: 1_000_000, nextRentalPayment: 20_000, ...over,
  }));

  it('B = actualCons + nonRentalSvc + value*(upkeep+bigRepair) + next rental payment', () => {
    const r = held();
    expect(r.active).toBe(true);
    expect(r.reason).toBe('holding');
    expect(r.target).toBeCloseTo(200_000 + 20_000 + 1_000_000 * (RENTAL.upkeep + RENTAL.bigRepair) + 20_000, 6);
    expect(r.nextReviewAge).toBe(35);
  });

  it('is inactive when the rental mode is off, paused or manually locked', () => {
    expect(held({ mode: 'off' })).toMatchObject({ active: false, reason: 'optedOut', target: 0 });
    expect(held({ mode: 'paused' })).toMatchObject({ active: false, reason: 'paused', target: 0 });
    expect(held({ mode: 'manual' })).toMatchObject({ active: false, reason: 'manualLocked', target: 0 });
  });

  it('rejects invalid holding inputs', () => {
    expect(held({ rentalValue: NaN })).toMatchObject({ active: false, reason: 'invalidData', target: 0 });
    expect(held({ nextRentalPayment: -1 })).toMatchObject({ active: false, reason: 'invalidData', target: 0 });
  });
});

describe('rentalReserveAfterDecision: property prospect T', () => {
  it('activates for the future window within 2 years at the minimum structural T', () => {
    // age 33, next future window 35 (diff 2), loan T=705k <= cash 600k + 2*S(100k)
    const r = rentalReserveAfterDecision(policyInput({ hasRental: false }));
    expect(r).toMatchObject({ active: true, reason: 'prospect', target: 705_000, term: 30, nextReviewAge: 35 });
  });

  it('does not count a just-completed review year as the next window (diff 0 trap)', () => {
    const r = rentalReserveAfterDecision(policyInput({ age: 35, hasRental: false }));
    expect(r).toMatchObject({ active: false, reason: 'outsideWindow', target: 0, nextReviewAge: 40 });
  });

  it('anticipates a window that clears buy-age and sale cooldown by that window', () => {
    // Age 27 -> future 28 (buy age reached); sale at 32, age 33 -> window 35 clears cooldown.
    expect(rentalReserveAfterDecision(policyInput({ age: 27, reviewOffset: 3, hasRental: false })))
      .toMatchObject({ active: true, reason: 'prospect', nextReviewAge: 28 });
    expect(rentalReserveAfterDecision(policyInput({ age: 33, lastSaleAge: 32, hasRental: false })))
      .toMatchObject({ active: true, reason: 'prospect', nextReviewAge: 35 });
    // Sale at 34, age 34 -> window 35 still cooldown, next eligible 40 is >2y away.
    expect(rentalReserveAfterDecision(policyInput({ age: 34, lastSaleAge: 34, hasRental: false })))
      .toMatchObject({ active: false, reason: 'outsideWindow', target: 0, nextReviewAge: 40 });
  });

  it('feasibility is T <= current cash + 2*S only: stock wealth in net worth does not help', () => {
    // S = 0 (C=320k-16k), loan T = 400k+16k+65k+20k = 501k... use cash candidate-independent min:
    // with C=304k, S=0, loan T=809k > cash 600k despite huge net worth.
    const r = rentalReserveAfterDecision(policyInput({
      hasRental: false, actualCons: 304_000, netWorth: 100_000_000,
    }));
    expect(r).toMatchObject({ active: false, reason: 'infeasible', target: 0 });
    expect(r.candidateTarget).toBe(809_000);
  });

  it('is property-only and inactive when not in auto mode', () => {
    expect(rentalReserveAfterDecision(policyInput({ preference: 'opportunity', hasRental: false })))
      .toMatchObject({ active: false, reason: 'notProperty', target: 0 });
    expect(rentalReserveAfterDecision(policyInput({ preference: 'none', hasRental: false })))
      .toMatchObject({ active: false, reason: 'notProperty', target: 0 });
    expect(rentalReserveAfterDecision(policyInput({ mode: 'paused', hasRental: false })))
      .toMatchObject({ active: false, reason: 'paused', target: 0 });
    expect(rentalReserveAfterDecision(policyInput({ mode: 'manual', hasRental: false })))
      .toMatchObject({ active: false, reason: 'manualLocked', target: 0 });
  });
});

const pf = (over: Partial<Portfolio> = {}): Portfolio => ({
  hold: {}, basis: {}, target: {}, rebalance: true, levBase: 'eqHome', levK: 2, ...over,
});

describe('capRentalReservePurchases (per-sleeve, no extra sales)', () => {
  it('withholds only the incremental purchase; cash and basis are conserved exactly', () => {
    const prev = pf({ hold: { eqWorld: 80 }, basis: { eqWorld: 80 } });
    const baseline = pf({ hold: { eqWorld: 100 }, basis: { eqWorld: 100 } });
    const r = capRentalReservePurchases({ prev, baseline, cashBefore: 50, cashAfter: 30, reserveTarget: 60 });
    // U=130, T=60 -> allowed = max(min(80,100),70)=80; foregone 20 returns to cash.
    expect(r.withheld).toBeCloseTo(20, 9);
    expect(r.p.hold.eqWorld).toBeCloseTo(80, 9);
    expect(r.p.basis.eqWorld).toBeCloseTo(80, 9); // baseline basis 100 - exact foregone 20
    expect(r.cash).toBeCloseTo(50, 9);
    expect(50 + 80).toBeCloseTo(r.cash + (r.p.hold.eqWorld ?? 0), 9); // cashBefore+prev == cashAfterFinal+final
    expect(baseline.hold.eqWorld).toBe(100); // pure: baseline untouched
  });

  it('preserves a baseline mandatory sale in one sleeve while capping a purchase in another', () => {
    const prev = pf({ hold: { eqWorld: 100, gold: 0 }, basis: { eqWorld: 90, gold: 0 } });
    const baseline = pf({ hold: { eqWorld: 50, gold: 120 }, basis: { eqWorld: 45, gold: 120 } });
    const r = capRentalReservePurchases({ prev, baseline, cashBefore: 100, cashAfter: 30, reserveTarget: 150 });
    // now=100 base=170 U=200 allowed=max(100,50)=100 reduction70, all from gold increment.
    expect(r.p.hold.eqWorld).toBe(50); // baseline sale preserved exactly, no extra sale
    expect(r.p.basis.eqWorld).toBe(45);
    expect(r.p.hold.gold).toBeCloseTo(50, 9);
    expect(r.p.basis.gold).toBeCloseTo(50, 9); // 120 - foregone 70
    expect(r.withheld).toBeCloseTo(70, 9);
    expect(r.cash).toBeCloseTo(100, 9);
    expect(100 + 100).toBeCloseTo(r.cash + investedValue(r.p), 9);
  });

  it('scales multiple incremental purchases proportionally and never below min(old, baseline)', () => {
    const prev = pf({ hold: { eqWorld: 0, gold: 0 }, basis: { eqWorld: 0, gold: 0 } });
    const baseline = pf({ hold: { eqWorld: 60, gold: 40 }, basis: { eqWorld: 60, gold: 40 } });
    const r = capRentalReservePurchases({ prev, baseline, cashBefore: 100, cashAfter: 0, reserveTarget: 80 });
    expect(r.p.hold.eqWorld).toBeCloseTo(12, 9);
    expect(r.p.hold.gold).toBeCloseTo(8, 9);
    expect(r.p.basis.eqWorld).toBeCloseTo(12, 9);
    expect(r.p.basis.gold).toBeCloseTo(8, 9);
    expect(r.withheld).toBeCloseTo(80, 9);
    expect(r.cash).toBeCloseTo(80, 9);
  });

  it('leaves a net-sale baseline untouched even with a huge reserve target', () => {
    const prev = pf({ hold: { eqWorld: 100 }, basis: { eqWorld: 100 } });
    const baseline = pf({ hold: { eqWorld: 50 }, basis: { eqWorld: 50 } });
    const r = capRentalReservePurchases({ prev, baseline, cashBefore: 0, cashAfter: 50, reserveTarget: 1_000_000 });
    expect(r.withheld).toBe(0);
    expect(r.p.hold.eqWorld).toBe(50);
    expect(r.cash).toBe(50);
  });

  it('leaves frozen sleeves untouched and excludes them from the pooled cap', () => {
    const prev = pf({ hold: { eqWorld: 50, gold: 50 }, basis: { eqWorld: 50, gold: 50 } });
    const baseline = pf({ hold: { eqWorld: 50, gold: 100 }, basis: { eqWorld: 50, gold: 100 } });
    const r = capRentalReservePurchases({
      prev, baseline, cashBefore: 100, cashAfter: 50, reserveTarget: 120,
      frozenAssets: new Set(['eqWorld']),
    });
    // Pooled (gold only): now50 base100 U=150 allowed=max(50,30)=50 -> gold back to 50.
    expect(r.p.hold.eqWorld).toBe(50);
    expect(r.p.basis.eqWorld).toBe(50);
    expect(r.p.hold.gold).toBeCloseTo(50, 9);
    expect(r.withheld).toBeCloseTo(50, 9);
    expect(r.cash).toBeCloseTo(100, 9);
    expect(100 + 100).toBeCloseTo(r.cash + investedValue(r.p), 9);
  });

  it('skips entirely on deficit, leverage, or invalid/non-positive reserve', () => {
    const prev = pf({ hold: { eqWorld: 10 }, basis: { eqWorld: 10 } });
    const baseline = pf({ hold: { eqWorld: 90 }, basis: { eqWorld: 90 } });
    for (const args of [
      { cashBefore: -5, cashAfter: 0, reserveTarget: 500 },
      { cashBefore: 100, cashAfter: -1, reserveTarget: 500 },
      { cashBefore: 100, cashAfter: 10, reserveTarget: 0 },
      { cashBefore: 100, cashAfter: 10, reserveTarget: NaN },
    ]) {
      const r = capRentalReservePurchases({ prev, baseline, ...args });
      expect(r.withheld).toBe(0);
      expect(r.p.hold.eqWorld).toBe(90);
      expect(r.cash).toBe(args.cashAfter);
    }
    const levPrev = pf({ hold: { eqWorld: 10 }, basis: { eqWorld: 10 }, lev: { A: 200, L: 100 } });
    const levBase = pf({ hold: { eqWorld: 90 }, basis: { eqWorld: 90 }, lev: { A: 200, L: 100 } });
    const r = capRentalReservePurchases({ prev: levPrev, baseline: levBase, cashBefore: 100, cashAfter: 10, reserveTarget: 500 });
    expect(r.withheld).toBe(0);
    expect(r.p.hold.eqWorld).toBe(90);
    expect(r.p.lev).toEqual({ A: 200, L: 100 });
  });
});

// ---------- Engine integration (paired auto vs rental-manual-lock controls) ----------
function adultAt(targetAge: number): LifeState {
  for (let i = 0; i < 24; i++) {
    const cfg: LifeConfig = {
      seed: 'auto-rental-control-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
      constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } },
    };
    let b = newLife(data, cfg);
    if ('infeasible' in b) continue;
    while (!b.death && b.age < targetAge) b = advanceYear(data, b);
    if (!b.death && !advanceYear(data, advanceYear(data, b)).death) {
      return { ...b, econ: { ...b.econ, cash: 2e6, employed: true, incomeReal: 5e5 } };
    }
  }
  throw new Error('expected durable fixture');
}

const lifeKey = (s: LifeState, key: string, value: string) => applyAction(data, s, { t: 'life', age: s.age, key, value });
function readyInvest(s: LifeState): LifeState {
  let x = lifeKey(s, 'autoPlan', 'on');
  x = lifeKey(x, 'autoHouse', 'off');
  x = lifeKey(x, 'autoLifestyle', 'off');
  x = lifeKey(x, 'autoInvest', 'on');
  x = lifeKey(x, AUTO_RENTAL_LIFE_KEYS.optIn, AUTO_RENTAL_OPT_IN_VALUE);
  x = lifeKey(x, AUTO_RENTAL_LIFE_KEYS.preference, 'property');
  return x;
}
const lockRental = (s: LifeState) => lifeKey(s, AUTO_RENTAL_LIFE_KEYS.manualLock, 'on');
const reserveFlags = (s: LifeState) => ({
  target: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReserveTarget],
  reason: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReserveReason],
  withheld: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReserveWithheld],
  nextReviewAge: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagNextReviewAge],
  reasonYear: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReason],
});

/** Paired invariant: capping only withholds purchases, so auto <= baseline per sleeve and wealth is conserved. */
function expectCappedPair(auto: LifeState, baseline: LifeState) {
  const assets = new Set<PriceAssetKey>([
    ...Object.keys(auto.portfolio.hold), ...Object.keys(baseline.portfolio.hold),
  ] as PriceAssetKey[]);
  for (const a of assets) {
    expect(auto.portfolio.hold[a] ?? 0).toBeLessThanOrEqual((baseline.portfolio.hold[a] ?? 0) + 1e-6);
  }
  expect(auto.econ.cash + investedValue(auto.portfolio))
    .toBeCloseTo(baseline.econ.cash + investedValue(baseline.portfolio), 6);
  const withheld = baseline.econ.cash ? (auto.econ.cash - baseline.econ.cash) : 0;
  expect(Number(reserveFlags(auto).withheld)).toBeCloseTo(withheld, 6);
  expect(Number(reserveFlags(auto).withheld)).toBeGreaterThanOrEqual(0);
}
type PriceAssetKey = keyof Portfolio['hold'];

function bigRentalOwned(s: LifeState): LifeState {
  const rental: Rental = {
    country: s.cur, value: 3_000_000, boughtYear: s.born.year + s.age - 1,
    grossRent: 3_000_000 * RENTAL.grossYield, balance: 0, rate: 0, payment: 0, termLeft: 0, missed: 0, vacant: false,
  };
  return {
    ...s, rental,
    econ: { ...s.econ, cash: 10_000 },
    portfolio: { ...s.portfolio, hold: { eqWorld: 40_000, gold: 40_000 }, basis: { eqWorld: 40_000, gold: 40_000 }, target: {}, rebalance: true },
  };
}

describe('engine: holding floor suppresses only new purchases (paired vs rental-locked baseline)', () => {
  it('withholds purchases, preserves baseline sales per sleeve, flags B target/reason/withheld', () => {
    const base = bigRentalOwned(readyInvest(adultAt(35)));
    const auto = advanceYear(data, base);
    const baseline = advanceYear(data, lockRental(base));
    expect(auto.rental).toBeDefined();
    expect(baseline.rental).toBeDefined();
    const flags = reserveFlags(auto);
    const row = auto.years.at(-1)!;
    const expectedB = row.consumption + auto.rental!.value * (RENTAL.upkeep + RENTAL.bigRepair);
    expect(flags.reason).toBe('holding');
    expect(Number(flags.target)).toBeCloseTo(expectedB, 6);
    expect(flags.nextReviewAge).toBe(-1); // held: no buy window to show
    expect(reserveFlags(baseline)).toMatchObject({ reason: 'manualLocked', target: 0, withheld: 0 });
    expectCappedPair(auto, baseline);
    expect(Number(flags.withheld)).toBeGreaterThan(0);
  });

  it('overlapping self-home counts its mortgage service once inside B (no double-use of cash)', () => {
    const s0 = adultAt(35);
    const house: LifeState['house'] = {
      value: 500_000, price0: 500_000, boughtYear: s0.born.year + s0.age - 5, balance: 100_000, termLeft: 20, missed: 0, est: false,
    };
    let x = readyInvest({ ...s0, house });
    x = bigRentalOwned(x);
    x = { ...x, house };
    const auto = advanceYear(data, x);
    const baseline = advanceYear(data, lockRental(x));
    expect(auto.house).toBeDefined();
    expect(auto.rental).toBeDefined();
    const calYear = s0.born.year + s0.age;
    const piOf = (iso: string, y: number) => seriesAt(data.country(iso as never).series.cpi, y).v;
    const mortgageRate = lendingRate(data.markets!, s0.cur, calYear, piOf).i + PARAMS.mortgageSpread.value;
    const expectedSvc = pmt(auto.house!.balance, mortgageRate, Math.max(1, auto.house!.termLeft));
    const row = auto.years.at(-1)!;
    const expectedB = row.consumption + expectedSvc
      + auto.rental!.value * (RENTAL.upkeep + RENTAL.bigRepair);
    expect(reserveFlags(auto).reason).toBe('holding');
    expect(Number(reserveFlags(auto).target)).toBeCloseTo(expectedB, 6);
    expectCappedPair(auto, baseline);
    // Row identity still holds with both properties counted once.
    expect(row.netWorth).toBeCloseTo(row.cash + row.invested + row.houseEquity + row.rentalEquity! - row.debt, 6);
  });

  it('leveraged pre-position: cap is skipped entirely and the normal baseline is preserved', () => {
    let x = bigRentalOwned(readyInvest(adultAt(35)));
    x = {
      ...x,
      portfolio: {
        ...x.portfolio, hold: { eqWorld: 20_000 }, basis: { eqWorld: 20_000 },
        lev: { A: 100_000, L: 10_000 },
      },
      econ: { ...x.econ, cash: 200_000 },
    };
    const auto = advanceYear(data, x);
    const baseline = advanceYear(data, lockRental(x));
    expect(reserveFlags(auto).withheld).toBe(0);
    expect(auto.econ.cash).toBeCloseTo(baseline.econ.cash, 6);
    expect(investedValue(auto.portfolio)).toBeCloseTo(investedValue(baseline.portfolio), 6);
    expect(auto.portfolio.hold).toEqual(baseline.portfolio.hold);
  });

  it('manual investment (autoInvestManual) is never capped: identical to the rental-locked baseline', () => {
    let x = bigRentalOwned(readyInvest(adultAt(35)));
    x = lifeKey(x, 'autoInvestManual', 'on');
    x = {
      ...x,
      portfolio: { ...x.portfolio, target: { eqWorld: 0.8 }, rebalance: true },
      econ: { ...x.econ, cash: 200_000 },
    };
    const auto = advanceYear(data, x);
    const baseline = advanceYear(data, lockRental(x));
    // Reserve target is still reported for research, but nothing is withheld from a manual plan.
    expect(reserveFlags(auto).reason).toBe('holding');
    expect(Number(reserveFlags(auto).target)).toBeGreaterThan(0);
    expect(reserveFlags(auto).withheld).toBe(0);
    expect(auto.econ.cash).toBeCloseTo(baseline.econ.cash, 6);
    expect(auto.portfolio.hold).toEqual(baseline.portfolio.hold);
  });

  it('paused / module-off rental modes report an inactive reserve and do not cap the new auto plan', () => {
    const base = bigRentalOwned(readyInvest(adultAt(35)));
    const locked = advanceYear(data, lockRental(base));
    const moduleOff = advanceYear(data, lifeKey(base, AUTO_RENTAL_LIFE_KEYS.module, 'off'));
    expect(reserveFlags(moduleOff)).toMatchObject({ reason: 'optedOut', target: 0, withheld: 0 });
    // Both inactive variants run the same normal new-auto-invest baseline as the locked control.
    expect(moduleOff.econ.cash).toBeCloseTo(locked.econ.cash, 6);
    expect(moduleOff.portfolio.hold).toEqual(locked.portfolio.hold);

    const globalOff = advanceYear(data, lifeKey(base, 'autoPlan', 'off'));
    expect(reserveFlags(globalOff)).toMatchObject({ reason: 'paused', target: 0, withheld: 0 });
  });
});

describe('engine: property prospect floor', () => {
  it('age 33 -> flags the 35 window, target T, and withholds only to reach it (paired baseline)', () => {
    const s0 = adultAt(33);
    const house: LifeState['house'] = {
      value: 1_000_000, price0: 1_000_000, boughtYear: s0.born.year + s0.age - 5, balance: 0, termLeft: 0, missed: 0, est: false,
    };
    const x = readyInvest({ ...s0, house, econ: { ...s0.econ, cash: 80_000 } });
    const auto = advanceYear(data, x);
    const baseline = advanceYear(data, lockRental(x));
    expect(auto.rental).toBeUndefined();
    const flags = reserveFlags(auto);
    const row = auto.years.at(-1)!;
    const q30 = rentalQuote(data, x, 30);
    const expectedT = q30.down + row.consumption + q30.price * (RENTAL.upkeep + RENTAL.bigRepair) + q30.pmt;
    // Current-year gates are reported before the window in chooseAutoRental (cashReserve
    // here); the NEXT opportunity is still the future 35 window, not the current year.
    expect(flags.reasonYear).toBe('cashReserve');
    expect(flags.nextReviewAge).toBe(35);
    if (Number(flags.target) > 0) {
      expect(flags.reason).toBe('prospect');
      expect(Number(flags.target)).toBeCloseTo(expectedT, 6);
      expectCappedPair(auto, baseline);
    } else {
      // Feasibility is data-dependent; inactive must still match the locked baseline exactly.
      expect(flags.reason).toBe('infeasible');
      expect(auto.econ.cash).toBeCloseTo(baseline.econ.cash, 6);
      expect(auto.portfolio.hold).toEqual(baseline.portfolio.hold);
      void expectedT;
    }
  });

  it('stock wealth alone does not make the prospect feasible and triggers no sale or cap', () => {
    const s0 = adultAt(33);
    // Large stock position inside net worth, tiny cash: T > cash + 2*S must stay infeasible.
    const x = readyInvest({
      ...s0,
      econ: { ...s0.econ, cash: 1_000 },
      portfolio: { ...s0.portfolio, hold: { eqWorld: 500_000 }, basis: { eqWorld: 500_000 }, target: {}, rebalance: true },
    });
    const auto = advanceYear(data, x);
    const baseline = advanceYear(data, lockRental(x));
    const flags = reserveFlags(auto);
    expect(flags.target).toBe(0);
    expect(flags.withheld).toBe(0);
    expect(['infeasible', 'ineligible']).toContain(flags.reason);
    expect(auto.econ.cash).toBeCloseTo(baseline.econ.cash, 6);
    expect(auto.portfolio.hold).toEqual(baseline.portfolio.hold);
    expect(Number(flags.withheld)).toBe(0);
  });

  it('a completed review year distinguishes the current reason from the next future window', () => {
    const s0 = adultAt(35);
    const x = readyInvest({ ...s0, econ: { ...s0.econ, cash: 20_000 } });
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    const flags = reserveFlags(out);
    // Current-year decision reason stays cashReserve/netWorth-gated; next opportunity is the
    // future 40 window (or none), never the just-completed 35.
    expect(flags.reasonYear).not.toBe('ok');
    expect(flags.nextReviewAge).toBe(40);
    expect(flags.target).toBe(0);
    expect(flags.reason).toBe('outsideWindow');
  });

  it('writes no reserve diagnostics for lives that never opted in (legacy exact)', () => {
    const s = adultAt(35);
    const out = advanceYear(data, s);
    expect(Object.keys(out.flags).filter((k) => k.startsWith('autoRental'))).toEqual([]);
    expect(out.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReserveTarget]).toBeUndefined();
  });
});
