import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { advanceYear, applyAction, newLife, rentalQuote } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import { financeDashboard, rentalReserve } from '../../src/ui/logic/finance-dashboard.ts';

const data = loadBundleFromDisk();
function sample(age = 45): LifeState {
  for (let i = 0; i < 32; i++) {
    let state = newLife(data, {
      seed: 'finance-dashboard-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
      constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, urban: { kind: 'random' }, quintile: { kind: 'fixed', value: 4 } },
    });
    if ('infeasible' in state) continue;
    while (!state.death && state.age < age) state = advanceYear(data, state);
    if (!state.death && !advanceYear(data, state).death) {
      return { ...state, econ: { ...state.econ, cash: 3e6, incomeReal: 8e5, employed: true } };
    }
  }
  throw new Error('need a living fixture');
}

describe('Finance dashboard past vs. estimated numbers', () => {
  it('subtracts booked tax, keeps rental receipts separate, and does not repeat own rent in the living baseline', () => {
    const state = sample();
    const row = { ...state.years.at(-1)!, inLabor: true, income: 10000, tax: 1000, consumption: 4000, rent: 1300,
      rentalIncome: 3000, rentalCost: 700, rentalCashflow: 300, debtService: 2000 };
    state.years = [...state.years.slice(0, -1), row];
    const result = financeDashboard(data, state);
    expect(result.last).toMatchObject({ afterTaxIncome: 9000, rentalIncome: 3000, rentalCashflow: 300, debtServiceDue: 2000 });
    expect(result.estimated.annualLivingBaseline).toBe(4000);
    expect(result.estimated.annualBaselineOutflows).toBe(4000);
  });
  it('uses current balances for equity and includes existing rental overhead and contractual mortgage dues exactly once', () => {
    let state = sample();
    state = applyAction(data, state, { t: 'buyHouse', age: state.age, term: 30 });
    state = applyAction(data, state, { t: 'buyRental', age: state.age, term: 30, management: 'agent' });
    state = { ...state, credit: { ...state.credit, unsecuredDebt: 2000 } };
    const result = financeDashboard(data, state);
    expect(state.house).toBeDefined();
    expect(state.rentals?.length).toBe(1);
    const quote = rentalQuote(data, state, 30);
    expect(result.estimated.annualDebtService).toBeCloseTo(quote.existingService);
    expect(result.estimated.annualRentalOperating).toBeGreaterThan(state.rentals![0]!.value * 0.015);
    expect(result.estimated.annualFixedOutflows).toBeCloseTo(quote.existingService + result.estimated.annualRentalOperating);
    expect(result.netWorth).toBeCloseTo(result.cash + result.invested + result.homeEquity + result.rentalEquity - 2000);
    const reserve = rentalReserve(result, quote);
    expect(reserve.cashAfterDown).toBeCloseTo(result.cash - quote.down);
    expect(reserve.annualBaselineOutflows).toBeCloseTo(result.estimated.annualBaselineOutflows! + quote.pmt + quote.operatingCost);
    expect(reserve.reserveMonths).toBeCloseTo(reserve.cashAfterDown / reserve.monthlyBaselineOutflows!);
  });
  it('reports no runway without an independent-year baseline and zero when the available cash is negative', () => {
    const minor = financeDashboard(data, sample(12));
    expect(minor.estimated.annualBaselineOutflows).toBeUndefined();
    expect(rentalReserve(minor, { down: 10, pmt: 20, operatingCost: 30 }).reserveMonths).toBeUndefined();
    const adult = financeDashboard(data, sample());
    const result = rentalReserve(adult, { down: adult.cash + 120, pmt: 20, operatingCost: 30 });
    expect(result.cashAfterDown).toBe(-120);
    expect(result.reserveMonths).toBe(0);
  });
});
