import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { toBirth, skipToEnd } from './auto.ts';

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
      const button = page.locator('#ai-biography-generate');
      await expect(button).toBeVisible();
      expect(trace.scripts).toEqual([]);
      expect(trace.bodies).toEqual([]);
      await button.focus();
      await expect(button).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#ai-biography-result')).toHaveText(literal);
      await expect(page.locator('#ai-biography-result img, #ai-biography-result script')).toHaveCount(0);
      expect(trace.scripts).toEqual([challenge]);
      expect(trace.bodies).toHaveLength(1);
      expect(trace.bodies[0]).toMatchObject({ turnstileToken: 'mock-token', seed: 'b3-death', countryIso: 'TWN', birthYear: 1950 });
      expect(Object.keys(trace.bodies[0] as object).sort()).toEqual(['birthYear', 'countryIso', 'deathAge', 'edu', 'eventIds', 'name', 'seed', 'sex', 'turnstileToken', 'wealthTier'].sort());
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.goto('./');
      await page.locator('.past-open').first().click();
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
    await page.locator('#ai-biography-generate').click();
    await expect(page.locator('#ai-biography-status')).toHaveText(new RegExp(status,'i'));
    await expect(page.locator('#ai-biography-generate')).toBeEnabled();
    await expect(page.locator('#ai-biography-result')).toBeHidden();
    expect(trace.bodies).toHaveLength(1);
    await page.locator('#share-open').click();
    await expect(page.locator('#share-img')).toBeVisible();
  });
}
test('verification loading failure never sends a request', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  const trace = await mocks(page, 200, true);
  await finishLife(page);
  await page.locator('#ai-biography-generate').click();
  await expect(page.locator('#ai-biography-status')).toHaveText(/verification was not completed/i);
  expect(trace.bodies).toHaveLength(0);
});
test('network failure leaves settlement available', async ({ page }) => {
  test.skip(!enabled, 'enabled mock build only');
  await page.addInitScript(() => localStorage.setItem('epochs.lang.v1','en'));
  await mocks(page, 200, false, true);
  await finishLife(page);
  await page.locator('#ai-biography-generate').click();
  await expect(page.locator('#ai-biography-status')).toHaveText(/could not generate/i);
  await expect(page.locator('#record')).toBeVisible();
  await expect(page.locator('#ai-biography-generate')).toBeEnabled();
});
