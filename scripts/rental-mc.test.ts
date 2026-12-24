import { it, expect, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { loadBundleFromDisk } from '../src/engine/data/nodeLoader.ts';
import { contentEvents } from '../src/engine/content/registry.ts';
import { advanceYear, applyAction, newLife, AUTO_RENTAL_LIFE_KEYS as K, AUTO_RENTAL_OPT_IN_VALUE as V, AUTO_RENTAL_YEAR_END_FLAGS as F, type LifeConfig } from '../src/engine/life/sim.ts';
import { NO_CONSTRAINTS } from '../src/engine/demography/birth.ts';
import type { LifeState } from '../src/engine/life/state.ts';
import { RENTAL } from '../src/engine/finance/rental.ts';
import type { RentalReserveAfterDecisionInput, RentalStressSaleInput, RentalStressSaleDecision } from '../src/engine/life/autoRental.ts';

// Research only: C0 uses production policy unchanged; recreate the archived C/half-B
// holding-floor formula solely for paired counterfactuals, never in product code.
const ctx = vi.hoisted(() => ({ variant: 'A', annual: undefined as RentalReserveAfterDecisionInput | undefined, stress: undefined as { input: RentalStressSaleInput, output: RentalStressSaleDecision } | undefined }));
vi.mock('../src/engine/life/autoRental.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/engine/life/autoRental.ts')>();
  return { ...actual, evaluateRentalStressSale: (x: RentalStressSaleInput) => { const output=actual.evaluateRentalStressSale(x); ctx.stress={input:x,output}; return output; }, rentalReserveAfterDecision: (x: RentalReserveAfterDecisionInput) => {
    ctx.annual = x;
    const out = actual.rentalReserveAfterDecision(x);
    if (out.reason === 'owned' && (ctx.variant === 'C' || ctx.variant === 'C-half')) {
      const B = x.actualCons + x.nonRentalSvc + (x.rentalValue ?? 0)*(RENTAL.upkeep + RENTAL.bigRepair) + (x.nextRentalPayment ?? 0);
      const target = ctx.variant === 'C-half' ? Math.max(0, B - 0.5*x.actualCons) : B;
      return { ...out, active: true, reason: 'holding', target, candidateTarget: B };
    }
    return out;
  }};
});
const data = loadBundleFromDisk();
const variants = ['A','C','C0','C-half'] as const;
type Variant = typeof variants[number];
function simulate(cfg: LifeConfig, variant: Variant) {
  ctx.variant = variant;
  let s = newLife(data,cfg);
  if ('infeasible' in s) throw Error('infeasible birth '+cfg.seed);
  const life = (x: LifeState,key:string,value:string) => applyAction(data,x,{t:'life',age:x.age,key,value});
  let buyer=false, buys=0, cashBuy=0, loanBuy=0, sold=0, foreclosed=0, missed=0, negative=0, lowLiquidity=0, lowBeforeSale=0, ownerYears=0, eligible=0, prospectYears=0, holdingYears=0, prospectWithheld=0, holdingWithheld=0, prospectEpisodes=0, converted=0, prospectActive=false;
  let firstBuy: number|null=null, age65:number|null=null;
  const gates: Record<string,number> = {}, release: Record<string,number> = {};
  while (!s.death) {
    if (s.age===18) {
      s=life(s,'autoPlan','on'); s=life(s,'autoJobAuto','on');
      if(variant!=='A') s=life(s,K.optIn,V);
    }
    const age=s.age, ownedBefore=!!s.rental;
    ctx.annual=undefined; ctx.stress=undefined;
    s=advanceYear(data,s,contentEvents);
    const row=s.years.at(-1)!;
    if(process.env.RENTAL_MC_TRACE===cfg.seed && age>=88) console.log(JSON.stringify({variant,age,stress:ctx.stress,row,reserve: s.flags[F.diagReserveTarget],withheld:s.flags[F.diagReserveWithheld]}));
    if (age===65 && !s.death) age65=row.netWorth;
    const events=s.events.filter(e=>e.age===age);
    const buy=events.find(e=>e.id==='autoRentalBuy');
    if(buy){buyer=true; buys++; firstBuy??=age; if(buy.vars?.term===0)cashBuy++; else loanBuy++;}
    if(ownedBefore){ownerYears++; if((row.rentalCashflow??0)<0)negative++;}
    sold+=events.filter(e=>e.id==='autoRentalSell').length;
    foreclosed+=events.filter(e=>e.id==='rentalForeclosure').length;
    missed+=events.filter(e=>e.id==='rentalPaymentMissed').length;
    const stress=ctx.stress as {input:RentalStressSaleInput,output:RentalStressSaleDecision}|undefined;
    if(stress && stress.output.liquidity < stress.output.threshold) lowBeforeSale++;
    const annual=ctx.annual as RentalReserveAfterDecisionInput|undefined;
    if(annual && ownedBefore && row.cash+Math.max(0,row.invested)<0.5*(annual.actualCons+annual.nonRentalSvc)) lowLiquidity++;
    if(annual && variant!=='A'){
      const reason=String(s.flags[F.diagReason]??'unknown');
      gates[reason]=(gates[reason]??0)+1;
      if(reason==='preferenceRoll'||reason==='ok')eligible++;
      const target=Number(s.flags[F.diagReserveTarget]??0), withheld=Number(s.flags[F.diagReserveWithheld]??0);
      const prospect=target>0 && s.flags[F.diagReserveReason]==='prospect';
      if(prospect){prospectYears++;prospectWithheld+=withheld;if(!prospectActive)prospectEpisodes++;}
      if(prospectActive&&!prospect){const why=buy?'buy':String(s.flags[F.diagReserveReason]??'unknown');release[why]=(release[why]??0)+1;if(buy)converted++;}
      prospectActive=prospect;
      if(target>0&&s.flags[F.diagReserveReason]==='holding'){holdingYears++;holdingWithheld+=withheld;}
    }
    expect(Number.isFinite(row.netWorth)).toBe(true);
    expect(Math.abs(row.netWorth-(row.cash+row.invested+row.houseEquity-row.debt+(row.rentalEquity??0)))).toBeLessThan(1e-5*Math.max(1,Math.abs(row.netWorth)));
  }
  if(prospectActive)release.death=(release.death??0)+1;
  return {buyer,buys,cashBuy,loanBuy,sold,foreclosed,missed,negative,lowLiquidity,lowBeforeSale,ownerYears,eligible,prospectYears,holdingYears,prospectWithheld,holdingWithheld,prospectEpisodes,converted,firstBuy,age65,death:s.death.age,nw:s.years.at(-1)!.netWorth,gates,release};
}
it('paired actual rental balance cohort (research only)',()=>{
  const n=Number(process.env.RENTAL_MC_N??64);
  const prefix=process.env.RENTAL_MC_PREFIX??'ar52';
  const out=[];
  for(const iso of ['TWN','USA','DEU','IND']) for(const year of [1960,1980]) for(const band of ['lower','upper']) {
    for(let i=0;i<n;i++){
      const cfg: LifeConfig={seed:`${prefix}-${iso}-${year}-${band}-${i}`,era:{kind:'past',year},nowYear:2026,engineVersion:'0.10.0',occ:true,l2:true,hr:true,autoSpend:true,constraints:{...NO_CONSTRAINTS,country:{kind:'fixed',value:iso as never},quintile:{kind:'fixed',value:(band==='lower'?1+i%2:4+i%2) as 1|2|4|5}}};
      if(process.env.RENTAL_MC_TRACE && cfg.seed!==process.env.RENTAL_MC_TRACE) continue;
      const results=Object.fromEntries(variants.map(v=>[v,simulate(cfg,v)]));
      out.push({iso,year,band,i,results});
    }
    console.log(iso,year,band,out.length);
    writeFileSync(process.env.RENTAL_MC_OUT??'rental-mc-results.json',JSON.stringify(out),'utf8');
  }
  expect(out.length).toBe(process.env.RENTAL_MC_TRACE?1:16*n);
},3_600_000);
