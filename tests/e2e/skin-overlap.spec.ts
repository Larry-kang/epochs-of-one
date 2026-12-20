import { expect, test } from '@playwright/test';

for (const [width, height, skin, lang] of [
  [1280, 937, 'pixel', 'zh-TW'],
  [1280, 800, 'classic', 'zh-TW'],
  [900, 800, 'classic', 'zh-TW'],
  [1024, 768, 'pixel', 'zh-TW'],
  [1280, 800, 'pixel', 'en'],
  [390, 844, 'pixel', 'zh-TW'],
] as const) {
  test(`skin controls do not cover birth or footer controls at ${width}x${height} ${skin} ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(({ skin, lang }) => {
      localStorage.setItem('eoo-theme', skin);
      localStorage.setItem('epochs.theme.v1', 'dark');
      localStorage.setItem('epochs.lang.v1', lang);
    }, { skin, lang });
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await expect(page.locator(`[data-skin="${skin}"][aria-checked="true"]`)).toBeVisible();
    await expect(page.locator('.kicker-line')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const blocked = async (selector: string) => page.evaluate((query) => {
      const rail = document.querySelector('.skin-switch')!.getBoundingClientRect();
      return [...document.querySelectorAll(query)].filter((el) => {
        const r = el.getBoundingClientRect();
        return Math.min(r.right, rail.right, innerWidth) - Math.max(r.left, rail.left, 0) > 1
          && Math.min(r.bottom, rail.bottom, innerHeight) - Math.max(r.top, rail.top, 0) > 1;
      }).map((el) => el.id || el.getAttribute('data-era') || el.tagName);
    }, selector);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => blocked('[data-era]')).toEqual([]);
    const placement = await page.locator('.skin-switch').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const main = document.querySelector('main')!.getBoundingClientRect();
      return {
        beforeContent: r.bottom <= main.top + 1,
        alignedRight: r.left + r.width / 2 > innerWidth / 2,
        sharesVersionRow: el.parentElement === document.querySelector('.kicker-line')?.parentElement,
        versionToLeft: (document.querySelector('.kicker-line')?.getBoundingClientRect().right ?? Infinity) <= r.left,
      };
    });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => blocked('.foot button, .foot a, .foot select')).toEqual([]);
    await page.locator('#about').click({ trial: true });
    await page.locator('.release-notes-link').click({ trial: true });
    expect(placement).toEqual({ beforeContent: true, alignedRight: true, sharesVersionRow: true, versionToLeft: true });
  });
}
