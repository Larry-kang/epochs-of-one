import { sha256Hex } from '../../engine/rng/sha256.ts';

const countries = new Set(['TWN', 'JPN', 'KOR', 'SGP', 'USA', 'CAN', 'GBR', 'DEU', 'FRA', 'AUS', 'NZL', 'IND', 'THA', 'VNM', 'IDN', 'MYS', 'PHL', 'BRA', 'MEX']);
const tiers = ['poverty', 'low', 'middle', 'upper_middle', 'affluent'] as const;
type Edu = 'none' | 'primary' | 'secondary' | 'vocational' | 'tertiary' | 'graduate';
type GatewayEdu = 'none' | 'primary' | 'secondary' | 'vocational' | 'bachelor' | 'master';
type EventId = 'first_job' | 'career_pivot' | 'marriage' | 'parenthood' | 'entrepreneurship' | 'health_scare' | 'retirement' | 'pandemic' | 'asset_loss' | 'longevity';
const events: Readonly<Partial<Record<string, EventId>>> = {
  first_paycheck: 'first_job', oc_switch: 'career_pivot', job_change: 'career_pivot',
  oc_biz_start: 'entrepreneurship', ch_marry_marry: 'marriage', ch_child_have: 'parenthood',
  illness: 'health_scare', illness_child: 'health_scare', retire: 'retirement',
  fl_pandemic: 'pandemic', foreclosure: 'asset_loss', forcedSale: 'asset_loss',
};
interface BiographyLife {
  seed: string;
  born: { iso: string; year: number; sex: string; quintile: number };
  // Only the engine-generated fictional character name, never a journal, epitaph or player profile.
  name: { full: string };
  death?: { age: number };
  career: { plan: Edu; studyUntil: number; entry: number };
  events: readonly { id: string }[];
}
export interface BiographyFields {
  seed: string; name: string; countryIso: string; sex: 'M' | 'F'; birthYear: number;
  deathAge: number; edu: GatewayEdu; wealthTier: (typeof tiers)[number]; eventIds: EventId[];
}
export const biographyEnabled = (flag: string | undefined, siteKey: string | undefined): boolean => flag === 'true' && !!siteKey?.trim();
function completedEducation(c: BiographyLife['career'], age: number): GatewayEdu {
  if (age < c.entry + 6 || c.plan === 'none') return 'none';
  if (c.plan === 'primary') return 'primary';
  if (age < c.entry + 12) return 'primary';
  if (c.plan === 'secondary' || c.plan === 'vocational') return age >= c.studyUntil ? c.plan : 'primary';
  if (c.plan === 'graduate') return age >= c.studyUntil ? 'master' : age >= c.entry + 16 ? 'bachelor' : 'secondary';
  return age >= c.studyUntil ? 'bachelor' : 'secondary';
}
function normalizeName(raw: string): string {
  // eslint-disable-next-line no-control-regex -- strip control characters before sending a fictional name
  const chars = Array.from(raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim());
  let result = '';
  for (const char of chars) { if ((result + char).length > 20) break; result += char; }
  return result || 'Fictional character';
}
export function biographyFields(s: BiographyLife, wealthRank: number | null): BiographyFields | null {
  const { year, sex, iso, quintile } = s.born;
  const age = s.death?.age;
  if (!Number.isInteger(year) || year < 1900 || year > 2100 || age === undefined || !Number.isInteger(age) || age < 0 || age > 130 ||
    (sex !== 'M' && sex !== 'F') || !/^[a-zA-Z0-9._:-]{1,64}$/.test(s.seed)) return null;
  // Children have no adult wealth rank; use their recorded birth-household quintile as context.
  const rank = wealthRank !== null && Number.isFinite(wealthRank) ? Math.min(4, Math.max(0, Math.floor(wealthRank * 5))) : Math.min(4, Math.max(0, quintile - 1));
  const evidence = new Set<EventId>();
  for (const e of s.events) { const mapped = Object.hasOwn(events, e.id) ? events[e.id] : undefined; if (mapped) evidence.add(mapped); }
  if (age >= 85) evidence.add('longevity');
  return { seed: s.seed, name: normalizeName(s.name.full), countryIso: countries.has(iso) ? iso : 'OTHER', sex, birthYear: year,
    deathAge: age, edu: completedEducation(s.career, age), wealthTier: tiers[rank]!, eventIds: [...evidence].slice(0, 8) };
}
export function biographyKey(fields: BiographyFields): string {
  return 'epochs.ai.biography.v1.' + sha256Hex(JSON.stringify(fields));
}
const validText = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= 2000;
export function readBiography(storage: Pick<Storage, 'getItem'>, fields: BiographyFields): string | null {
  try { const v = storage.getItem(biographyKey(fields)); return validText(v) ? v : null; } catch { return null; }
}
export function writeBiography(storage: Pick<Storage, 'setItem'>, fields: BiographyFields, text: string): void {
  try { if (validText(text)) storage.setItem(biographyKey(fields), text); } catch { /* optional cache in private/quota-limited browsing */ }
}
// A separate local pointer binds the exact persisted replay recipe to the existing
// v1 biography key. Same seed with different decisions must not show a wrong life.
// No save schema change, extra copy of the biography, storage enumeration or network.
interface MemorialIdentity {
  id: string; seed: string; iso: string; year: number; age: number; netWorth: number;
  cfg?: unknown; years?: number; actions?: readonly unknown[]; rec?: { rk?: { finalNetWorth?: number | null } };
}
function memorialBiographyKey(life: MemorialIdentity): string {
  return 'epochs.ai.biography.memorial.v1.' + sha256Hex(JSON.stringify([
    life.id, life.seed, life.iso, life.year, life.age, life.netWorth,
    life.cfg ?? null, life.years ?? null, life.actions ?? [], life.rec?.rk?.finalNetWorth ?? null,
  ]));
}
export function rememberMemorialBiography(storage: Pick<Storage, 'getItem' | 'setItem'>, life: MemorialIdentity, fields: BiographyFields): void {
  try {
    if (readBiography(storage, fields)) storage.setItem(memorialBiographyKey(life), biographyKey(fields));
  } catch { /* optional local cache */ }
}
export function readMemorialBiography(storage: Pick<Storage, 'getItem'>, life: MemorialIdentity): string | null {
  try {
    const key = storage.getItem(memorialBiographyKey(life));
    if (!key || !/^epochs\.ai\.biography\.v1\.[a-f0-9]{64}$/.test(key)) return null;
    const value = storage.getItem(key);
    return validText(value) ? value : null;
  } catch { return null; }
}
export type BiographyResult = { kind: 'ok'; text: string } | { kind: 'limited' | 'unavailable' | 'verify' | 'failed' };
export async function requestBiography(fetcher: typeof fetch, fields: BiographyFields, token: string, signal?: AbortSignal): Promise<BiographyResult> {
  if (!token || token.length > 4096) return { kind: 'verify' };
  try {
    const response = await fetcher('https://ai.larrykang.com/v1/play/biography', {
      method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, turnstileToken: token }), signal,
    });
    if (response.status === 429) return { kind: 'limited' };
    if (response.status === 503) return { kind: 'unavailable' };
    if (response.status === 403) return { kind: 'verify' };
    if (!response.ok) return { kind: 'failed' };
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && (('degraded' in data && data.degraded === true) || ('status' in data && data.status === 'degraded'))) return { kind: 'unavailable' };
    if (!data || typeof data !== 'object' || !('biography' in data) || !validText(data.biography) || !('cached' in data) || typeof data.cached !== 'boolean') return { kind: 'failed' };
    return { kind: 'ok', text: data.biography };
  } catch { return { kind: 'failed' }; }
}
