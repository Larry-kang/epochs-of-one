// Epochs v2 option 2 "Dialog RPG" = the 「像素」(pixel) SKIN; default 「經典」(classic) = current look (direction change 23:33).
// Browser checks for BOTH skins: default/persistence/no-JS, switch UI (≥44px, keyboard, in-game), palette per skin × OS × light/dark,
// pixel font only in pixel, skip link, focus ring, 44px touch at 390, text contrast. Written first (red).
// Attribute names: html[data-theme] = light/dark (existing); html[data-skin] = pixel (absent = classic). Storage: localStorage "eoo-theme".
import { test, expect, type Page } from '@playwright/test';
import { toBirth } from './auto.ts';

type Skin = 'classic' | 'pixel';
type Scheme = 'light' | 'dark';
const SKINS: Skin[] = ['classic', 'pixel'];
const SCHEMES: Scheme[] = ['light', 'dark'];
const PAPER: Record<Skin, Record<Scheme, string>> = {
  classic: { light: 'rgb(246, 241, 231)', dark: 'rgb(20, 22, 28)' },
  pixel: { light: 'rgb(232, 237, 246)', dark: 'rgb(13, 20, 38)' },
};
const RING: Record<Skin, Record<Scheme, string>> = {
  classic: { light: 'rgb(47, 93, 138)', dark: 'rgb(143, 180, 227)' },
  pixel: { light: 'rgb(31, 78, 156)', dark: 'rgb(255, 200, 61)' },
};

const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const skinAttr = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-skin'));

/** save a skin, then load the home page */
async function gotoWithSkin(page: Page, skin: Skin | null): Promise<void> {
  await page.goto('./');
  await page.evaluate((s) => { if (s) localStorage.setItem('eoo-theme', s); else localStorage.removeItem('eoo-theme'); }, skin);
  await page.goto('./');
  await page.waitForSelector('.home');
}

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

test.describe('skins: default, persistence, no JS', () => {
  test('no saved skin → classic (no data-skin attribute), classic paper', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoWithSkin(page, null);
    expect(await skinAttr(page)).toBeNull();
    expect(await bodyBg(page)).toBe(PAPER.classic.light);
  });

  test('saved "pixel" is applied before the app module runs; unknown value → classic', async ({ page }) => {
    await gotoWithSkin(page, 'pixel');
    expect(await skinAttr(page)).toBe('pixel');
    await gotoWithSkin(page, 'neon' as Skin);
    expect(await skinAttr(page)).toBeNull();
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('no JS → classic look (no data-skin, classic paper)', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('./');
      expect(await skinAttr(page)).toBeNull();
      expect(await bodyBg(page)).toBe(PAPER.classic.light);
    });
  });
});

test.describe('skins: switch 「經典／像素」', () => {
  test('radiogroup with two radios; clicking 像素 switches and persists across reload; 經典 switches back', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoWithSkin(page, null);
    const group = page.getByRole('radiogroup', { name: /外觀|skin|theme/i });
    await expect(group).toBeVisible();
    const classic = group.getByRole('radio', { name: '經典' });
    const pixel = group.getByRole('radio', { name: '像素' });
    await expect(classic).toHaveAttribute('aria-checked', 'true');
    await expect(pixel).toHaveAttribute('aria-checked', 'false');
    await pixel.click();
    expect(await skinAttr(page)).toBe('pixel');
    expect(await bodyBg(page)).toBe(PAPER.pixel.light);
    await expect(pixel).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => localStorage.getItem('eoo-theme'))).toBe('pixel');
    await page.reload();
    await page.waitForSelector('.home');
    expect(await skinAttr(page)).toBe('pixel');
    await expect(group.getByRole('radio', { name: '像素' })).toHaveAttribute('aria-checked', 'true');
    await group.getByRole('radio', { name: '經典' }).click();
    expect(await skinAttr(page)).toBeNull();
    expect(await bodyBg(page)).toBe(PAPER.classic.light);
  });

  test('arrow keys move between the radios and apply the skin', async ({ page }) => {
    await gotoWithSkin(page, null);
    const group = page.locator('.skin-switch');
    await group.locator('[data-skin="classic"]').focus();
    await page.keyboard.press('ArrowRight');
    expect(await skinAttr(page)).toBe('pixel');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.skin)).toBe('pixel');
    await page.keyboard.press('ArrowLeft');
    expect(await skinAttr(page)).toBeNull();
  });

  test('switch is ≥44px per option and still there and working in-game (life view)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoWithSkin(page, null);
    for (const id of ['classic', 'pixel']) {
      const b = await page.locator(`.skin-switch [data-skin="${id}"]`).boundingBox();
      expect(b && b.width >= 43.5 && b.height >= 43.5, `${id} ${JSON.stringify(b)}`).toBe(true);
    }
    await toBirth(page, 'skin-ingame-1', { country: 'TWN', year: 1990 });
    await page.locator('#begin').click();
    await page.locator('#topbar').waitFor();
    const more = page.locator('#more');
    const group = page.locator('#menu .skin-switch');
    await expect(page.locator('.skin-toolbar')).toBeHidden();
    await expect(page.locator('.skin-switch')).toHaveCount(1);
    await expect(group).toBeHidden();
    await more.click();
    await expect(group).toBeVisible();
    const pixel = group.locator('[data-skin="pixel"]');
    const classic = group.locator('[data-skin="classic"]');
    for (const option of [classic, pixel]) {
      const box = await option.boundingBox();
      expect(box && box.width >= 43.5 && box.height >= 43.5).toBe(true);
    }
    await pixel.click();
    expect(await skinAttr(page)).toBe('pixel');
    await expect(pixel).toBeFocused();
    await expect(pixel).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowLeft');
    expect(await skinAttr(page)).toBeNull();
    await expect(classic).toBeFocused();
    const pause = await page.locator('#pause').textContent();
    await pixel.focus();
    await page.keyboard.press('Space');
    expect(await skinAttr(page)).toBe('pixel');
    await expect(page.locator('#pause')).toHaveText(pause ?? '');
    await page.keyboard.press('Escape');
    await expect(group).toBeHidden();
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize({ width: 1280, height: 844 });
    const headerPixel = page.locator('.skin-toolbar .skin-switch [data-skin="pixel"]');
    await expect(headerPixel).toBeVisible();
    await headerPixel.focus();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(more).toBeFocused();
    await more.click();
    await pixel.click();
    await page.locator('#leave').click();
    await expect(page.locator('.skin-toolbar .skin-switch [data-skin="pixel"]')).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await expect(page.locator('.skin-toolbar .skin-switch [data-skin="pixel"]')).toHaveAttribute('aria-checked', 'true');
  });

  test('skin is independent of light/dark: switching skin keeps data-theme, switching light/dark keeps the skin', async ({ page }) => {
    await gotoWithSkin(page, 'pixel');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.locator('.skin-switch [data-skin="classic"]').click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    await page.locator('.skin-switch [data-skin="pixel"]').click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    expect(await skinAttr(page)).toBe('pixel');
  });
});

test.describe('skins: palette per skin × OS × light/dark', () => {
  for (const skin of SKINS) for (const os of SCHEMES) for (const theme of [null, 'light', 'dark'] as const) {
    const effective: Scheme = theme ?? os;
    test(`${skin}: paper = ${effective} (OS ${os}, data-theme ${theme ?? 'auto'})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: os });
      await gotoWithSkin(page, skin);
      if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      expect(await bodyBg(page)).toBe(PAPER[skin][effective]);
    });
  }
});

test.describe('skins: pixel heading font only in pixel', () => {
  test('classic: "EO Pixel Heading" is not downloaded and not used', async ({ page }) => {
    const fontReqs: string[] = [];
    page.on('request', (r) => { if (r.url().includes('pixel-heading')) fontReqs.push(r.url()); });
    await gotoWithSkin(page, null);
    await page.evaluate(() => document.fonts.ready);
    const ff = (sel: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).fontFamily, sel);
    expect(await ff('.wordmark')).not.toMatch(/EO Pixel Heading/);
    expect(await ff('h2')).not.toMatch(/EO Pixel Heading/);
    expect(fontReqs, 'pixel font requested in classic').toEqual([]);
  });

  test('pixel: "EO Pixel Heading" is loaded and used on the wordmark and h2, not on body text', async ({ page }) => {
    await gotoWithSkin(page, 'pixel');
    const loaded = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'EO Pixel Heading' && f.status === 'loaded'); });
    expect(loaded, 'EO Pixel Heading loaded').toBe(true);
    const ff = (sel: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).fontFamily, sel);
    expect(await ff('.wordmark')).toMatch(/^"EO Pixel Heading"/);
    expect(await ff('h2')).toMatch(/^"EO Pixel Heading"/);
    expect(await ff('body')).not.toMatch(/EO Pixel Heading/);
  });
});

test.describe('skins: opt2 RPG hooks only in pixel', () => {
  const hooks = (page: Page) => page.evaluate(() => {
    const choice = getComputedStyle(document.querySelector('#choice')!);
    const head = getComputedStyle(document.querySelector('#choice .dec-head')!);
    const bar = getComputedStyle(document.querySelector('.stat .bar')!, '::after');
    const icon = getComputedStyle(document.querySelector('.stats .stat:nth-child(1) > span:first-child')!, '::before');
    const stats = getComputedStyle(document.querySelector('.stats')!);
    return { shadow: choice.boxShadow, headBg: head.backgroundColor, barAfter: bar.content, barImg: bar.backgroundImage, iconContent: icon.content, statsCols: stats.gridTemplateColumns };
  });

  test('pixel: notched pixel dialog, navy title bar, 10 HP segments, pixel icons, 7em label column', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.evaluate(() => localStorage.setItem('eoo-theme', 'pixel'));
    await toEvent(page, 'px-draft-1');
    const r = await hooks(page);
    expect(r.shadow, 'notched 4px pixel border').toMatch(/rgb\(18, 32, 59\) 0px -4px 0px 0px/);
    expect(r.shadow, 'notched 4px pixel border').toMatch(/rgb\(18, 32, 59\) 4px 0px 0px 0px/);
    expect(r.headBg, 'title bar = night ink').toBe('rgb(18, 32, 59)');
    expect(r.barAfter).toBe('""');
    expect(r.barImg).toMatch(/repeating-linear-gradient/);
    expect(r.iconContent).toBe('""');
    expect(parseFloat(r.statsCols.split(' ')[0] ?? ''), 'label column 7em = 112px').toBeCloseTo(112, 0);
  });

  test('classic: none of the opt2 hooks (no pixel shadow, no HP segments, no pixel icons)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await toEvent(page, 'px-draft-1');
    const r = await hooks(page);
    expect(r.shadow).not.toMatch(/rgb\(18, 32, 59\) 0px -4px 0px 0px/);
    expect(r.headBg).not.toBe('rgb(18, 32, 59)');
    expect(r.barImg).not.toMatch(/repeating-linear-gradient/);
    expect(r.iconContent).not.toBe('""');
    expect(parseFloat(r.statsCols.split(' ')[0] ?? '')).toBeLessThan(100); // main v0.13.1: minmax(3.4em, max-content)
  });
});

test.describe('skins: skip link (both skins)', () => {
  for (const skin of SKINS) {
    test(`${skin}: skip link is the first Tab stop, shows on focus; Enter moves focus to main#app`, async ({ page }) => {
      await gotoWithSkin(page, skin);
      // the app focuses the view's h1 (tabindex=-1) on render; start keyboard navigation from the document top
      // (blur() does not reset Chromium's sequential-focus start point; focusing <body> does)
      await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex'); });
      await page.keyboard.press('Tab');
      const link = page.locator('a.skip-link');
      await expect(link).toBeFocused();
      const box = await link.boundingBox();
      expect(box && box.y >= 0, 'skip link on screen when focused').toBe(true);
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('app');
    });
  }
});

test.describe('skins: focus ring (CRITICAL focus, both skins × light/dark)', () => {
  for (const skin of SKINS) for (const scheme of SCHEMES) {
    test(`${skin} ${scheme}: keyboard focus draws a solid 3px ring in the skin's --ring`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await gotoWithSkin(page, skin);
      let ok = false;
      for (let i = 0; i < 12 && !ok; i++) {
        await page.keyboard.press('Tab');
        ok = await page.evaluate(() => (document.activeElement?.matches('#app button, #app select, #app input, #app summary') ?? false));
      }
      expect(ok, 'a control inside #app got keyboard focus').toBe(true);
      const o = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement!); return { w: cs.outlineWidth, s: cs.outlineStyle, c: cs.outlineColor }; });
      expect(o).toEqual({ w: '3px', s: 'solid', c: RING[skin][scheme] });
    });
  }
});

/** interactive targets at 390px (touch): >= 44x44, star buttons measured with their ::after hit area */
async function smallTargets(page: Page, scope: string): Promise<{ n: number; bad: string[] }> {
  return page.evaluate((scope) => {
    const root = document.querySelector(scope) ?? document.body; const bad: string[] = []; let n = 0;
    root.querySelectorAll<HTMLElement>('button, a[href], select, input:not([type=hidden]), textarea, summary, [role=radio], [role=tab]').forEach((e) => {
      const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || (e as HTMLButtonElement).disabled || e.closest('[hidden]')) return;
      // the skip link is parked off-screen until it receives keyboard focus (its size when focused is checked in the skip-link test)
      if (e.classList.contains('skip-link') && r.bottom <= 0) return;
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

test.describe('skins: touch targets ≥44px at 390 (CRITICAL touch, both skins, incl. the skin switch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const skin of SKINS) {
    test(`${skin}: home, birth certificate, life view and decision card have no target under 44px`, async ({ page }) => {
      await gotoWithSkin(page, skin);
      const home = await smallTargets(page, 'body');
      await toBirth(page, 'rpg-touch-1', { country: 'TWN', year: 1990 });
      const birth = await smallTargets(page, 'body');
      await page.locator('#begin').click();
      await page.locator('#pause').waitFor();
      const life = await smallTargets(page, 'body');
      await page.evaluate(() => (document.querySelector('.spd[data-speed="16"]') as HTMLButtonElement | null)?.click());
      for (let i = 0; i < 1500 && !(await page.locator('#choice:not([hidden]):not(.min) h2').count()); i++) {
        const opt = page.locator('#choice:not([hidden]) button.opt').first();
        if (await opt.isVisible().catch(() => false)) { await opt.click().catch(() => {}); continue; }
        await page.waitForTimeout(150);
      }
      const event = await smallTargets(page, '#choice');
      expect(home.n + birth.n + life.n + event.n).toBeGreaterThan(10);
      expect({ home: home.bad, birth: birth.bad, life: life.bad, event: event.bad }).toEqual({ home: [], birth: [], life: [], event: [] });
    });
  }
});

/** WCAG contrast of every visible text node against its effective background (draft sampler, variants removed). */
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

test.describe('skins: text contrast (CRITICAL contrast, both skins × light/dark)', () => {
  for (const skin of SKINS) for (const scheme of SCHEMES) {
    test(`${skin} ${scheme}: home and decision card text ≥4.5:1 (large ≥3:1)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoWithSkin(page, skin);
      const home = await contrastFails(page, 'body');
      await page.evaluate((s) => localStorage.setItem('eoo-theme', s), skin);
      await toEvent(page, 'rpg-contrast-1');
      const event = await contrastFails(page, '#choice');
      expect(home.n + event.n).toBeGreaterThan(20);
      expect({ home: home.bad, event: event.bad }).toEqual({ home: [], event: [] });
    });
  }
});
