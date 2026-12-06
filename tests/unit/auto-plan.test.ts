import { describe, expect, it } from 'vitest';
import type { InvestAsset } from '../../src/engine/finance/access.ts';
import { autoProfile, planAutoCareer, planAutoInvestment, planAutoLifestyle, rentalAutoGate, type AutoProfile } from '../../src/engine/life/autoPlan.ts';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { newLife } from '../../src/engine/life/sim.ts';
import { itemById, itemState } from '../../src/engine/life/spend.ts';

const profile: AutoProfile = { route: 'equity', risk: 'high', family: 0.9, fitness: 0.9 };
const investment = {
  profile, age: 30, smart: 75, cash: 10_000, invested: 0, reserve: 7_500, income: 12_000,
  employed: true, retired: false, unsecuredDebt: 0, dueMissed: false, canBuy: (() => true) as (a: InvestAsset) => boolean,
};
const job = {
  seed: 'A', age: 30, firstWorkingAge: 23, employed: true, retired: false, inLabor: true,
  happy: 50, smart: 100, social: 100, wageStagnant: false, changedThisYear: false, previousWage: 100,
  offers: [
    { id: 'lowerPay', wage: 105, quality: 55, currentQuality: 50, fit: 1 },
    { id: 'payRaise', wage: 110, quality: 55, currentQuality: 50, fit: 1 },
    { id: 'quality', wage: 100, quality: 75, currentQuality: 50, fit: 1 },
    { id: 'ineligible', wage: 200, quality: 75, currentQuality: 50, fit: 0.1 },
  ],
};
const lifestyle = {
  profile, age: 30, health: 44, healthDropping: true, bond: 45, smart: 34, hasFamily: true, employed: true,
  freeCash: 1_000, price: (id: string) => id === 'familyAtHome' || id === 'parkWalk' ? 0 : 40,
  eligible: (() => true) as (id: string) => boolean, setting: (() => undefined) as (id: string) => undefined,
  lastBought: (() => undefined) as (id: string) => undefined, alreadyBought: [], existingHabits: ['dining', 'checkup'],
};

describe('annual auto-player policies', () => {
  it('chooses seeded, stable tastes without making every character identical', () => {
    const p = autoProfile('LIFE-1', 56);
    expect(autoProfile('LIFE-1', 56)).toEqual(p);
    const sample = Array.from({ length: 30 }, (_, i) => autoProfile('LIFE-' + i, 56));
    expect(new Set(sample.map(s => s.route)).size).toBe(3);
    expect(new Set(sample.map(s => s.risk)).size).toBe(3);
  });
  it('invests with a cash floor, only available instruments, max 5% BTC and no leverage', () => {
    const p = planAutoInvestment(investment);
    expect(p.pause).toBe(false);
    expect(p.target.eqWorld).toBeGreaterThan(0);
    expect(p.target.gold).toBeGreaterThan(0);
    expect(p.target.btc).toBeGreaterThan(0);
    expect(p.target.btc).toBeLessThanOrEqual(0.05);
    expect(p.target.levEq).toBeUndefined();
    expect(Object.values(p.target).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(0.25);
    expect(planAutoInvestment({ ...investment, canBuy: a => a === 'eqHome' }).target).toEqual({ eqHome: 0.25 });
    expect(planAutoInvestment({ ...investment, canBuy: () => false }).pause).toBe(true);
  });
  it('pauses new trades under pressure, adjusts retirement risk, and saves for rental only with permission', () => {
    for (const override of [{ employed: false }, { cash: 4_000 }, { dueMissed: true }, { unsecuredDebt: 10 }, { age: 17 }]) {
      expect(planAutoInvestment({ ...investment, ...override }).pause).toBe(true);
    }
    expect(planAutoInvestment({ ...investment, retired: true }).target.btc).toBeUndefined();
    expect(planAutoInvestment({ ...investment, familyPressure: true }).target.btc).toBeUndefined();
    const seeking = { ...investment, profile: { ...profile, route: 'rental' as const } };
    expect(planAutoInvestment(seeking).savingForRental).toBe(false);
    expect(planAutoInvestment({ ...seeking, rentalEnabled: true }).savingForRental).toBe(true);
  });
  it('rejects rental purchases that fail reserve, affordability stress, activity or debt gates', () => {
    const base = { profile: { ...profile, route: 'rental' as const }, cash: 10_000, down: 5_000, reserve: 5_000, income: 10_000, stressCashflow: -500, employed: true, dueMissed: false, unsecuredDebt: 0, alreadyBought: false, quoteOK: true };
    expect(rentalAutoGate(base)).toBe(true);
    for (const override of [{ down: 5_001 }, { stressCashflow: -501 }, { alreadyBought: true }, { dueMissed: true }, { quoteOK: false }]) {
      expect(rentalAutoGate({ ...base, ...override })).toBe(false);
    }
  });
  it('searches periodically and while unemployed, with no duplicate moves or poor offer acceptance', () => {
    expect(planAutoCareer({ ...job, lastSearchAge: 28 }).searched).toBe(false);
    expect(planAutoCareer({ ...job, changedThisYear: true }).searched).toBe(false);
    expect(planAutoCareer({ ...job, employed: false, lastSearchAge: 29 }).searched).toBe(true);
    const planned = planAutoCareer(job);
    expect(planned.searched).toBe(true);
    expect(planAutoCareer(job)).toEqual(planned);
    expect(planAutoCareer({ ...job, offers: [...job.offers].reverse() })).toEqual(planned);
    expect(planAutoCareer({ ...job, offers: [job.offers[0]!, job.offers[3]!] }).offer).toBeUndefined();
    const varied = Array.from({ length: 20 }, (_, i) => planAutoCareer({ ...job, seed: 'J-' + i }).offer?.id);
    expect(varied.some(o => o === 'payRaise' || o === 'quality')).toBe(true);
    expect(varied.every(o => o === undefined || o === 'payRaise' || o === 'quality')).toBe(true);
  });
  it('prioritizes family dinner and coaching, honors opt-outs and avoids duplicate routines', () => {
    const chosen = planAutoLifestyle(lifestyle);
    expect(chosen).toEqual(['familyDinner', 'coachCourse']);
    expect(itemById('familyDinner')?.bond).toBeGreaterThan(0);
    expect(itemById('coachCourse')?.cd).toBe(2);
    const optOut = planAutoLifestyle({ ...lifestyle, setting: id => id === 'coachCourse' ? 'off' as const : undefined });
    expect(optOut).toContain('gym');
    expect(optOut).not.toContain('coachCourse');
    const recentlyCoached = planAutoLifestyle({ ...lifestyle, lastBought: id => id === 'coachCourse' ? 29 : undefined });
    expect(recentlyCoached).toContain('gym');
    const manuallyBought = planAutoLifestyle({ ...lifestyle, alreadyBought: ['gym'] });
    expect(manuallyBought).not.toContain('coachCourse');
    expect(manuallyBought).not.toContain('gym');
  });
  it('prevents a same-item manual purchase immediately after automated coaching', () => {
    const data = loadBundleFromDisk();
    const birth = newLife(data, { seed: 'auto-coaching', era: { kind: 'past', year: 1980 }, nowYear: 2026, engineVersion: 'test' });
    if ('infeasible' in birth) throw new Error('unexpected infeasible birth');
    const s = { ...birth, age: 30, econ: { ...birth.econ, cash: 1e7 }, flags: { 'auto:buy:coachCourse': 29 } };
    expect(itemState(data, s, 'coachCourse').why).toBe('cooldown');
    expect(itemState(data, { ...s, age: 31 }, 'coachCourse').ok).toBe(true);
  });
  it('falls back to free alternatives, limits total cost, and supports explicit fixed-only controls', () => {
    expect(planAutoLifestyle({ ...lifestyle, freeCash: 0 })).toEqual(['familyAtHome', 'parkWalk']);
    expect(planAutoLifestyle({ ...lifestyle, freeCash: 400 })).toEqual(['familyDinner', 'parkWalk']);
    expect(planAutoLifestyle({ ...lifestyle, automatic: false, setting: id => id === 'checkup' ? 'on' : undefined })).toEqual(['checkup']);
    expect(planAutoLifestyle({ ...lifestyle, hasFamily: false })).not.toContain('familyDinner');
  });
});
