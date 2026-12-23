import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { advanceYear, applyAction, newLife, type LifeConfig } from '../../src/engine/life/sim.ts';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import {
  autoProfile,
  decideAutoJobOffer,
  planAutoHousing,
  planAutoInvestment,
  planAutoLifestyle,
  planAutoLivingStandard,
} from '../../src/engine/life/autoPlan.ts';

const data = loadBundleFromDisk();
const cfg: LifeConfig = { seed: 'annual-policy', era: { kind: 'past', year: 1975 }, nowYear: 2026, engineVersion: '0.10.0',
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' } } };
function fixture(): LifeState {
  let s = newLife(data, cfg);
  if ('infeasible' in s) throw Error('birth failed');
  for (let i = 0; i < 32 && !s.death; i++) s = advanceYear(data, s);
  if (s.death) throw Error('fixture died');
  return s;
}
const set = (s: LifeState, key: string, value = 'on') => applyAction(data, s, { t: 'life', age: s.age, key, value });
describe('standalone annual auto life', () => {
  it('opts in per saved life without modifying unconfigured years', () => {
    const base = fixture();
    expect(advanceYear(data, base).flags.autoProfileSmart).toBeUndefined();
    const enabled = set(base, 'autoPlan');
    expect(enabled.years).toEqual(base.years);
    expect(enabled.actions.at(-1)).toMatchObject({ key: 'autoPlan', value: 'on', age: base.age });
    expect(advanceYear(data, enabled).flags.autoProfileSmart).toEqual(expect.any(Number));
    expect(advanceYear(data, enabled)).toEqual(advanceYear(data, enabled));
  });
  it('respects an allocation made before enabling and allows explicit hand-back', () => {
    const base = fixture();
    const custom = applyAction(data, base, { t: 'alloc', age: base.age, target: { eqWorld: 0.2 } });
    const enabled = set(custom, 'autoPlan');
    expect(enabled.flags.autoInvestManual).toBe(true);
    expect(set(enabled, 'autoInvestManual', 'off').flags.autoInvestManual).toBe(false);
    const active = { ...enabled, flags: { ...enabled.flags, autoInvestManual: false, autoPortfolio: true }, portfolio: { ...enabled.portfolio, rebalance: true } };
    expect(set(active, 'autoInvest', 'off').portfolio).toMatchObject({ rebalance: false, target: {} });
    expect(applyAction(data, active, { t: 'alloc', age: active.age, target: { gold: 0.1 } }).flags.autoInvestManual).toBe(true);
  });
  it('replays a real generated job offer and never hires before acceptance', () => {
    let s = set(fixture(), 'autoPlan');
    const initialCareer = s.career.mult;
    let previous = s;
    for (let i = 0; i < 24 && !s.autoJob && !s.death; i++) {
      previous = s;
      s = advanceYear(data, s);
    }
    expect(s.autoJob).toBeDefined();
    expect(s.flags.autoJobHiredAge).toBeUndefined();
    expect(initialCareer).toBeGreaterThan(0);
    expect(advanceYear(data, previous)).toEqual(s);
    const offerAge = s.age;
    const after = applyAction(data, s, { t: 'autoJob', age: offerAge, accept: true });
    expect(after.flags.autoJobHiredAge).toBe(offerAge);
    expect(after.autoJob).toBeUndefined();
  });

  it('keeps job offers explicit, age-bound, one-use, and a refusal does not change career', () => {
    const base = set(fixture(), 'autoPlan');
    const withOffer = { ...base, autoJob: { age: base.age, wage: 22000, currentWage: 19500, quality: 75, currentQuality: 60, multiplier: 1.12 } };
    const attempt = applyAction(data, withOffer, { t: 'autoJob', age: base.age - 1, accept: true });
    expect(attempt).toEqual(withOffer);
    const no = applyAction(data, withOffer, { t: 'autoJob', age: base.age, accept: false });
    expect(no.career).toEqual(base.career);
    expect(no.autoJob).toBeUndefined();
    const yes = applyAction(data, withOffer, { t: 'autoJob', age: base.age, accept: true });
    expect(yes.career.mult).toBeCloseTo(base.career.mult * 1.12);
    expect(yes.actions.at(-1)?.t).toBe('autoJob');
    expect(applyAction(data, yes, { t: 'autoJob', age: base.age, accept: true })).toEqual(yes);
    expect(set(withOffer, 'autoPlan', 'off').autoJob).toBeUndefined();
  });
});

describe('contextual deterministic auto decisions (issue #43)', () => {
  const canAll = () => true;
  const equityProfile = { route: 'equity' as const, risk: 'medium' as const, family: 0.6, fitness: 0.6, homeBias: 0.7 };

  it('adapts investment allocation to debt, cash reserve, age, and family pressure deterministically', () => {
    const indebted = planAutoInvestment({
      profile: equityProfile, seed: 'inv-1', age: 30, smart: 70, cash: 50_000, invested: 0,
      reserve: 12_000, income: 30_000, employed: true, retired: false, unsecuredDebt: 5_000,
      dueMissed: false, canBuy: canAll,
    });
    expect(indebted.pause).toBe(true);
    expect(indebted.target).toEqual({});

    const tightCash = planAutoInvestment({
      profile: equityProfile, seed: 'inv-1', age: 30, smart: 70, cash: 10_000, invested: 0,
      reserve: 12_000, income: 30_000, employed: true, retired: false, unsecuredDebt: 0,
      dueMissed: false, canBuy: canAll,
    });
    expect(tightCash.pause).toBe(true);

    const youngSingle = planAutoInvestment({
      profile: equityProfile, seed: 'inv-1', age: 28, smart: 70, cash: 80_000, invested: 20_000,
      reserve: 15_000, income: 40_000, employed: true, retired: false, unsecuredDebt: 0,
      dueMissed: false, canBuy: canAll, married: false, kids: 0,
    });
    const youngSingleRepeat = planAutoInvestment({
      profile: equityProfile, seed: 'inv-1', age: 28, smart: 70, cash: 80_000, invested: 20_000,
      reserve: 15_000, income: 40_000, employed: true, retired: false, unsecuredDebt: 0,
      dueMissed: false, canBuy: canAll, married: false, kids: 0,
    });
    expect(youngSingle).toEqual(youngSingleRepeat);
    expect(youngSingle.pause).toBe(false);
    expect(youngSingle.riskShare).toBeGreaterThan(0.4);

    const olderFamily = planAutoInvestment({
      profile: equityProfile, seed: 'inv-1', age: 58, smart: 70, cash: 80_000, invested: 20_000,
      reserve: 15_000, income: 40_000, employed: true, retired: false, unsecuredDebt: 0,
      dueMissed: false, canBuy: canAll, married: true, kids: 2, familyPressure: true,
    });
    expect(olderFamily.pause).toBe(false);
    expect(olderFamily.riskShare).toBeLessThan(youngSingle.riskShare);
    expect(olderFamily.defensiveShare).toBeGreaterThan(0);
  });

  it('decides buy vs rent vs distress-sell housing based on affordability, family, and stress', () => {
    const baseQuote = { ok: true, price: 200_000, down: 40_000, pmt: 10_000, term: 30, dsrMax: 0.4 };
    const altQuote = { ok: true, price: 200_000, down: 40_000, pmt: 8_500, term: 40, dsrMax: 0.4 };

    // Fails reserve guardrail after down payment
    expect(planAutoHousing({
      seed: 'house-1', age: 32, retireAge: 65, profile: equityProfile,
      cash: 42_000, reserve: 15_000, income: 40_000, employed: true, retired: false,
      workYears: 5, unsecuredDebt: 0, dueMissed: false, married: true, kids: 1,
      rent: 8_000, existingService: 0, quote: baseQuote, altQuote,
    })).toMatchObject({ action: 'hold', reason: 'unaffordable' });

    // Comfortable family buys deterministically (and falls back to 40y term when 30y exceeds comfortable DSR)
    const tight30 = { ...baseQuote, pmt: 16_000 };
    const buyPlan = planAutoHousing({
      seed: 'house-1', age: 34, retireAge: 65, profile: equityProfile,
      cash: 90_000, reserve: 15_000, income: 40_000, employed: true, retired: false,
      workYears: 6, unsecuredDebt: 0, dueMissed: false, married: true, kids: 2,
      rent: 9_000, existingService: 0, quote: tight30, altQuote,
    });
    expect(buyPlan).toMatchObject({ action: 'buy', term: 40, reason: 'family' });
    expect(buyPlan).toEqual(planAutoHousing({
      seed: 'house-1', age: 34, retireAge: 65, profile: equityProfile,
      cash: 90_000, reserve: 15_000, income: 40_000, employed: true, retired: false,
      workYears: 6, unsecuredDebt: 0, dueMissed: false, married: true, kids: 2,
      rent: 9_000, existingService: 0, quote: tight30, altQuote,
    }));

    // Single with low homeBias and cheap rent prefers renting
    const rentProfile = { ...equityProfile, homeBias: 0.05 };
    let sawRent = false;
    for (let age = 24; age < 40; age++) {
      const p = planAutoHousing({
        seed: 'house-rent', age, retireAge: 65, profile: rentProfile,
        cash: 60_000, reserve: 12_000, income: 40_000, employed: true, retired: false,
        workYears: 2, unsecuredDebt: 0, dueMissed: false, married: false, kids: 0,
        rent: 4_000, existingService: 0, quote: baseQuote, altQuote,
      });
      if (p.action === 'rent') { sawRent = true; break; }
    }
    expect(sawRent).toBe(true);

    // Owned home under mortgage distress with positive equity triggers auto sell
    expect(planAutoHousing({
      seed: 'house-1', age: 40, retireAge: 65, profile: equityProfile,
      cash: 1_000, reserve: 15_000, income: 0, employed: false, retired: false,
      workYears: 10, unsecuredDebt: 5_000, dueMissed: true, married: false, kids: 0,
      rent: 0, existingService: 10_000, house: { value: 220_000, balance: 120_000, missed: 1 },
      quote: baseQuote,
    })).toMatchObject({ action: 'sell', reason: 'stress' });
  });

  it('adjusts living standard and discretionary spending by cash, debt, health, and family', () => {
    const tight = planAutoLivingStandard({
      seed: 'liv-1', age: 30, profile: equityProfile, cash: 2_000, reserve: 12_000,
      income: 20_000, unsecuredDebt: 4_000, dueMissed: false,
      health: 75, happy: 65, social: 60, hasFamily: false, kids: 0, retired: false,
    });
    expect(tight).toMatchObject({ tier: 'frugal', diet: 'frugal', gifts: 'low' });

    const comfy = planAutoLivingStandard({
      seed: 'liv-1', age: 35, profile: equityProfile, cash: 40_000, reserve: 12_000,
      income: 35_000, unsecuredDebt: 0, dueMissed: false,
      health: 75, happy: 60, social: 60, hasFamily: true, kids: 1, retired: false,
    });
    expect(comfy).toMatchObject({ tier: 'comfortable', diet: 'healthy', insure: 'basic' });

    const prices: Record<string, number> = { parkWalk: 0, library: 0, dining: 300, tripHome: 1200, eduFund: 2000 };
    const tightSpend = planAutoLifestyle({
      profile: equityProfile, seed: 'liv-1', age: 30, health: 70, healthDropping: false,
      bond: 60, smart: 60, hasFamily: false, employed: true, freeCash: 0,
      reserve: 12_000, unsecuredDebt: 4_000, dueMissed: false, happy: 50,
      price: (id) => prices[id] ?? 500, eligible: (id) => id in prices,
      setting: () => undefined, lastBought: () => undefined, alreadyBought: [], existingHabits: ['dining'],
    });
    expect(tightSpend.every((id) => (prices[id] ?? 1) === 0)).toBe(true);

    const affluentSpend = planAutoLifestyle({
      profile: equityProfile, seed: 'liv-1', age: 35, health: 70, healthDropping: false,
      bond: 60, smart: 60, hasFamily: true, employed: true, freeCash: 30_000,
      reserve: 12_000, unsecuredDebt: 0, dueMissed: false, happy: 55, kids: 1,
      price: (id) => prices[id] ?? 500, eligible: (id) => id in prices,
      setting: () => undefined, lastBought: () => undefined, alreadyBought: [], existingHabits: [],
    });
    expect(affluentSpend.some((id) => (prices[id] ?? 0) > 0)).toBe(true);
  });

  it('supports optional full-auto job offer handling without pausing and logs financial decisions deterministically', () => {
    expect(decideAutoJobOffer({
      seed: 'job-1', age: 30, offerId: 'o:0', profile: autoProfile('job-1', 60),
      employed: false, wage: 20_000, currentWage: 0, quality: 65, currentQuality: 60,
      cash: 5_000, reserve: 10_000, hasFamily: false,
    })).toBe(true);

    const runFullAuto = () => {
      let s = newLife(data, {
        seed: 'full-auto-43', era: { kind: 'past', year: 1980 }, nowYear: 2026, engineVersion: '0.25.0',
        constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' }, quintile: { kind: 'fixed', value: 4 } },
      });
      if ('infeasible' in s) throw Error('birth failed');
      s = set(s, 'autoPlan', 'on');
      s = set(s, 'autoJobAuto', 'on');
      for (let i = 0; i < 60 && !s.death; i++) {
        s = advanceYear(data, s);
        expect(s.autoJob).toBeUndefined();
      }
      return s;
    };

    const first = runFullAuto();
    const second = runFullAuto();
    expect(first).toEqual(second);

    const ids = new Set(first.events.map((e) => e.id));
    expect(ids.has('autoInvestSet')).toBe(true);
    expect(ids.has('autoLivingUp') || ids.has('autoLivingCut')).toBe(true);
    expect(ids.has('autoHouseBuy') || ids.has('autoHouseRent')).toBe(true);
    expect(ids.has('autoJobAccepted') || ids.has('autoJobDeclined')).toBe(true);
  });

  it('registers and translates all auto financial and routine event ids (no raw ids in life log)', async () => {
    const { ENGINE_EVENT_IDS } = await import('../../src/engine/content/registry.ts');
    const { eventText } = await import('../../src/ui/i18n.ts');
    const engineSet = new Set<string>(ENGINE_EVENT_IDS);
    const autoEventIds = [
      'autoInvestSet', 'autoInvestPause', 'autoHouseBuy', 'autoHouseRent', 'autoHouseSell', 'autoLivingUp', 'autoLivingCut',
      'rt_familyDinner', 'rt_familyAtHome', 'rt_coachCourse', 'rt_gym', 'rt_parkWalk', 'rt_checkup',
      'rt_eduFund', 'rt_allowance', 'rt_giftParents', 'rt_onlineCourse', 'rt_languageCourse', 'rt_certificate',
      'rt_dining', 'rt_concert', 'rt_spa', 'rt_tripHome', 'rt_library', 'rt_donateSmall',
    ];
    for (const id of autoEventIds) {
      expect(engineSet.has(id), `ENGINE_EVENT_IDS missing ${id}`).toBe(true);
      expect(eventText(id, { amount: '100', price: '1000', term: 30, riskPct: 60, safePct: 40 }), `eventText fallback for ${id}`).not.toBe(id);
    }
  });
});
