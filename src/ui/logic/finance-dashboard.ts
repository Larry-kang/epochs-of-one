import { investedValue } from '../../engine/finance/portfolio.ts';
import { rentalEquity, rentalOccupancy, rentalOperation } from '../../engine/finance/rentals.ts';
import { incomeDist, rentalQuote, type DataBundle, type RentalQuote } from '../../engine/life/sim.ts';
import type { LifeState } from '../../engine/life/state.ts';

interface ClosedYearFinance {
  age: number;
  year: number;
  income: number;
  tax: number;
  /** Recorded income (including any pension or annuity), less tax; excludes separately booked rental receipts. */
  afterTaxIncome: number;
  /** Recorded living spend, including any rent for the character's own residence. */
  consumption: number;
  rent: number;
  /** Scheduled, not paid. This incorporates rental mortgages, so do not subtract it again from rentalCashflow. */
  debtServiceDue: number;
  rentalIncome?: number;
  rentalOperatingCost?: number;
  rentalCashflow?: number;
}

interface EstimatedOutflows {
  /** Current annualized quote for existing mortgages and active personal loans, not prior amounts actually paid. */
  annualDebtService: number;
  /** Typical occupancy and fees at current property values, without assuming rent receipts are available. */
  annualRentalOperating: number;
  annualFixedOutflows: number;
  /** Last completed independent life's living spend as a budgeting baseline, not a forecast. */
  annualLivingBaseline?: number;
  annualBaselineOutflows?: number;
  monthlyBaselineOutflows?: number;
}

export interface FinanceDashboard {
  cash: number;
  invested: number;
  homeEquity: number;
  rentalEquity: number;
  unsecuredDebt: number;
  netWorth: number;
  last?: ClosedYearFinance;
  estimated: EstimatedOutflows;
}

export function financeDashboard(data: DataBundle, s: LifeState): FinanceDashboard {
  const cash = s.econ.cash;
  const invested = investedValue(s.portfolio);
  const homeEquity = s.house ? s.house.value - s.house.balance : 0;
  const rentals = rentalEquity(s.rentals);
  const unsecuredDebt = s.credit.unsecuredDebt + s.loans.reduce((sum, loan) => sum + (loan.status === 'active' ? loan.balance : 0), 0);
  // A dying character's last row can be fractional; never treat it as a full-year spending baseline.
  const row = s.years[s.years.length - (s.death ? 2 : 1)];
  const last = row ? {
    age: row.age, year: row.calYear, income: row.income, tax: row.tax, afterTaxIncome: row.income - row.tax,
    consumption: row.consumption, rent: row.rent, debtServiceDue: row.debtService,
    rentalIncome: row.rentalIncome, rentalOperatingCost: row.rentalCost, rentalCashflow: row.rentalCashflow,
  } : undefined;
  const annualDebtService = s.house?.balance || s.loans.some((loan) => loan.status === 'active') || s.rentals?.some((rental) => rental.balance > 0)
    ? rentalQuote(data, s, 0).existingService : 0;
  const year = s.born.year + s.age;
  const annualRentalOperating = (s.rentals ?? []).reduce((sum, property) => {
    const meanIncome = incomeDist(data.country(property.country), Math.min(year, 2100)).d.mean;
    const fullRent = property.grossRent0 * meanIncome / property.meanIncome0;
    return sum + rentalOperation(fullRent, property.value, rentalOccupancy(property.management), property.management).operatingCost;
  }, 0);
  const annualFixedOutflows = annualDebtService + annualRentalOperating;
  const annualLivingBaseline = row && row.age >= 18 && (row.inLabor || s.econ.retired) && !s.death ? row.consumption : undefined;
  const annualBaselineOutflows = annualLivingBaseline === undefined ? undefined : annualLivingBaseline + annualFixedOutflows;
  return {
    cash, invested, homeEquity, rentalEquity: rentals, unsecuredDebt, netWorth: cash + invested + homeEquity + rentals - unsecuredDebt, last,
    estimated: {
      annualDebtService, annualRentalOperating, annualFixedOutflows, annualLivingBaseline, annualBaselineOutflows,
      monthlyBaselineOutflows: annualBaselineOutflows === undefined ? undefined : annualBaselineOutflows / 12,
    },
  };
}

export function rentalReserve(dashboard: FinanceDashboard, quote: Pick<RentalQuote, 'down' | 'pmt' | 'operatingCost'>) {
  const cashAfterDown = dashboard.cash - quote.down;
  const baseline = dashboard.estimated.annualBaselineOutflows;
  const annualBaselineOutflows = baseline === undefined ? undefined : baseline + quote.pmt + quote.operatingCost;
  const monthlyBaselineOutflows = annualBaselineOutflows === undefined ? undefined : annualBaselineOutflows / 12;
  const reserveMonths = monthlyBaselineOutflows !== undefined && monthlyBaselineOutflows > 0
    ? Math.max(0, cashAfterDown) / monthlyBaselineOutflows : undefined;
  return { cashAfterDown, annualBaselineOutflows, monthlyBaselineOutflows, reserveMonths };
}
