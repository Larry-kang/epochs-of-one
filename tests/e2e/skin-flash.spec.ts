// No flash of the wrong skin: the saved skin must be on <html> before the stylesheet arrives and before first paint,
// and the theme-color metas must already carry the skin's colours. Classic stays untouched when nothing is saved.
import { test, expect } from '@playwright/test';

test.describe('skin boot: no flash of the wrong skin', () => {
  test('saved pixel: data-skin is set before the CSS loads (even when the CSS is slow) and before the first paint', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => localStorage.setItem('eoo-theme', 'pixel'));
    await page.addInitScript(() => {
      const w = window as unknown as { __skinAt?: number; __skinAtFirstSeen?: string | null };
      const mo = new MutationObserver(() => {
        if (document.documentElement.hasAttribute('data-skin') && w.__skinAt === undefined) { w.__skinAt = performance.now(); mo.disconnect(); }
      });
      mo.observe(document, { attributes: true, subtree: true, childList: true });
    });
    await page.route('**/assets/*.css', async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
    await page.goto('./');
    await page.waitForSelector('.home');
    const r = await page.evaluate(() => {
      const w = window as unknown as { __skinAt?: number };
      const paint = performance.getEntriesByType('paint').find((e) => e.name === 'first-paint');
      const css = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).find((e) => e.name.endsWith('.css'));
      return { skinAt: w.__skinAt ?? null, firstPaint: paint?.startTime ?? null, cssEnd: css?.responseEnd ?? null };
    });
    expect(r.skinAt, JSON.stringify(r)).not.toBeNull();
    expect(r.cssEnd).not.toBeNull();
    expect(r.skinAt!, 'skin attribute set before the stylesheet finished loading').toBeLessThan(r.cssEnd!);
    if (r.firstPaint !== null) expect(r.skinAt!, 'skin attribute set before first paint').toBeLessThanOrEqual(r.firstPaint);
  });

  test('theme-color metas follow the saved skin before the app runs; classic when nothing is saved', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    const colours = () => page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => `${m.getAttribute('media')}=${m.getAttribute('content')}`));
    await page.evaluate(() => localStorage.removeItem('eoo-theme'));
    await page.goto('./');
    expect(await colours()).toEqual(['(prefers-color-scheme: light)=#F6F1E7', '(prefers-color-scheme: dark)=#14161C']);
    await page.evaluate(() => localStorage.setItem('eoo-theme', 'pixel'));
    await page.goto('./');
    expect(await colours()).toEqual(['(prefers-color-scheme: light)=#E8EDF6', '(prefers-color-scheme: dark)=#0D1426']);
    await page.locator('.skin-switch [data-skin="classic"]').click();
    expect(await colours()).toEqual(['(prefers-color-scheme: light)=#F6F1E7', '(prefers-color-scheme: dark)=#14161C']);
  });
});
