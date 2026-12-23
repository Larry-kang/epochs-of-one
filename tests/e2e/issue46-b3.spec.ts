// Issue #46 Batch 3: unified 4 finance panels + mobile Bottom Sheet (390x844 / 360x640 / 1280x800)
import { test, expect, type Page } from '@playwright/test';

const TWN_CFG = {
  seed: 'b3-TWN0',
  era: { kind: 'past', year: 1990 },
  nowYear: 2026,
  engineVersion: '0.10.0',
  occ: true,
  l2: true,
  hr: true,
  sportsFrom: 0,
  constraints: {
    country: { kind: 'fixed', value: 'TWN' },
    sex: { kind: 'random' },
    quintile: { kind: 'fixed', value: 4 },
    urban: { kind: 'fixed', value: true },
  },
};

async function resumeSave(
  page: Page,
  years: number,
  opts: { pause?: boolean; skin?: 'classic' | 'pixel'; theme?: 'light' | 'dark'; cfg?: unknown; actions?: unknown[] } = {},
) {
  const { pause = true, skin = 'classic', theme = 'light', cfg = TWN_CFG, actions = [] } = opts;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(([c, n, a, sk, th]) => {
    localStorage.setItem('eoo-theme', sk as string);
    localStorage.setItem('epochs.theme.v1', th as string);
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('epochs.save.v1', JSON.stringify({
        v: 1,
        cfg: c,
        paceMin: 30,
        years: n,
        speed: 8,
        actions: a,
      }));
      sessionStorage.setItem('seeded', '1');
    }
  }, [cfg, years, actions, skin, theme] as const);
  await page.goto('./');
  await page.getByRole('button', { name: '繼續上次的人生' }).click();
  await expect(page.locator('#age')).toBeVisible();
  if (pause) {
    const p = page.locator('#pause');
    const txt = await p.innerText();
    if (/暫停|Pause/.test(txt)) await p.click();
  }
}

async function hScroll(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}

test('Issue #46 finance panels at age 16: unified cash wording, explicit age unlock hints, no NT$0 loan max, 0 hScroll at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resumeSave(page, 16);

  const liqText = (await page.locator('#liq').innerText()).trim();

  // 1. Spend sheet: cash summary says 現金 (not 存款) and matches #liq
  await page.locator('#spend').click();
  await expect(page.locator('#spend-sheet')).toBeVisible();
  const sumText = await page.locator('#spend-sheet .spend-sum').innerText();
  expect(sumText).toContain('現金');
  expect(sumText).not.toContain('存款');
  expect(sumText).toContain(liqText);
  expect(await hScroll(page)).toBe(0);

  // Open Invest panel from spend sheet finance tab
  await page.locator('#spend-sheet [data-tab="fin"]').click();
  await page.locator('#spend-sheet [data-fin="invest"]').click();
  await expect(page.locator('#panel')).toBeVisible();
  const invText = await page.locator('#panel').innerText();
  expect(invText).toContain('18 歲起可投資（還差 2 歲）');
  expect(invText).not.toContain('年紀不符');
  expect(await hScroll(page)).toBe(0);
  await page.locator('#alloc-cancel').click();
  await expect(page.locator('#panel')).toBeHidden();

  // 2. House panel at 16: #h-need-down says 現金 (not 淨資產), #h-why has .fin-why + explicit age hint
  await page.locator('#house').click();
  await expect(page.locator('#panel')).toBeVisible();
  const needDown = await page.locator('#h-need-down').innerText();
  expect(needDown).toContain('現金');
  expect(needDown).not.toContain('淨資產');
  const hWhy = page.locator('#h-why');
  await expect(hWhy).toHaveClass(/fin-why/);
  await expect(hWhy).toHaveAttribute('role', 'status');
  await expect(hWhy).toContainText('20 歲起可買房（還差 4 歲）');
  await expect(hWhy).not.toContainText('年齡未達門檻');
  expect(await hScroll(page)).toBe(0);
  await page.locator('#p-cancel').click();

  // 3. Loan panel at 16: #l-max is — (not NT$0), #l-why has .fin-why + explicit age hint
  await page.locator('#loan').click();
  await expect(page.locator('#panel')).toBeVisible();
  await expect(page.locator('#l-max')).not.toContainText('NT$0');
  await expect(page.locator('#l-max')).toContainText('—');
  const lWhy = page.locator('#l-why');
  await expect(lWhy).toHaveClass(/fin-why/);
  await expect(lWhy).toHaveAttribute('role', 'status');
  await expect(lWhy).toContainText('20 歲起可申請信貸（還差 4 歲）');
  expect(await hScroll(page)).toBe(0);
  await page.locator('#p-cancel').click();

  // 4. Annuity panel at 16: #a-why has .fin-why + explicit age hint
  await page.locator('#annuity').click();
  await expect(page.locator('#panel')).toBeVisible();
  const aWhy = page.locator('#a-why');
  await expect(aWhy).toHaveClass(/fin-why/);
  await expect(aWhy).toHaveAttribute('role', 'status');
  await expect(aWhy).toContainText('55 歲起可購買年金（還差 39 歲）');
  expect(await hScroll(page)).toBe(0);
  await page.locator('#p-cancel').click();
});

test('Issue #46 finance panels at age 21 (noincome): explicit work unlock hints', async ({ page }) => {
  await resumeSave(page, 21);
  await page.locator('#house').click();
  await expect(page.locator('#h-why')).toContainText('開始工作後可買房');
  await page.locator('#p-cancel').click();
  await page.locator('#loan').click();
  await expect(page.locator('#l-why')).toContainText('開始工作後可申請信貸');
  await expect(page.locator('#l-max')).toContainText('—');
  await page.locator('#p-cancel').click();
});

test('Issue #46 finance panels at age 23 (nodown + loan input unit) and age 55 (annuity input unit)', async ({ page }) => {
  await resumeSave(page, 23);
  await page.locator('#house').click();
  await expect(page.locator('#h-why')).toHaveText(/頭期款還差 NT\$[\d,]+/);
  await expect(page.locator('#h-need-down')).toContainText('現金');
  await page.locator('#p-cancel').click();

  await page.locator('#loan').click();
  await expect(page.locator('#l-amt')).toBeVisible();
  const loanLabel = await page.locator('#panel label').filter({ has: page.locator('#l-amt') }).innerText();
  expect(loanLabel).toContain('（NT$）');
  await page.locator('#p-cancel').click();

  // Verify Annuity input unit label on a separate fresh context via localStorage overwrite + reload
  const annCfg = { ...TWN_CFG, seed: 'b3-TWN1' };
  await page.evaluate((c) => {
    localStorage.setItem('epochs.save.v1', JSON.stringify({
      v: 1, cfg: c, paceMin: 30, years: 55, speed: 8, actions: [],
    }));
  }, annCfg);
  await page.goto('./');
  await page.getByRole('button', { name: '繼續上次的人生' }).click();
  await expect(page.locator('#age')).toBeVisible();
  const p = page.locator('#pause');
  if (/暫停|Pause/.test(await p.innerText())) await p.click();
  await page.locator('#annuity').click();
  await expect(page.locator('#a-amt')).toBeVisible();
  const annLabel = await page.locator('#panel label').filter({ has: page.locator('#a-amt') }).innerText();
  expect(annLabel).toContain('（NT$）');
  await page.locator('#p-cancel').click();
});

for (const skin of ['classic', 'pixel'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`Issue #46 mobile 390x844 Bottom Sheet (${skin} / ${theme}): docked, no dim, status visible, collapse/expand/answer, 0 hScroll`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      // Age 14 -> step into age 15 where a choice card triggers
      await resumeSave(page, 14, { pause: false, skin, theme });
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-skin'))).toBe(skin === 'pixel' ? 'pixel' : null);
      const choice = page.locator('#choice:not([hidden])');
      await expect(choice).toBeVisible({ timeout: 25_000 });

      const metrics = await page.evaluate(() => {
        const c = document.querySelector('#choice') as HTMLElement;
        const tb = document.querySelector('.topbar') as HTMLElement;
        const st = document.querySelector('.status') as HTMLElement;
        const cr = c.getBoundingClientRect();
        const tbr = tb.getBoundingClientRect();
        const str = st.getBoundingClientRect();
        const shadow = getComputedStyle(c).boxShadow;
        const btns = [...c.querySelectorAll('button')];
        return {
          cr: { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom, width: cr.width, height: cr.height },
          tbr: { top: tbr.top, bottom: tbr.bottom },
          str: { top: str.top, bottom: str.bottom },
          vw: window.innerWidth,
          vh: window.innerHeight,
          hScroll: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          shadow,
          lastBtnId: btns.at(-1)?.id ?? '',
        };
      });

      expect(metrics.hScroll).toBe(0);
      expect(Math.abs(metrics.cr.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(metrics.cr.right - metrics.vw)).toBeLessThanOrEqual(1);
      expect(Math.abs(metrics.cr.bottom - metrics.vh)).toBeLessThanOrEqual(1);
      // No 100vmax dimming spread shadow
      expect(metrics.shadow).not.toMatch(/\d{3,4}px\s+rgba|\d{3,4}px\s+rgb/);
      // Topbar and at least part of .status remain visible above the sheet
      expect(metrics.tbr.bottom).toBeLessThanOrEqual(metrics.cr.top);
      expect(metrics.str.top).toBeLessThan(metrics.cr.top);
      // #dec-min stays last button
      expect(metrics.lastBtnId).toBe('dec-min');

      // Collapse and expand
      await page.locator('#dec-min').click();
      await expect(page.locator('#choice')).toHaveClass(/min/);
      await expect(page.locator('#restore-bar')).toBeVisible();
      await page.locator('#restore').click();
      await expect(choice).toBeVisible();

      // Answer first option
      await page.locator('#choice .opt').first().click();
      // Either dismissed or moved to next offer
      await page.waitForTimeout(150);
      expect(await hScroll(page)).toBe(0);
    });
  }
}

test('Issue #46 mobile 360x640 Bottom Sheet does not overlap #toasts', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await resumeSave(page, 14, { pause: false });
  const choice = page.locator('#choice:not([hidden])');
  await expect(choice).toBeVisible({ timeout: 25_000 });

  // Inject a milestone toast to verify non-overlap even on 360x640
  const rects = await page.evaluate(() => {
    const toasts = document.querySelector('#toasts') as HTMLElement;
    const item = document.createElement('div');
    item.className = 'mtoast';
    item.textContent = '里程碑測試通知';
    toasts.appendChild(item);
    const tr = toasts.getBoundingClientRect();
    const cr = (document.querySelector('#choice') as HTMLElement).getBoundingClientRect();
    return {
      toastBottom: tr.bottom,
      choiceTop: cr.top,
      hScroll: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    };
  });
  expect(rects.hScroll).toBe(0);
  expect(rects.toastBottom).toBeLessThanOrEqual(rects.choiceTop + 1);
});

test('Issue #46 desktop 1280x800 choice modal remains centered (unchanged)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await resumeSave(page, 14, { pause: false });
  const choice = page.locator('#choice:not([hidden])');
  await expect(choice).toBeVisible({ timeout: 25_000 });

  const box = await choice.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThan(100);
  expect(box!.x + box!.width).toBeLessThan(1180);
  expect(box!.y + box!.height).toBeLessThan(790);
});
