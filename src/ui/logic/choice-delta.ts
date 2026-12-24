// Issue #45 (Batch 2): numeric change caused by each answered choice, shown under its life-log line.
// Display-only: the life is re-simulated from its recipe (cfg + actions) exactly as the engine does, and each
// answered offer is re-applied on a private draft with the exported applyChoice. The engine is not modified,
// so golden seeds, RNG streams and save replay stay identical.
import {
  newLife, advanceYear, applyAction, incomeDist, focusInForce, type DataBundle, type LifeConfig,
} from '../../engine/life/sim.ts';
import { applyChoice, defaultPick, offersAt, type ChoiceDraft } from '../../engine/life/choices.ts';
import { occById } from '../../engine/life/occupation.ts';
import { clampStat, type Action, type LifeState, type Stats } from '../../engine/life/state.ts';
import { lifestyleAt, lifestyleYear } from '../../engine/life/spend.ts';
import { autoProfile, planAutoLivingStandard } from '../../engine/life/autoPlan.ts';
import { taxRate } from '../../engine/economy/household.ts';
import { cohortTfr } from '../../engine/life/fertility.ts';
import { seriesAt } from '../../engine/data/types.ts';
import { PARAMS } from '../../engine/params.ts';
import { contentEvents } from '../../engine/content/registry.ts';

export type DeltaStat = 'health' | 'happy' | 'smart' | 'social';
export interface ChoiceDelta {
  age: number;
  /** id of the log event this choice produced (`ch_<id>_<opt>`, or `oc_enter` / `oc_switch` / … for occupation forks) */
  eventId: string;
  /** visible stat change: clampStat(after) − clampStat(before), zero entries omitted */
  d: Partial<Record<DeltaStat, number>>;
  /** cash change in engine units (same unit `money()` takes) */
  cash: number;
}

const STATS: DeltaStat[] = ['health', 'happy', 'smart', 'social'];

/** Log event id emitted by advanceYear for an answered offer, or null when the engine logs nothing for it. */
export function choiceEventId(id: string, opt: string): string | null {
  if (id === 'career' && occById(opt)) return 'oc_enter';
  if (id === 'switch') return opt === 'stay' || !occById(opt) ? null : 'oc_switch';
  if (id === 'startup') return opt === 'stay' || !occById(opt) ? null : 'oc_biz_start';
  if (id === 'illicit') return opt === 'accept' ? 'oc_illicit_join' : 'oc_illicit_refuse';
  if (id === 'illicit_exit') return opt === 'leave' ? 'oc_illicit_leave' : null;
  return `ch_${id}_${opt}`;
}

/**
 * Deltas for every recorded `{t:'choice'}` answer in the first `years` simulated years.
 * `years` is the completed-year count (`s.years.length`), as in the save replay.
 */
export function choiceDeltas(data: DataBundle, cfg: LifeConfig, actions: Action[], years: number): ChoiceDelta[] {
  if (!actions.some((a) => a.t === 'choice' && a.age < years)) return [];
  let s = newLife(data, cfg);
  if ('infeasible' in s) return [];
  const out: ChoiceDelta[] = [];
  for (let i = 0; i < years && !s.death; i++) {
    for (const a of actions) if ('age' in a && a.age === s.age) s = applyAction(data, s, a);
    out.push(...choiceDeltasAtYearStart(data, s));
    s = advanceYear(data, s, contentEvents);
  }
  return out;
}

/** Mirrors the choice block at the start of advanceYear (sim.ts) on the state after this year's actions. */
export function choiceDeltasAtYearStart(data: DataBundle, s: LifeState): ChoiceDelta[] {
  const age = s.age;
  if (!s.actions.some((a) => a.t === 'choice' && a.age === age)) return [];
  const calYear = s.born.year + age;
  const c = data.country(s.cur);
  const { d } = incomeDist(c, calYear);
  const meanDisp = d.mean * (1 - taxRate(c, calYear, d.mean, d.mean).rate);
  const gdpPc = seriesAt(c.series.gdpPcPpp, calYear).v;
  const oop = (gdpPc >= 15000 ? PARAMS.medicalOop.value : 1) * lifestyleYear(effectiveLifestyle(s, d.mean)).oopMult;

  // same shared drafts as advanceYear: later offers in the same year see earlier answers
  const career = { ...s.career };
  const family = { ...s.family, siblings: [...s.family.siblings], children: [...s.family.children] };
  const stats: Stats = { ...s.stats };
  let cash = s.econ.cash;
  const fx = focusInForce(s.flags);
  const offers = offersAt({ s, c, calYear, meanIncome: d.mean, tfr: cohortTfr(data.wpp, s.born.iso, s.born.year), ...(fx ? { focus: fx } : {}) });
  const out: ChoiceDelta[] = [];
  for (const o of offers) {
    const rec = s.actions.find((x) => x.t === 'choice' && x.age === age && x.id === o.id);
    const answered = !!rec && rec.t === 'choice' && o.opts.includes(rec.opt);
    const opt = answered ? (rec as Extract<Action, { t: 'choice' }>).opt : defaultPick(s.seed, age, o);
    const draft: ChoiceDraft = {
      career, family, stats, cash, calYear, age, meanDisp, oop, seed: s.seed, sex: s.born.sex, self: s.name.given,
      ...(o.vars?.occ ? { illicitKind: String(o.vars.occ) } : {}),
    };
    const before = { stats: { ...stats }, cash };
    applyChoice(draft, o.id, opt);
    cash = draft.cash;
    if (!answered) continue;
    const eventId = choiceEventId(o.id, opt);
    if (!eventId) continue;
    const dd: ChoiceDelta['d'] = {};
    for (const k of STATS) {
      const diff = clampStat(stats[k]) - clampStat(before.stats[k]);
      if (diff !== 0) dd[k] = diff;
    }
    out.push({ age, eventId, d: dd, cash: tidyCash(cash - before.cash) });
  }
  return out;
}

/** Lifestyle in force this year, including the auto-plan living standard override (sim.ts effLs). */
function effectiveLifestyle(s: LifeState, mean: number): Record<string, string> {
  const age = s.age;
  const ls = lifestyleAt(s.actions, age);
  const effLs = { ...ls };
  if (ls.autoPlan !== 'on' || age < 18) return effLs;
  const smart = typeof s.flags.autoProfileSmart === 'number' ? s.flags.autoProfileSmart : s.stats.smart;
  if (ls.autoLifestyle === 'off') return effLs;
  const profile = autoProfile(s.seed, smart);
  const prevRow = s.years[s.years.length - 1];
  const reserve = Math.max(mean * 0.45, (prevRow?.consumption ?? mean * 0.6) + (prevRow?.debtService ?? 0));
  const startDebt = s.credit.unsecuredDebt + s.loans.reduce((sum, l) => sum + (l.status === 'active' ? l.balance : 0), 0);
  const calYear = s.born.year + age;
  const living = planAutoLivingStandard({
    seed: s.seed, age, profile, cash: s.econ.cash, reserve, income: s.econ.incomeReal,
    unsecuredDebt: startDebt, dueMissed: !!s.house?.missed || !!s.rental?.missed || s.loans.some((l) => l.missed > 0),
    health: s.stats.health, happy: s.stats.happy, social: s.stats.social,
    hasFamily: !!s.family.spouse || s.family.parentsAlive || s.family.children.length > 0,
    kids: s.family.children.filter((k) => calYear - k.born < 18).length, retired: s.econ.retired,
  });
  const manualKeyAtAge = (k: string) => s.actions.some((a) => a.t === 'life' && a.age === age && a.key === k);
  if (!manualKeyAtAge('diet')) effLs.diet = living.diet;
  if (!manualKeyAtAge('gifts')) effLs.gifts = living.gifts;
  if (!manualKeyAtAge('insure')) effLs.insure = living.insure;
  return effLs;
}

/** Drop float noise from `cash − cashBefore` (e.g. −7423.000000000001) without touching genuinely fractional costs (startup capital). */
const tidyCash = (x: number) => { const r = Math.round(x); return Math.abs(x - r) < 1e-6 ? r : x; };

const MINUS = '−';
/** Text parts such as "學識 +4", "現金 −NT$12,000"; empty when nothing visibly changed. */
export function deltaParts(delta: ChoiceDelta, label: (k: string) => string, money: (x: number) => string): string[] {
  const parts: string[] = [];
  const signed = (n: number, text: string) => `${n > 0 ? '+' : MINUS}${text}`;
  for (const k of STATS) {
    const v = delta.d[k];
    if (v) parts.push(`${label(k)} ${signed(v, String(Math.abs(v)))}`);
  }
  if (delta.cash !== 0) {
    const m = money(Math.abs(delta.cash));
    if (/[1-9]/.test(m)) parts.push(`${label('liquid')} ${signed(delta.cash, m)}`);
  }
  return parts;
}
