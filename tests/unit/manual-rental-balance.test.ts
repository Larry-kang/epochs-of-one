import { expect, it } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { advanceYear, applyAction, newLife, rentalQuote, type LifeConfig } from '../../src/engine/life/sim.ts';
import type { LifeState } from '../../src/engine/life/state.ts';

const data = loadBundleFromDisk();
const percentile = (rows: number[], p: number) => rows.length ? Math.round([...rows].sort((a, b) => a-b)[Math.floor(p*(rows.length-1))]!) : null;
it('compares one manual rental with paired no-purchase and stock paths', () => {
  let total = 0, adult = 0, bought = 0, hasNeg = 0, hasPos = 0, hasTwoVacant = 0, misses = 0, forced = 0, repairs = 0;
  const netDelta: number[] = [], stockDelta: number[] = [];
  const byCountry: Record<string, number> = {};
  for (const iso of ['TWN','USA','DEU','IND']) for (const year of [1960,1980]) for (const group of [1,4]) for (let i=0;i<16;i++) {
    total++;
    const cfg: LifeConfig = { seed:'single-rental-review-'+i, era:{kind:'past',year}, nowYear:2026, engineVersion:'test',
      constraints:{country:{kind:'fixed',value:iso},sex:{kind:'random'},urban:{kind:'random'},quintile:{kind:'fixed',value:(group+i%2) as 1|2|4|5}} };
    let s=newLife(data,cfg); if ('infeasible' in s) continue;
    while (!s.death && s.age<28) s=advanceYear(data,s);
    if (s.death) continue;
    adult++;
    while (!s.death && s.age<=55 && !rentalQuote(data,s,30).ok) s=advanceYear(data,s);
    if (s.death || s.age>55) continue;
    const q=rentalQuote(data,s,30);
    const owns=applyAction(data,s,{t:'buyRental',age:s.age,term:30});
    expect(owns.rental).toBeDefined();
    bought++;
    byCountry[iso]=(byCountry[iso]??0)+1;
    let prevVacant=false, doubleVacant=false, neg=false, pos=false, repair=false, miss=false, sale=false;
    let a: LifeState=owns, b: LifeState=s;
    // Same initial committed amount; an AI never chooses to buy rental property in these paths.
    let c=applyAction(data,s,{t:'alloc',age:s.age,target:{eqWorld:q.down/s.econ.cash}});
    while (!a.death && a.age<65) {
      const before=a.rental;
      a=advanceYear(data,a);
      const y=a.years.at(-1)!;
      if (!before) continue;
      const vacant=a.rental?.lastOccupiedMonths===0;
      doubleVacant ||= prevVacant && vacant; prevVacant=vacant;
      neg ||= (y.rentalCashflow??0)<0; pos ||= (y.rentalCashflow??0)>0;
      repair ||= (a.rental?.lastRepair??0)>0;
      miss ||= a.events.some(e=>e.id==='rentalPaymentMissed');
      sale ||= a.events.some(e=>e.id==='rentalForeclosure');
    }
    hasNeg+=Number(neg); hasPos+=Number(pos); hasTwoVacant+=Number(doubleVacant);
    repairs+=Number(repair); misses+=Number(miss); forced+=Number(sale);
    while (!b.death&&b.age<65) b=advanceYear(data,b);
    while (!c.death&&c.age<65) c=advanceYear(data,c);
    if (!a.death&&!b.death&&!c.death) {
      netDelta.push(a.years.at(-1)!.netWorth-b.years.at(-1)!.netWorth);
      stockDelta.push(a.years.at(-1)!.netWorth-c.years.at(-1)!.netWorth);
    }
  }
  console.info('L1_BALANCE',JSON.stringify({total,adult,bought,hasNeg,hasPos,hasTwoVacant,repairs,misses,forced,byCountry,paired:netDelta.length,
    versusHold:[.1,.5,.9].map(p=>percentile(netDelta,p)),versusStocks:[.1,.5,.9].map(p=>percentile(stockDelta,p))}));
  expect(total).toBe(256); expect(bought).toBeGreaterThan(0); expect(bought).toBeLessThan(adult);
  expect(hasNeg).toBeGreaterThan(0); expect(hasPos).toBeGreaterThan(0); expect(hasTwoVacant).toBeGreaterThan(0);
  expect(stockDelta.some(n=>n>0)).toBe(true); expect(stockDelta.some(n=>n<0)).toBe(true);
}, 120000);
