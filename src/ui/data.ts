// Browser data loader: same-origin static JSON only (precached by sw.js → works offline).
import type { CountryIndex, Demography, Iso3 } from '../engine/data/types.ts';
import { makeBundle, type DataBundle } from '../engine/life/sim.ts';
import type { WppExtra } from '../engine/life/fertility.ts';
import type { HousingPension, MarketsData } from '../engine/finance/marketData.ts';

let index: CountryIndex | null = null;
const demo = new Map<Iso3, Demography>();
let markets: MarketsData | undefined;
let hp: HousingPension | undefined;
let wpp: WppExtra | undefined;
let marketsFlight: Promise<MarketsData> | null = null;
let hpFlight: Promise<HousingPension> | null = null;
let wppFlight: Promise<WppExtra> | null = null;
/** batch 2 WPP extra layer (TFR, e0, q5): loaded with the index; also feeds the home odds table.
 *  Single-flight: overlapping callers share one fetch; a failure clears only that flight, so a later call retries. */
export async function loadWpp(): Promise<WppExtra> {
  if (wpp) return wpp;
  wppFlight ??= getJson<WppExtra>('./data/wpp-extra.json').then((v) => { wpp = v; return v; }).catch((e) => { wppFlight = null; throw e; });
  return wppFlight;
}
export const wppLoaded = () => wpp;

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return (await r.json()) as T;
}
export async function loadIndex(): Promise<CountryIndex> {
  index ??= await getJson<CountryIndex>('./data/countries.json');
  return index;
}
export async function preloadDemography(iso: Iso3): Promise<void> {
  if (!demo.has(iso)) demo.set(iso, await getJson<Demography>(`./data/demography/${iso}.json`));
}
const loadMarkets = (): Promise<MarketsData> => {
  if (markets) return Promise.resolve(markets);
  marketsFlight ??= getJson<MarketsData>('./data/markets/markets.json').then((v) => { markets = v; return v; }).catch((e) => { marketsFlight = null; throw e; });
  return marketsFlight;
};
const loadHp = (): Promise<HousingPension> => {
  if (hp) return Promise.resolve(hp);
  hpFlight ??= getJson<HousingPension>('./data/markets/housing-pension.json').then((v) => { hp = v; return v; }).catch((e) => { hpFlight = null; throw e; });
  return hpFlight;
};
/** M4/M5 layers: small static files, loaded once (precached → offline). The three files are
 *  independent, so they load in parallel (each single-flight); resolves only when all three are in,
 *  and a retry after a failure refetches only the file(s) that failed. */
export async function loadFinance(): Promise<void> {
  await Promise.all([loadMarkets(), loadHp(), loadWpp()]);
}
export function bundle(): DataBundle {
  if (!index) throw new Error('index not loaded');
  return makeBundle(index, (iso) => {
    const d = demo.get(iso);
    if (!d) throw new Error('demography not preloaded: ' + iso);
    return d;
  }, { markets, hp, wpp });
}
