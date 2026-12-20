import type { Iso3 } from '../data/types.ts';
import { PARAMS } from '../params.ts';

export type RentalTerm = 0 | 30;
export const RENTAL = { ltv: 0.60, grossYield: 0.06, upkeep: 0.015, bigRepair: 0.05, reserveFraction: 0.25 } as const;

/** Game assumptions, not country-specific quotes. Real amounts are deflated by the engine. */
export interface Rental {
  country: Iso3;
  value: number;
  boughtYear: number;
  grossRent: number;
  balance: number;
  rate: number;
  payment: number;
  termLeft: number;
  missed: number;
  vacant: boolean;
  lastCashflow?: number;
  lastOccupiedMonths?: number;
  lastRepair?: number;
}
export function rentalYear(fullRent: number, value: number, wasVacant: boolean, vacancyDraw: number, repairDraw: number) {
  // A full vacancy can persist across years. Keep these simple, visible game assumptions.
  const months = vacancyDraw < (wasVacant ? 0.35 : 0.06) ? 0 : vacancyDraw < (wasVacant ? 0.65 : 0.36) ? 10 : 12;
  const repair = repairDraw < 0.08 ? value * RENTAL.bigRepair : 0;
  return { months, rent: fullRent * months / 12, repair, cost: value * RENTAL.upkeep + repair };
}
export const rentalSale = (r: Rental): number => r.value * (1 - PARAMS.sellCost.value) - r.balance;
