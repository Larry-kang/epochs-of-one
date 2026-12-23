// Annual auto-player policy. All amounts use the same units as the life ledger.
// These are gameplay parameters, not country laws, market forecasts, or recommendations.
import type { InvestAsset } from '../finance/access.ts';
import { rngFromString } from '../rng/streams.ts';

export const AUTO_PLAN = {
  reserveYears: 1,
  btcMaxShare: 0.05,
  careerEveryYears: 3,
  lowJobHappiness: 45,
  raiseMin: 0.10,
  qualityGainMin: 15,
  routineMax: 2,
  routineBudgetShare: 0.10,
  lowHealth: 55,
  lowFamilyBond: 55,
} as const;

export type AutoRoute = 'defensive' | 'equity';
export type AutoRisk = 'low' | 'medium' | 'high';
export interface AutoProfile { route: AutoRoute; risk: AutoRisk; family: number; fitness: number; homeBias: number }

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Compute once using the character's intelligence at activation; persist that input for reloads. */
export function autoProfile(seed: string, smart: number): AutoProfile {
  const tendency = clamp(smart, 0, 100) / 100;
  const random = rngFromString(`${seed}:auto-profile:v1`);
  const routes = ['defensive', 'equity'] as const;
  const risks = ['low', 'medium', 'high'] as const;
  return {
    route: routes[random.weighted([3, 4 + tendency * 2])]!,
    risk: risks[random.weighted([3 + tendency, 5, 2])]!,
    family: random.next(),
    fitness: random.next(),
    homeBias: random.next(),
  };
}

export interface InvestmentInput {
  profile: AutoProfile; age: number; smart: number; cash: number; invested: number;
  reserve: number; income: number; employed: boolean; retired: boolean;
  unsecuredDebt: number; dueMissed: boolean; canBuy: (asset: InvestAsset) => boolean;
  familyPressure?: boolean;
  seed?: string; married?: boolean; kids?: number; debtService?: number;
  hasHouse?: boolean; savingForHouse?: boolean;
}
export interface InvestmentPlan {
  target: Partial<Record<InvestAsset, number>>; pause: boolean;
  riskShare: number; defensiveShare: number; cashShare: number;
}
/** A paused plan does not trade. Cash is conserved without treating unsold holdings as cash. */
export function planAutoInvestment(x: InvestmentInput): InvestmentPlan {
  const wealth = x.cash + Math.max(0, x.invested);
  const kids = x.kids ?? 0;
  const debtRatio = x.income > 0 ? (x.debtService ?? 0) / x.income : 0;
  const reserveMult = 1
    + (kids > 0 ? 0.25 : x.married ? 0.15 : 0)
    + (debtRatio > 0.25 ? 0.20 : 0)
    + (x.savingForHouse && !x.hasHouse ? 0.30 : 0);
  const effReserve = Math.max(0, x.reserve) * reserveMult;
  const pause = x.age < 18 || wealth <= 0 || x.unsecuredDebt > 0
    || x.dueMissed || (!x.retired && (!x.employed || x.income <= 0))
    || (x.cash <= effReserve && x.invested <= 0);
  const target: InvestmentPlan['target'] = {};
  if (pause) return { target, pause: true, riskShare: 0, defensiveShare: 0, cashShare: 1 };

  const cap = clamp(1 - effReserve / wealth, 0, 0.90);
  if (cap < 0.05) return { target, pause: true, riskShare: 0, defensiveShare: 0, cashShare: 1 };

  const risk = x.profile.risk === 'low' ? 0.68 : x.profile.risk === 'high' ? 1.15 : 1;
  const ageShare = clamp((110 - x.age) / 100, 0.20, 0.85);
  const conservative = x.retired || !!x.familyPressure || kids > 0;
  const jitter = x.seed ? (rngFromString(`${x.seed}:auto-invest:v2:${x.age}`).next() - 0.5) * 0.08 : 0;
  // Deploy surplus cash smoothly so large idle cash balances do not sit uninvested forever.
  const idleBoost = x.cash > effReserve * 2.5 ? 0.08 : x.cash > effReserve * 1.5 ? 0.04 : 0;
  const rawShare = (ageShare * risk * (x.profile.route === 'defensive' ? 0.50 : 1) * (conservative ? 0.72 : 1)) + idleBoost + jitter;
  const share = clamp(rawShare, 0.08, cap);

  const equity = (['eqWorld', 'eqUS', 'eqHome'] as const).find(x.canBuy);
  const canGold = x.canBuy('gold');
  const defensiveTilt = (x.profile.route === 'defensive' ? 0.48 : 0.14)
    + (x.age >= 55 ? 0.14 : x.age >= 45 ? 0.06 : 0)
    + (conservative ? 0.08 : 0);
  const gold = canGold && (x.profile.route === 'defensive' || x.smart >= 55 || conservative || x.age >= 45)
    ? share * clamp(defensiveTilt, 0.12, 0.65) : 0;
  const btc = !conservative && x.profile.route === 'equity' && x.profile.risk === 'high'
    && x.age < 55 && equity && x.canBuy('btc') ? Math.min(AUTO_PLAN.btcMaxShare, share * 0.07) : 0;

  if (gold > 0) target.gold = Math.round(gold * 1000) / 1000;
  if (btc > 0) target.btc = Math.round(btc * 1000) / 1000;
  const eqShare = equity ? Math.max(0, share - (target.gold ?? 0) - (target.btc ?? 0)) : 0;
  if (equity && eqShare >= 0.03) target[equity] = Math.round(eqShare * 1000) / 1000;

  const totalTarget = Object.values(target).reduce((a, b) => a + (b ?? 0), 0);
  if (totalTarget < 0.05) return { target: {}, pause: true, riskShare: 0, defensiveShare: 0, cashShare: 1 };

  const riskShare = (target.eqWorld ?? 0) + (target.eqUS ?? 0) + (target.eqHome ?? 0) + (target.btc ?? 0);
  const defensiveShare = target.gold ?? 0;
  const cashShare = Math.max(0, 1 - totalTarget);
  return { target, pause: false, riskShare, defensiveShare, cashShare };
}

export interface HouseQuoteLite {
  ok: boolean; price: number; down: number; pmt: number; term: number; dsrMax: number;
}
export interface AutoHousingInput {
  seed: string; age: number; retireAge: number; profile: AutoProfile;
  cash: number; reserve: number; income: number; employed: boolean; retired: boolean;
  workYears: number; unsecuredDebt: number; dueMissed: boolean;
  married: boolean; kids: number; rent: number; existingService: number;
  house?: { value: number; balance: number; missed: number };
  quote: HouseQuoteLite; altQuote?: HouseQuoteLite;
}
export interface AutoHousingPlan {
  action: 'buy' | 'rent' | 'sell' | 'hold';
  term?: number;
  reason: 'family' | 'wealth' | 'preferRent' | 'unaffordable' | 'stress' | 'keep';
}
/** Deterministic contextual buy-vs-rent (and distress sell) housing decision. */
export function planAutoHousing(x: AutoHousingInput): AutoHousingPlan {
  if (x.house) {
    const netEquity = x.house.value * 0.94 - x.house.balance;
    const stressed = x.house.missed >= 1
      || (x.dueMissed && x.cash < x.reserve * 0.35)
      || (!x.employed && !x.retired && x.cash < x.reserve * 0.35 && x.unsecuredDebt > 0);
    if (stressed && netEquity > 0) return { action: 'sell', reason: 'stress' };
    return { action: 'hold', reason: 'keep' };
  }

  if (x.age < 23 || x.age >= x.retireAge - 5 || !x.employed || x.income <= 0 || x.unsecuredDebt > 0 || x.dueMissed) {
    return { action: 'hold', reason: 'unaffordable' };
  }

  const hasFamily = x.married || x.kids > 0;
  const dsrComfort = hasFamily ? 0.38 : 0.35;
  const fits = (q: HouseQuoteLite | undefined): q is HouseQuoteLite => !!q && q.ok
    && x.cash - q.down >= x.reserve * 0.50
    && (x.existingService + q.pmt) <= x.income * Math.min(q.dsrMax, dsrComfort);

  const chosen = fits(x.quote) ? x.quote : fits(x.altQuote) ? x.altQuote : undefined;
  if (!chosen) return { action: 'hold', reason: 'unaffordable' };

  const draw = rngFromString(`${x.seed}:auto-house:v1:${x.age}`).next();
  let score = 0.15 + x.profile.homeBias * 0.40;
  if (x.married) score += 0.22;
  if (x.kids > 0) score += 0.28;
  if (x.cash >= chosen.down * 1.6 + x.reserve) score += 0.15;
  if (x.age >= 28 && x.age <= 45) score += 0.10;
  if (x.workYears >= 3) score += 0.08;
  if (x.rent > 0 && chosen.pmt > x.rent * 1.8) score -= 0.14;
  if (x.profile.homeBias < 0.18 && !hasFamily) score -= 0.15;

  const prob = clamp(score, 0.08, 0.90);
  if (score >= 0.78 || draw < prob) {
    return { action: 'buy', term: chosen.term, reason: hasFamily ? 'family' : 'wealth' };
  }
  return { action: 'rent', reason: 'preferRent' };
}

export type LivingTier = 'frugal' | 'normal' | 'comfortable';
export interface LivingStandardPlan {
  diet: 'frugal' | 'normal' | 'healthy';
  gifts: 'low' | 'normal' | 'generous';
  insure: 'none' | 'basic';
  tier: LivingTier;
}
/** Dynamic living standard (diet, social gifts, insurance) based on cash, debt, health and family. */
export function planAutoLivingStandard(x: {
  seed: string; age: number; profile: AutoProfile; cash: number; reserve: number;
  income: number; unsecuredDebt: number; dueMissed: boolean;
  health: number; happy: number; social: number; hasFamily: boolean; kids: number; retired: boolean;
}): LivingStandardPlan {
  const roll = rngFromString(`${x.seed}:auto-living:v1:${x.age}`).next();
  const stressed = x.dueMissed || x.unsecuredDebt > 0 || x.cash < x.reserve * 0.65;
  if (stressed) {
    return {
      tier: 'frugal',
      diet: x.health < 40 ? 'normal' : 'frugal',
      gifts: 'low',
      insure: x.health < 55 || x.age >= 50 ? 'basic' : 'none',
    };
  }
  const affluent = x.cash >= x.reserve * 1.8 && (x.income > 0 || x.retired);
  if (affluent) {
    return {
      tier: 'comfortable',
      diet: 'healthy',
      gifts: x.hasFamily || x.social < 65 || x.happy < 65 || roll < 0.45 ? 'generous' : 'normal',
      insure: 'basic',
    };
  }
  return {
    tier: 'normal',
    diet: x.health < 58 || (x.profile.fitness >= 0.65 && x.cash >= x.reserve * 1.15) ? 'healthy' : 'normal',
    gifts: x.hasFamily && x.social < 50 && x.cash >= x.reserve * 1.2 ? 'generous' : 'normal',
    insure: x.age >= 35 || x.hasFamily || x.kids > 0 || x.health < 65 ? 'basic' : 'none',
  };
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

/** Deterministic accept/decline for optional full-auto job offer handling. */
export function decideAutoJobOffer(x: {
  seed: string; age: number; offerId: string; profile: AutoProfile;
  employed: boolean; wage: number; currentWage: number; quality: number; currentQuality: number;
  cash: number; reserve: number; hasFamily: boolean;
}): boolean {
  if (!x.employed || x.currentWage <= 0) return true;
  const wageGain = (x.wage - x.currentWage) / x.currentWage;
  const qualDelta = x.quality - x.currentQuality;
  if (wageGain >= 0.12 && qualDelta >= -10) return true;
  if (wageGain >= 0 && qualDelta >= 12) return true;
  const draw = rngFromString(`${x.seed}:auto-job-decide:v1:${x.age}:${x.offerId}`).next();
  let prob = 0.35 + wageGain * 2.0 + qualDelta * 0.01;
  if (x.profile.risk === 'high') prob += 0.12;
  if (x.profile.risk === 'low') prob -= 0.10;
  if (x.hasFamily && x.cash < x.reserve) prob -= 0.08;
  return draw < clamp(prob, 0.10, 0.90);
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
  seed?: string; happy?: number; social?: number; reserve?: number;
  unsecuredDebt?: number; dueMissed?: boolean; kids?: number;
}): string[] {
  const tight = !!x.dueMissed || (x.unsecuredDebt ?? 0) > 0;
  const reserve = Math.max(0, x.reserve ?? 0);
  const affluent = !tight && x.freeCash > Math.max(1, reserve * 0.8);
  const roll = x.seed ? rngFromString(`${x.seed}:auto-spend:v1:${x.age}`).next() : 0.5;
  const family = x.hasFamily && (x.bond < AUTO_PLAN.lowFamilyBond || x.profile.family >= 0.65);
  const fitness = (x.health < AUTO_PLAN.lowHealth || x.healthDropping) && x.profile.fitness >= 0.45;
  const possible = ['familyDinner', 'familyAtHome', 'coachCourse', 'gym', 'parkWalk', 'checkup',
    'eduFund', 'allowance', 'giftParents', 'onlineCourse', 'languageCourse', 'certificate',
    'dining', 'concert', 'spa', 'tripHome', 'library', 'donateSmall'];
  const priority = ['familyDinner', 'familyAtHome', 'coachCourse', 'gym', 'parkWalk', 'checkup',
    'eduFund', 'onlineCourse', 'languageCourse', 'certificate', 'allowance', 'giftParents',
    'dining', 'concert', 'spa', 'tripHome', 'library', 'donateSmall'];
  const desired = new Set(x.automatic === false ? [] : x.existingHabits);
  if (x.automatic !== false) {
    if (family) for (const id of ['familyDinner', 'familyAtHome']) desired.add(id);
    if (fitness) for (const id of ['coachCourse', 'gym', 'parkWalk']) desired.add(id);
    if (x.employed && x.smart < 55 && x.age < 55) desired.add('onlineCourse');
    if (tight) {
      desired.add('parkWalk');
      desired.add('library');
      if (x.hasFamily) desired.add('familyAtHome');
    } else if (affluent) {
      if ((x.kids ?? 0) > 0) desired.add('eduFund');
      if (x.employed && x.age < 50 && roll < 0.55) { desired.add('certificate'); desired.add('languageCourse'); }
      if ((x.happy ?? 70) < 70 || roll >= 0.45) { desired.add('dining'); desired.add('tripHome'); desired.add('concert'); }
      if (x.age >= 30 && ((x.health ?? 70) < 70 || roll < 0.35)) desired.add('spa');
    } else if ((x.happy ?? 70) < 55) {
      desired.add('dining');
      desired.add('concert');
    }
  }
  const group = (id: string): string => ['coachCourse', 'gym', 'parkWalk'].includes(id) ? 'fitness'
    : ['familyDinner', 'familyAtHome'].includes(id) ? 'family'
      : ['onlineCourse', 'languageCourse', 'certificate', 'library'].includes(id) ? 'learning'
        : ['dining', 'concert', 'spa', 'tripHome'].includes(id) ? 'leisure' : id;
  const grouped = new Set(x.alreadyBought.map(group));
  const budgetShare = affluent ? 0.14 : AUTO_PLAN.routineBudgetShare;
  let budget = tight ? 0 : Math.max(0, x.freeCash) * budgetShare;
  let paid = 0;
  const out: string[] = [];
  const candidates = possible.filter(id => (x.setting(id) === 'on' || desired.has(id)) && x.setting(id) !== 'off')
    .sort((a, b) => Number(x.setting(b) === 'on') - Number(x.setting(a) === 'on') || priority.indexOf(a) - priority.indexOf(b));
  for (const id of candidates) {
    const last = x.lastBought(id);
    const cooldown = id === 'certificate' || id === 'eduFund' ? 5 : id === 'coachCourse' || id === 'checkup' || id === 'languageCourse' ? 2 : 1;
    if (grouped.has(group(id)) || !x.eligible(id) || (last !== undefined && x.age - last < cooldown)) continue;
    if (['familyDinner', 'familyAtHome'].includes(id) && !x.hasFamily) continue;
    const price = x.price(id);
    if (price < 0 || !Number.isFinite(price) || price > budget || (price > 0 && paid >= AUTO_PLAN.routineMax)) continue;
    grouped.add(group(id)); out.push(id); budget -= price;
    if (price > 0) paid++;
  }
  return out;
}
