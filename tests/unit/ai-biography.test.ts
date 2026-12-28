import { describe, expect, it, vi } from 'vitest';
import { biographyFields, biographyEnabled, biographyKey, readBiography, writeBiography, requestBiography, rememberMemorialBiography, readMemorialBiography } from '../../src/ui/logic/ai-biography.ts';

const base = {
  seed: 'sample-123', born: { iso: 'TWN', sex: 'F', year: 1950, quintile: 3 },
  name: { full: 'Fictional Character' }, death: { age: 86 },
  career: { plan: 'graduate', studyUntil: 24, entry: 6 },
  events: [{ id: 'first_paycheck' }, { id: 'first_paycheck' }, { id: 'ch_marry_marry' }, { id: 'unknown_private_message' }, { id: 'ch_child_have' }, { id: 'fl_pandemic' }],
} as const;
describe('biography payload', () => {
  it('allows only explicit flag and nonempty public site key', () => {
    expect(biographyEnabled(undefined, 'key')).toBe(false);
    expect(biographyEnabled('true', '')).toBe(false);
    expect(biographyEnabled('true', 'key')).toBe(true);
  });
  it('maps grounded facts and excludes unrelated data', () => {
    expect(biographyFields(base, 0.85)).toEqual({ seed: 'sample-123', name: 'Fictional Character', countryIso: 'TWN', sex: 'F', birthYear: 1950, deathAge: 86, edu: 'master', wealthTier: 'affluent', eventIds: ['first_job', 'marriage', 'parenthood', 'pandemic', 'longevity'] });
    expect(biographyFields({ ...base, born: { ...base.born, year: 1899 } }, 0.5)).toBeNull();
    expect(biographyFields({ ...base, seed: 'invalid seed' }, 0.5)).toBeNull();
    expect(biographyFields({ ...base, born: { ...base.born, iso: 'ZZZ' }, death: { age: 2 } }, null)).toMatchObject({ countryIso: 'OTHER', edu: 'none', wealthTier: 'middle' });
  });
  it('caps events and names, uses evidence only, and never claims a future graduation', () => {
    const events = ['first_paycheck', 'oc_switch', 'ch_marry_marry', 'ch_child_have', 'oc_biz_start', 'illness', 'retire', 'fl_pandemic', 'foreclosure', 'constructor'].map(id => ({ id }));
    const facts = biographyFields({ ...base, name: { full: '  ' + String.fromCodePoint(0x1f642).repeat(11) }, events, death: { age: 20 } }, 0.4)!;
    expect(facts.name.length).toBe(20);
    expect(facts.eventIds).toHaveLength(8);
    expect(facts.eventIds).not.toContain('constructor');
    expect(facts.edu).toBe('secondary');
    expect(biographyFields({ ...base, born: { ...base.born, quintile: 1 }, death: { age: 2 } }, null)?.wealthTier).toBe('poverty');
    expect(biographyFields({ ...base, death: { age: 131 } }, 0.5)).toBeNull();
  });
  it('includes normalized facts in the cache key and validates cached text', () => {
    const a = biographyFields(base, 0.85)!;
    const b = biographyFields(base, 0.1)!;
    expect(biographyKey(a)).not.toBe(biographyKey(b));
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    writeBiography(storage, a, '<img src=x>');
    expect(readBiography(storage, a)).toBe('<img src=x>');
    expect(readBiography(storage, b)).toBeNull();
    expect(readBiography({ getItem: () => { throw Error(); } }, a)).toBeNull();
  });
  it('maps only the exact past-life recipe to the existing v1 cache; never stores a second copy', () => {
    const fields = biographyFields(base, 0.85)!;
    const life = { id: 'same-seed', seed: base.seed, iso: 'TWN', year: 1950, age: 86, netWorth: 123, years: 86, actions: [{ t: 'choice', age: 18, option: 'a' }], rec: { rk: { finalNetWorth: .85 } } };
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
    expect(readMemorialBiography(storage, life)).toBeNull();
    rememberMemorialBiography(storage, life, fields);
    expect(data.size).toBe(0);
    writeBiography(storage, fields, '<script>literal</script>');
    rememberMemorialBiography(storage, life, fields);
    expect(readMemorialBiography(storage, life)).toBe('<script>literal</script>');
    expect([...data.values()]).toContain(biographyKey(fields));
    expect(data.size).toBe(2);
    expect(readMemorialBiography(storage, { ...life, actions: [{ t: 'choice', age: 18, option: 'b' }] })).toBeNull();
    expect(readMemorialBiography(storage, { ...life, netWorth: 456 })).toBeNull();
    data.delete(biographyKey(fields));
    expect(readMemorialBiography(storage, life)).toBeNull();
    expect(readMemorialBiography({ getItem() { throw Error(); } }, life)).toBeNull();
  });
  it('treats a successful HTTP response marked degraded as unavailable, never as a biography', async () => {
    const fields = biographyFields(base, 0.85)!;
    await expect(requestBiography(async () => Response.json({ biography: 'fallback', cached: false, degraded: true }), fields, 'token')).resolves.toEqual({ kind: 'unavailable' });
  });
  it('sends exact allowlisted contract and maps errors safely', async () => {
    const fields = biographyFields(base, 0.85)!;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ biography: '<script>literal</script>', cached: false }), { status: 200 }));
    await expect(requestBiography(fetcher, fields, 'token')).resolves.toEqual({ kind: 'ok', text: '<script>literal</script>' });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://ai.larrykang.com/v1/play/biography');
    expect(JSON.parse(String(init?.body))).toEqual({ ...fields, turnstileToken: 'token' });
    expect(init?.credentials).toBe('omit');
    for (const [status, kind] of [[429, 'limited'], [503, 'unavailable'], [403, 'verify'], [500, 'failed']] as const) {
      await expect(requestBiography(async () => new Response(null, { status }), fields, 'token')).resolves.toEqual({ kind });
    }
    await expect(requestBiography(async () => { throw Error(); }, fields, 'token')).resolves.toEqual({ kind: 'failed' });
    await expect(requestBiography(async () => Response.json({ biography: '' }), fields, 'token')).resolves.toEqual({ kind: 'failed' });
  });
});
