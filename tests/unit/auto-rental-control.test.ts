// Task 2a (Issue #52): age-stamped automatic-rental opt-in/control actions in applyAction.
// Control only — no advanceYear / annual rental economics in this task.
import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import {
  AUTO_RENTAL_FLAGS,
  AUTO_RENTAL_LIFE_KEYS,
  AUTO_RENTAL_OPT_IN_VALUE,
  advanceYear,
  applyAction,
  newLife,
  readAutoRentalState,
  rentalQuote,
  type LifeConfig,
} from '../../src/engine/life/sim.ts';
import { AUTO_RENTAL_POLICY_VERSION, rentalProfile, type RentalPreference } from '../../src/engine/life/autoRental.ts';
import { rentalSale } from '../../src/engine/finance/rental.ts';
import type { Action, LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();

// Same durable adult fixture shape as manual-rental-l1: employed, cash-rich, rental quote ok.
let cachedBase: LifeState | undefined;
function adult(): LifeState {
  if (cachedBase) return cachedBase;
  for (let i = 0; i < 24; i++) {
    const cfg: LifeConfig = {
      seed: 'auto-rental-control-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
      constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } },
    };
    let b = newLife(data, cfg);
    if ('infeasible' in b) continue;
    while (!b.death && b.age < 35) b = advanceYear(data, b);
    if (!b.death && !advanceYear(data, advanceYear(data, b)).death) {
      cachedBase = { ...b, econ: { ...b.econ, cash: 2e6, employed: true, incomeReal: 5e5 } };
      return cachedBase;
    }
  }
  throw new Error('expected durable fixture');
}

const life = (s: LifeState, key: string, value: string) => applyAction(data, s, { t: 'life', age: s.age, key, value });
const optIn = (s: LifeState) => life(s, AUTO_RENTAL_LIFE_KEYS.optIn, AUTO_RENTAL_OPT_IN_VALUE);
const setModule = (s: LifeState, on: boolean) => life(s, AUTO_RENTAL_LIFE_KEYS.module, on ? 'on' : 'off');
const setPreference = (s: LifeState, p: RentalPreference) => life(s, AUTO_RENTAL_LIFE_KEYS.preference, p);
const lockManually = (s: LifeState) => life(s, AUTO_RENTAL_LIFE_KEYS.manualLock, 'on');
const handBack = (s: LifeState) => life(s, AUTO_RENTAL_LIFE_KEYS.handBack, 'on');
const buyRental = (s: LifeState) => applyAction(data, s, { t: 'buyRental', age: s.age, term: 0 });
const sellRental = (s: LifeState) => applyAction(data, s, { t: 'sellRental', age: s.age });
const autoRentalFlagKeys = (s: LifeState) => Object.keys(s.flags).filter((k) => k.startsWith('autoRental'));

describe('auto-rental control exports', () => {
  it('pins the exact flag names, life keys and opt-in value', () => {
    expect(AUTO_RENTAL_FLAGS).toEqual({
      version: 'autoRentalVersion',
      module: 'autoRentalModule',
      preference: 'autoRentalPreference',
      preferenceOverride: 'autoRentalPreferenceOverride',
      reviewOffset: 'autoRentalReviewOffset',
      manualLock: 'autoRentalManualLock',
    });
    expect(AUTO_RENTAL_LIFE_KEYS).toEqual({
      optIn: 'autoRentalOptIn',
      module: 'autoRental',
      preference: 'autoRentalPreference',
      manualLock: 'autoRentalManual',
      handBack: 'autoRentalHandBack',
    });
    expect(AUTO_RENTAL_OPT_IN_VALUE).toBe('v1');
    expect(AUTO_RENTAL_POLICY_VERSION).toBe(1);
  });
});

describe('no default opt-in', () => {
  it('a fresh life is unopted, module off, mode off, with no autoRental flags', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    expect(autoRentalFlagKeys(s)).toEqual([]);
    expect(readAutoRentalState(s)).toEqual({
      optedIn: false,
      version: null,
      moduleEnabled: false,
      preference: seeded.preference,
      preferenceOverride: false,
      reviewOffset: seeded.reviewOffset,
      lockedByPlayer: false,
      globalAuto: false,
      mode: 'off',
    });
  });

  it('never silently enables on the generic global autoPlan switch', () => {
    const s = life(adult(), 'autoPlan', 'on');
    const st = readAutoRentalState(s);
    expect(st.globalAuto).toBe(true);
    expect(st.optedIn).toBe(false);
    expect(st.version).toBeNull();
    expect(st.moduleEnabled).toBe(false);
    expect(st.mode).toBe('off');
    expect(autoRentalFlagKeys(s)).toEqual([]);
  });

  it('rejects module/preference/manual/handback actions before opt-in (not recorded)', () => {
    const s = adult();
    expect(setModule(s, true)).toBe(s);
    expect(setPreference(s, 'property')).toBe(s);
    expect(lockManually(s)).toBe(s);
    expect(handBack(s)).toBe(s);
    expect(s.actions).toEqual(adult().actions);
    expect(autoRentalFlagKeys(s)).toEqual([]);
  });
});

describe('explicit opt-in', () => {
  it('seeds the fixed deterministic preference/offset from the seed and stores version in flags', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    const opted = optIn(s);
    expect(opted).not.toBe(s);
    expect(opted.actions.at(-1)).toEqual({ t: 'life', age: s.age, key: 'autoRentalOptIn', value: 'v1' });
    expect(opted.flags[AUTO_RENTAL_FLAGS.version]).toBe(AUTO_RENTAL_POLICY_VERSION);
    expect(opted.flags[AUTO_RENTAL_FLAGS.module]).toBe(true);
    expect(opted.flags[AUTO_RENTAL_FLAGS.preference]).toBe(seeded.preference);
    expect(opted.flags[AUTO_RENTAL_FLAGS.reviewOffset]).toBe(seeded.reviewOffset);
    expect(readAutoRentalState(opted)).toEqual({
      optedIn: true,
      version: AUTO_RENTAL_POLICY_VERSION,
      moduleEnabled: true,
      preference: seeded.preference,
      preferenceOverride: false,
      reviewOffset: seeded.reviewOffset,
      lockedByPlayer: false,
      globalAuto: false,
      mode: 'paused', // module on, global autoPlan off, no lock
    });
    // Deterministic: same seed -> same seeded preference/offset, repeatably.
    expect(readAutoRentalState(optIn(s))).toEqual(readAutoRentalState(opted));
    const otherSeed = optIn({ ...s, seed: 'auto-rental-control-other' });
    expect(readAutoRentalState(otherSeed).preference).toBe(rentalProfile('auto-rental-control-other').preference);
    expect(readAutoRentalState(otherSeed).reviewOffset).toBe(rentalProfile('auto-rental-control-other').reviewOffset);
  });

  it('rejects wrong-age, wrong-value and dead opt-ins exactly (unchanged state)', () => {
    const s = adult();
    expect(applyAction(data, s, { t: 'life', age: s.age - 1, key: AUTO_RENTAL_LIFE_KEYS.optIn, value: 'v1' })).toBe(s);
    expect(applyAction(data, s, { t: 'life', age: s.age + 1, key: AUTO_RENTAL_LIFE_KEYS.optIn, value: 'v1' })).toBe(s);
    for (const value of ['on', 'off', 'v2', 'V1', '1', '']) {
      expect(life(s, AUTO_RENTAL_LIFE_KEYS.optIn, value), `value=${value}`).toBe(s);
    }
    const dead: LifeState = { ...s, death: { age: s.age, frac: 1, year: s.born.year + s.age, cause: 'young' } };
    expect(optIn(dead)).toBe(dead);
    expect(autoRentalFlagKeys(s)).toEqual([]);
  });

  it('a repeat opt-in preserves preference override, module switch and lock', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    const other: RentalPreference = seeded.preference === 'none' ? 'property' : 'none';
    let x = optIn(s);
    x = setPreference(x, other);
    x = setModule(x, false);
    x = lockManually(x);
    const before = readAutoRentalState(x);
    const again = optIn(x);
    expect(again).not.toBe(x); // recorded setting action, flags unchanged
    expect(readAutoRentalState(again)).toEqual(before);
    expect(readAutoRentalState(again)).toMatchObject({ preference: other, preferenceOverride: true, moduleEnabled: false, lockedByPlayer: true });
  });
});

describe('preference override and exact value validation', () => {
  it('overrides the seeded preference without touching offset, module or lock', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    const other: RentalPreference = seeded.preference === 'none' ? 'property' : 'none';
    const opted = optIn(s);
    const overridden = setPreference(opted, other);
    expect(readAutoRentalState(overridden)).toMatchObject({
      preference: other, preferenceOverride: true, reviewOffset: seeded.reviewOffset, moduleEnabled: true, lockedByPlayer: false,
    });
    expect(overridden.flags[AUTO_RENTAL_FLAGS.reviewOffset]).toBe(seeded.reviewOffset);
    // Explicitly choosing the seeded value back is still an explicit override.
    const back = setPreference(overridden, seeded.preference);
    expect(readAutoRentalState(back)).toMatchObject({ preference: seeded.preference, preferenceOverride: true });
  });

  it('rejects invalid preference/module/manual/handback values and wrong ages', () => {
    const s = optIn(adult());
    for (const value of ['sometimes', 'ON', 'on', '']) expect(setPreference(s, value as RentalPreference)).toBe(s);
    for (const value of ['v1', 'true', 'yes', '']) expect(life(s, AUTO_RENTAL_LIFE_KEYS.module, value)).toBe(s);
    expect(life(s, AUTO_RENTAL_LIFE_KEYS.manualLock, 'off')).toBe(s);
    expect(life(s, AUTO_RENTAL_LIFE_KEYS.handBack, 'off')).toBe(s);
    expect(applyAction(data, s, { t: 'life', age: s.age - 1, key: AUTO_RENTAL_LIFE_KEYS.module, value: 'off' })).toBe(s);
    expect(applyAction(data, s, { t: 'life', age: s.age - 1, key: AUTO_RENTAL_LIFE_KEYS.preference, value: 'none' })).toBe(s);
    expect(readAutoRentalState(s).preference).toBe(rentalProfile(s.seed).preference);
  });
});

describe('both toggles and lock retention', () => {
  it('mode follows global autoPlan x module, and neither switch resets opt-in/preference/lock', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    let x = optIn(s);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'paused', moduleEnabled: true, globalAuto: false });
    x = life(x, 'autoPlan', 'on');
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'auto', globalAuto: true });
    x = setModule(x, false);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'off', moduleEnabled: false });
    x = setModule(x, true);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'auto' });
    x = life(x, 'autoPlan', 'off');
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'paused', globalAuto: false });

    // Lock survives flipping both switches, repeatedly.
    x = life(x, 'autoPlan', 'on');
    x = lockManually(x);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'manual', lockedByPlayer: true });
    x = setModule(x, false);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'manual', lockedByPlayer: true, moduleEnabled: false });
    x = setModule(x, true);
    x = life(x, 'autoPlan', 'off');
    x = life(x, 'autoPlan', 'on');
    expect(readAutoRentalState(x)).toMatchObject({
      mode: 'manual', lockedByPlayer: true, optedIn: true, version: AUTO_RENTAL_POLICY_VERSION,
      preference: seeded.preference, preferenceOverride: false, reviewOffset: seeded.reviewOffset,
    });
  });

  it('handback only clears the lock: it does not enable module/global or trade', () => {
    const ownedLegacy = buyRental(adult()); // rental owned, acquired before opt-in
    let x = optIn(ownedLegacy);
    x = life(x, 'autoPlan', 'on');
    x = lockManually(x);
    x = setModule(x, false);
    expect(readAutoRentalState(x)).toMatchObject({ mode: 'manual', lockedByPlayer: true, moduleEnabled: false });

    const rentalBefore = x.rental;
    const cashBefore = x.econ.cash;
    const handed = handBack(x);
    expect(readAutoRentalState(handed)).toMatchObject({ lockedByPlayer: false, moduleEnabled: false, mode: 'off', globalAuto: true });
    expect(handed.rental).toBe(rentalBefore); // no immediate trade
    expect(handed.econ.cash).toBe(cashBefore);
    expect(readAutoRentalState(handed).preference).toBe(readAutoRentalState(x).preference);
    expect(readAutoRentalState(handed).reviewOffset).toBe(readAutoRentalState(x).reviewOffset);

    // Re-enabling the module while global is off is paused, not auto.
    const paused = life(setModule(handed, true), 'autoPlan', 'off');
    expect(readAutoRentalState(paused)).toMatchObject({ mode: 'paused', lockedByPlayer: false });
    const auto = life(paused, 'autoPlan', 'on');
    expect(readAutoRentalState(auto)).toMatchObject({ mode: 'auto', lockedByPlayer: false });
  });
});

describe('manual rental trades and the lock', () => {
  it('before opt-in, valid manual buy/sell stay legacy-exact with no new flags', () => {
    const s = adult();
    const q = rentalQuote(data, s, 0);
    expect(q.ok).toBe(true);
    const bought = buyRental(s);
    expect(bought.flags).toEqual(s.flags);
    expect(autoRentalFlagKeys(bought)).toEqual([]);
    expect(bought.econ.cash).toBeCloseTo(s.econ.cash - q.down);
    expect(bought.rental).toMatchObject({ value: q.price, balance: q.loan, rate: q.rate, payment: q.pmt, termLeft: 0 });
    expect(bought.events.at(-1)).toEqual({ age: s.age, id: 'rentalBought', vars: { amount: Math.round(q.down) } });

    const amount = rentalSale(bought.rental!);
    const sold = sellRental(bought);
    expect(sold.flags).toEqual(bought.flags);
    expect(autoRentalFlagKeys(sold)).toEqual([]);
    expect(sold.rental).toBeUndefined();
    expect(sold.econ.cash).toBeCloseTo(bought.econ.cash + Math.max(0, amount));
    expect(sold.credit.unsecuredDebt).toBeCloseTo(bought.credit.unsecuredDebt + Math.max(0, -amount));
    expect(sold.events.at(-1)).toEqual({ age: s.age, id: 'rentalSold', vars: { amount: Math.round(amount) } });
    expect(readAutoRentalState(sold).optedIn).toBe(false);
  });

  it('after opt-in, a valid manual buy takes the lock even while paused (global off)', () => {
    const s = life(optIn(adult()), 'autoPlan', 'off');
    expect(readAutoRentalState(s)).toMatchObject({ mode: 'paused', lockedByPlayer: false });
    const q = rentalQuote(data, s, 0);
    const bought = buyRental(s);
    expect(bought.rental).toBeDefined();
    expect(bought.econ.cash).toBeCloseTo(s.econ.cash - q.down);
    expect(bought.flags[AUTO_RENTAL_FLAGS.manualLock]).toBe(true);
    expect(readAutoRentalState(bought)).toMatchObject({ lockedByPlayer: true, mode: 'manual', moduleEnabled: true });
  });

  it('after opt-in, a valid manual buy takes the lock even while the module is off', () => {
    const s = setModule(optIn(adult()), false);
    expect(readAutoRentalState(s)).toMatchObject({ mode: 'off', lockedByPlayer: false, moduleEnabled: false });
    const bought = buyRental(s);
    expect(bought.rental).toBeDefined();
    expect(bought.flags[AUTO_RENTAL_FLAGS.manualLock]).toBe(true);
    expect(readAutoRentalState(bought)).toMatchObject({ lockedByPlayer: true, mode: 'manual', moduleEnabled: false });
  });

  it('after opt-in, a valid manual sale takes the lock while paused and while the module is off', () => {
    const ownedOpted = optIn(buyRental(adult())); // owned, opted, unlocked
    expect(readAutoRentalState(ownedOpted).lockedByPlayer).toBe(false);
    expect(ownedOpted.rental).toBeDefined();

    for (const setup of ['paused', 'off'] as const) {
      const s = setup === 'paused' ? life(ownedOpted, 'autoPlan', 'off') : setModule(ownedOpted, false);
      expect(readAutoRentalState(s).lockedByPlayer).toBe(false);
      const amount = rentalSale(s.rental!);
      const sold = sellRental(s);
      expect(sold.rental).toBeUndefined();
      expect(sold.econ.cash).toBeCloseTo(s.econ.cash + Math.max(0, amount));
      expect(sold.flags[AUTO_RENTAL_FLAGS.manualLock]).toBe(true);
      expect(readAutoRentalState(sold)).toMatchObject({ lockedByPlayer: true, mode: 'manual' });
    }
  });

  it('invalid manual trades after opt-in take no lock, set no flag and are not recorded', () => {
    const opted = optIn(adult());
    // Sell with nothing owned.
    expect(sellRental(opted)).toBe(opted);
    // Buy with no cash for the down payment.
    const poor: LifeState = { ...opted, econ: { ...opted.econ, cash: 0 } };
    expect(rentalQuote(data, poor, 0).ok).toBe(false);
    expect(buyRental(poor)).toBe(poor);
    expect(poor.flags[AUTO_RENTAL_FLAGS.manualLock]).toBeUndefined();
    // Buy at the wrong age / with an unsupported term.
    expect(applyAction(data, opted, { t: 'buyRental', age: opted.age - 1, term: 0 })).toBe(opted);
    expect(applyAction(data, opted, { t: 'buyRental', age: opted.age, term: 20 } as unknown as Action)).toBe(opted);
    expect(applyAction(data, opted, { t: 'sellRental', age: opted.age + 1 })).toBe(opted);
    // Second buy while already owning (opted, still unlocked).
    const ownedOpted = optIn(buyRental(adult()));
    expect(buyRental(ownedOpted)).toBe(ownedOpted);
    expect(readAutoRentalState(ownedOpted)).toMatchObject({ lockedByPlayer: false });
    expect(ownedOpted.flags[AUTO_RENTAL_FLAGS.manualLock]).toBeUndefined();
  });
});

describe('same-age action order is reconstructable', () => {
  it('opt-in -> buy -> handback at one age ends unlocked, with the successful buy still recorded at that age', () => {
    const s = adult();
    const seq = handBack(buyRental(optIn(s)));
    expect(seq.actions.slice(-3)).toEqual([
      { t: 'life', age: s.age, key: 'autoRentalOptIn', value: 'v1' },
      { t: 'buyRental', age: s.age, term: 0 },
      { t: 'life', age: s.age, key: 'autoRentalHandBack', value: 'on' },
    ]);
    expect(readAutoRentalState(seq)).toMatchObject({ optedIn: true, lockedByPlayer: false });
    // The later annual task can still detect the successful same-age trade from actions alone.
    expect(seq.actions.some((a) => a.t === 'buyRental' && a.age === s.age)).toBe(true);
    expect(seq.rental).toBeDefined();
  });

  it('opt-in -> handback -> buy at one age ends locked', () => {
    const s = adult();
    const seq = buyRental(handBack(optIn(s)));
    expect(readAutoRentalState(seq)).toMatchObject({ optedIn: true, lockedByPlayer: true });
    expect(seq.actions.slice(-3).map((a) => a.t)).toEqual(['life', 'life', 'buyRental']);
  });

  it('buy before opt-in at the same age stays legacy: opting in afterwards does not lock', () => {
    const s = adult();
    const seq = optIn(buyRental(s));
    expect(seq.rental).toBeDefined();
    expect(readAutoRentalState(seq)).toMatchObject({ optedIn: true, lockedByPlayer: false });
    expect(seq.actions.slice(-2)).toEqual([
      { t: 'buyRental', age: s.age, term: 0 },
      { t: 'life', age: s.age, key: 'autoRentalOptIn', value: 'v1' },
    ]);
  });
});

describe('persistence across a year boundary (control flags only)', () => {
  it('opt-in, preference override and lock survive advanceYear unchanged', () => {
    const s = adult();
    const seeded = rentalProfile(s.seed);
    const other: RentalPreference = seeded.preference === 'none' ? 'property' : 'none';
    let x = optIn(s);
    x = setPreference(x, other);
    x = lockManually(x);
    const next = advanceYear(data, x);
    expect(next.age).toBe(s.age + 1);
    expect(readAutoRentalState(next)).toMatchObject({
      optedIn: true, version: AUTO_RENTAL_POLICY_VERSION, moduleEnabled: true,
      preference: other, preferenceOverride: true, reviewOffset: seeded.reviewOffset, lockedByPlayer: true,
    });
    expect(next.rental).toBeUndefined(); // Task 2a does not add annual auto trades
  });
});
