import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { pmt } from '../../src/engine/finance/credit.ts';
import { rentalOccupiedMonths, rentalOperation, rentalEquity, rentalSaleNet } from '../../src/engine/finance/rentals.ts';
import { advanceYear, applyAction, decisionQuote, newLife, rentalQuote, runLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { Action, LifeState } from '../../src/engine/life/state.ts';
import { PARAMS } from '../../src/engine/params.ts';

const data = loadBundleFromDisk();
const config = (seed: string): LifeConfig => ({
  seed, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
  constraints: { country: { kind: 'fixed', value: 'DEU' }, sex: { kind: 'fixed', value: 'F' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } },
});
function adult(age = 35): LifeState {
  for (let i = 0; i < 20; i++) {
    let s = newLife(data, config('rental-test-' + i));
    if ('infeasible' in s) continue;
    while (!s.death && s.age < age) s = advanceYear(data, s);
    if (!s.death && !advanceYear(data, s).death) {
      return { ...s, econ: { ...s.econ, cash: 3e6, incomeReal: 8e5, employed: true } };
    }
  }
  throw new Error('need a surviving test fixture');
}
const buy = (s: LifeState, term: 0 | 20 | 30 = 0, management: 'self' | 'agent' = 'self') =>
  applyAction(data, s, { t: 'buyRental', age: s.age, term, management });
const setting = (s: LifeState, key: string, value: string) => applyAction(data, s, { t: 'life', age: s.age, key, value });

describe('rental purchases and settlement', () => {
  it('matches the 100,000–60% game example, with management and stress transparently priced', () => {
    const rental = rentalOperation(6_000, 100_000, 0.9, 'self');
    expect(rental).toEqual({ gross: 5400, net: 3900, operatingCost: 1500 });
    expect(rental.net - pmt(60_000, 0.04, 30)).toBeCloseTo(430, -1);
    expect(rental.net - pmt(60_000, 0.06, 30)).toBeCloseTo(-460, -1);
    expect(rentalOccupiedMonths(0.01, 'agent')).toBe(rentalOccupiedMonths(0.01, 'self') + 1);
    expect(rentalOperation(6_000, 100_000, 0.9, 'agent').operatingCost).toBeGreaterThan(rental.operatingCost);
  });
  it('quotes cash and 60% financing; requires only borrower income and includes loans on later purchases', () => {
    const s = adult();
    const quote = rentalQuote(data, s, 30);
    expect(quote.ok).toBe(true);
    expect(quote.loan / quote.price).toBeCloseTo(0.6);
    expect(quote.stressCashflow).toBeLessThan(Math.min(quote.vacancyCashflow, quote.rateCashflow));
    const bought = buy(s, 30);
    expect(rentalQuote(data, bought, 30).existingService).toBeCloseTo(quote.pmt);
    expect(decisionQuote(data, bought).house.needIncome - decisionQuote(data, s).house.needIncome)
      .toBeCloseTo(quote.pmt / PARAMS.dsrProxy.value);
    const jobless = { ...s, econ: { ...s.econ, employed: false } };
    expect(rentalQuote(data, jobless, 30)).toMatchObject({ ok: false, why: 'noincome' });
    expect(rentalQuote(data, jobless, 0)).toMatchObject({ ok: true, loan: 0, pmt: 0 });
  });
  it('caps 3 rentals separately from the home, sells selectively, and never reuses IDs', () => {
    const s = adult();
    const home = applyAction(data, s, { t: 'buyHouse', age: s.age, term: 30 });
    expect(home.house).toBeDefined();
    let out = buy(buy(buy(home)));
    expect(out.rentals?.length).toBe(3);
    expect(buy(out)).toBe(out);
    const first = out.rentals![0]!;
    const sale = applyAction(data, out, { t: 'sellRental', age: s.age, id: first.id });
    expect(sale.house).toEqual(home.house);
    expect(sale.econ.cash - out.econ.cash).toBeCloseTo(rentalSaleNet(first));
    out = buy(sale);
    expect(out.rentals?.some((x) => x.id === first.id)).toBe(false);
    expect(out.rentals?.map(x => x.id)).toEqual(['R35-2', 'R35-3', 'R35-4']);
  });
  it('settles rent once, includes equity in net worth, and does not remove own housing costs', () => {
    const s = adult();
    const has = buy(s, 0, 'agent');
    const after = advanceYear(data, has);
    const base = advanceYear(data, s);
    const row = after.years.at(-1)!;
    expect(after.house).toBeUndefined();
    expect(row.rent).toBe(base.years.at(-1)!.rent);
    expect(row.rentalIncome).toBeGreaterThan(0);
    expect(row.rentalCashflow).toBeCloseTo(row.rentalIncome! - row.rentalCost!);
    expect(row.rentalEquity).toBeCloseTo(rentalEquity(after.rentals));
    expect(row.netWorth).toBeCloseTo(row.cash + row.invested + row.houseEquity + row.rentalEquity! - row.debt);
    expect(advanceYear(data, has)).toEqual(after);
    expect(advanceYear(data, s)).not.toHaveProperty('rentals');
  });
  it('forecloses only a mortgage two cycles overdue and retains the cash-purchased unit', () => {
    const s = buy(buy(adult(), 30));
    const [first, second] = s.rentals!;
    const input: LifeState = { ...s, rentals: [{ ...first!, balance: 3e7 }, second!], econ: { ...s.econ, cash: 0 } };
    const firstYear = advanceYear(data, input);
    expect(firstYear.rentals?.find((r) => r.id === first!.id)?.missed).toBe(1);
    expect(firstYear.events).toContainEqual(expect.objectContaining({ id: 'rentalPaymentMissed', vars: { id: first!.id } }));
    expect(firstYear.credit.defaults).toBe(input.credit.defaults);
    const after = advanceYear(data, firstYear);
    expect(after.rentals?.map((r) => r.id)).toEqual([second!.id]);
    expect(after.events.at(-1)).toMatchObject({ id: 'rentalForeclosure', vars: { id: first!.id } });
    expect(after.credit.defaults).toBe(input.credit.defaults + 1);
  });
});

describe('upgraded lifecycle integration', () => {
  it('keeps new investment optional, makes manual allocations sticky until explicit hand-back', () => {
    const s = adult();
    const classic = advanceYear(data, s);
    expect(classic.flags.autoProfileSmart).toBeUndefined();
    const on = setting(s, 'autoPlan', 'on');
    const alloc: Action = { t: 'alloc', age: on.age, target: { eqWorld: 0.1 } };
    const hand = applyAction(data, on, alloc);
    expect(advanceYear(data, hand).portfolio.target).toEqual(alloc.target);
    const automatic = advanceYear(data, setting(hand, 'autoInvestManual', 'off'));
    expect(automatic.flags.autoProfileSmart).toEqual(on.stats.smart);
    expect(automatic.flags.autoPortfolio).toBe(true);
    const manualAgain = applyAction(data, automatic, { ...alloc, age: automatic.age });
    expect(manualAgain.flags.autoInvestManual).toBe(true);
    expect(advanceYear(data, manualAgain).portfolio.target).toEqual(alloc.target);
  });
  it('accepts or declines one valid proposed job deterministically and never treats an expired proposal as valid', () => {
    const s = setting(adult(), 'autoPlan', 'on');
    const proposed: LifeState = { ...s, autoProposals: [{
      id: 'job', kind: 'job', title: 'same-role', age: s.age, wage: 55, currentWage: 50, improve: 0.1, multiplier: 1.1, quality: 60,
    }] };
    const accept: Action = { t: 'autoDecision', age: s.age, id: 'job', accept: true };
    const chosen = applyAction(data, proposed, accept);
    expect(chosen.career.mult).toBeCloseTo(s.career.mult * 1.1);
    expect(chosen.autoProposals).toEqual([]);
    expect(applyAction(data, chosen, accept)).toBe(chosen);
    const declined = applyAction(data, proposed, { ...accept, accept: false });
    expect(declined.career.mult).toBe(s.career.mult);
    expect(declined.events.at(-1)?.id).toBe('autoJobDeclined');
    expect(applyAction(data, proposed, { ...accept, age: s.age - 1 })).toBe(proposed);
  });
  it('replays independently seeded annual job search and living choices', () => {
    const cfg = config(adult().seed);
    const actions: Action[] = [
      { t: 'life', age: 18, key: 'autoPlan', value: 'on' },
      { t: 'life', age: 18, key: 'autoApprovalJob', value: 'off' },
      { t: 'life', age: 18, key: 'rt:familyDinner', value: 'off' },
      { t: 'life', age: 18, key: 'rt:familyAtHome', value: 'on' },
    ];
    const a = runLife(data, cfg, undefined, actions);
    const b = runLife(data, cfg, undefined, actions);
    expect(a).toEqual(b);
    if ('infeasible' in a) throw new Error('infeasible');
    expect(a.events.some((e) => e.id === 'autoJobSearch')).toBe(true);
    expect(a.events.some((e) => e.id === 'rt_familyAtHome')).toBe(true);
    expect(a.events.some((e) => e.id === 'rt_familyDinner')).toBe(false);
  });
});
