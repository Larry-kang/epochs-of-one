// Task 1 (Issue #52): pure automatic-rental policy. No engine/UI integration here.
import { describe, expect, it } from 'vitest';
import {
  applyRentalAllocationCap,
  chooseAutoRental,
  evaluateRentalCandidate,
  evaluateRentalStressSale,
  nextRentalControlState,
  nextRentalReviewAge,
  rentalControlMode,
  rentalProfile,
  rentalReserveFloor,
  type AutoRentalInput,
  type RentalQuoteCandidate,
} from '../../src/engine/life/autoRental.ts';

const cashQuote = (price = 1_000_000): RentalQuoteCandidate => ({ ok: true, price, down: price, loan: 0, rate: 0, pmt: 0 });
const loanQuote = (price = 1_000_000, pmt = 20_000, rate = 0.05): RentalQuoteCandidate =>
  ({ ok: true, price, down: price * 0.4, loan: price * 0.6, rate, pmt });

const baseInput = (over: Partial<AutoRentalInput> = {}): AutoRentalInput => ({
  age: 30, retireAge: 65, employed: true, retired: false,
  grossWorkIncome: 400_000, afterTaxWorkIncome: 320_000,
  actualCons: 200_000, nonRentalSvc: 20_000,
  cash: 2_000_000, netWorth: 4_000_000,
  unsecuredDebt: 0, dueMissed: false, creditFrozen: false, sameAgeTrade: false,
  seed: 'test-seed', preference: 'property', risk: 'low',
  quote0: cashQuote(), quote30: loanQuote(),
  mode: 'auto', reviewOffset: 0,
  ...over,
});

describe('rentalProfile', () => {
  it('is deterministic per seed with a valid preference and 5-year offset', () => {
    const a = rentalProfile('some-seed'), b = rentalProfile('some-seed');
    expect(a).toEqual(b);
    expect(['none', 'opportunity', 'property']).toContain(a.preference);
    expect(Number.isInteger(a.reviewOffset)).toBe(true);
    expect(a.reviewOffset).toBeGreaterThanOrEqual(0);
    expect(a.reviewOffset).toBeLessThanOrEqual(4);
  });
  it('keeps the 60/30/10 preference priors over many seeds', () => {
    const counts = { none: 0, opportunity: 0, property: 0 } as Record<string, number>;
    const n = 2000;
    for (let i = 0; i < n; i++) counts[rentalProfile(`profile-${i}`).preference]!++;
    expect(counts.none! / n).toBeGreaterThan(0.54);
    expect(counts.none! / n).toBeLessThan(0.66);
    expect(counts.opportunity! / n).toBeGreaterThan(0.24);
    expect(counts.opportunity! / n).toBeLessThan(0.36);
    expect(counts.property! / n).toBeGreaterThan(0.04);
    expect(counts.property! / n).toBeLessThan(0.16);
  });
});

describe('rental control state', () => {
  it('resolves off/paused/manual/auto with the manual lock taking precedence', () => {
    expect(rentalControlMode({ globalAuto: true, moduleEnabled: true, lockedByPlayer: false })).toBe('auto');
    expect(rentalControlMode({ globalAuto: false, moduleEnabled: true, lockedByPlayer: false })).toBe('paused');
    expect(rentalControlMode({ globalAuto: true, moduleEnabled: false, lockedByPlayer: false })).toBe('off');
    expect(rentalControlMode({ globalAuto: false, moduleEnabled: false, lockedByPlayer: true })).toBe('manual');
  });
  it('transitions preserve preference/offset and only lock on successful manual trades when enabled', () => {
    const s0 = { moduleEnabled: true, lockedByPlayer: false, preference: 'property' as const, reviewOffset: 2 };
    expect(nextRentalControlState(s0, 'lockByPlayer').lockedByPlayer).toBe(true);
    expect(nextRentalControlState({ ...s0, lockedByPlayer: true }, 'handBack')).toEqual(s0);
    expect(nextRentalControlState(s0, 'manualTradeSucceeded').lockedByPlayer).toBe(true);
    expect(nextRentalControlState({ ...s0, moduleEnabled: false }, 'manualTradeSucceeded').lockedByPlayer).toBe(false);
    const disabled = nextRentalControlState({ ...s0, lockedByPlayer: true }, 'disableModule');
    expect(disabled).toEqual({ moduleEnabled: false, lockedByPlayer: true, preference: 'property', reviewOffset: 2 });
    expect(nextRentalControlState({ ...s0, lockedByPlayer: true }, 'enableModule').lockedByPlayer).toBe(true);
    expect(s0.lockedByPlayer).toBe(false); // pure: input untouched
  });
});

describe('evaluateRentalCandidate', () => {
  it('passes a sound cash candidate and reports derived values', () => {
    const r = evaluateRentalCandidate(baseInput(), cashQuote());
    expect(r).toMatchObject({ ok: true, structuralEligible: true, reason: 'ok', term: 0 });
    expect(r.expectedCF).toBeCloseTo(32_929.575, 6);
    expect(r.surplus).toBe(100_000);
    expect(r.maxLoss).toBeCloseTo(6_400, 6); // min(2% of 320k, 25% of 100k)
    expect(r.stressBuffer).toBe(285_000); // 200k + 20k + 6.5% of 1m
    expect(r.T).toBe(1_285_000);
  });
  it('passes a sound loan candidate', () => {
    const r = evaluateRentalCandidate(baseInput(), loanQuote());
    expect(r).toMatchObject({ ok: true, structuralEligible: true, reason: 'ok', term: 30 });
    expect(r.expectedCF).toBeCloseTo(12_929.575, 6);
    expect(r.stressBuffer).toBe(305_000);
    expect(r.T).toBe(705_000);
  });
  it('enforces the exact 2% after-tax income loss boundary', () => {
    const cf0 = 1_000_000 * 0.06 * 10.385915 / 12 - 1_000_000 * (0.015 + 0.08 * 0.05);
    const atLimit = evaluateRentalCandidate(baseInput(), loanQuote(1_000_000, cf0 + 6_400));
    expect(atLimit.maxLoss).toBeCloseTo(6_400, 6);
    expect(atLimit.expectedCF).toBeCloseTo(-6_400, 6);
    expect(atLimit.ok).toBe(true);
    const over = evaluateRentalCandidate(baseInput(), loanQuote(1_000_000, cf0 + 6_401));
    expect(over).toMatchObject({ ok: false, structuralEligible: false, reason: 'cashflow' });
  });
  it('enforces the exact 25% positive-surplus loss boundary', () => {
    // Y=320k, C=284k, D=20k -> S=16k, allowance=min(6400, 4000)=4000.
    const input = baseInput({ actualCons: 284_000 });
    const cf0 = 1_000_000 * 0.06 * 10.385915 / 12 - 1_000_000 * (0.015 + 0.08 * 0.05);
    const atLimit = evaluateRentalCandidate(input, loanQuote(1_000_000, cf0 + 4_000));
    expect(atLimit.surplus).toBe(16_000);
    expect(atLimit.maxLoss).toBeCloseTo(4_000, 6);
    expect(atLimit.ok).toBe(true);
    const over = evaluateRentalCandidate(input, loanQuote(1_000_000, cf0 + 4_001));
    expect(over).toMatchObject({ ok: false, structuralEligible: false, reason: 'cashflow' });
  });
  it('allows no loss beyond zero when surplus is zero', () => {
    const input = baseInput({ actualCons: 300_000 }); // S = max(0, 320-300-20)k = 0
    const cf0 = 1_000_000 * 0.06 * 10.385915 / 12 - 1_000_000 * (0.015 + 0.08 * 0.05);
    const r = evaluateRentalCandidate(input, loanQuote(1_000_000, cf0)); // F = 0
    expect(r.maxLoss).toBe(0);
    expect(r.ok).toBe(true);
  });
  it('enforces the exact 35% DSR boundary on gross work income', () => {
    const input = baseInput({ nonRentalSvc: 10_000, cash: 8_000_000, netWorth: 10_000_000 });
    // D + M = 10k + 130k = 140k = 35% of 400k; cash flow still passes.
    const atLimit = evaluateRentalCandidate(input, loanQuote(4_000_000, 130_000));
    expect(atLimit).toMatchObject({ ok: true, reason: 'ok' });
    const over = evaluateRentalCandidate(input, loanQuote(4_000_000, 131_000));
    expect(over).toMatchObject({ ok: false, structuralEligible: false, reason: 'dsr' });
  });
  it('enforces down <= 35% of net worth at the exact boundary', () => {
    const q = loanQuote(700_000, 20_000); // down = 280k = 35% of 800k
    expect(evaluateRentalCandidate(baseInput({ netWorth: 800_000 }), q).ok).toBe(true);
    const under = evaluateRentalCandidate(baseInput({ netWorth: 799_999 }), q);
    expect(under).toMatchObject({ ok: false, structuralEligible: false, reason: 'netWorth' });
    expect(evaluateRentalCandidate(baseInput({ netWorth: 0 }), q).reason).toBe('netWorth');
    expect(evaluateRentalCandidate(baseInput({ netWorth: -1 }), q).reason).toBe('netWorth');
  });
  it('enforces the cash-after-down >= stress buffer boundary exactly', () => {
    const atLimit = evaluateRentalCandidate(baseInput({ cash: 705_000 }), loanQuote());
    expect(atLimit.ok).toBe(true);
    const under = evaluateRentalCandidate(baseInput({ cash: 704_999 }), loanQuote());
    expect(under).toMatchObject({ ok: false, structuralEligible: true, reason: 'cashReserve' });
  });
  it('treats cash-only quote failures as structurally eligible but not purchasable', () => {
    for (const why of ['reserve', 'nodown'] as const) {
      const r = evaluateRentalCandidate(baseInput(), { ...loanQuote(), ok: false, why });
      expect(r).toMatchObject({ ok: false, structuralEligible: true, reason: 'cashReserve', quoteWhy: why });
    }
  });
  it('treats non-cash quote failures as structurally ineligible', () => {
    for (const why of ['dsr', 'frozen', 'owned', 'noincome'] as const) {
      const r = evaluateRentalCandidate(baseInput(), { ...loanQuote(), ok: false, why });
      expect(r).toMatchObject({ ok: false, structuralEligible: false, reason: 'quote', quoteWhy: why });
    }
    const noWhy = evaluateRentalCandidate(baseInput(), { ...loanQuote(), ok: false });
    expect(noWhy).toMatchObject({ ok: false, structuralEligible: false, reason: 'quote' });
  });
  it('enforces buy-age boundaries: 28 <= age < retireAge-5', () => {
    expect(evaluateRentalCandidate(baseInput({ age: 27 }), cashQuote()).reason).toBe('age');
    expect(evaluateRentalCandidate(baseInput({ age: 28 }), cashQuote()).ok).toBe(true);
    expect(evaluateRentalCandidate(baseInput({ age: 59 }), cashQuote()).ok).toBe(true);
    expect(evaluateRentalCandidate(baseInput({ age: 60 }), cashQuote()).reason).toBe('age');
  });
  it('requires employment, non-retirement and positive work income', () => {
    expect(evaluateRentalCandidate(baseInput({ retired: true }), cashQuote()).reason).toBe('eligibility');
    expect(evaluateRentalCandidate(baseInput({ employed: false }), cashQuote()).reason).toBe('eligibility');
    expect(evaluateRentalCandidate(baseInput({ grossWorkIncome: 0 }), cashQuote()).reason).toBe('eligibility');
    expect(evaluateRentalCandidate(baseInput({ afterTaxWorkIncome: 0 }), cashQuote()).reason).toBe('eligibility');
  });
  it('rejects unsecured debt, missed dues and frozen credit', () => {
    expect(evaluateRentalCandidate(baseInput({ unsecuredDebt: 1 }), cashQuote()).reason).toBe('credit');
    expect(evaluateRentalCandidate(baseInput({ dueMissed: true }), cashQuote()).reason).toBe('credit');
    expect(evaluateRentalCandidate(baseInput({ creditFrozen: true }), cashQuote()).reason).toBe('credit');
  });
  it('blocks same-age trades before cooldown, and cooldowns for 3 years after a sale', () => {
    expect(evaluateRentalCandidate(baseInput({ sameAgeTrade: true, lastSaleAge: 29 }), cashQuote()))
      .toMatchObject({ ok: false, structuralEligible: false, reason: 'sameAgeTrade' });
    expect(evaluateRentalCandidate(baseInput({ lastSaleAge: 30 }), cashQuote()).reason).toBe('cooldown');
    expect(evaluateRentalCandidate(baseInput({ lastSaleAge: 28 }), cashQuote()).reason).toBe('cooldown');
    expect(evaluateRentalCandidate(baseInput({ lastSaleAge: 27 }), cashQuote()).ok).toBe(true); // diff == 3
  });
  it('reports structural reasons before the cash gate', () => {
    const input = baseInput({ nonRentalSvc: 10_000, cash: 0, netWorth: 10_000_000 });
    const r = evaluateRentalCandidate(input, loanQuote(4_000_000, 131_000)); // DSR fail + no cash
    expect(r).toMatchObject({ ok: false, structuralEligible: false, reason: 'dsr' });
  });
  it('rejects invalid data without structural eligibility', () => {
    const badInputs: Partial<AutoRentalInput>[] = [
      { cash: NaN }, { actualCons: Infinity }, { netWorth: NaN },
      { grossWorkIncome: -1 }, { afterTaxWorkIncome: NaN }, { nonRentalSvc: -5 },
      { unsecuredDebt: -1 }, { age: 30.5 }, { lastSaleAge: 31 },
    ];
    for (const over of badInputs) {
      const r = evaluateRentalCandidate(baseInput(over), cashQuote());
      expect(r).toMatchObject({ ok: false, structuralEligible: false, reason: 'invalidData' });
    }
    expect(evaluateRentalCandidate(baseInput(), { ...cashQuote(), price: -1, down: -1 }))
      .toMatchObject({ ok: false, structuralEligible: false, reason: 'invalidData' });
    expect(evaluateRentalCandidate(baseInput(), { ...loanQuote(), down: loanQuote().down + 1_000 }))
      .toMatchObject({ ok: false, structuralEligible: false, reason: 'invalidData' });
    expect(evaluateRentalCandidate(baseInput(), { ...loanQuote(), pmt: 0 }))
      .toMatchObject({ ok: false, structuralEligible: false, reason: 'invalidData' });
    const nan = evaluateRentalCandidate(baseInput({ cash: NaN }), cashQuote());
    expect(Number.isNaN(nan.expectedCF)).toBe(false); // CF itself is computable; cash invalid alone
    expect(nan.ok).toBe(false);
  });
});

describe('nextRentalReviewAge', () => {
  it('finds the next age>=28, age<retireAge-5 window age or null', () => {
    expect(nextRentalReviewAge({ age: 28, retireAge: 65, reviewOffset: 3 })).toBe(28);
    expect(nextRentalReviewAge({ age: 29, retireAge: 65, reviewOffset: 3 })).toBe(33);
    expect(nextRentalReviewAge({ age: 27, retireAge: 65, reviewOffset: 0 })).toBe(30);
    expect(nextRentalReviewAge({ age: 30, retireAge: 65, reviewOffset: 0 })).toBe(30);
    expect(nextRentalReviewAge({ age: 59, retireAge: 65, reviewOffset: 4 })).toBe(59);
    expect(nextRentalReviewAge({ age: 60, retireAge: 65, reviewOffset: 4 })).toBeNull();
    expect(nextRentalReviewAge({ age: 58, retireAge: 65, reviewOffset: 0 })).toBeNull(); // next is 60, outside
    expect(nextRentalReviewAge({ age: NaN, retireAge: 65, reviewOffset: 0 })).toBeNull();
    expect(nextRentalReviewAge({ age: 30, retireAge: 65, reviewOffset: 5 })).toBeNull();
  });
});

describe('chooseAutoRental', () => {
  // The preference roll depends only on seed+age, so find one seed that passes it.
  const passingSeed = (): string => {
    for (let i = 0; i < 1000; i++) {
      const seed = `passing-${i}`;
      if (chooseAutoRental(baseInput({ seed })).action === 'buy') return seed;
    }
    throw new Error('expected a passing roll seed');
  };
  it('low risk buys cash first; medium/high buy with a loan first', () => {
    const seed = passingSeed();
    expect(chooseAutoRental(baseInput({ seed, risk: 'low' }))).toMatchObject({ action: 'buy', term: 0, reason: 'ok', nextReviewAge: 30 });
    expect(chooseAutoRental(baseInput({ seed, risk: 'medium' }))).toMatchObject({ action: 'buy', term: 30, reason: 'ok' });
    expect(chooseAutoRental(baseInput({ seed, risk: 'high' }))).toMatchObject({ action: 'buy', term: 30, reason: 'ok' });
  });
  it('falls back to the other candidate when the preferred one is not purchasable', () => {
    const seed = passingSeed();
    // cash=705k exactly funds the loan route; the cash route needs 1,285k.
    expect(chooseAutoRental(baseInput({ seed, risk: 'low', cash: 705_000 })))
      .toMatchObject({ action: 'buy', term: 30, reason: 'ok' });
    // Loan route breaks DSR at price 4m; cash route still passes.
    const input = baseInput({
      seed, risk: 'medium', nonRentalSvc: 10_000, cash: 8_000_000, netWorth: 20_000_000,
      quote0: cashQuote(4_000_000), quote30: loanQuote(4_000_000, 131_000),
    });
    expect(chooseAutoRental(input)).toMatchObject({ action: 'buy', term: 0, reason: 'ok' });
  });
  it('never buys when off, paused, manually locked, or mode is omitted (no default opt-in)', () => {
    expect(chooseAutoRental(baseInput({ mode: 'off' }))).toMatchObject({ action: 'hold', term: null, reason: 'optedOut' });
    expect(chooseAutoRental(baseInput({ mode: 'paused' }))).toMatchObject({ action: 'hold', term: null, reason: 'paused' });
    expect(chooseAutoRental(baseInput({ mode: 'manual' }))).toMatchObject({ action: 'hold', term: null, reason: 'manualLocked' });
    expect(chooseAutoRental(baseInput({ mode: undefined }))).toMatchObject({ action: 'hold', term: null, reason: 'optedOut' });
  });
  it('never buys outside the fixed review window and reports the next review age', () => {
    const r = chooseAutoRental(baseInput({ age: 31 }));
    expect(r).toMatchObject({ action: 'hold', term: null, reason: 'outsideReviewWindow', nextReviewAge: 35 });
  });
  it('never buys for the none preference (60% prior)', () => {
    const r = chooseAutoRental(baseInput({ preference: 'none' }));
    expect(r).toMatchObject({ action: 'hold', term: null, reason: 'noPreference', nextReviewAge: 30 });
  });
  it('rolls 20%/45% deterministically per seed+age only inside the window', () => {
    let propertyBuy = false, opportunityBuy = false, opportunityMiss = false;
    for (let i = 0; i < 1000 && !(propertyBuy && opportunityBuy && opportunityMiss); i++) {
      const seed = `roll-${i}`;
      if (chooseAutoRental(baseInput({ seed, preference: 'property' })).action === 'buy') propertyBuy = true;
      const opp = chooseAutoRental(baseInput({ seed, preference: 'opportunity' }));
      if (opp.action === 'buy') opportunityBuy = true;
      if (opp.action === 'hold' && opp.reason === 'preferenceRoll') opportunityMiss = true;
    }
    expect(propertyBuy).toBe(true);
    expect(opportunityBuy).toBe(true);
    expect(opportunityMiss).toBe(true);
    const once = chooseAutoRental(baseInput({ seed: 'roll-fixed', preference: 'property' }));
    expect(chooseAutoRental(baseInput({ seed: 'roll-fixed', preference: 'property' }))).toEqual(once);
  });
  it('reports cashReserve when one candidate is structurally eligible but cash-short', () => {
    const input = baseInput({ risk: 'low', cash: 704_999, netWorth: 1_200_000 });
    const r = chooseAutoRental(input);
    expect(r).toMatchObject({ action: 'hold', term: null, reason: 'cashReserve' });
    expect(r.evaluations.cash.structuralEligible).toBe(false);
    expect(r.evaluations.loan.structuralEligible).toBe(true);
  });
  it('holds with invalidData on NaN inputs', () => {
    expect(chooseAutoRental(baseInput({ cash: NaN })))
      .toMatchObject({ action: 'hold', term: null, reason: 'invalidData' });
  });
  it('blocks buys on same-age trades and cooldown via the candidate gates', () => {
    expect(chooseAutoRental(baseInput({ sameAgeTrade: true }))).toMatchObject({ action: 'hold', reason: 'sameAgeTrade' });
    expect(chooseAutoRental(baseInput({ lastSaleAge: 29 }))).toMatchObject({ action: 'hold', reason: 'cooldown' });
  });
});

describe('evaluateRentalStressSale', () => {
  const stress = (over: Partial<Parameters<typeof evaluateRentalStressSale>[0]> = {}) =>
    evaluateRentalStressSale({
      mode: 'auto', sameAgeTrade: false, cash: 10_000, liquidInvestments: 0,
      actualCons: 200_000, nonRentalSvc: 20_000, rentalValue: 1_000_000, rentalBalance: 600_000,
      ...over,
    });
  it('sells only under liquidity stress with positive net proceeds', () => {
    const r = stress();
    expect(r.sell).toBe(true);
    expect(r.reason).toBe('sell');
    expect(r.netProceeds).toBeCloseTo(340_000, 6); // 1m * 0.94 - 600k
    expect(r.liquidity).toBe(10_000);
    expect(r.threshold).toBe(110_000); // 0.5 * (200k + 20k)
  });
  it('does not sell at exactly half of annual cost+service', () => {
    expect(stress({ cash: 110_000 })).toMatchObject({ sell: false, reason: 'liquidityOk' });
    expect(stress({ cash: 109_999 }).sell).toBe(true);
  });
  it('counts sellable investments in liquidity for the stress decision', () => {
    expect(stress({ cash: 0, liquidInvestments: 120_000 })).toMatchObject({ sell: false, reason: 'liquidityOk' });
  });
  it('does not sell without positive net proceeds after loan and 6% cost', () => {
    expect(stress({ rentalValue: 500_000, rentalBalance: 470_000 }))
      .toMatchObject({ sell: false, reason: 'noPositiveProceeds' });
    expect(stress({ rentalBalance: 1_000_000 }).sell).toBe(false);
  });
  it('never sells voluntarily when off, paused, locked or same-age traded', () => {
    expect(stress({ mode: 'off' })).toMatchObject({ sell: false, reason: 'optedOut' });
    expect(stress({ mode: 'paused' })).toMatchObject({ sell: false, reason: 'paused' });
    expect(stress({ mode: 'manual' })).toMatchObject({ sell: false, reason: 'manualLocked' });
    expect(stress({ sameAgeTrade: true })).toMatchObject({ sell: false, reason: 'sameAgeTrade' });
  });
  it('rejects invalid inputs', () => {
    expect(stress({ cash: NaN })).toMatchObject({ sell: false, reason: 'invalidData' });
    expect(stress({ rentalValue: -1 })).toMatchObject({ sell: false, reason: 'invalidData' });
  });
});

describe('rentalReserveFloor', () => {
  it('reserves the minimum structural T for property preference within 2 years, cash+2S only', () => {
    // Loan T=705k; cash=600k < T (not purchasable today) but 705k <= 600k + 2*100k.
    const r = rentalReserveFloor(baseInput({ age: 33, cash: 600_000 }));
    expect(r).toMatchObject({ active: true, reason: 'ok', target: 705_000, term: 30, nextReviewAge: 35 });
  });
  it('counts cash-only quote failures toward the floor target, not toward purchase', () => {
    const input = baseInput({ age: 33, cash: 600_000, quote30: { ...loanQuote(), ok: false, why: 'reserve' } });
    const r = rentalReserveFloor(input);
    expect(r).toMatchObject({ active: true, reason: 'ok', target: 705_000 });
    expect(r.evaluations.loan).toMatchObject({ ok: false, structuralEligible: true, reason: 'cashReserve' });
    expect(chooseAutoRental({ ...input, age: 35 })).toMatchObject({ action: 'hold', term: null, reason: 'cashReserve' });
  });
  it('activates at exactly T == cash + 2*S and not one unit below', () => {
    const base = baseInput({ age: 30 });
    const probe = evaluateRentalCandidate(base, loanQuote());
    const atLimit = rentalReserveFloor({ ...base, cash: probe.T - 2 * probe.surplus });
    expect(atLimit).toMatchObject({ active: true, target: probe.T });
    const under = rentalReserveFloor({ ...base, cash: probe.T - 2 * probe.surplus - 1 });
    expect(under).toMatchObject({ active: false, reason: 'infeasible' });
  });
  it('does not let stock wealth inside net worth make T feasible', () => {
    // S=0 (C=304k), loan T=809k > cash=600k; huge net worth must not help.
    const r = rentalReserveFloor(baseInput({
      age: 33, cash: 600_000, netWorth: 100_000_000, actualCons: 304_000,
    }));
    expect(r).toMatchObject({ active: false, reason: 'infeasible' });
    expect(r.candidateTarget).toBe(809_000);
  });
  it('is property-only and releases when disabled, paused, locked or already owning', () => {
    const atFloor = baseInput({ age: 33, cash: 600_000 });
    expect(rentalReserveFloor({ ...atFloor, preference: 'opportunity' })).toMatchObject({ active: false, reason: 'notProperty' });
    expect(rentalReserveFloor({ ...atFloor, preference: 'none' })).toMatchObject({ active: false, reason: 'notProperty' });
    expect(rentalReserveFloor({ ...atFloor, mode: 'off' })).toMatchObject({ active: false, reason: 'optedOut' });
    expect(rentalReserveFloor({ ...atFloor, mode: 'paused' })).toMatchObject({ active: false, reason: 'paused' });
    expect(rentalReserveFloor({ ...atFloor, mode: 'manual' })).toMatchObject({ active: false, reason: 'manualLocked' });
    expect(rentalReserveFloor({ ...atFloor, mode: undefined })).toMatchObject({ active: false, reason: 'optedOut' });
    expect(rentalReserveFloor({ ...atFloor, hasRental: true })).toMatchObject({ active: false, reason: 'owned' });
  });
  it('requires the next review within 2 years and no cooldown/ineligible structure', () => {
    expect(rentalReserveFloor(baseInput({ age: 31, cash: 600_000 }))) // next window 35, diff 4
      .toMatchObject({ active: false, reason: 'outsideWindow' });
    expect(rentalReserveFloor(baseInput({ age: 34, cash: 600_000 }))) // next 35, diff 1
      .toMatchObject({ active: true });
    const cooled = rentalReserveFloor(baseInput({ age: 33, cash: 600_000, lastSaleAge: 32 }));
    expect(cooled).toMatchObject({ active: false, reason: 'ineligible' });
    expect(cooled.evaluations.loan.reason).toBe('cooldown');
    expect(rentalReserveFloor(baseInput({ age: 27, cash: 600_000, reviewOffset: 3 })))
      .toMatchObject({ active: false, reason: 'ineligible' }); // below buy age 28
  });
});

describe('applyRentalAllocationCap', () => {
  it('caps new investment at I_base without forcing sales below min(I_now, I_base)', () => {
    // U=130, T=60 -> max(min(80,100),70)=80
    expect(applyRentalAllocationCap({ baseInvestment: 100, currentInvested: 80, cash: 50, reserveTarget: 60 })).toBe(80);
    // Huge target: still 80, never below the original plan's holding -> no extra sale.
    expect(applyRentalAllocationCap({ baseInvestment: 100, currentInvested: 80, cash: 50, reserveTarget: 200 })).toBe(80);
    // Cash already covers the reserve: full base investment allowed.
    expect(applyRentalAllocationCap({ baseInvestment: 100, currentInvested: 0, cash: 1_000, reserveTarget: 100 })).toBe(100);
    // Original plan itself reduces 100 -> 50; the floor adds nothing.
    expect(applyRentalAllocationCap({ baseInvestment: 50, currentInvested: 100, cash: 10, reserveTarget: 60 })).toBe(50);
    expect(applyRentalAllocationCap({ baseInvestment: 50, currentInvested: 100, cash: 10, reserveTarget: 0 })).toBe(50);
  });
  it('never goes negative and rejects non-finite inputs to zero new investment', () => {
    expect(applyRentalAllocationCap({ baseInvestment: 100, currentInvested: 80, cash: 0, reserveTarget: 9_999 })).toBe(80);
    expect(applyRentalAllocationCap({ baseInvestment: NaN, currentInvested: 80, cash: 50, reserveTarget: 60 })).toBe(0);
    expect(applyRentalAllocationCap({ baseInvestment: -5, currentInvested: 80, cash: 50, reserveTarget: 60 })).toBe(0);
  });
  it('sweep: result stays within [min(I_now,I_base), I_base] for non-negative inputs', () => {
    for (const baseInvestment of [0, 50, 100]) for (const currentInvested of [0, 80, 100])
      for (const cash of [0, 10, 1_000]) for (const reserveTarget of [0, 60, 9_999]) {
        const v = applyRentalAllocationCap({ baseInvestment, currentInvested, cash, reserveTarget });
        expect(v).toBeGreaterThanOrEqual(Math.min(currentInvested, baseInvestment));
        expect(v).toBeLessThanOrEqual(baseInvestment);
        expect(v).toBeGreaterThanOrEqual(0);
      }
  });
});
