import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { toBirth, skipToEnd } from './auto.ts';
import { biographyFields, rememberMemorialBiography, writeBiography } from '../../src/ui/logic/ai-biography.ts';

const enabled = process.env.E2E_AI_BIOGRAPHY === '1';
const endpoint = 'https://ai.larrykang.com/v1/play/biography';
const challenge = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const literal = '<img src=x onerror="alert(1)"><script>alert(2)</script> fictional biography';
async function mocks(page: Page, responseCode = 200, blockChallenge = false, offline = false): Promise<{ scripts: string[]; bodies: unknown[] }> {
  const scripts: string[] = [], bodies: unknown[] = [];
  await page.route('https://challenges.cloudflare.com/**', async route => {
    scripts.push(route.request().url());
    if (blockChallenge) { await route.abort(); return; }
    await route.fulfill({ contentType: 'application/javascript', body: 'window.turnstile = { render: (_host, options) => { setTimeout(()=>options.callback("mock-token"),0); return "mock-widget"; }, remove(){} };' });
  });
  await page.route('https://ai.larrykang.com/**', async route => {
    const request = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'content-type' };
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    expect(request.url()).toBe(endpoint);
    expect(request.method()).toBe('POST');
    bodies.push(request.postDataJSON());
    if (offline) { await route.abort(); return; }
    await route.fulfill({ status: responseCode, headers, contentType: 'application/json',
      body: JSON.stringify(responseCode === 200 ? { biography: literal, cached: false } : { error: 'mock-error' }) });
  });
  return { scripts, bodies };
}
async function finishLife(page: Page): Promise<void> {
  await toBirth(page, 'b3-death', { country: 'TWN', year: 1950 });
  await page.locator('#begin').click();
  await skipToEnd(page);
  await expect(page.locator('#record')).toBeVisible();
}

test('feature absent by default and no third-party traffic', async ({ page }) => {
  test.skip(enabled, 'default build only');
  const trace = await mocks(page);
  await finishLife(page);
  await expect(page.locator('#ai-biography')).toHaveCount(0);
  expect(trace.scripts).toEqual([]);
  expect(trace.bodies).toEqual([]);
});
for (const skin of ['classic', 'pixel']) {
  for (const width of [1280, 390]) {
    test(`success, text-only result, cache and no overflow: ${skin} ${width}`, async ({ page }) => {
      test.skip(!enabled, 'enabled mock build only');
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(s => localStorage.setItem('eoo-theme', s), skin);
      const trace = await mocks(page);
      await finishLife(page);
      expect(await page.locator('html').getAttribute('data-skin')).toBe(skin === 'pixel' ? 'pixel' : null);
      // No click: settlement automatically generates once in the background.
      await expect(page.locator('#ai-biography-result')).toHaveText(literal);
      await expect(page.locator('#ai-biography-result img, #ai-biography-result script')).toHaveCount(0);
      expect(trace.scripts).toEqual([challenge]);
      expect(trace.bodies).toHaveLength(1);
      expect(trace.bodies[0]).toMatchObject({ turnstileToken: 'mock-token', seed: 'b3-death', countryIso: 'TWN', birthYear: 1950 });
      expect(Object.keys(trace.bodies[0] as object).sort()).toEqual(['birthYear', 'countryIso', 'deathAge', 'edu', 'eventIds', 'name', 'seed', 'sex', 'turnstileToken', 'wealthTier'].sort());
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.goto('./');
      await page.locator('#hall-open').click();
      await expect(page.locator('.hall-biography')).toHaveCount(1);
      await page.locator('.hall-biography').click();
      await expect(page.locator('.hall-biography-text')).toHaveText(literal);
      await expect(page.locator('.hall-biography-text img, .hall-biography-text script')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.locator('.hall-reopen').first().click();
      await expect(page.locator('#ai-biography-result')).toHaveText(literal);
      expect(trace.scripts).toHaveLength(1);
      expect(trace.bodies).toHaveLength(1);
    });
  }
}
for (const [code, status] of [[429,'limit'], [503,'unavailable'], [403,'verification']] as const) {
  test(`gateway error ${code} is friendly and leaves share intact`, async ({ page }) => {
    test.skip(!enabled, 'enabled mock build only');
    await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
    const trace = await mocks(page, code);
    await finishLife(page);
    await expect(page.locator('#ai-biography-status')).toHaveText(new RegExp(status,'i'));
    await expect(page.locator('#ai-biography-generate')).toBeEnabled();
    await expect(page.locator('#ai-biography-result')).toBeHidden();
    expect(trace.bodies).toHaveLength(1);
    await page.locator('#share-open').click();
    await expect(page.locator('#share-img')).toBeVisible();
    await page.goto('./');
    await page.locator('#hall-open').click();
    await expect(page.locator('.hall-biography')).toHaveCount(0);
    expect(trace.bodies).toHaveLength(1);
  });
}
test('verification loading failure never sends a request', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  const trace = await mocks(page, 200, true);
  await finishLife(page);
  await expect(page.locator('#ai-biography-status')).toHaveText(/verification was not completed/i);
  expect(trace.bodies).toHaveLength(0);
});
test('network failure leaves settlement available', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  await mocks(page, 200, false, true);
  await finishLife(page);
  await expect(page.locator('#ai-biography-status')).toHaveText(/could not generate/i);
  await expect(page.locator('#record')).toBeVisible();
  await expect(page.locator('#ai-biography-generate')).toBeEnabled();
});

test('interactive verification defers to the manual action; late auto callback cannot send', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  const trace = await mocks(page);
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `let attempts = 0; window.turnstile = { render: (_host, options) => { attempts++; if (attempts === 1) { options['before-interactive-callback'](); setTimeout(()=>options.callback('late-auto-token'),100); } else { setTimeout(()=>options.callback('manual-token'),0); } return 'widget-'+attempts; }, remove(){} };` }));
  await finishLife(page);
  await expect(page.locator('#ai-biography-status')).toHaveText(/verification was not completed/i);
  await expect(page.locator('#ai-biography-generate')).toBeEnabled();
  await page.waitForTimeout(180);
  expect(trace.bodies).toHaveLength(0);
  await page.locator('#ai-biography-generate').click();
  await expect(page.locator('#ai-biography-result')).toHaveText(literal);
  expect(trace.bodies).toHaveLength(1);
  expect(trace.bodies[0]).toMatchObject({ turnstileToken: 'manual-token' });
});

test('no cache in memorial or reopened record: does not auto-generate again', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  const trace = await mocks(page, 429);
  await finishLife(page);
  await expect(page.locator('#ai-biography-status')).toHaveText(/limit/i);
  await page.goto('./');
  await page.locator('#hall-open').click();
  await expect(page.locator('.hall-biography')).toHaveCount(0);
  expect(trace.bodies).toHaveLength(1);
  const scriptsBefore = trace.scripts.length;
  await page.locator('.hall-reopen').first().click();
  await expect(page.locator('#record')).toBeVisible();
  expect(trace.bodies).toHaveLength(1);
  expect(trace.scripts).toHaveLength(scriptsBefore);
});
test('memorial reads only the matching local v1 cache, including flag-off build', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const a = { id: 'fixture-a', seed: 'fixture-a', iso: 'TWN', name: 'Fictional A', year: 1950, age: 86, netWorth: 100, at: 2036 };
  const b = { ...a, id: 'fixture-b', seed: 'fixture-b', name: 'Fictional B' };
  const fields = biographyFields({ seed: a.seed, born: { iso: 'TWN', year: 1950, sex: 'F', quintile: 3 }, name: { full: 'Fictional A' }, death: { age: 86 }, career: { plan: 'primary', entry: 6, studyUntil: 12 }, events: [] }, null)!;
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  writeBiography(storage, fields, literal);
  rememberMemorialBiography(storage, a, fields);
  await page.addInitScript(({ pairs, lives }) => {
    localStorage.setItem('epochs.lives.v1', JSON.stringify(lives));
    for (const [key, value] of pairs) localStorage.setItem(key, value);
  }, { pairs: [...data], lives: [a, b] });
  const trace = await mocks(page);
  await page.goto('./');
  await page.locator('#hall-open').click();
  await expect(page.locator('.stone')).toHaveCount(2);
  await expect(page.locator('.hall-biography')).toHaveCount(1);
  await page.locator('.hall-biography').click();
  await expect(page.locator('.hall-biography-text')).toHaveText(literal);
  expect(trace.scripts).toHaveLength(0);
  expect(trace.bodies).toHaveLength(0);
});
test('timeout never calls the gateway, and settlement still supports sharing', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  const trace = await mocks(page);
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.turnstile = { render: (_host, options) => { setTimeout(()=>options['timeout-callback'](),0); return 'timeout-widget'; }, remove(){} };` }));
  await finishLife(page);
  await expect(page.locator('#ai-biography-status')).toHaveText(/verification was not completed/i);
  await expect(page.locator('#ai-biography-generate')).toBeEnabled();
  expect(trace.bodies).toHaveLength(0);
  await page.locator('#share-open').click();
  await expect(page.locator('#share-img')).toBeVisible();
});

test('leaving settlement cancels a pending challenge; late tokens never initiate requests', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  const trace = await mocks(page);
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.turnstile = { render: (_host, options) => { window.dispatchLateBioToken=()=>options.callback('late-token'); return 'pending-widget'; }, remove(){} };` }));
  await finishLife(page);
  await expect.poll(() => page.evaluate(() => typeof (window as Window & { dispatchLateBioToken?: () => void }).dispatchLateBioToken)).toBe('function');
  await page.locator('#home-top').click();
  await expect(page.locator('#hall-open')).toBeVisible();
  await page.evaluate(() => (window as Window & { dispatchLateBioToken?: () => void }).dispatchLateBioToken?.());
  await page.waitForTimeout(100);
  expect(trace.bodies).toHaveLength(0);
  await page.locator('#hall-open').click();
  await expect(page.locator('.hall-biography')).toHaveCount(0);
});