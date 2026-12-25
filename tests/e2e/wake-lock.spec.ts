import { expect, test, type Page } from '@playwright/test';
import { NO_CONSTRAINTS } from '../../src/engine/demography/birth.ts';
import type { LifeConfig } from '../../src/engine/life/sim.ts';
import type { SaveV1 } from '../../src/storage/save.ts';
const cfg: LifeConfig = {
  seed: 'wake-lock', era: { kind: 'past', year: 1975 }, nowYear: 2026,
  engineVersion: '0.25.0', occ: true, l2: true, hr: true,
  constraints: { ...NO_CONSTRAINTS, country: { kind: 'fixed', value: 'TWN' } },
};
const save: SaveV1 = { v: 1, cfg, years: 0, paceMin: 30, speed: 1 };
async function setup(page: Page, skin: string, behavior: 'supported' | 'denied' | 'unsupported' | 'real' = 'supported') {
  await page.addInitScript(({ save, skin, behavior }) => {
    if (!localStorage.getItem('epochs.save.v1')) localStorage.setItem('epochs.save.v1', JSON.stringify(save));
    localStorage.setItem('epochs.lang.v1', 'zh-TW');
    localStorage.setItem('eoo-theme', skin);
    localStorage.setItem('epochs.sfx.v1', '0');
    if (behavior === 'real') return;
    let visible = true;
    Object.defineProperty(document, 'visibilityState', { get: () => visible ? 'visible' : 'hidden' });
    document.addEventListener('test-hide', () => { visible = false; document.dispatchEvent(new Event('visibilitychange')); });
    document.addEventListener('test-show', () => { visible = true; document.dispatchEvent(new Event('visibilitychange')); });
    if (behavior === 'unsupported') { Object.defineProperty(navigator, 'wakeLock', { value: undefined }); return; }
    Object.defineProperty(navigator, 'wakeLock', { value: {
      request: async () => {
        if (behavior === 'denied') throw new DOMException('Power saving', 'NotAllowedError');
        const lock = new EventTarget() as EventTarget & { released: boolean; release(): Promise<void> };
        lock.released = false;
        lock.release = async () => { lock.released = true; document.documentElement.dataset.wakeReleased = String(Number(document.documentElement.dataset.wakeReleased ?? 0) + 1); lock.dispatchEvent(new Event('release')); };
        document.addEventListener('test-revoke', () => { void lock.release(); }, { once: true });
        return lock;
      },
    } });
  }, { save, skin, behavior });
  await page.goto('./');
  await page.locator('#cont').click();
  await expect(page.locator('#pause')).toBeVisible();
  await page.locator('#more').click();
}
const status = (page: Page) => page.locator('#wake-status');
const mode = (page: Page) => page.locator('#wake-mode');
async function reopenMenu(page: Page) {
  if (!await page.locator('#menu').isVisible()) await page.locator('#more').click();
}
for (const [width, skin] of [[1280, 'classic'], [390, 'pixel']] as const) {
  test(`${width}px ${skin}: automatic life, pause, override, visibility and persistence`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, skin);
    await expect(mode(page)).toHaveValue('auto');
    await expect(status(page)).toHaveAttribute('data-wake-status', 'idle');
    await page.locator('#auto-m').click(); // closes the menu
    await reopenMenu(page);
    await expect(status(page)).toHaveAttribute('data-wake-status', 'active');
    await page.locator('#more').click();
    await page.locator('#pause').click();
    await reopenMenu(page);
    await expect(status(page)).toHaveAttribute('data-wake-status', 'idle');
    await mode(page).selectOption('on');
    await expect(status(page)).toHaveAttribute('data-wake-status', 'active');
    await page.evaluate(() => document.dispatchEvent(new Event('test-hide')));
    await expect(status(page)).toHaveAttribute('data-wake-status', 'idle');
    await page.evaluate(() => document.dispatchEvent(new Event('test-show')));
    await expect(status(page)).toHaveAttribute('data-wake-status', 'active');
    await page.evaluate(() => document.dispatchEvent(new Event('test-revoke')));
    await expect(status(page)).toHaveAttribute('data-wake-status', 'unavailable');
    await mode(page).selectOption('off');
    await expect(status(page)).toHaveAttribute('data-wake-status', 'idle');
    expect(await page.evaluate(() => localStorage.getItem('epochs.wake.v1'))).toBe('off');
    const rect = await mode(page).boundingBox();
    expect(rect).not.toBeNull();
    expect(rect!.height).toBeGreaterThanOrEqual(44);
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath('wake-menu.png') });
    await page.locator('#leave').scrollIntoViewIfNeeded();
    await page.locator('#leave').click({ trial: true });
    await page.locator('#menu .lang-sel').scrollIntoViewIfNeeded();
    await page.locator('#menu .lang-sel').click({ trial: true });
    await page.reload();
    await page.locator('#cont').click();
    await page.locator('#more').click();
    await expect(mode(page)).toHaveValue('off');
    await expect(status(page)).toHaveAttribute('data-wake-status', 'idle');
    await mode(page).selectOption('on');
    await expect(status(page)).toHaveAttribute('data-wake-status', 'active');
    await page.locator('#leave').click();
    await expect(page.locator('#cont')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-wake-released', '1');
  });
}
for (const behavior of ['denied', 'unsupported'] as const) {
  test(`${behavior}: no crash, truthful status`, async ({ page }) => {
    await setup(page, 'classic', behavior);
    await mode(page).selectOption('on');
    await expect(status(page)).toHaveAttribute('data-wake-status', behavior === 'denied' ? 'unavailable' : 'unsupported');
    await expect(page.locator('#age')).toBeVisible();
  });
}