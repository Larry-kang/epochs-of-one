// H4/H5 "born now" odds: each country's share of births over a year range (UN WPP via countries.json).
import type { CountryIndex, CountryRec } from '../../engine/data/types.ts';
import type { LifeConfig } from '../../engine/life/sim.ts';

export interface OddsRow { iso: string; share: number; births: number }
export interface Odds { rows: OddsRow[]; otherN: number; otherShare: number; total: number; from: number; to: number }

export function birthsOf(c: CountryRec, y: number): number {
  const i = y - c.births.from;
  return i >= 0 && i < c.births.v.length ? c.births.v[i]! : 0;
}
/** top-N countries by births share in [from, to] (inclusive); the rest is lumped into "other". Births are in thousands. */
/** v0.18.0 (item 4): `weight` replaces births (e.g. mid-year population, thousands) for the population-weighted option */
export function birthShares(index: CountryIndex, from: number, to: number, top = 9, weight: (c: CountryRec, y: number) => number = birthsOf): Odds {
  const all = index.countries.map((c) => { let b = 0; for (let y = from; y <= to; y++) b += weight(c, y); return { iso: c.iso, births: b }; }).filter((r) => r.births > 0);
  const total = all.reduce((a, r) => a + r.births, 0);
  all.sort((a, b) => b.births - a.births || a.iso.localeCompare(b.iso));
  const rows = all.slice(0, top).map((r) => ({ ...r, share: total ? r.births / total : 0 }));
  const rest = all.slice(top);
  return { rows, otherN: rest.length, otherShare: total ? rest.reduce((a, r) => a + r.births, 0) / total : 0, total, from, to };
}
/** full table (all countries, sorted by share) for the stats dialog */
export function allShares(index: CountryIndex, from: number, to: number, weight: (c: CountryRec, y: number) => number = birthsOf): OddsRow[] {
  return birthShares(index, from, to, Infinity, weight).rows;
}
/** % with 1 decimal, 2 decimals below 1 % */
export const sharePct = (x: number) => `${(x * 100).toFixed(x < 0.01 ? 2 : 1)}%`;
/** v0.24.0: birth-card line explaining how a random birthplace was drawn (by births, or by population for the @pop option);
 *  null when the player picked the country, so the line only ever shows on a random start. The draw itself is unchanged. */
export function birthOriginKey(cfg: Pick<LifeConfig, 'constraints' | 'by'>): 'certOriginBirths' | 'certOriginPop' | null {
  if (cfg.constraints?.country?.kind === 'fixed') return null;
  return cfg.by === 'pop' ? 'certOriginPop' : 'certOriginBirths';
}
