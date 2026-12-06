// Rental-property game assumptions. These are not empirical market or lending rules.
import type { Iso3 } from '../data/types.ts';
import { PARAMS } from '../params.ts';

export const RENTAL_TERMS = [0, 20, 30] as const;
export type RentalTerm = typeof RENTAL_TERMS[number];
export type RentalManagement = 'self' | 'agent';
export const RENTAL_PARAMS = {
  maxProperties: 3,
  cashMinAge: 18,
  ltv: 0.60,
  grossYield: 0.06,
  typicalOccupancy: 0.90,
  operatingCost: 0.015,
  agentFee: 0.08, // share of collected rent
  stressVacancyMonths: 2,
  stressRateIncrease: 0.02,
  maxManagementStress: 2,
} as const;

export interface RentalProperty {
  id: string;
  country: Iso3;
  value: number;
  price0: number;
  boughtYear: number;
  balance: number;
  termLeft: number;
  missed: number;
  est: boolean;
  management: RentalManagement;
  grossRent0: number;
  meanIncome0: number;
  lastGrossRent?: number;
  lastOperatingCost?: number;
  lastCashflow?: number;
  lastOccupiedMonths?: number;
}

export const rentalSaleNet = (p: RentalProperty): number => p.value * (1 - PARAMS.sellCost.value) - p.balance;
export const rentalEquity = (p: readonly RentalProperty[] = []): number => p.reduce((sum, r) => sum + r.value - r.balance, 0);
export const rentalOccupancy = (mode: RentalManagement): number =>
  RENTAL_PARAMS.typicalOccupancy + (mode === 'agent' ? 0.2 / 12 : 0);

// At 5%, 15%, 50%, 30% the expected occupancy is 10.8 / 12. Agent limits each poor draw by one month.
export function rentalOccupiedMonths(u: number, mode: RentalManagement): number {
  const self = u < 0.05 ? 7 : u < 0.20 ? 9 : u < 0.70 ? 11 : 12;
  return self + (mode === 'agent' && self < 11 ? 1 : 0);
}

export function rentalOperation(fullRent: number, value: number, occupancy: number, management: RentalManagement) {
  const gross = fullRent * Math.max(0, Math.min(1, occupancy));
  const operatingCost = value * RENTAL_PARAMS.operatingCost + (management === 'agent' ? gross * RENTAL_PARAMS.agentFee : 0);
  return { gross, operatingCost, net: gross - operatingCost };
}
