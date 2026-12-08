// v2 option 2 "Dialog RPG" pixel style — browser checks: palette (OS + in-game theme), pixel heading font, RPG dialog hooks,
// skip link, focus ring, 44px touch targets at 390, text contrast (light + dark). Written first (red).
import { test, expect, type Page } from '@playwright/test';
import { toBirth } from './auto.ts';

const PAPER = { light: 'rgb(232, 237, 246)', dark: 'rgb(13, 20, 38)' } as const;
const SCHEMES = ['light', 'dark'] as const;

const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** home → birth certificate → begin → 16× → first yearly decision card (#choice) */
async function toEvent(page: Page, seed: string): Promise<void> {
  await toBirth(page, seed, { country: 'TWN', year: 1990 });
  await page.locator('#begin').click();
  await page.locator('#pause').waitFor();
  await page.evaluate(() => (document.querySelector('.spd[data-speed="16"]') as HTMLButtonElement | null)?.click());
  for (let i = 0; i < 1500 && !(await page.locator('#choice:not([hidden]):not(.min) h2').count()); i++) {
    const opt = page.locator('#choice:not([hidden]) button.opt').first();
    if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); continue; }
    await page.waitForTimeout(150);
  }
  await expect(page.locator('#choice:not([hidden]):not(.min) h2').first()).toBeVisible();
}

test.describe('RPG dialog: palette', () => {
  for (const os of SCHEMES) {
    for (const theme of [null, 'light', 'dark'] as const) {
      const effective = theme ?? os;
      test(`paper colour = opt2 ${effective} (OS ${os}, data-theme ${theme ?? 'auto'})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: os });
        await page.goto('./');
        if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        expect(await bodyBg(page)).toBe(PAPER[effective]);
      });
    }
  }
});

test.describe('RPG dialog: pixel heading font', () => {
  test('"EO Pixel Heading" is loaded and used on the home wordmark and h2 headings, not on body text', async ({ page }) => {
    await page.goto('./');
    await page.waitForSelector('.home');
    const loaded = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'EO Pixel Heading' && f.status === 'loaded'); });
    expect(loaded, 'EO Pixel Heading loaded').toBe(true);
    const ff = (sel: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).fontFamily, sel);
    expect(await ff('.wordmark')).toMatch(/^"EO Pixel Heading"/);
    expect(await ff('h2')).toMatch(/^"EO Pixel Heading"/);
    expect(await ff('body')).not.toMatch(/EO Pixel Heading/);
  });
});

test.describe('RPG dialog: skip link', () => {
  test('first Tab shows the skip link; Enter moves focus to main#app', async ({ page }) => {
    await page.goto('./');
    await page.waitForSelector('.home');
    await page.keyboard.press('Tab');
    const link = page.locator('a.skip-link');
    await expect(link).toBeFocused();
    const box = await link.boundingBox();
    expect(box && box.y >= 0, 'skip link on screen when focused').toBe(true);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('app');
  });
});

test.describe('RPG dialog: focus ring (CRITICAL focus)', () => {
  test('keyboard focus draws a solid 3px ring in --ring', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    await page.waitForSelector('.home');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.matches('button, select, input, summary') ?? false)) break;
    }
    const o = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement!); return { w: cs.outlineWidth, s: cs.outlineStyle, c: cs.outlineColor }; });
    expect(o).toEqual({ w: '3px', s: 'solid', c: 'rgb(31, 78, 156)' });
  });
});

test.describe('RPG dialog: opt2 hooks on the yearly decision card and status', () => {
  test('decision card = notched pixel dialog with navy title bar; stat bars = 10 HP segments with pixel icons', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await toEvent(page, 'px-draft-1');
    const r = await page.evaluate(() => {
      const choice = getComputedStyle(document.querySelector('#choice')!);
      const head = getComputedStyle(document.querySelector('#choice .dec-head')!);
      const bar = getComputedStyle(document.querySelector('.stat .bar')!, '::after');
      const icon = getComputedStyle(document.querySelector('.stats .stat:nth-child(1) > span:first-child')!, '::before');
      const stats = getComputedStyle(document.querySelector('.stats')!);
      return {
        shadow: choice.boxShadow, headBg: head.backgroundColor, barAfter: bar.content, barImg: bar.backgroundImage,
        iconContent: icon.content, iconMask: icon.webkitMaskImage || icon.maskImage, statsCols: stats.gridTemplateColumns,
      };
    });
    expect(r.shadow, 'notched 4px pixel border').toMatch(/rgb\(18, 32, 59\) 0px -4px 0px 0px/);
    expect(r.shadow, 'notched 4px pixel border').toMatch(/rgb\(18, 32, 59\) 4px 0px 0px 0px/);
    expect(r.headBg, 'title bar = night ink').toBe('rgb(18, 32, 59)');
    expect(r.barAfter).toBe('""');
    expect(r.barImg).toMatch(/repeating-linear-gradient/);
    expect(r.iconContent).toBe('""');
    expect(r.iconMask).toMatch(/data:image\/svg\+xml/);
    expect(parseFloat(r.statsCols.split(' ')[0] ?? ''), 'label column 7em = 112px').toBeCloseTo(112, 0);
  });
});

/** interactive targets at 390px (touch): >= 44x44, star buttons measured with their ::after hit area */
async function smallTargets(page: Page, scope: string): Promise<{ n: number; bad: string[] }> {
  return page.evaluate((scope) => {
    const root = document.querySelector(scope) ?? document.body; const bad: string[] = []; let n = 0;
    root.querySelectorAll<HTMLElement>('button, a[href], select, input:not([type=hidden]), textarea, summary, [role=radio], [role=tab]').forEach((e) => {
      const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || (e as HTMLButtonElement).disabled || e.closest('[hidden]')) return;
      n++;
      let w = r.width, h = r.height;
      const af = getComputedStyle(e, '::after');
      if (e.classList.contains('star') && af.position === 'absolute') {
        const px = (v: string) => Math.abs(parseFloat(v) || 0);
        w += px(af.left) + px(af.right); h += px(af.top) + px(af.bottom);
      }
      if ((e as HTMLInputElement).type === 'checkbox' || (e as HTMLInputElement).type === 'radio') { const l = e.closest('label'); if (l) { const lr = l.getBoundingClientRect(); w = lr.width; h = lr.height; } }
      if (w < 43.5 || h < 43.5) bad.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map((c) => '.' + c).join('')} ${Math.round(w)}x${Math.round(h)}`);
    });
    return { n, bad };
  }, scope);
}

test.describe('RPG dialog: touch targets ≥44px at 390 (CRITICAL touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('home, birth certificate and decision card have no target under 44px', async ({ page }) => {
    await page.goto('./');
    await page.waitForSelector('.home');
    const home = await smallTargets(page, '#app');
    await toBirth(page, 'rpg-touch-1', { country: 'TWN', year: 1990 });
    const birth = await smallTargets(page, '#app');
    await page.locator('#begin').click();
    await page.locator('#pause').waitFor();
    await page.evaluate(() => (document.querySelector('.spd[data-speed="16"]') as HTMLButtonElement | null)?.click());
    for (let i = 0; i < 1500 && !(await page.locator('#choice:not([hidden]):not(.min) h2').count()); i++) {
      const opt = page.locator('#choice:not([hidden]) button.opt').first();
      if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); continue; }
      await page.waitForTimeout(150);
    }
    const event = await smallTargets(page, '#choice');
    expect(home.n + birth.n + event.n).toBeGreaterThan(10);
    expect({ home: home.bad, birth: birth.bad, event: event.bad }).toEqual({ home: [], birth: [], event: [] });
  });
});

/** WCAG contrast of every visible text node against its effective background (draft sampler, variants removed).
 *  Runs inside the page; colours are [r, g, b, a] tuples. */
async function contrastFails(page: Page, scope: string): Promise<{ n: number; bad: string[] }> {
  return page.evaluate((scopeSel) => {
    type C = [number, number, number, number];
    const parse = (c: string): C => {
      let m = /^rgba?\(([^)]+)\)$/.exec(c);
      if (m) { const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1]; }
      m = /^color\(srgb ([^)]+)\)$/.exec(c);
      if (m) { const p = m[1]!.split(/[ /]+/).filter(Boolean).map(Number); return [(p[0] ?? 0) * 255, (p[1] ?? 0) * 255, (p[2] ?? 0) * 255, p[3] ?? 1]; }
      return [0, 0, 0, 0];
    };
    const over = (top: C, bot: C): C => {
      const a = top[3] + bot[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [(top[0] * top[3] + bot[0] * bot[3] * (1 - top[3])) / a, (top[1] * top[3] + bot[1] * bot[3] * (1 - top[3])) / a, (top[2] * top[3] + bot[2] * bot[3] * (1 - top[3])) / a, a];
    };
    const lum = (c: C) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const scope = document.querySelector(scopeSel) ?? document.body;
    const bad: string[] = []; let n = 0; const seen = new Set<Element>();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const tn = walker.currentNode; if (!tn.textContent?.trim()) continue;
      const el = tn.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      if (cs.visibility === 'hidden' || cs.display === 'none' || r.width < 2 || r.height < 2) continue;
      if (el.closest('.sr-only, [hidden], .ending, .item.off, script, style') || el.closest('button:disabled, input:disabled')) continue;
      let op = 1; for (let e: Element | null = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      const layers: C[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
      let bg: C = [255, 255, 255, 1]; for (const c of layers.reverse()) bg = over(c, bg);
      const fg = parse(cs.color); fg[3] *= op; const fgc = over(fg, bg);
      const L1 = lum(fgc), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      n++;
      if (ratio < need) bad.push(`${ratio.toFixed(2)} ${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((c) => '.' + c).join('.')} "${tn.textContent.trim().slice(0, 20)}"`);
    }
    return { n, bad };
  }, scope);
}

test.describe('RPG dialog: text contrast (CRITICAL contrast)', () => {
  for (const scheme of SCHEMES) {
    test(`home and decision card text ≥4.5:1 (large ≥3:1) — ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('./');
      await page.waitForSelector('.home');
      const home = await contrastFails(page, '#app');
      await toEvent(page, 'rpg-contrast-1');
      const event = await contrastFails(page, '#choice');
      expect(home.n + event.n).toBeGreaterThan(20);
      expect({ home: home.bad, event: event.bad }).toEqual({ home: [], event: [] });
    });
  }
});
