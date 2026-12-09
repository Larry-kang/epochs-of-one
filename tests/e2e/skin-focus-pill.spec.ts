// Review finding (Codex, PR #29): in the pixel skin a selected focus pill kept its dark --ink background while its hint text
// was forced to --ink2 (≈2:1). The selected pill's hint must stay readable in both skins × light/dark.
import { test, expect } from '@playwright/test';
import { toBirth } from './auto.ts';

for (const skin of ['classic', 'pixel'] as const) for (const scheme of ['light', 'dark'] as const) {
  test(`${skin} ${scheme}: selected focus pill hint text ≥4.5:1`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.evaluate((s) => localStorage.setItem('eoo-theme', s), skin);
    await toBirth(page, 'skin-pill-1', { country: 'TWN', year: 1990 });
    await page.locator('#begin').click();
    await page.locator('#pause').waitFor();
    await page.evaluate(() => (document.querySelector('.spd[data-speed="16"]') as HTMLButtonElement | null)?.click());
    for (let i = 0; i < 600 && !(await page.locator('#focuscard').isVisible()); i++) {   // the focus card shows from age 6
      const opt = page.locator('#choice:not([hidden]) button.opt').first();
      if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); continue; }
      await page.waitForTimeout(150);
    }
    await expect(page.locator('#focuscard')).toBeVisible();
    await page.locator('#pause').click();
    await page.locator('.fpill[data-focus="study"]').click();
    await expect(page.locator('.fpill[data-focus="study"]')).toHaveAttribute('aria-checked', 'true');
    const r = await page.evaluate(() => {
      const small = document.querySelector('#focus-pills .fpill[aria-checked="true"] small') as HTMLElement;
      const pill = small.closest('.fpill') as HTMLElement;
      const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number) as number[];
      const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0] ?? 0) + 0.7152 * f(c[1] ?? 0) + 0.0722 * f(c[2] ?? 0); };
      const bg = parse(getComputedStyle(pill).backgroundColor);
      const fg = parse(getComputedStyle(small).color); const a = (fg[3] ?? 1) * Number(getComputedStyle(small).opacity);
      const mixed = [0, 1, 2].map((i) => (fg[i] ?? 0) * a + (bg[i] ?? 0) * (1 - a));
      const L1 = lum(mixed), L2 = lum(bg);
      return { ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), fg: getComputedStyle(small).color, bg: getComputedStyle(pill).backgroundColor };
    });
    expect(r.ratio, JSON.stringify(r)).toBeGreaterThanOrEqual(4.5);
  });
}
