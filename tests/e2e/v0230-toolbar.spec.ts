// v0.23.0: the play toolbar stays on one row — "⋯" no longer drops to a second row at 1280 (en/vi), and at 390 the
// en/vi/ja toolbar no longer takes 2–3 rows (topbar was 148 px vs 112 px for zh/ko).
import { test, expect, type Page } from '@playwright/test';

async function start(page: Page, lang: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.evaluate((l) => { localStorage.clear(); localStorage.setItem('epochs.lang.v1', l); localStorage.setItem('epochs.notice.v1', '1'); }, lang);
  await page.goto('./');
  await page.locator('details.advanced summary').click();
  await page.locator('#country').selectOption('USA'); await page.locator('input[name=seed]').fill('v0230-toolbar');
  await page.locator('#go').click(); await page.locator('#begin').click();
  await page.locator('#topbar').waitFor();
}
const toolbarRows = (page: Page) => page.evaluate(() => {
  const tops: number[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('.tb-right > *, .tb-speeds > *, .tb-compact > *')) {
    if (el.matches('.tb-speeds, .tb-compact, .menu-wrap') || el.offsetParent === null) continue;
    tops.push(Math.round(el.getBoundingClientRect().top));
  }
  const more = document.querySelector('#more')!.getBoundingClientRect();
  tops.push(Math.round(more.top));
  return { rows: new Set(tops.map((t) => Math.round(t / 14))).size, spread: Math.max(...tops) - Math.min(...tops), topbar: Math.round(document.querySelector('#topbar')!.getBoundingClientRect().height) };
});

for (const [w, langs, maxTopbar] of [[1280, ['en', 'vi', 'zh-TW', 'ja', 'ko'], 80], [1024, ['en', 'vi', 'zh-TW', 'ja', 'ko'], 80], [390, ['en', 'vi', 'ja', 'zh-TW', 'ko'], 112]] as const) {
  for (const lang of langs) {
    test(`toolbar fits one row at ${w} (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: w > 500 ? 860 : 844 });
      await start(page, lang);
      const m = await toolbarRows(page);
      expect(m.spread, JSON.stringify(m)).toBeLessThan(14);
      expect(m.topbar, JSON.stringify(m)).toBeLessThanOrEqual(maxTopbar);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }
}

test('music stays reachable from the ⋯ menu on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, 'en');
  await page.locator('#more').click();
  await expect(page.locator('#menu .music-t')).toBeVisible();
});

for (const w of [768, 900]) test(`no horizontal overflow on tablets (${w}, vi)`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 900 });
  await start(page, 'vi');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(page.locator('#more')).toBeInViewport();
});
