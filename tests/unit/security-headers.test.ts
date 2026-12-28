import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const headersPath = join(root, 'public', '_headers');

/** Minimal Cloudflare Pages _headers parser: returns rules [{ path, headers: [[name, value]], detach: string[] }]. */
function parseHeaders(text: string) {
  const rules: { path: string; headers: [string, string][]; detach: string[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    expect(raw.length, `line too long: ${raw.slice(0, 40)}`).toBeLessThanOrEqual(2000);
    if (!/^\s/.test(raw)) {
      rules.push({ path: raw.trim(), headers: [], detach: [] });
      continue;
    }
    const line = raw.trim();
    const cur = rules.at(-1);
    expect(cur, 'header line before any path rule').toBeDefined();
    if (line.startsWith('!')) { cur!.detach.push(line.slice(1).trim().toLowerCase()); continue; }
    const m = /^([A-Za-z0-9-]+):\s*(.+)$/.exec(line);
    expect(m, `invalid header line: ${line}`).not.toBeNull();
    cur!.headers.push([m![1]!.toLowerCase(), m![2]!.trim()]);
  }
  expect(rules.length).toBeLessThanOrEqual(100);
  return rules;
}

function rootRule() {
  const rules = parseHeaders(readFileSync(headersPath, 'utf8'));
  const rule = rules.find((r) => r.path === '/*');
  expect(rule, 'missing /* rule').toBeDefined();
  return rule!;
}
const get = (name: string) => rootRule().headers.filter(([n]) => n === name).map(([, v]) => v);

describe('Cloudflare Pages public/_headers', () => {
  it('exists in public/ so Vite copies it to dist/', () => {
    expect(existsSync(headersPath)).toBe(true);
  });

  it('uses valid Cloudflare Pages syntax with a single /* rule', () => {
    const rules = parseHeaders(readFileSync(headersPath, 'utf8'));
    expect(rules.map((r) => r.path)).toEqual(['/*']);
  });

  it('sets all five required security headers exactly once', () => {
    for (const h of ['content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy']) {
      expect(get(h), h).toHaveLength(1);
    }
    expect(get('x-frame-options')[0]).toBe('DENY');
    expect(get('x-content-type-options')[0]).toBe('nosniff');
    expect(get('referrer-policy')[0]).toBe('strict-origin-when-cross-origin');
    const pp = get('permissions-policy')[0]!;
    for (const f of ['camera=()', 'microphone=()', 'geolocation=()']) expect(pp).toContain(f);
    expect(pp).not.toMatch(/clipboard/);
  });

  it('CSP is at least as permissive as the meta CSP and adds hardening directives', () => {
    const csp = get('content-security-policy')[0]!;
    const dirs = new Map(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [k, ...v] = d.split(/\s+/);
      return [k!, v] as const;
    }));
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
    for (const d of meta.split(';').map((s) => s.trim()).filter(Boolean)) {
      const [k, ...vals] = d.split(/\s+/);
      const have = dirs.get(k!) ?? dirs.get('default-src') ?? [];
      for (const v of vals) expect(have, `${k} ${v} from meta CSP`).toContain(v);
    }
    expect(dirs.get('frame-ancestors')).toEqual(["'none'"]);
    expect(dirs.get('object-src')).toEqual(["'none'"]);
    expect(dirs.get('base-uri')).toEqual(["'self'"]);
    expect(csp).not.toContain('unsafe-eval');
    // Only the explicit biography gateway and Turnstile origins may be contacted.
    expect(dirs.get('script-src')).toEqual(["'self'", 'https://challenges.cloudflare.com', 'https://static.cloudflareinsights.com']);
    expect(dirs.get('connect-src')).toEqual(["'self'", 'https://ai.larrykang.com', 'https://challenges.cloudflare.com']);
    expect(dirs.get('frame-src')).toEqual(['https://challenges.cloudflare.com']);
    expect([...csp.matchAll(/https?:[^;\s]+/g)].map(m => m[0]).sort())
      .toEqual(['https://ai.larrykang.com', 'https://static.cloudflareinsights.com', ...Array(3).fill('https://challenges.cloudflare.com')].sort());
    expect(csp).not.toContain('*');
  });

  it('is excluded from the service worker precache list', () => {
    const src = readFileSync(join(root, 'scripts', 'precache-plugin.ts'), 'utf8');
    expect(src).toMatch(/_headers/);
  });
});
