import { describe, expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { advanceYear, applyAction, newLife, rentalQuote } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';
import { rentalYear } from '../../src/engine/finance/rental.ts';

const data = loadBundleFromDisk();
function adult(): LifeState {
  for (let i = 0; i < 24; i++) {
    let b = newLife(data, { seed: 'manual-rental-' + i, era: { kind: 'past', year: 1960 }, nowYear: 2026, engineVersion: 'test',
      constraints: { country: { kind: 'fixed', value: 'TWN' }, sex: { kind: 'random' }, quintile: { kind: 'fixed', value: 4 }, urban: { kind: 'fixed', value: true } } });
    if ('infeasible' in b) continue;
    while (!b.death && b.age < 35) b = advanceYear(data, b);
    if (!b.death && !advanceYear(data, advanceYear(data,b)).death) return { ...b, econ: { ...b.econ, cash: 2e6, employed: true, incomeReal: 5e5 } };
  }
  throw new Error('expected durable fixture');
}
describe('manual one-unit rental', () => {
  it('exact cash entry, reserve guard, age guard, and distinct self-home', () => {
    const s = adult(), q = rentalQuote(data, s, 0);
    expect(q.ok).toBe(true);
    expect(q.loan).toBe(0);
    expect(q.stressCashflow).toBeLessThan(0);
    expect(rentalQuote(data, { ...s, econ: { ...s.econ, cash: q.price } }, 0).why).toBe('reserve');
    expect(rentalQuote(data, { ...s, age: 17 }, 0).why).toBe('age');
    const home = applyAction(data, s, { t:'buyHouse', age:s.age, term:30 });
    expect(home.house).toBeDefined();
    const buy = {t:'buyRental',age:s.age,term:0} as const;
    const r = applyAction(data, home, buy);
    expect(r.econ.cash).toBeCloseTo(home.econ.cash - q.price);
    expect(r.house).toEqual(home.house);
    expect(applyAction(data, r, buy)).toBe(r);
    expect(applyAction(data, s, {...buy,age:s.age-1})).toBe(s);
    expect(applyAction(data, s, {...buy,term:20} as unknown as typeof buy)).toBe(s);
    const sale = applyAction(data, r, {t:'sellRental',age:r.age});
    expect(sale.rental).toBeUndefined();
    expect(sale.econ.cash).toBeGreaterThan(r.econ.cash);
    expect(sale.house).toEqual(home.house);
  });
  it('requires actual employment for financing and does not treat sale loss as extra equity', () => {
    const s=adult();
    const unemployed={...s,econ:{...s.econ,employed:false}};
    expect(rentalQuote(data,unemployed,30).why).toBe('noincome');
    expect(rentalQuote(data,unemployed,0).ok).toBe(true);
    const b=applyAction(data,s,{t:'buyRental',age:s.age,term:30});
    const r={...b.rental!,value:0};
    const sold=applyAction(data,{...b,rental:r},{t:'sellRental',age:b.age});
    expect(sold.econ.cash).toBe(b.econ.cash);
    expect(sold.credit.unsecuredDebt-b.credit.unsecuredDebt).toBeCloseTo(r.balance);
    expect(sold.rental).toBeUndefined();
  });
  it('allows repeated total vacancy with repair charged; rent is not negative',()=>{
    const a=rentalYear(6000,100000,false,.01,.01);
    const b=rentalYear(6000,100000,true,.3,.90);
    expect(a).toMatchObject({months:0,rent:0,repair:5000,cost:6500});
    expect(b).toMatchObject({months:0,rent:0,repair:0,cost:1500});
  });
  it('settles a fixed-rate loan and reports net worth without double-counting principal',()=>{
    const s=adult(), q=rentalQuote(data,s,30);
    expect(q.ok).toBe(true);
    const b=applyAction(data,s,{t:'buyRental',age:s.age,term:30});
    expect(b.rental).toMatchObject({balance:q.loan,rate:q.rate,payment:q.pmt});
    const out=advanceYear(data,b);
    const y=out.years.at(-1)!;
    expect(out.rental?.rate).toBe(q.rate);
    expect(out.rental?.balance).toBeLessThan(q.loan);
    expect(y.rentalEquity).toBeCloseTo(out.rental!.value-out.rental!.balance);
    expect(y.netWorth).toBeCloseTo(y.cash+y.invested+y.houseEquity+y.rentalEquity!-y.debt);
    expect(y.rent).toBe(advanceYear(data,s).years.at(-1)!.rent);
    expect(advanceYear(data,b)).toEqual(out);
    expect(advanceYear(data,s).years.at(-1)).not.toHaveProperty('rentalEquity');
  });
  it('charges only consecutive rental misses to rental foreclosure',()=>{
    const s=adult();
    const b=applyAction(data,s,{t:'buyRental',age:s.age,term:30});
    const stressed={...b,econ:{...b.econ,cash:0},rental:{...b.rental!,balance:30e6,payment:3e6}};
    const one=advanceYear(data,stressed);
    expect(one.rental?.missed).toBe(1);
    expect(one.events.some(e=>e.id==='rentalPaymentMissed')).toBe(true);
    const two=advanceYear(data,one);
    expect(two.rental).toBeUndefined();
    expect(two.events.some(e=>e.id==='rentalForeclosure')).toBe(true);
    expect(two.credit.unsecuredDebt).toBeGreaterThan(0);
    expect(two.credit.defaults).toBe(b.credit.defaults+1);
  });
});
