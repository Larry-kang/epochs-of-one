// Run: pnpm exec vitest run -c tools/rental-balance.vitest.config.ts
// Optional RENTAL_BALANCE_SEEDS=64 sets entrants per country × birth year × wealth cell (default 16).
// Diagnostic only: the alternatives temporarily alter decisions/flows in these simulated samples.
// The checkpoint uses paired survivors at age 65; 1980 births include bootstrap years after 2025.
import { it } from 'vitest';
import { loadBundleFromDisk } from '../src/engine/data/nodeLoader.ts';
import { seriesAt } from '../src/engine/data/types.ts';
import { advanceYear, applyAction, incomeDist, newLife, rentalQuote, type DataBundle, type LifeConfig } from '../src/engine/life/sim.ts';
import { lendingRate, LAST_DATA_YEAR } from '../src/engine/finance/returns.ts';
import { pmt, houseReturn } from '../src/engine/finance/credit.ts';
import { rentalOccupiedMonths, rentalOperation } from '../src/engine/finance/rentals.ts';
import { rngFromString, stream } from '../src/engine/rng/streams.ts';
import { investedValue } from '../src/engine/finance/portfolio.ts';
import type { RentalProperty } from '../src/engine/finance/rentals.ts';
import type { Action, LifeState } from '../src/engine/life/state.ts';

const data = loadBundleFromDisk();
const ENTRANTS_PER_CELL = Number(process.env.RENTAL_BALANCE_SEEDS ?? 16);
if (!Number.isInteger(ENTRANTS_PER_CELL) || ENTRANTS_PER_CELL < 1) throw new Error('RENTAL_BALANCE_SEEDS must be a positive integer');
const modes = ['baseline', 'cash', 'stocks', 'multi60', 'step', 'reserve', 'both', 'stress60', 'stressBoth', 'costGate', 'costs', 'stressCosts'] as const;
type Mode = typeof modes[number];
type Outcome = { net: number; buys: number; negCash: boolean; defaults: boolean; misses: boolean; };
const percentile = (x: number[], p: number) => [...x].sort((a, b) => a - b)[Math.floor((x.length - 1) * p)] || 0;
const roundK = (x: number) => Math.round(x / 1e3);
function stressedMarket(s: LifeState): DataBundle {
  const year = s.born.year + s.age;
  const markets = data.markets!;
  const current = lendingRate(markets, s.cur, year, (iso, y) => seriesAt(data.country(iso).series.cpi, y).v).i;
  return { ...data, markets: { ...markets, lend: { ...markets.lend, [s.cur]: { from: Math.min(year, LAST_DATA_YEAR), v: [current + 0.02] } } } };
}
type Purchase = { action: Extract<Action, {t:'buyRental'}>; down: number; rental: RentalProperty };
function simulate(s: LifeState, mode: Mode, trace?: Purchase[], fixed?: readonly Purchase[]): LifeState {
  const step = ['step', 'both', 'stressBoth', 'costGate', 'costs', 'stressCosts'].includes(mode);
  const reserve = ['reserve', 'both', 'stressBoth', 'costGate', 'costs', 'stressCosts'].includes(mode);
  const stressed = ['stress60', 'stressBoth', 'stressCosts'].includes(mode);
  const withCosts = ['costs', 'stressCosts'].includes(mode);
  const costsInGate = withCosts || mode === 'costGate';
  while (!s.death && s.age < 65) {
    const crash = stressed && s.age === 45;
    const shock = stressed && s.age >= 45 && s.age <= 46;
    const last = s.years.at(-1);
    if (crash && s.rentals?.length) s = { ...s, rentals: s.rentals.map(r => ({ ...r, value: r.value * 0.8 })) };
    const bought = s.actions.filter(a => a.t === 'buyRental').length;
    const purchase = fixed?.find(x => x.action.age === s.age);
    if (purchase) {
      // Counterfactual only: import the same contracted purchase, without asking the
      // simulated bank to reevaluate this owner's changing cash position.
      s = { ...s, actions: [...s.actions, purchase.action], rentals: [...(s.rentals ?? []), { ...purchase.rental }],
        econ: { ...s.econ, cash: s.econ.cash - purchase.down } };
    }
    if (!fixed && s.age < 56 && last) {
      if (mode === 'stocks' && s.econ.employed && s.econ.cash > last.consumption && s.age % 3 === 1) {
        s = applyAction(data, s, { t: 'alloc', age: s.age, target: { eqWorld: Math.min(0.65, 1 - last.consumption / Math.max(1, s.econ.cash + investedValue(s.portfolio))) } });
      }
      if (!shock && (mode === 'cash' && bought === 0 || !['baseline', 'stocks', 'cash'].includes(mode) && bought < 3)) {
        const term = mode === 'cash' ? 0 : 30;
        const q = rentalQuote(data, s, term);
        const loan = term ? q.price * (step ? ([.6, .45, .30][bought] ?? .3) : .6) : 0;
        const payment = term ? pmt(loan, q.rate, term) : 0;
        const stressedNOI = q.stressCashflow + (term ? pmt(q.loan, q.rate + .02, term) : 0);
        const stressFlow = stressedNOI - (term ? pmt(loan, q.rate + .02, term) : 0)
          - (costsInGate ? Math.max(0, stressedNOI) * .20 + q.price * .10 * .05 : 0);
        const down = q.price - loan;
        const extra = reserve && bought > 0 ? q.price * .15 : 0;
        const eligible = (q.ok || q.why === 'dsr' && (q.existingService + payment) / q.dsrMax <= s.econ.incomeReal)
          && s.econ.cash - down >= last.consumption + q.existingService + payment + extra
          && (mode === 'cash' || stressFlow >= -.05 * s.econ.incomeReal);
        if (eligible) {
          const base = q.why === 'dsr' ? { ...s, econ: { ...s.econ, incomeReal: q.needIncome + 1 } } : s;
          const a = applyAction(data, base, { t: 'buyRental', age: s.age, term, management: 'self' });
          if (a !== base) {
            const rental = { ...a.rentals!.at(-1)!, balance: loan };
            trace?.push({ action: { t: 'buyRental', age: s.age, term, management: 'self' }, down, rental });
            s = { ...a, econ: { ...s.econ, cash: s.econ.cash - down }, rentals: [...(s.rentals ?? []), rental] };
          }
        }
      }
    }
    const original = new Map((s.rentals ?? []).map(r => [r.id, r.grossRent0]));
    if (shock && s.rentals?.length) {
      // Remove two equivalent rental months each year around 90% average occupancy.
      s = { ...s, rentals: s.rentals.map(r => ({ ...r, grossRent0: r.grossRent0 * (1 - (2 / 12) / .90) })) };
    }
    if (withCosts && s.rentals?.length) {
      // Hypothetical broad 20% deduction on positive property NOI (not tax law), plus
      // deterministic per-unit repairs: 10% chance each year of a 5%-of-value outlay.
      const year = s.born.year + s.age;
      const uBoot = stream(s.seed, 'market', year).next();
      const expense = s.rentals.reduce((total, r) => {
        const value = r.value * (1 + houseReturn(data.hp!, r.country, year, uBoot).r);
        const mean = incomeDist(data.country(r.country), Math.min(year, 2100)).d.mean;
        const months = rentalOccupiedMonths(rngFromString(`${s.seed}:rental:${r.id}:${year}`).next(), r.management);
        const noi = rentalOperation(r.grossRent0 * mean / r.meanIncome0, value, months / 12, r.management).net;
        const repair = rngFromString(`${s.seed}:rental-repair:${r.id}:${year}`).next() < .10 ? value * .05 : 0;
        return total + Math.max(0, noi) * .20 + repair;
      }, 0);
      s = { ...s, econ: { ...s.econ, cash: s.econ.cash - expense } };
    }
    s = advanceYear(shock ? stressedMarket(s) : data, s);
    if (shock && s.rentals?.length) s = { ...s, rentals: s.rentals.map(r => ({ ...r, grossRent0: original.get(r.id) ?? r.grossRent0 })) };
  }
  return s;
}
it('reports fixed-seed lending and buffer sensitivity', () => {
  const aggregate = new Map<Mode, Outcome[]>(modes.map(m => [m, []]));
  const admissions = new Map(modes.map(m => [m, {buy: 0, multi: 0}]));
  let entrants = 0;
  let reached28 = 0;
  const holding = new Map<string, { deltas: number[]; clear: LifeState[]; costs: LifeState[] }>();
  for (const iso of ['TWN', 'USA', 'DEU', 'IND']) for (const year of [1960, 1980]) for (const cohort of ['Q1/2', 'Q4/5']) {
    const samples = new Map<Mode, Outcome[]>(modes.map((m) => [m, []]));
    for (let i = 0; i < ENTRANTS_PER_CELL; i++) {
      const quintile = cohort === 'Q1/2' ? i % 2 ? 1 : 2 : i % 2 ? 4 : 5;
      const cfg: LifeConfig = { seed: 'rental-sensitivity-' + i, era: { kind: 'past', year }, nowYear: 2026, engineVersion: 'test',
        constraints: { country: { kind: 'fixed', value: iso }, sex: { kind: 'random' }, urban: { kind: 'random' }, quintile: { kind: 'fixed', value: quintile } } };
      entrants++;
      let birth = newLife(data, cfg);
      if ('infeasible' in birth) continue;
      while (!birth.death && birth.age < 28) birth = advanceYear(data, birth);
      if (birth.death) continue;
      reached28++;
      const trace: Purchase[] = [];
      const paired = modes.map((m) => simulate(birth, m, m === 'both' ? trace : undefined));
      paired.forEach((s, j) => {
        const entry = admissions.get(modes[j]!)!;
        const buys = s.actions.filter(a => a.t === 'buyRental').length;
        if (buys) entry.buy++;
        if (buys > 1) entry.multi++;
      });
      if (trace.length) {
        const clear = simulate(birth, 'both', undefined, trace);
        const costs = simulate(birth, 'costs', undefined, trace);
        if (!clear.death && !costs.death) {
          const key = `${iso} ${year} ${cohort}`;
          const h = holding.get(key) ?? { deltas: [], clear: [], costs: [] };
          h.deltas.push(costs.years.at(-1)!.netWorth - clear.years.at(-1)!.netWorth);
          h.clear.push(clear); h.costs.push(costs); holding.set(key, h);
        }
      }
      if (paired.some((s) => !!s.death)) continue;
      paired.forEach((s, j) => {
        const row = s.years.at(-1)!;
        const r: Outcome = { net: row.netWorth, negCash: s.years.slice(-37).some(y => y.cash < 0), defaults: s.events.some(e => e.id === 'rentalForeclosure'),
          misses: s.events.some(e => e.id === 'rentalPaymentMissed'), buys: s.actions.filter((a) => a.t === 'buyRental').length };
        samples.get(modes[j]!)!.push(r); aggregate.get(modes[j]!)!.push(r);
      });
    }
    console.info([iso, year, cohort, samples.get('baseline')!.length, modes.map((m) => {
      const a = samples.get(m)!;
      return [roundK(percentile(a.map(r => r.net), 0.5)), a.filter(r => r.buys > 1).length, a.filter(r => r.defaults).length];
    })]);
  }
  const holdingOutcome = (a: readonly LifeState[]) => ({
    negCash: a.filter(s => s.years.slice(-37).some(y => y.cash < 0)).length,
    misses: a.filter(s => s.events.some(e => e.id === 'rentalPaymentMissed')).length,
    defaults: a.filter(s => s.events.some(e => e.id === 'rentalForeclosure')).length,
  });
  console.info('admissions, all entrants', JSON.stringify({entrants, reached28, results: Object.fromEntries(admissions)}));
  const segments = [...holding.entries()];
  const clear = segments.flatMap(([, h]) => h.clear), costs = segments.flatMap(([, h]) => h.costs);
  console.info('paired owners, fixed purchase ages and terms', JSON.stringify({
    n: clear.length, medianDelta: Math.round(percentile(segments.flatMap(([, h]) => h.deltas), .5)),
    withoutCosts: holdingOutcome(clear), withCosts: holdingOutcome(costs),
    byCohort: Object.fromEntries(segments.map(([name, h]) => [name, {
      n: h.clear.length, medianDelta: Math.round(percentile(h.deltas, .5)), withoutCosts: holdingOutcome(h.clear), withCosts: holdingOutcome(h.costs),
    }])),
  }));
  console.info('scenario order', modes);
  console.info('aggregate', Object.fromEntries(modes.map((m) => {
    const a = aggregate.get(m)!; return [m, {
      n: a.length, bought: a.filter(r => r.buys > 0).length, multiple: a.filter(r => r.buys > 1).length,
      missed: a.filter(r => r.misses).length, defaults: a.filter(r => r.defaults).length, negCashAny: a.filter(r => r.negCash).length,
    }];
  })));
}, 120_000);
