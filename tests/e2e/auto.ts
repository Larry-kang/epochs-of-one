import type { Page } from '@playwright/test';
/** Auto-answer P01 life-choice cards (first option) and dismiss finance nudges, so long-running flows don't stall.
 *  Tests that exercise the cards themselves simply don't install it. */
export async function autoAnswer(page: Page): Promise<void> {
  await page.addInitScript(() => {
    setInterval(() => {
      const box = document.querySelector('#choice') as HTMLElement | null;
      if (!box || box.hidden) return;
      (box.querySelector('#nudge-later, .opt') as HTMLElement | null)?.click();
    }, 150);
  });
}

/** "Skip to the end" lives in the top-bar overflow menu since batch 1. */
export async function skipToEnd(page: Page): Promise<void> {
  await page.locator('#more').click();
  await page.locator('#skip').click();
  // batch 3: skipping now plays the ending sequence too; close it to reach the record
  await page.locator('#ending').waitFor({ timeout: 30000 });
  await page.keyboard.press('Escape');
  await page.locator('#ending').waitFor({ state: 'detached' });
}

/** Home → (advanced: country/seed) → roll → birth certificate. Reduced motion skips the roll animation. */
export async function toBirth(page: Page, seed: string, o: { pace?: 30 | 60 | 90; country?: string; year?: number } = {}): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  if (o.year) { await page.locator('[data-era="past"]').click(); await page.locator('#year').selectOption(String(o.year)); }
  await page.locator(`[data-pace="${o.pace ?? 30}"]`).click();
  await page.locator('details.advanced summary').click();
  if (o.country) await page.locator('#country').selectOption(o.country);
  await page.locator('input[name=seed]').fill(seed);
  await page.locator('#go').click();
  await page.locator('#begin').waitFor();
}

/** Run through decisions to the requested age, then leave the life paused with no choice blocking the UI. */
export async function playToAge(page: Page, age: number): Promise<void> {
  const pause = page.locator('#pause');
  const choice = page.locator('#choice:not([hidden]):not(.min)');
  const controls = [
    page.locator('#restore-bar:not([hidden]) button'),
    choice.locator('#nudge-later'),
    choice.locator('button.opt').first(),
    page.locator('dialog[open] button.opt').first(),
    page.locator('#panel:not([hidden]) #p-cancel'),
  ];
  const paused = async () => (await pause.getAttribute('aria-pressed', { timeout: 1000 })) === 'true'
    || /繼續|Resume|再開|계속|Tiếp/.test(await pause.innerText({ timeout: 1000 }));
  // A card can open between the visibility check and click. Retry from the current UI, rather than wait on an inert control.
  const clickSoon = async (control: typeof pause): Promise<boolean> => {
    try { await control.click({ timeout: 1000 }); return true; } catch { return false; }
  };
  await page.evaluate(() => (document.querySelector('.spd[data-speed="16"]') as HTMLButtonElement | null)?.click());
  let last = -1, changedAt = Date.now();
  while (Date.now() - changedAt < 20_000) {
    const text = await page.locator('#age').textContent({ timeout: 1000 });
    const current = Number(text?.replace(/\D+/g, '') || 0);
    if (current !== last) { last = current; changedAt = Date.now(); }
    let waitingForChoice = false;
    for (const control of controls) {
      if (await control.isVisible()) { await clickSoon(control); waitingForChoice = true; break; }
    }
    if (waitingForChoice) continue;
    const isPaused = await paused();
    if (current >= age) {
      if (isPaused || await clickSoon(pause)) return;
    } else if (isPaused) {
      await clickSoon(pause);
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`Life stalled at age ${last} on the way to ${age}`);
}
