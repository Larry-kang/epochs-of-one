// Pure automatic-rental policy (Issue #52, spec v1.2 scheme C + addendum).
// Gameplay parameters, not financial advice. No engine/UI state here: callers pass a
// year-end snapshot (cash/income/consumption after settlement) and rental quotes.
//
// Key separations:
// - evaluateRentalCandidate: financial gates for ONE candidate. `structuralEligible`
//   ignores only the cash-reserve gate (incl. cash-only quote failures such as the
//   engine quote's 'nodown'/'reserve'); such candidates may justify a reserve floor
//   but are never purchasable today.
// - chooseAutoRental: control mode -> financial gates -> preference -> fixed 5-year
//   review window -> deterministic preference roll. Low risk prefers cash, others loan.
// - Floor feasibility (addendum): T <= cash + 2*S only. Invested/stock wealth inside
//   netWorth counts for concentration gates but never makes the reserve feasible,
//   and the floor only ever caps NEW investment (no extra securities sales).
import type { AutoRisk } from './autoPlan.ts';
import { RENTAL, type RentalTerm } from '../finance/rental.ts';
import { PARAMS } from '../params.ts';
import { rngFromString } from '../rng/streams.ts';

export const AUTO_RENTAL_POLICY_VERSION = 1;

export const AUTO_RENTAL_POLICY = {
  minBuyAge: 28,
  retireBufferYears: 5,
  cooldownYears: 3,
  maxDsr: 0.35,
  maxDownShareOfNetWorth: 0.35,
  lossShareOfAfterTaxIncome: 0.02,
  lossShareOfSurplus: 0.25,
  /** Expected occupied months behind the long-run cash-flow estimate (spec D5). */
  expectedOccupiedMonths: 10.385915,
  opportunityBuyChance: 0.2,
  propertyBuyChance: 0.45,
  /** Average purchase probability per eligible 5-year window is preference-gated above. */
  reserveWindowYears: 2,
  reserveSurplusYears: 2,
  stressLiquidityShare: 0.5,
} as const;

export type RentalPreference = 'none' | 'opportunity' | 'property';
export type RentalControlMode = 'off' | 'paused' | 'manual' | 'auto';
export type { AutoRisk };

export interface RentalProfile {
  preference: RentalPreference;
  reviewOffset: number; // 0..4, buy reviews when age % 5 === reviewOffset
}

/** Fixed preference (60/30/10) + review offset from seed alone; independent of engine RNG. */
export function rentalProfile(seed: string): RentalProfile {
  const random = rngFromString(`${seed}:auto-rental:v${AUTO_RENTAL_POLICY_VERSION}`);
  const preferences = ['none', 'opportunity', 'property'] as const;
  const preference = preferences[random.weighted([6, 3, 1])] ?? 'none';
  return { preference, reviewOffset: random.int(5) };
}

export interface RentalControlInput {
  globalAuto: boolean;
  moduleEnabled: boolean;
  lockedByPlayer: boolean;
}

/** Manual lock wins; then module off; then global auto off (paused). */
export function rentalControlMode(x: RentalControlInput): RentalControlMode {
  if (x.lockedByPlayer) return 'manual';
  if (!x.moduleEnabled) return 'off';
  if (!x.globalAuto) return 'paused';
  return 'auto';
}

export interface RentalControlState {
  moduleEnabled: boolean;
  lockedByPlayer: boolean;
  preference: RentalPreference;
  reviewOffset: number;
}

export type RentalControlEvent = 'enableModule' | 'disableModule' | 'lockByPlayer' | 'handBack' | 'manualTradeSucceeded';

/**
 * Pure control transitions. Handback only clears the lock (no immediate trade and it
 * does not enable the module/global switch). A successful manual trade locks only
 * for opted-in lives (including when the module is disabled); legacy lives and failed/cancelled trades never reach this helper.
 * Preference, offset and lock survive enable/disable of either switch.
 */
export function nextRentalControlState(state: RentalControlState, event: RentalControlEvent): RentalControlState {
  switch (event) {
    case 'enableModule': return { ...state, moduleEnabled: true };
    case 'disableModule': return { ...state, moduleEnabled: false };
    case 'lockByPlayer': return { ...state, lockedByPlayer: true };
    case 'handBack': return { ...state, lockedByPlayer: false };
    case 'manualTradeSucceeded': return { ...state, lockedByPlayer: true };
  }
}

export interface RentalQuoteCandidate {
  ok: boolean;
  why?: string;
  price: number;
  down: number;
  loan: number;
  rate: number;
  pmt: number;
  term?: RentalTerm;
}

export interface AutoRentalInput {
  age: number;
  retireAge: number;
  employed: boolean;
  retired: boolean;
  grossWorkIncome: number;
  afterTaxWorkIncome: number;
  actualCons: number;
  nonRentalSvc: number;
  cash: number;
  netWorth: number;
  unsecuredDebt: number;
  dueMissed: boolean;
  creditFrozen: boolean;
  sameAgeTrade: boolean;
  lastSaleAge?: number;
  seed: string;
  preference?: RentalPreference; // defaults to the seed's fixed profile preference
  risk: AutoRisk;
  quote0: RentalQuoteCandidate;
  quote30: RentalQuoteCandidate;
  mode?: RentalControlMode; // defaults to 'off': no default opt-in
  reviewOffset?: number; // defaults to the seed's fixed profile offset
}

export type RentalGateReason =
  | 'ok' | 'invalidData' | 'sameAgeTrade' | 'cooldown' | 'age' | 'eligibility' | 'credit'
  | 'quote' | 'netWorth' | 'cashflow' | 'dsr' | 'cashReserve';

export interface RentalCandidateEvaluation {
  ok: boolean;
  structuralEligible: boolean;
  reason: RentalGateReason;
  quoteWhy?: string;
  term: RentalTerm;
  /** Long-run expected rental cash flow F (spec D5), before any future price gains. */
  expectedCF: number;
  /** Maximum tolerated loss: min(2% of after-tax work income, 25% of positive surplus S). */
  maxLoss: number;
  surplus: number;
  /** B: full-vacancy + one big-repair buffer C + D + price*(1.5%+5%) + pmt. */
  stressBuffer: number;
  /** T = down payment H + B: cash needed today to buy and stay buffered. */
  T: number;
}

const EPS = 1e-9;
const le = (a: number, b: number) => a <= b + EPS * Math.max(1, Math.abs(a), Math.abs(b));
const ge = (a: number, b: number) => a >= b - EPS * Math.max(1, Math.abs(a), Math.abs(b));
const isFiniteNumber = (x: number) => typeof x === 'number' && Number.isFinite(x);

/** Engine quote failures caused only by cash: 'nodown' (no down payment) and 'reserve'. */
export function isCashOnlyRentalQuoteFailure(why: string | undefined): boolean {
  return why === 'nodown' || why === 'reserve';
}

function candidateTerm(c: RentalQuoteCandidate): RentalTerm {
  if (c.term === 0 || c.term === 30) return c.term;
  return c.loan > 0 ? 30 : 0;
}

function quoteNumbersValid(c: RentalQuoteCandidate): boolean {
  if (![c.price, c.down, c.loan, c.rate, c.pmt].every(isFiniteNumber)) return false;
  if (c.price <= 0 || c.down < 0 || c.loan < 0 || c.rate < 0 || c.pmt < 0) return false;
  if (Math.abs(c.down + c.loan - c.price) > Math.max(1, c.price * 1e-6)) return false;
  if (c.loan === 0 && c.pmt > 0) return false;
  if (c.loan > 0 && c.pmt <= 0) return false;
  if (c.term !== undefined && c.term !== 0 && c.term !== 30) return false;
  if (c.term === 0 && c.loan > 0) return false;
  if (c.term === 30 && c.loan === 0) return false;
  return true;
}

function inputNumbersValid(x: AutoRentalInput): boolean {
  const nums = [x.age, x.retireAge, x.grossWorkIncome, x.afterTaxWorkIncome, x.actualCons,
    x.nonRentalSvc, x.cash, x.netWorth, x.unsecuredDebt];
  if (!nums.every(isFiniteNumber)) return false;
  if (!Number.isInteger(x.age) || x.grossWorkIncome < 0 || x.afterTaxWorkIncome < 0
    || x.actualCons < 0 || x.nonRentalSvc < 0 || x.unsecuredDebt < 0) return false;
  if (x.lastSaleAge !== undefined
    && (!Number.isInteger(x.lastSaleAge) || x.lastSaleAge < 0 || x.lastSaleAge > x.age)) return false;
  return true;
}

/**
 * Financial gates for one candidate, in order: invalid data, same-age trade,
 * sale cooldown, buy age, employment/income, credit state, non-cash quote failure,
 * net-worth concentration, expected cash flow, DSR, then cash reserve.
 * The review window, preference roll and control mode live in chooseAutoRental.
 */
export function evaluateRentalCandidate(x: AutoRentalInput, candidate: RentalQuoteCandidate): RentalCandidateEvaluation {
  const term = candidateTerm(candidate);
  const price = candidate.price, down = candidate.down, pmt = candidate.pmt;
  const surplus = Math.max(0, x.afterTaxWorkIncome - x.actualCons - x.nonRentalSvc);
  const maxLoss = Math.min(
    AUTO_RENTAL_POLICY.lossShareOfAfterTaxIncome * x.afterTaxWorkIncome,
    AUTO_RENTAL_POLICY.lossShareOfSurplus * surplus,
  );
  const expectedCF = price * RENTAL.grossYield * AUTO_RENTAL_POLICY.expectedOccupiedMonths / 12
    - price * (RENTAL.upkeep + 0.08 * RENTAL.bigRepair) - pmt;
  const stressBuffer = x.actualCons + x.nonRentalSvc
    + price * (RENTAL.upkeep + RENTAL.bigRepair) + pmt;
  const T = down + stressBuffer;
  const quoteWhy = candidate.why;
  const base = { term, quoteWhy, expectedCF, maxLoss, surplus, stressBuffer, T };
  const fail = (reason: RentalGateReason, structuralEligible: boolean): RentalCandidateEvaluation =>
    ({ ...base, ok: false, structuralEligible, reason });

  if (!inputNumbersValid(x) || !quoteNumbersValid(candidate)) return fail('invalidData', false);
  if (x.sameAgeTrade) return fail('sameAgeTrade', false);
  if (x.lastSaleAge !== undefined && x.age - x.lastSaleAge < AUTO_RENTAL_POLICY.cooldownYears) return fail('cooldown', false);
  if (x.age < AUTO_RENTAL_POLICY.minBuyAge || x.age >= x.retireAge - AUTO_RENTAL_POLICY.retireBufferYears) return fail('age', false);
  if (x.retired || !x.employed || x.grossWorkIncome <= 0 || x.afterTaxWorkIncome <= 0) return fail('eligibility', false);
  if (x.unsecuredDebt > 0 || x.dueMissed || x.creditFrozen) return fail('credit', false);
  const cashOnlyQuoteFailure = isCashOnlyRentalQuoteFailure(quoteWhy);
  if ((quoteWhy !== undefined && !cashOnlyQuoteFailure) || (!candidate.ok && quoteWhy === undefined)) return fail('quote', false);
  if (x.netWorth <= 0 || !le(down, AUTO_RENTAL_POLICY.maxDownShareOfNetWorth * x.netWorth) || !le(price, x.netWorth)) {
    return fail('netWorth', false);
  }
  if (!ge(expectedCF, -maxLoss)) return fail('cashflow', false);
  if (!le(x.nonRentalSvc + pmt, AUTO_RENTAL_POLICY.maxDsr * x.grossWorkIncome)) return fail('dsr', false);
  // Cash gate last: failing here (or a cash-only quote failure) keeps structural
  // eligibility for the reserve floor, but the candidate is not purchasable today.
  if (cashOnlyQuoteFailure || !candidate.ok || !ge(x.cash - down, stressBuffer)) return fail('cashReserve', true);
  return { ...base, ok: true, structuralEligible: true, reason: 'ok' };
}

/** Smallest age >= max(age, 28) on the 5-year review offset and < retireAge-5, else null. */
export function nextRentalReviewAge(x: { age: number; retireAge: number; reviewOffset: number }): number | null {
  if (!Number.isInteger(x.age) || !isFiniteNumber(x.retireAge)
    || !Number.isInteger(x.reviewOffset) || x.reviewOffset < 0 || x.reviewOffset > 4) return null;
  const start = Math.max(x.age, AUTO_RENTAL_POLICY.minBuyAge);
  const delta = ((x.reviewOffset - start) % 5 + 5) % 5;
  const first = start + delta;
  return first < x.retireAge - AUTO_RENTAL_POLICY.retireBufferYears ? first : null;
}

/**
 * Smallest review age strictly after `age` (the current year’s review, if any, is already
 * completed), at/after buy age and before retireAge-5, skipping windows still inside the
 * 3-year sale cooldown. This is the “next opportunity” age for UI/diagnostics and for the
 * prospect reserve floor; `nextRentalReviewAge` above keeps the inclusive Task-1 meaning.
 */
export function nextFutureRentalReviewAge(x: {
  age: number; retireAge: number; reviewOffset: number; lastSaleAge?: number;
}): number | null {
  if (!Number.isInteger(x.age) || !isFiniteNumber(x.retireAge)
    || !Number.isInteger(x.reviewOffset) || x.reviewOffset < 0 || x.reviewOffset > 4) return null;
  if (x.lastSaleAge !== undefined
    && (!Number.isInteger(x.lastSaleAge) || x.lastSaleAge < 0 || x.lastSaleAge > x.age)) return null;
  const limit = x.retireAge - AUTO_RENTAL_POLICY.retireBufferYears;
  const start = Math.max(x.age + 1, AUTO_RENTAL_POLICY.minBuyAge);
  const delta = ((x.reviewOffset - start) % 5 + 5) % 5;
  let candidate = start + delta;
  while (candidate < limit) {
    if (x.lastSaleAge === undefined || candidate - x.lastSaleAge >= AUTO_RENTAL_POLICY.cooldownYears) return candidate;
    candidate += 5;
  }
  return null;
}

export type RentalDecisionReason = RentalGateReason
  | 'optedOut' | 'paused' | 'manualLocked' | 'noPreference' | 'outsideReviewWindow' | 'preferenceRoll';

export interface AutoRentalDecision {
  action: 'buy' | 'hold';
  term: RentalTerm | null;
  reason: RentalDecisionReason;
  nextReviewAge: number | null;
  status: RentalControlMode;
  preference: RentalPreference;
  reviewOffset: number;
  evaluations: { cash: RentalCandidateEvaluation; loan: RentalCandidateEvaluation };
}

const MODE_REASON: Record<Exclude<RentalControlMode, 'auto'>, 'optedOut' | 'paused' | 'manualLocked'> = {
  off: 'optedOut', paused: 'paused', manual: 'manualLocked',
};

function resolvedMode(x: AutoRentalInput): RentalControlMode {
  const m = x.mode ?? 'off';
  return m === 'off' || m === 'paused' || m === 'manual' || m === 'auto' ? m : 'off';
}

function preferenceRoll(seed: string, age: number): number {
  return rngFromString(`${seed}:auto-rental:v${AUTO_RENTAL_POLICY_VERSION}:buy:${age}`).next();
}

/**
 * Yearly auto decision. Order: control mode, data validity, financial gates for both
 * candidates (preferred route first by risk), preference, fixed review window,
 * deterministic seed+age roll (20% opportunity / 45% property per eligible window).
 */
export function chooseAutoRental(x: AutoRentalInput): AutoRentalDecision {
  const profile = rentalProfile(x.seed);
  const preference = x.preference ?? profile.preference;
  const reviewOffset = x.reviewOffset ?? profile.reviewOffset;
  const mode = resolvedMode(x);
  const evaluations = {
    cash: evaluateRentalCandidate(x, x.quote0),
    loan: evaluateRentalCandidate(x, x.quote30),
  };
  const nextReviewAge = nextRentalReviewAge({ age: x.age, retireAge: x.retireAge, reviewOffset });
  const decided = (action: 'buy' | 'hold', term: RentalTerm | null, reason: RentalDecisionReason): AutoRentalDecision =>
    ({ action, term, reason, nextReviewAge, status: mode, preference, reviewOffset, evaluations });

  if (mode !== 'auto') return decided('hold', null, MODE_REASON[mode]);
  const preferenceValid = preference === 'none' || preference === 'opportunity' || preference === 'property';
  const riskValid = x.risk === 'low' || x.risk === 'medium' || x.risk === 'high';
  const offsetValid = Number.isInteger(reviewOffset) && reviewOffset >= 0 && reviewOffset <= 4;
  if (!preferenceValid || !riskValid || !offsetValid) return decided('hold', null, 'invalidData');

  const preferred = x.risk === 'low' ? evaluations.cash : evaluations.loan;
  const ordered = x.risk === 'low' ? [evaluations.cash, evaluations.loan] : [evaluations.loan, evaluations.cash];
  const chosen = ordered.find((e) => e.ok);
  if (!chosen) {
    const reason = ordered.some((e) => e.structuralEligible) ? 'cashReserve' : preferred.reason;
    return decided('hold', null, reason);
  }
  if (preference === 'none') return decided('hold', null, 'noPreference');
  if (x.age % 5 !== reviewOffset) return decided('hold', null, 'outsideReviewWindow');
  const chance = preference === 'property'
    ? AUTO_RENTAL_POLICY.propertyBuyChance : AUTO_RENTAL_POLICY.opportunityBuyChance;
  if (!(preferenceRoll(x.seed, x.age) < chance)) return decided('hold', null, 'preferenceRoll');
  return decided('buy', chosen.term, 'ok');
}

export interface RentalStressSaleInput {
  mode: RentalControlMode;
  sameAgeTrade: boolean;
  alreadyForeclosed?: boolean;
  cash: number;
  /** Freely sellable financial assets excluding cash (counted in liquidity here). */
  liquidInvestments?: number;
  actualCons: number;
  nonRentalSvc: number;
  rentalValue: number;
  rentalBalance: number;
}

export type RentalStressSaleReason = 'sell' | 'invalidData' | 'alreadyForeclosed'
  | 'optedOut' | 'paused' | 'manualLocked' | 'sameAgeTrade' | 'noPositiveProceeds' | 'liquidityOk';

export interface RentalStressSaleDecision {
  sell: boolean;
  reason: RentalStressSaleReason;
  netProceeds: number;
  liquidity: number;
  threshold: number;
}

/**
 * Voluntary stress sale of an owned rental: only in auto mode, never in a same-age
 * trade year, only when cash + sellable investments fall below half of (C + D) and
 * selling (after the existing loan and 6% cost) yields positive net proceeds.
 */
export function evaluateRentalStressSale(x: RentalStressSaleInput): RentalStressSaleDecision {
  const liquid = x.liquidInvestments ?? 0;
  const netProceeds = x.rentalValue * (1 - PARAMS.sellCost.value) - x.rentalBalance;
  const liquidity = x.cash + liquid;
  const threshold = AUTO_RENTAL_POLICY.stressLiquidityShare * (x.actualCons + x.nonRentalSvc);
  const decided = (sell: boolean, reason: RentalStressSaleReason): RentalStressSaleDecision =>
    ({ sell, reason, netProceeds, liquidity, threshold });

  const numbers = [x.cash, liquid, x.actualCons, x.nonRentalSvc, x.rentalValue, x.rentalBalance];
  const modeValid = x.mode === 'off' || x.mode === 'paused' || x.mode === 'manual' || x.mode === 'auto';
  if (!numbers.every(isFiniteNumber) || liquid < 0 || x.actualCons < 0 || x.nonRentalSvc < 0
    || x.rentalValue < 0 || x.rentalBalance < 0 || !modeValid) return decided(false, 'invalidData');
  if (x.alreadyForeclosed) return decided(false, 'alreadyForeclosed');
  const mode = x.mode;
  if (mode !== 'auto') return decided(false, MODE_REASON[mode]);
  if (x.sameAgeTrade) return decided(false, 'sameAgeTrade');
  if (!(netProceeds > EPS * Math.max(1, Math.abs(x.rentalValue), Math.abs(x.rentalBalance)))) {
    return decided(false, 'noPositiveProceeds');
  }
  if (!(liquidity < threshold - EPS * Math.max(1, Math.abs(threshold)))) return decided(false, 'liquidityOk');
  return decided(true, 'sell');
}

export interface RentalReserveFloorInput extends AutoRentalInput {
  /** Already owning the single rental releases the floor (completed purchase). */
  hasRental?: boolean;
}

export type RentalReserveFloorReason = 'ok' | 'invalidData' | 'optedOut' | 'paused' | 'manualLocked'
  | 'notProperty' | 'owned' | 'ineligible' | 'outsideWindow' | 'infeasible';

export interface RentalReserveFloor {
  active: boolean;
  reason: RentalReserveFloorReason;
  /** Amount to reserve when active (0 otherwise). Only caps new investment; never sells. */
  target: number;
  /** Minimum structural candidate T, reported even when the floor is inactive. */
  candidateTarget: number | null;
  term: RentalTerm | null;
  nextReviewAge: number | null;
  surplus: number;
  evaluations: { cash: RentalCandidateEvaluation; loan: RentalCandidateEvaluation };
}

/**
 * Property-preference reserve floor: active only in auto mode, not owning, at a buy
 * age, outside sale cooldown/same-age blocks, with a structural candidate whose next
 * review is within 2 years and T <= cash + 2*S. Stock wealth never enters feasibility.
 */
export function rentalReserveFloor(x: RentalReserveFloorInput): RentalReserveFloor {
  const profile = rentalProfile(x.seed);
  const preference = x.preference ?? profile.preference;
  const reviewOffset = x.reviewOffset ?? profile.reviewOffset;
  const mode = resolvedMode(x);
  const evaluations = {
    cash: evaluateRentalCandidate(x, x.quote0),
    loan: evaluateRentalCandidate(x, x.quote30),
  };
  const surplus = Math.max(0, x.afterTaxWorkIncome - x.actualCons - x.nonRentalSvc);
  const nextReviewAge = nextRentalReviewAge({ age: x.age, retireAge: x.retireAge, reviewOffset });
  const structural = [evaluations.cash, evaluations.loan].filter((e) => e.structuralEligible && isFiniteNumber(e.T));
  const best = structural.length
    ? structural.reduce((a, b) => (b.T < a.T ? b : a)) : null;
  const candidateTarget = best ? best.T : null;
  const decided = (active: boolean, reason: RentalReserveFloorReason): RentalReserveFloor =>
    ({ active, reason, target: active && best ? best.T : 0, candidateTarget, term: best ? best.term : null, nextReviewAge, surplus, evaluations });

  if (mode !== 'auto') return decided(false, MODE_REASON[mode]);
  const preferenceValid = preference === 'none' || preference === 'opportunity' || preference === 'property';
  const offsetValid = Number.isInteger(reviewOffset) && reviewOffset >= 0 && reviewOffset <= 4;
  if (!preferenceValid || !offsetValid) return decided(false, 'invalidData');
  if (preference !== 'property') return decided(false, 'notProperty');
  if (x.hasRental) return decided(false, 'owned');
  if (!best) return decided(false, 'ineligible');
  if (nextReviewAge === null || nextReviewAge - x.age > AUTO_RENTAL_POLICY.reserveWindowYears) {
    return decided(false, 'outsideWindow');
  }
  if (!le(best.T, x.cash + AUTO_RENTAL_POLICY.reserveSurplusYears * surplus)) return decided(false, 'infeasible');
  return decided(true, 'ok');
}

export interface RentalReserveAfterDecisionInput extends AutoRentalInput {
  /** Rental held after this year’s rental decision (bought, retained, or pre-owned). */
  hasRental?: boolean;
  /** Current (post-settlement / purchase-price) value of the held rental. */
  rentalValue?: number;
  /** Next year’s rental payment for the held rental (0 for a cash purchase). */
  nextRentalPayment?: number;
}

export type RentalReserveAfterDecisionReason = 'holding' | 'prospect' | 'invalidData'
  | 'optedOut' | 'paused' | 'manualLocked' | 'notProperty' | 'ineligible' | 'outsideWindow' | 'infeasible';

export interface RentalReserveAfterDecision {
  active: boolean;
  reason: RentalReserveAfterDecisionReason;
  /** Cash floor to preserve: B when holding, minimum structural T when a property prospect is active, else 0. */
  target: number;
  candidateTarget: number | null;
  term: RentalTerm | null;
  /** Next future eligible review age strictly after the current year, or null. */
  nextReviewAge: number | null;
  surplus: number;
  source: 'holding' | 'prospect';
}

/**
 * Task-3 reserve target, evaluated AFTER the year’s rental decision with post-trade cash:
 * - Holding: B = actualCons + nonRentalSvc + value*(upkeep+bigRepair) + next rental payment.
 * - Prospect (no rental): only property preference; the floor is evaluated at the next
 *   future eligible review window (strictly after a completed review, cooldown/buy-age
 *   resolved at that window) and must be feasible with current cash alone: T <= cash + 2*S.
 *   Stock wealth inside netWorth never enters feasibility. Inactive in every non-auto mode.
 */
export function rentalReserveAfterDecision(x: RentalReserveAfterDecisionInput): RentalReserveAfterDecision {
  const profile = rentalProfile(x.seed);
  const preference = x.preference ?? profile.preference;
  const reviewOffset = x.reviewOffset ?? profile.reviewOffset;
  const mode = resolvedMode(x);
  const surplus = Math.max(0, x.afterTaxWorkIncome - x.actualCons - x.nonRentalSvc);
  const nextReviewAge = nextFutureRentalReviewAge({
    age: x.age, retireAge: x.retireAge, reviewOffset,
    ...(x.lastSaleAge !== undefined ? { lastSaleAge: x.lastSaleAge } : {}),
  });
  const evaluations = {
    cash: evaluateRentalCandidate(x, x.quote0),
    loan: evaluateRentalCandidate(x, x.quote30),
  };
  const structuralNow = [evaluations.cash, evaluations.loan]
    .filter((e) => e.structuralEligible && isFiniteNumber(e.T));
  const bestNow = structuralNow.length
    ? structuralNow.reduce((a, b) => (b.T < a.T ? b : a)) : null;
  const source = x.hasRental ? 'holding' as const : 'prospect' as const;
  const decided = (active: boolean, reason: RentalReserveAfterDecisionReason,
    target: number, candidateTarget: number | null, term: RentalTerm | null): RentalReserveAfterDecision =>
    ({ active, reason, target: active ? target : 0, candidateTarget, term, nextReviewAge, surplus, source });

  if (mode !== 'auto') {
    return decided(false, MODE_REASON[mode], 0, bestNow ? bestNow.T : null, bestNow ? bestNow.term : null);
  }
  const preferenceValid = preference === 'none' || preference === 'opportunity' || preference === 'property';
  const offsetValid = Number.isInteger(reviewOffset) && reviewOffset >= 0 && reviewOffset <= 4;
  if (!preferenceValid || !offsetValid) return decided(false, 'invalidData', 0, null, null);

  if (x.hasRental) {
    const nums = [x.actualCons, x.nonRentalSvc, x.rentalValue, x.nextRentalPayment];
    if (!nums.every((v) => v !== undefined && isFiniteNumber(v)) || x.actualCons < 0 || x.nonRentalSvc < 0
      || (x.rentalValue ?? -1) < 0 || (x.nextRentalPayment ?? -1) < 0) {
      return decided(false, 'invalidData', 0, null, null);
    }
    const buffer = x.actualCons + x.nonRentalSvc
      + (x.rentalValue ?? 0) * (RENTAL.upkeep + RENTAL.bigRepair) + (x.nextRentalPayment ?? 0);
    return decided(true, 'holding', buffer, buffer, null);
  }

  if (preference !== 'property') {
    return decided(false, 'notProperty', 0, bestNow ? bestNow.T : null, bestNow ? bestNow.term : null);
  }
  if (nextReviewAge === null || nextReviewAge - x.age > AUTO_RENTAL_POLICY.reserveWindowYears) {
    return decided(false, 'outsideWindow', 0, bestNow ? bestNow.T : null, bestNow ? bestNow.term : null);
  }
  // Evaluate structural gates at the future window age (buy-age/cooldown resolved there);
  // every other input — crucially current cash for T <= cash + 2*S — stays the post-trade snapshot.
  const futureFloor = rentalReserveFloor({ ...x, age: nextReviewAge, sameAgeTrade: false, hasRental: false });
  if (!futureFloor.active) {
    const reason = futureFloor.reason === 'owned' ? 'ineligible'
      : futureFloor.reason === 'ok' ? 'prospect' : futureFloor.reason;
    return decided(false, reason, 0, futureFloor.candidateTarget, futureFloor.term);
  }
  return decided(true, 'prospect', futureFloor.target, futureFloor.candidateTarget, futureFloor.term);
}

export interface RentalAllocationCapInput {
  baseInvestment: number;
  currentInvested: number;
  cash: number;
  reserveTarget: number;
}

/**
 * I_final = min(I_base, max(min(I_now, I_base), U - T)), U = cash + I_now, clamped >= 0.
 * The result is never below min(I_now, I_base), so reserving for a rental can only
 * suppress NEW investment: it never forces an extra sale beyond the original plan.
 */
export function applyRentalAllocationCap(x: RentalAllocationCapInput): number {
  if (![x.baseInvestment, x.currentInvested, x.cash, x.reserveTarget].every(isFiniteNumber)) return 0;
  const base = Math.max(0, x.baseInvestment);
  const now = Math.max(0, x.currentInvested);
  const reserve = Math.max(0, x.reserveTarget);
  const liquidTotal = x.cash + now;
  const capped = Math.min(base, Math.max(Math.min(now, base), liquidTotal - reserve));
  return Math.max(0, capped);
}
