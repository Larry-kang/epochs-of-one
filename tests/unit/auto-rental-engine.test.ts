// Task 2b (Issue #52): year-end automatic rental trades in advanceYear.
// Active only after explicit opt-in; manual behaviour and unopted lives stay legacy-exact.
import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import {
  AUTO_RENTAL_FLAGS,
  AUTO_RENTAL_LIFE_KEYS,
  AUTO_RENTAL_OPT_IN_VALUE,
  AUTO_RENTAL_YEAR_END_FLAGS,
  advanceYear,
  applyAction,
  newLife,
  readAutoRentalState,
  rentalQuote,
  type LifeConfig,
} from '../../src/engine/life/sim.ts';
import { RENTAL, rentalSale, type Rental } from '../../src/engine/finance/rental.ts';
import { pmt } from '../../src/engine/finance/credit.ts';
import { lendingRate } from '../../src/engine/finance/returns.ts';
import { seriesAt } from '../../src/engine/data/types.ts';
import { PARAMS } from '../../src/engine/params.ts';
import type { LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();

// Durable employed adult fixture (same seed family as the manual/control tests).
// Seed auto-rental-control-0: rentalProfile offset 0, so age 35 is a review window;
// with preference 'property' the deterministic roll passes and the cash candidate passes.
let cachedBase: LifeState | undefined;
function baseAdult(): LifeState {
  if (!cachedBase) {
    for (let i = 0; i < 24; i++) {
      const cfg: LifeConfig = {
        seed: 'auto-rental-control-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
        constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } },
      };
      let b = newLife(data, cfg);
      if ('infeasible' in b) continue;
      while (!b.death && b.age < 35) b = advanceYear(data, b);
      if (!b.death && !advanceYear(data, advanceYear(data, b)).death) {
        cachedBase = { ...b, econ: { ...b.econ, cash: 2e6, employed: true, incomeReal: 5e5 } };
        break;
      }
    }
  }
  if (!cachedBase) throw new Error('expected durable fixture');
  return structuredClone(cachedBase);
}

const life = (s: LifeState, key: string, value: string) => applyAction(data, s, { t: 'life', age: s.age, key, value });
const optIn = (s: LifeState) => life(s, AUTO_RENTAL_LIFE_KEYS.optIn, AUTO_RENTAL_OPT_IN_VALUE);
const setModule = (s: LifeState, on: boolean) => life(s, AUTO_RENTAL_LIFE_KEYS.module, on ? 'on' : 'off');
const setPreference = (s: LifeState, p: string) => life(s, AUTO_RENTAL_LIFE_KEYS.preference, p);
const handBack = (s: LifeState) => life(s, AUTO_RENTAL_LIFE_KEYS.handBack, 'on');
const buyRental = (s: LifeState, term: 0 | 30 = 0) => applyAction(data, s, { t: 'buyRental', age: s.age, term });
const sellRental = (s: LifeState) => applyAction(data, s, { t: 'sellRental', age: s.age });
const autoRentalFlagKeys = (s: LifeState) => Object.keys(s.flags).filter((k) => k.startsWith('autoRental'));
const autoEvents = (s: LifeState, id: string) => s.events.filter((e) => e.id === id);
const diag = (s: LifeState) => ({
  reason: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReason],
  mode: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagMode],
  action: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagAction],
  term: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagTerm],
  nextReviewAge: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagNextReviewAge],
  price: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagPrice],
  down: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagDown],
  cashAfter: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagCashAfter],
  expectedCF: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagExpectedCF],
  stressBuffer: s.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagStressBuffer],
});

/** Opted-in, property preference, global auto on; competing auto modules off to isolate the rental trade. */
function readyAuto(s: LifeState = baseAdult()): LifeState {
  let x = life(s, 'autoPlan', 'on');
  x = life(x, 'autoHouse', 'off');
  x = life(x, 'autoLifestyle', 'off');
  x = life(x, 'autoInvest', 'off');
  x = optIn(x);
  x = setPreference(x, 'property');
  return x;
}
function moduleOffControl(s: LifeState): LifeState {
  return advanceYear(data, setModule(s, false));
}
function buyOutcome(mult = 1) {
  const base = baseAdult();
  const rich = mult === 1 ? base : { ...base, career: { ...base.career, mult } };
  const s = readyAuto(rich);
  const control = moduleOffControl(s);
  const bought = advanceYear(data, s);
  return { s, control, bought };
}
/** Owned rental with depleted cash, as if bought last year (no same-age manual trade). */
function stressedOwned(): LifeState {
  let x = readyAuto();
  const q = rentalQuote(data, x, 0);
  const rental: Rental = {
    country: x.cur, value: q.price, boughtYear: x.born.year + x.age - 1,
    grossRent: q.price * RENTAL.grossYield, balance: 0, rate: 0, payment: 0, termLeft: 0, missed: 0, vacant: false,
  };
  x = {
    ...x, rental, econ: { ...x.econ, cash: -50_000 },
    events: [...x.events, { age: x.age - 1, id: 'rentalBought', vars: { amount: Math.round(q.down) } }],
  };
  return x;
}

describe('rentalQuote overrides (manual calls unchanged)', () => {
  it('defaults use previous-year consumption and loan service exactly as before', () => {
    const s = baseAdult();
    const plain = rentalQuote(data, s, 30);
    const emptyOverride = rentalQuote(data, s, 30, {});
    expect(emptyOverride).toEqual(plain);
    const prevCons = s.years.at(-1)!.consumption;
    expect(plain.reserve).toBeCloseTo(Math.max(0, prevCons + plain.pmt) * RENTAL.reserveFraction, 9);
    expect(plain).toMatchObject({ ok: true, price: 146_510, down: 58_604, loan: 87_906 });
    expect(plain.rate).toBeCloseTo(0.1254347, 7);
    expect(plain.pmt).toBeCloseTo(11_354.216844514845, 6);
  });

  it('consumption / existing-service / working-income overrides drive reserve and DSR reasons', () => {
    const s = baseAdult();
    const consDefault = rentalQuote(data, s, 0);
    const consHuge = rentalQuote(data, s, 0, { consumption: 10_000_000 });
    expect(consHuge.why).toBe('reserve');
    expect(consHuge.reserve).toBeCloseTo(10_000_000 * RENTAL.reserveFraction, 6);
    expect(consDefault.reserve).toBeLessThan(consHuge.reserve);

    const base30 = rentalQuote(data, s, 30);
    const dsrBlocked = rentalQuote(data, s, 30, { existingService: 1_000_000, workingIncome: 1_000_000 });
    // existing 1,000,000 exceeds the 40% quote DSR proxy on 1,000,000 working income.
    expect(dsrBlocked.why).toBe('dsr');
    const noIncome = rentalQuote(data, s, 30, { workingIncome: 0 });
    expect(noIncome.why).toBe('noincome');
    const custom = rentalQuote(data, s, 30, { consumption: 100_000, existingService: 50_000, workingIncome: 2_000_000 });
    expect(custom.ok).toBe(true);
    expect(custom.reserve).toBeCloseTo((100_000 + 50_000 + base30.pmt) * RENTAL.reserveFraction, 6);
  });
});

describe('year-end auto buy (opt-in only)', () => {
  it('buys the identical manual ledger at year-end: equity in, no current rent, one event, paired cash delta', () => {
    const { s, control, bought } = buyOutcome();
    const q0 = rentalQuote(data, s, 0);
    expect(q0.ok).toBe(true);
    expect(control.rental).toBeUndefined();
    expect(bought.rental).toEqual({
      country: s.cur, value: q0.price, boughtYear: s.born.year + s.age,
      grossRent: q0.price * RENTAL.grossYield, balance: q0.loan, rate: q0.rate,
      payment: q0.pmt, termLeft: 0, missed: 0, vacant: false,
    });
    // Paired control differs only by the rental purchase.
    expect(bought.econ.cash).toBeCloseTo(control.econ.cash - q0.down, 6);
    const row = bought.years.at(-1)!;
    const crow = control.years.at(-1)!;
    expect(row.rentalEquity).toBeCloseTo(q0.price, 6);
    expect(row).not.toHaveProperty('rentalIncome');
    expect(row).not.toHaveProperty('rentalCost');
    expect(row).not.toHaveProperty('rentalCashflow');
    expect(crow).not.toHaveProperty('rentalEquity');
    expect(row.netWorth).toBeCloseTo(row.cash + row.invested + row.houseEquity + row.rentalEquity! - row.debt, 6);
    expect(row.netWorth).toBeCloseTo(crow.netWorth, 6);
    expect(row.consumption).toBeCloseTo(crow.consumption, 9);
    expect(row.income).toBeCloseTo(crow.income, 9);

    const buys = autoEvents(bought, 'autoRentalBuy');
    expect(buys).toHaveLength(1);
    expect(buys[0]).toEqual({
      age: s.age, id: 'autoRentalBuy',
      vars: { amount: Math.round(q0.down), price: Math.round(q0.price), term: 0, cash: Math.round(bought.econ.cash), reason: 'ok' },
    });
    expect(row.eventIds).toContain('autoRentalBuy');
    // Task 3: diagNextReviewAge is the next FUTURE eligible window after this year’s
    // completed decision; a just-bought (held) rental reports -1 (none), not s.age.
    expect(diag(bought)).toMatchObject({ reason: 'ok', mode: 'auto', action: 'buy', term: 0, nextReviewAge: -1 });
    expect(diag(bought).price).toBeCloseTo(q0.price, 6);
    expect(diag(bought).down).toBeCloseTo(q0.down, 6);
    expect(readAutoRentalState(bought)).toMatchObject({ optedIn: true, mode: 'auto', lockedByPlayer: false });
  });

  it('is deterministic on replay and never duplicates the ledger or event', () => {
    const { s, bought } = buyOutcome();
    const replay = advanceYear(data, s);
    expect(replay).toEqual(bought);
    expect(autoEvents(replay, 'autoRentalBuy')).toHaveLength(1);
    expect(replay.years).toHaveLength(s.years.length + 1);
    expect(replay.rental).toEqual(bought.rental);
  });

  it('starts rent and operating cost only the following year', () => {
    const { bought } = buyOutcome();
    const next = advanceYear(data, bought);
    const row = next.years.at(-1)!;
    expect(row).toHaveProperty('rentalIncome');
    expect(row).toHaveProperty('rentalCost');
    expect(row.rentalCost!).toBeGreaterThan(0);
    const months = next.rental!.lastOccupiedMonths!;
    expect(months).toBeGreaterThanOrEqual(0);
    expect(row.rentalIncome).toBeCloseTo(next.rental!.grossRent * months / 12, 6);
    expect(row.rentalCashflow).toBeCloseTo(row.rentalIncome! - row.rentalCost!, 6);
    expect(row.rentalEquity).toBeCloseTo(next.rental!.value - next.rental!.balance, 6);
  });

  it('buys with a 30-year loan when income makes the loan candidate the preferred passing route', () => {
    const { s, control, bought } = buyOutcome(20);
    const q30 = rentalQuote(data, s, 30);
    expect(q30.ok).toBe(true);
    expect(bought.rental).toMatchObject({
      value: q30.price, boughtYear: s.born.year + s.age, balance: q30.loan,
      rate: q30.rate, payment: q30.pmt, termLeft: 30, missed: 0, vacant: false,
    });
    expect(bought.econ.cash).toBeCloseTo(control.econ.cash - q30.down, 6);
    const row = bought.years.at(-1)!;
    expect(row.rentalEquity).toBeCloseTo(q30.down, 6);
    expect(row).not.toHaveProperty('rentalIncome');
    expect(autoEvents(bought, 'autoRentalBuy')[0]?.vars).toMatchObject({
      amount: Math.round(q30.down), price: Math.round(q30.price), term: 30, reason: 'ok',
    });
    expect(diag(bought)).toMatchObject({ reason: 'ok', action: 'buy', term: 30 });
  });

  it('never buys without explicit opt-in, even with global auto on', () => {
    let x = life(baseAdult(), 'autoPlan', 'on');
    x = life(x, 'autoHouse', 'off');
    x = life(x, 'autoLifestyle', 'off');
    x = life(x, 'autoInvest', 'off');
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(autoRentalFlagKeys(out)).toEqual([]);
    expect(out.flags[AUTO_RENTAL_YEAR_END_FLAGS.diagReason]).toBeUndefined();
    expect(readAutoRentalState(out).mode).toBe('off');
  });

  it('counts existing self-home mortgage service once in the stress buffer', () => {
    const s0 = baseAdult();
    const house = { value: 200_000, price0: 200_000, boughtYear: s0.born.year + s0.age - 5, balance: 100_000, termLeft: 20, missed: 0, est: false };
    const x = readyAuto({ ...s0, house });
    const control = moduleOffControl(x);
    const bought = advanceYear(data, x);
    expect(bought.rental).toBeDefined();
    expect(bought.rental?.termLeft).toBe(0);
    const calYear = s0.born.year + s0.age;
    const piOf = (iso: string, y: number) => seriesAt(data.country(iso as never).series.cpi, y).v;
    const mortgageRate = lendingRate(data.markets!, s0.cur, calYear, piOf).i + PARAMS.mortgageSpread.value;
    const expectedSvc = pmt(control.house!.balance, mortgageRate, Math.max(1, control.house!.termLeft));
    const row = bought.years.at(-1)!;
    const q0 = rentalQuote(data, x, 0);
    const expectedBuffer = row.consumption + expectedSvc + q0.price * (RENTAL.upkeep + RENTAL.bigRepair);
    expect(diag(bought).stressBuffer).toBeCloseTo(expectedBuffer, 6);
  });

  it('blocks the buy when recurring work income collapses after pension/annuity and tax (gross/net proxy)', () => {
    let x = readyAuto();
    x = { ...x, econ: { ...x.econ, cash: 2e6, annuity: 200_000 } };
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'eligibility', action: 'hold', mode: 'auto' });
  });
});

describe('toggles, preference and window diagnostics (no events for holds)', () => {
  it('module off, global off and manual lock each hold with their diagnostic reason', () => {
    const s = readyAuto();
    const variants: Array<[LifeState, string, string]> = [
      [setModule(s, false), 'off', 'optedOut'],
      [life(s, 'autoPlan', 'off'), 'paused', 'paused'],
      [life(s, AUTO_RENTAL_LIFE_KEYS.manualLock, 'on'), 'manual', 'manualLocked'],
    ];
    for (const [variant, mode, reason] of variants) {
      const out = advanceYear(data, variant);
      expect(out.rental).toBeUndefined();
      expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
      expect(autoEvents(out, 'autoRentalSell')).toHaveLength(0);
      expect(diag(out)).toMatchObject({ reason, mode, action: 'hold' });
      expect(out.years.at(-1)!.eventIds).not.toContain('autoRentalBuy');
    }
  });

  it('preference none, a failed preference roll, and outside the review window hold diagnostically', () => {
    const s = readyAuto();
    const none = advanceYear(data, setPreference(s, 'none'));
    expect(none.rental).toBeUndefined();
    // Task 3: current-year reason is noPreference; next opportunity is the future window.
    expect(diag(none)).toMatchObject({ reason: 'noPreference', action: 'hold', nextReviewAge: s.age + 5 });
    expect(autoEvents(none, 'autoRentalBuy')).toHaveLength(0);

    const rolled = advanceYear(data, setPreference(s, 'opportunity'));
    expect(rolled.rental).toBeUndefined();
    expect(diag(rolled)).toMatchObject({ reason: 'preferenceRoll', action: 'hold' });

    const shifted: LifeState = { ...s, flags: { ...s.flags, [AUTO_RENTAL_FLAGS.reviewOffset]: 1 } };
    const outside = advanceYear(data, shifted);
    expect(outside.rental).toBeUndefined();
    expect(diag(outside)).toMatchObject({ reason: 'outsideReviewWindow', action: 'hold', nextReviewAge: s.age + 1 });
    expect(autoEvents(outside, 'autoRentalBuy')).toHaveLength(0);
  });
});

describe('same-age manual trades block auto trades', () => {
  it('opted manual buy+sell then handback at this age: no year-end buy', () => {
    let x = readyAuto();
    x = buyRental(x, 0);
    expect(x.rental).toBeDefined();
    expect(readAutoRentalState(x).lockedByPlayer).toBe(true);
    x = sellRental(x);
    expect(x.rental).toBeUndefined();
    expect(x.flags[AUTO_RENTAL_YEAR_END_FLAGS.lastSaleAge]).toBe(x.age);
    x = handBack(x);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'auto', lockedByPlayer: false });
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'sameAgeTrade', action: 'hold', mode: 'auto' });
  });

  it('manual trades before opt-in at this age still block after opt-in and handback', () => {
    let x = baseAdult();
    x = buyRental(x, 0);
    x = sellRental(x);
    expect(autoRentalFlagKeys(x)).toEqual([]);
    x = life(x, 'autoPlan', 'on');
    x = life(x, 'autoHouse', 'off');
    x = life(x, 'autoLifestyle', 'off');
    x = life(x, 'autoInvest', 'off');
    x = optIn(x);
    x = setPreference(x, 'property');
    x = handBack(x);
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'sameAgeTrade', action: 'hold' });
  });

  it('same-age manual buy blocks a stress sell of that rental (paired no-action state would sell)', () => {
    let x = readyAuto();
    x = buyRental(x, 0);
    x = handBack(x);
    x = { ...x, econ: { ...x.econ, cash: -50_000 } };
    const would = advanceYear(data, { ...x, actions: x.actions.filter((a) => a.t !== 'buyRental') });
    expect(would.rental).toBeUndefined();
    expect(autoEvents(would, 'autoRentalSell')).toHaveLength(1);

    const out = advanceYear(data, x);
    expect(out.rental).toBeDefined();
    expect(autoEvents(out, 'autoRentalSell')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'sameAgeTrade', action: 'hold', mode: 'auto' });
  });
});

describe('year-end stress sell', () => {
  it('sells only in active mode with positive proceeds, using the manual sale ledger', () => {
    const x = stressedOwned();
    const control = moduleOffControl(x);
    expect(control.rental).toBeDefined();
    const amount = rentalSale(control.rental!);
    expect(amount).toBeGreaterThan(0);

    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    const sells = autoEvents(out, 'autoRentalSell');
    expect(sells).toHaveLength(1);
    expect(sells[0]).toEqual({
      age: x.age, id: 'autoRentalSell',
      vars: { amount: Math.round(amount), price: Math.round(control.rental!.value), term: control.rental!.termLeft, cash: Math.round(out.econ.cash), reason: 'sell' },
    });
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(out.econ.cash).toBeCloseTo(control.econ.cash + amount, 6);
    const row = out.years.at(-1)!;
    const crow = control.years.at(-1)!;
    expect(row.rentalIncome).toBeCloseTo(crow.rentalIncome!, 9);
    expect(row.rentalCost).toBeCloseTo(crow.rentalCost!, 9);
    expect(row.rentalEquity).toBe(0);
    expect(out.flags[AUTO_RENTAL_YEAR_END_FLAGS.lastSaleAge]).toBe(x.age);
    expect(diag(out)).toMatchObject({ reason: 'sell', action: 'sell', mode: 'auto' });
    // Replay is exact: still one sale, no second ledger entry.
    expect(advanceYear(data, x)).toEqual(out);
  });

  it('does not stress-sell while module off, global off, or manually locked', () => {
    const x = stressedOwned();
    const variants: Array<[LifeState, string, string]> = [
      [setModule(x, false), 'off', 'optedOut'],
      [life(x, 'autoPlan', 'off'), 'paused', 'paused'],
      [life(x, AUTO_RENTAL_LIFE_KEYS.manualLock, 'on'), 'manual', 'manualLocked'],
    ];
    for (const [variant, mode, reason] of variants) {
      const out = advanceYear(data, variant);
      expect(out.rental).toBeDefined();
      expect(autoEvents(out, 'autoRentalSell')).toHaveLength(0);
      expect(diag(out)).toMatchObject({ reason, action: 'hold', mode });
    }
  });

  it('does not stress-sell without positive net proceeds', () => {
    let x = stressedOwned();
    x = {
      ...x,
      rental: { ...x.rental!, value: 10_000, grossRent: 600, balance: 20_000, rate: 0.1, payment: 1_000, termLeft: 30 },
    };
    const out = advanceYear(data, x);
    expect(out.rental).toBeDefined();
    expect(autoEvents(out, 'autoRentalSell')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'noPositiveProceeds', action: 'hold', mode: 'auto' });
  });
});

describe('foreclosure and sale cooldown', () => {
  function foreclosurePath(moduleOn: boolean): { pre: LifeState; one: LifeState; two: LifeState; defaultsBefore: number } {
    let x = readyAuto();
    if (!moduleOn) x = setModule(x, false);
    x = buyRental(x, 30);
    x = handBack(x);
    x = { ...x, econ: { ...x.econ, cash: 0 }, rental: { ...x.rental!, balance: 3e6, payment: 300_000 } };
    const defaultsBefore = x.credit.defaults;
    const one = advanceYear(data, x);
    const two = advanceYear(data, one);
    return { pre: x, one, two, defaultsBefore };
  }

  it('actual foreclosure in an auto year blocks a same-year auto buy and is preserved', () => {
    const { pre, one, two, defaultsBefore } = foreclosurePath(true);
    expect(one.rental?.missed).toBe(1);
    expect(two.rental).toBeUndefined();
    expect(two.events.some((e) => e.id === 'rentalForeclosure' && e.age === pre.age + 1)).toBe(true);
    expect(two.credit.defaults).toBe(defaultsBefore + 1);
    expect(two.credit.unsecuredDebt).toBeGreaterThan(0);
    expect(autoEvents(two, 'autoRentalBuy')).toHaveLength(0);
    expect(autoEvents(two, 'autoRentalSell')).toHaveLength(0);
    expect(diag(two)).toMatchObject({ reason: 'sameAgeTrade', action: 'hold', mode: 'auto' });
    expect(two.flags[AUTO_RENTAL_YEAR_END_FLAGS.lastSaleAge]).toBe(pre.age + 1);
    expect(readAutoRentalState(two)).toMatchObject({ optedIn: true });
  });

  it('forced sale while paused/module off records the sale age; resuming next year is in cooldown', () => {
    const { pre, one, two, defaultsBefore } = foreclosurePath(false);
    expect(one.rental?.missed).toBe(1);
    expect(two.rental).toBeUndefined();
    expect(two.credit.defaults).toBe(defaultsBefore + 1);
    const saleAge = pre.age + 1;
    expect(two.flags[AUTO_RENTAL_YEAR_END_FLAGS.lastSaleAge]).toBe(saleAge);
    expect(autoEvents(two, 'autoRentalBuy')).toHaveLength(0);

    const resumed = setModule(two, true);
    const out = advanceYear(data, resumed);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'cooldown', action: 'hold', mode: 'auto', nextReviewAge: saleAge + 4 });
  });

  it('a pre-opt-in manual sale still imposes cooldown after later opt-in (event history, no legacy flag)', () => {
    let x = baseAdult();
    x = buyRental(x, 0);
    x = sellRental(x);
    expect(x.rental).toBeUndefined();
    expect(autoRentalFlagKeys(x)).toEqual([]); // nothing recorded at sale time (legacy)
    x = advanceYear(data, advanceYear(data, x)); // age 37, still unopted
    expect(x.age).toBe(37);
    x = life(x, 'autoPlan', 'on');
    x = life(x, 'autoHouse', 'off');
    x = life(x, 'autoLifestyle', 'off');
    x = life(x, 'autoInvest', 'off');
    x = optIn(x);
    x = setPreference(x, 'property');
    expect(x.flags[AUTO_RENTAL_YEAR_END_FLAGS.lastSaleAge]).toBeUndefined();
    const out = advanceYear(data, x);
    expect(out.rental).toBeUndefined();
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(diag(out)).toMatchObject({ reason: 'cooldown', action: 'hold', mode: 'auto', nextReviewAge: 40 });
  });
});

describe('legacy golden (unopted lives unchanged)', () => {
  it('unopted advanceYear reproduces the pre-2b row exactly and writes no auto-rental flags', () => {
    const out = advanceYear(data, baseAdult());
    const row = out.years.at(-1)!;
    expect(row.age).toBe(35);
    expect(row.calYear).toBe(1995);
    expect(row.income).toBeCloseTo(45_154.42607567128, 6);
    expect(row.consumption).toBeCloseTo(23_073.741320461384, 6);
    expect(row.cash).toBeCloseTo(1_888_946.036252061, 6);
    expect(row.tax).toBeCloseTo(10_445.03377762362, 6);
    expect(row.eventIds).toEqual(['ch_d_overtime_yes']);
    expect(row).not.toHaveProperty('rentalEquity');
    expect(autoRentalFlagKeys(out)).toEqual([]);
    expect(autoEvents(out, 'autoRentalBuy')).toHaveLength(0);
    expect(autoEvents(out, 'autoRentalSell')).toHaveLength(0);
  });
});
