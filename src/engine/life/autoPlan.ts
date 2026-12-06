// Annual auto-player policy. All amounts use the same units as the life ledger.
// These are gameplay parameters, not country laws, market forecasts, or recommendations.
import type { InvestAsset } from '../finance/access.ts';
import { rngFromString } from '../rng/streams.ts';

export const AUTO_PLAN = {
  reserveYears: 1,
  btcMaxShare: 0.05,
  propertyStressIncomeMax: 0.05,
  careerEveryYears: 3,
  lowJobHappiness: 45,
  raiseMin: 0.10,
  qualityGainMin: 15,
  routineMax: 2,
  routineBudgetShare: 0.10,
  lowHealth: 55,
  lowFamilyBond: 55,
} as const;

export type AutoRoute = 'defensive' | 'equity' | 'rental';
export type AutoRisk = 'low' | 'medium' | 'high';
export interface AutoProfile { route: AutoRoute; risk: AutoRisk; family: number; fitness: number }

/** Compute once using the character's intelligence at activation; persist that input for reloads. */
export function autoProfile(seed: string, smart: number): AutoProfile {
  const tendency = Math.max(0, Math.min(100, smart)) / 100;
  const random = rngFromString(`${seed}:auto-profile:v1`);
  const routes = ['defensive', 'equity', 'rental'] as const;
  const risks = ['low', 'medium', 'high'] as const;
  return {
    route: routes[random.weighted([3, 4 + tendency * 2, 2])]!,
    risk: risks[random.weighted([3 + tendency, 5, 2])]!,
    family: random.next(),
    fitness: random.next(),
  };
}

interface InvestmentInput {
  profile: AutoProfile; age: number; smart: number; cash: number; invested: number;
  reserve: number; income: number; employed: boolean; retired: boolean;
  unsecuredDebt: number; dueMissed: boolean; canBuy: (asset: InvestAsset) => boolean;
  /** False when the player has not allowed automatic acquisition, or already owns the maximum. */
  rentalEnabled?: boolean;
  familyPressure?: boolean;
}
interface InvestmentPlan {
  target: Partial<Record<InvestAsset, number>>; pause: boolean; savingForRental: boolean;
}
/** A paused plan does not trade. Cash is conserved without treating unsold holdings as cash. */
export function planAutoInvestment(x: InvestmentInput): InvestmentPlan {
  const wealth = x.cash + Math.max(0, x.invested);
  const pause = x.age < 18 || wealth <= 0 || x.cash <= x.reserve || x.unsecuredDebt > 0
    || x.dueMissed || (!x.retired && (!x.employed || x.income <= 0));
  const target: InvestmentPlan['target'] = {};
  if (pause) return { target, pause, savingForRental: false };
  const savingForRental = x.profile.route === 'rental' && !!x.rentalEnabled && x.employed && !x.retired;
  const cap = Math.min(1 - x.reserve / wealth, savingForRental ? 0.25 : 0.90);
  const risk = x.profile.risk === 'low' ? 0.65 : x.profile.risk === 'high' ? 1.15 : 1;
  const ageShare = Math.min(0.80, Math.max(0.20, (110 - x.age) / 100));
  const conservative = x.retired || x.familyPressure;
  const share = Math.min(cap, ageShare * risk * (x.profile.route === 'defensive' ? 0.40 : 1) * (conservative ? 0.65 : 1));
  const equity = (['eqWorld', 'eqHome'] as const).find(x.canBuy);
  const canGold = x.canBuy('gold');
  const gold = canGold && (x.profile.route === 'defensive' || x.smart >= 60) ? share * (x.profile.route === 'defensive' ? 0.50 : 0.15) : 0;
  const btc = !conservative && x.profile.route === 'equity' && x.profile.risk === 'high'
    && x.age < 55 && equity && x.canBuy('btc') ? Math.min(AUTO_PLAN.btcMaxShare, share * 0.07) : 0;
  if (gold > 0) target.gold = gold;
  if (btc > 0) target.btc = btc;
  if (equity && share > gold + btc) target[equity] = share - gold - btc;
  return { target, pause: !Object.keys(target).length, savingForRental };
}

export function rentalAutoGate(x: {
  profile: AutoProfile; cash: number; down: number; reserve: number; income: number;
  stressCashflow: number; employed: boolean; dueMissed: boolean; unsecuredDebt: number;
  alreadyBought: boolean; quoteOK: boolean;
}): boolean {
  return x.profile.route === 'rental' && x.quoteOK && !x.alreadyBought && x.employed
    && !x.dueMissed && x.unsecuredDebt <= 0 && x.income > 0
    && x.cash - x.down >= x.reserve && x.stressCashflow >= -AUTO_PLAN.propertyStressIncomeMax * x.income;
}

export interface AutoJobOffer {
  id: string; wage: number; quality: number; currentQuality: number; fit: number;
}
export function planAutoCareer(x: {
  seed: string; age: number; firstWorkingAge: number; lastSearchAge?: number;
  employed: boolean; retired: boolean; inLabor: boolean; happy: number; smart: number; social: number;
  wageStagnant: boolean; changedThisYear: boolean; previousWage: number; offers: readonly AutoJobOffer[];
}): { searched: boolean; offer?: AutoJobOffer } {
  if (x.age < 18 || x.retired || !x.inLabor || x.changedThisYear || x.lastSearchAge === x.age) return { searched: false };
  if (x.employed && !x.wageStagnant && x.happy >= AUTO_PLAN.lowJobHappiness
      && x.age - (x.lastSearchAge ?? x.firstWorkingAge) < AUTO_PLAN.careerEveryYears) return { searched: false };
  const shortest = x.employed ? 2 : 1;
  if (x.lastSearchAge !== undefined && x.age - x.lastSearchAge < shortest) return { searched: false };
  const candidate = x.offers.filter(o => o.wage > 0 && o.fit >= 0.35 && (!x.employed
    || o.wage >= x.previousWage * (1 + AUTO_PLAN.raiseMin) - 1e-8
    || (o.wage >= x.previousWage && o.quality - o.currentQuality >= AUTO_PLAN.qualityGainMin)))
    .map(o => ({ o, draw: rngFromString(`${x.seed}:auto-career:v1:${x.age}:${o.id}`).next() }))
    .filter(({ o, draw }) => draw < Math.min(0.9, 0.08 + x.social * 0.0035 + x.smart * 0.0015 + o.fit * 0.35))
    .sort((a, b) => {
      const score = ({ o }: typeof a) => o.wage / Math.max(1, x.previousWage, ...x.offers.map(c => c.wage)) + o.quality / 200 + o.fit * 0.20;
      return score(b) - score(a) || (a.o.id < b.o.id ? -1 : a.o.id > b.o.id ? 1 : 0);
    })[0];
  return candidate ? { searched: true, offer: candidate.o } : { searched: true };
}

export type AutoRoutineSetting = 'on' | 'off' | 'auto' | undefined;
export function planAutoLifestyle(x: {
  profile: AutoProfile; age: number; health: number; healthDropping: boolean; bond: number; smart: number;
  hasFamily: boolean; employed: boolean; freeCash: number;
  price: (id: string) => number; eligible: (id: string) => boolean;
  setting: (id: string) => AutoRoutineSetting; lastBought: (id: string) => number | undefined;
  alreadyBought: readonly string[]; existingHabits: readonly string[];
  /** Unset/auto routines are inactive if this is false; explicit on routines are still allowed. */
  automatic?: boolean;
}): string[] {
  const family = x.hasFamily && (x.bond < AUTO_PLAN.lowFamilyBond || x.profile.family >= 0.65);
  const fitness = (x.health < AUTO_PLAN.lowHealth || x.healthDropping) && x.profile.fitness >= 0.45;
  const possible = ['familyDinner', 'familyAtHome', 'coachCourse', 'gym', 'parkWalk', 'checkup',
    'allowance', 'giftParents', 'onlineCourse', 'certificate', 'dining', 'tripHome', 'donateSmall'];
  const priority = ['familyDinner', 'familyAtHome', 'coachCourse', 'gym', 'parkWalk', 'checkup',
    'onlineCourse', 'certificate', 'allowance', 'giftParents', 'dining', 'tripHome', 'donateSmall'];
  const desired = new Set(x.automatic === false ? [] : x.existingHabits);
  if (x.automatic !== false && family) for (const id of ['familyDinner', 'familyAtHome']) desired.add(id);
  if (x.automatic !== false && fitness) for (const id of ['coachCourse', 'gym', 'parkWalk']) desired.add(id);
  if (x.automatic !== false && x.employed && x.smart < 45) desired.add('onlineCourse');
  const group = (id: string): string => ['coachCourse', 'gym', 'parkWalk'].includes(id) ? 'fitness'
    : ['familyDinner', 'familyAtHome'].includes(id) ? 'family'
      : ['onlineCourse', 'certificate'].includes(id) ? 'learning' : id;
  const grouped = new Set(x.alreadyBought.map(group));
  let budget = Math.max(0, x.freeCash) * AUTO_PLAN.routineBudgetShare;
  let paid = 0;
  const out: string[] = [];
  const candidates = possible.filter(id => (x.setting(id) === 'on' || desired.has(id)) && x.setting(id) !== 'off')
    .sort((a, b) => Number(x.setting(b) === 'on') - Number(x.setting(a) === 'on') || priority.indexOf(a) - priority.indexOf(b));
  for (const id of candidates) {
    const last = x.lastBought(id);
    const cooldown = id === 'certificate' ? 5 : id === 'coachCourse' || id === 'checkup' ? 2 : 1;
    if (grouped.has(group(id)) || !x.eligible(id) || (last !== undefined && x.age - last < cooldown)) continue;
    if (['familyDinner', 'familyAtHome'].includes(id) && !x.hasFamily) continue;
    const price = x.price(id);
    if (price < 0 || !Number.isFinite(price) || price > budget || (price > 0 && paid >= AUTO_PLAN.routineMax)) continue;
    grouped.add(group(id)); out.push(id); budget -= price;
    if (price > 0) paid++;
  }
  return out;
}
