// A fork is a read-only counterfactual, never a save, share-link action, or a change to the active life.
import { available } from '../finance/access.ts';
import { investedValue } from '../finance/portfolio.ts';
import { rentalEquity } from '../finance/rentals.ts';
import type { EventSystem } from './events.ts';
import { advanceYear, applyAction, newLife, pendingOffers, type DataBundle, type LifeConfig } from './sim.ts';
import { bondOf } from './spend.ts';
import type { Action, LifeState } from './state.ts';

type Aged = Extract<Action, { age: number }>;
export const FORK_YEARS = 10;
const MAJOR_CHOICES = new Set(['school', 'hs', 'uni', 'grad', 'career', 'switch', 'startup', 'move', 'marry', 'child', 'parents']);

export interface ForkAnchor {
  index: number;
  age: number;
  action: Aged;
  alternatives: Array<Aged | null>; // null = do not take this optional action
}
export interface ForkMetrics { cash: number; netWorth: number; health: number; bond: number }
export type ForkResult =
  | { ok: false; reason: 'anchor' | 'alternative' }
  | {
      ok: true; anchorAge: number; age: number; targetAge: number; projected: boolean;
      original: ForkMetrics; alternate: ForkMetrics;
      deaths: { original?: number; alternate?: number };
      skippedAlternateActions: number;
    };

type Indexed = { index: number; action: Aged };
const aged = (a: Action): a is Aged => 'age' in a && Number.isInteger(a.age) && a.age >= 0;
function byAge(actions: readonly Action[]): Map<number, Indexed[]> {
  const out = new Map<number, Indexed[]>();
  for (const [index, action] of actions.entries()) {
    if (!aged(action)) continue;
    const group = out.get(action.age) ?? [];
    group.push({ index, action });
    out.set(action.age, group);
  }
  return out;
}

// Do not carry a historical response forward if that offer/option no longer exists in the alternate life.
function applyKnown(data: DataBundle, s: LifeState, a: Aged): LifeState {
  if (s.age !== a.age || s.death) return s;
  if (a.t === 'choice' && !pendingOffers(data, s).some((o) => o.id === a.id && o.opts.includes(a.opt))) return s;
  if (a.t === 'autoDecision' && !s.autoProposals?.some((p) => p.id === a.id && p.age === a.age)) return s;
  return applyAction(data, s, a);
}
function alternatives(data: DataBundle, s: LifeState, a: Aged): Array<Aged | null> {
  if (a.t === 'choice' && MAJOR_CHOICES.has(a.id)) {
    const offer = pendingOffers(data, s).find((o) => o.id === a.id && o.opts.includes(a.opt));
    return offer?.opts.filter((opt) => opt !== a.opt).map((opt) => ({ ...a, opt })) ?? [];
  }
  if (a.t === 'autoDecision' && s.autoProposals?.some((p) => p.id === a.id && p.age === a.age)) return [{ ...a, accept: !a.accept }];
  if (a.t === 'buyHouse' || a.t === 'buyRental') return [null];
  return [];
}

/** Scan one canonical replay to find choices that were actually available before their recorded action. */
export function listForkAnchors(data: DataBundle, cfg: LifeConfig, source: LifeState, events?: EventSystem): ForkAnchor[] {
  const found: ForkAnchor[] = [];
  walk(data, cfg, source, (s, entry) => {
    const a = entry.action;
    const choices = alternatives(data, s, a);
    if (choices.length && applyKnown(data, s, a) !== s) found.push({ index: entry.index, age: s.age, action: a, alternatives: choices });
    return false;
  }, events);
  return found.reverse();
}

function walk(data: DataBundle, cfg: LifeConfig, source: LifeState, visit: (s: LifeState, entry: Indexed) => boolean, events?: EventSystem) {
  const grouped = byAge(source.actions);
  let s = newLife(data, cfg);
  if ('infeasible' in s || s.seed !== source.seed || s.born.iso !== source.born.iso || s.born.year !== source.born.year ||
      s.engineVersion !== source.engineVersion || s.dataVersion !== source.dataVersion) return;
  for (; !s.death && s.age <= source.age && s.age <= 140; s = advanceYear(data, s, events)) {
    for (const entry of grouped.get(s.age) ?? []) {
      if (visit(s, entry)) return;
      s = applyKnown(data, s, entry.action);
    }
    // No need to speculate beyond the recorded age.
    if (s.age === source.age) return;
  }
}

/** Apply the original and alternate decision on independent copies of the same checkpoint. */
// A skipped rental can shift another property's same-year ordinal. Follow the logical property,
// not the ordinal, on later actions that would otherwise sell/manage the wrong rental.
function rememberNewRentals(beforeL: LifeState, afterL: LifeState, beforeR: LifeState, afterR: LifeState,
  aliases: Map<string, string | null>): void {
  const appeared = (before: LifeState, after: LifeState) => (after.rentals ?? []).filter((r) => !before.rentals?.some((o) => o.id === r.id));
  const newL = appeared(beforeL, afterL), newR = appeared(beforeR, afterR);
  newL.forEach((r, i) => aliases.set(r.id, newR[i]?.id ?? null));
}
function sameProposal(L: LifeState, R: LifeState, id: 'job' | 'rental', age: number): boolean {
  const a = L.autoProposals?.find((p) => p.id === id && p.age === age);
  const b = R.autoProposals?.find((p) => p.id === id && p.age === age);
  if (a?.kind === 'job' && b?.kind === 'job') return a.title === b.title && a.occ === b.occ && a.wage === b.wage && a.improvedConditions === b.improvedConditions;
  if (a?.kind === 'rental' && b?.kind === 'rental') return a.term === b.term && a.management === b.management && a.price === b.price;
  return false;
}
function measure(data: DataBundle, at: LifeState, original: Aged | null, alternate: Aged | null, later: Map<number, Indexed[]>,
  recordedAge: number, events?: EventSystem): ForkResult {
  let left = structuredClone(at), right = structuredClone(at);
  if (original) {
    const applied = applyKnown(data, left, original);
    if (applied === left) return { ok: false, reason: 'anchor' };
    left = applied;
  }
  if (alternate) {
    const applied = applyKnown(data, right, alternate);
    if (applied === right) return { ok: false, reason: 'alternative' };
    right = applied;
  }
  const aliases = new Map<string, string | null>();
  rememberNewRentals(at, left, at, right, aliases);
  const targetAge = at.age + FORK_YEARS;
  const deaths: { original?: number; alternate?: number } = {};
  let skippedAlternateActions = 0;
  // If one life dies, report the last shared full-year boundary (not its partial terminal year).
  // Before the first full year, both metrics are those of the shared pre-decision checkpoint.
  let lm = metrics(at), rm = lm;
  let age = at.age;
  while (age < targetAge) {
    let skippedThisYear = 0;
    for (const { action } of later.get(age) ?? []) {
      const L = applyKnown(data, left, action);
      let replayAction: Aged | null = L === left ? null : action;
      if (L !== left && (action.t === 'sellRental' || action.t === 'manageRental')) {
        const mapped = aliases.get(action.id);
        replayAction = mapped === undefined ? action : mapped === null ? null : { ...action, id: mapped };
      }
      if (action.t === 'autoDecision' && !sameProposal(left, right, action.id, action.age)) replayAction = null;
      const R = replayAction === null ? right : applyKnown(data, right, replayAction);
      if (L !== left && R === right) skippedThisYear++;
      rememberNewRentals(left, L, right, R, aliases);
      left = L; right = R;
    }
    const nextL = advanceYear(data, left, events), nextR = advanceYear(data, right, events);
    if (nextL.death || nextR.death) {
      deaths.original = nextL.death?.age;
      deaths.alternate = nextR.death?.age;
      break;
    }
    rememberNewRentals(left, nextL, right, nextR, aliases);
    left = nextL; right = nextR;
    lm = metrics(left); rm = metrics(right);
    age = left.age;
    skippedAlternateActions += skippedThisYear;
  }
  return { ok: true, anchorAge: at.age, age, targetAge, projected: age > recordedAge, original: lm, alternate: rm, deaths, skippedAlternateActions };
}

/** A compared boundary is after the previous age's entire settlement, before new decisions. */
function metrics(s: LifeState): ForkMetrics {
  const cash = s.econ.cash;
  const house = s.house ? s.house.value - s.house.balance : 0;
  const debt = s.loans.reduce((a, l) => a + (l.status === 'active' ? l.balance : 0), 0) + s.credit.unsecuredDebt;
  const netWorth = cash + investedValue(s.portfolio) + house - debt + rentalEquity(s.rentals);
  return { cash, netWorth, health: s.stats.health, bond: bondOf(s) };
}

function equalOption(given: Aged | null, eligible: Aged | null): boolean {
  if (given === null || eligible === null) return given === eligible;
  if (given.age !== eligible.age || given.t !== eligible.t) return false;
  if (given.t === 'choice' && eligible.t === 'choice') return given.id === eligible.id && given.opt === eligible.opt;
  return given.t === 'autoDecision' && eligible.t === 'autoDecision' && given.id === eligible.id && given.accept === eligible.accept;
}

/** Replay the known timeline up to the checkpoint, never act on an unoffered player choice. */
export function compareFork(data: DataBundle, cfg: LifeConfig, source: LifeState, anchorIndex: number,
  alternate: Aged | null, events?: EventSystem): ForkResult {
  let result: ForkResult = { ok: false, reason: 'anchor' };
  walk(data, cfg, source, (s, entry) => {
    if (entry.index !== anchorIndex) return false;
    const allowed = alternatives(data, s, entry.action);
    const proposed = allowed.find((a) => equalOption(alternate, a));
    if (proposed === undefined) result = { ok: false, reason: allowed.length ? 'alternative' : 'anchor' };
    else {
      const later = byAge(source.actions);
      // Only later actions within this year are reapplied. Ages after the checkpoint keep their original order.
      later.set(s.age, (later.get(s.age) ?? []).filter((a) => a.index > anchorIndex));
      result = measure(data, s, entry.action, proposed, later, source.age, events);
    }
    return true;
  }, events);
  return result;
}

/** Compare a pending choice or eligible purchase before committing either alternative; no actions are recorded on the real life. */
export function compareLiveFork(data: DataBundle, s: LifeState, original: Aged, alternate: Aged | null, events?: EventSystem): ForkResult {
  if (s.death || original.age !== s.age) return { ok: false, reason: 'anchor' };
  const allowed = alternatives(data, s, original);
  const option = allowed.find((a) => equalOption(alternate, a));
  if (option === undefined) return { ok: false, reason: allowed.length ? 'alternative' : 'anchor' };
  return measure(data, s, original, option, new Map(), s.age, events);
}

/** Preview the same on-screen rental quote against a reproducible equity allocation.
 * This is an opt-in sandbox comparison; the active life, action log and existing home are untouched. */
export function compareRentalInvestment(data: DataBundle, s: LifeState, purchase: Extract<Action, { t: 'buyRental' }>,
  asset: 'eqWorld' | 'eqHome', events?: EventSystem): ForkResult {
  if (s.death || purchase.age !== s.age || !data.markets || applyAction(data, s, purchase) === s)
    return { ok: false, reason: 'anchor' };
  if (!available(data.markets, asset, s.cur, s.born.year + s.age, s.age).ok)
    return { ok: false, reason: 'alternative' };
  const equity: Extract<Action, { t: 'alloc' }> = { t: 'alloc', age: s.age, target: { [asset]: .65 } };
  return measure(data, s, purchase, equity, new Map(), s.age, events);
}
