// Single-page UI (batch 1 layout): home → roll → birth record → play → final moments → death record (+ about).
// Vanilla TS, no framework. All copy lives in the one translation table src/content/i18n/table.json.
import { biographyFor, biographyMarkup, mountBiography, memorialBiography } from './ai-biography.ts';
import { applyUpdate, type SwLike } from './update.ts';
import { APP, NOW_YEAR, ENGINE_VERSION, APP_VERSION, BTC_FUTURE_DAMPENED } from '../config.ts';
import { loadIndex, preloadDemography, bundle, loadFinance, loadWpp, wppLoaded } from './data.ts';
import { wppAt } from '../engine/life/fertility.ts';
import { t, tMaybe, compact, locale, LANGS, LANG_NAMES, getLang, setLang, type Lang, eventText, esc, contentLangAttr, contentTranslated, countryName, money, moneyUsd, currencyOf, setMoneyCountry, pctText } from './i18n.ts';
import { lifeMapTitle } from './lifemap-title.ts';
import { lineChart } from './charts.ts';
import { drawBirth, newLife, advanceYear, applyAction, decisionQuote, rentalQuote, tableFor, pendingOffers, MORTGAGE_TERMS, readAutoRentalState, AUTO_RENTAL_LIFE_KEYS, AUTO_RENTAL_OPT_IN_VALUE, AUTO_RENTAL_YEAR_END_FLAGS, type LifeConfig } from '../engine/life/sim.ts';
import { migrateSaveCfg, migrateSaveCfgL2, occById, occName, iloCell } from '../engine/life/occupation.ts';
import { instName, instAt, labourNote, INST } from '../engine/life/institutions.ts';
import { ending } from '../engine/life/ending.ts';
import { personName } from './logic/person-name.ts';
import { seriesAt } from '../engine/data/types.ts';
import { defaultPick, minorById, migrateSportsCfg, type ChoiceOffer } from '../engine/life/choices.ts';
import type { Action, LifeState } from '../engine/life/state.ts';
import { available, INVEST_ASSETS, type InvestAsset } from '../engine/finance/access.ts';
import { LAST_DATA_YEAR, type PriceAsset } from '../engine/finance/returns.ts';
import { investedValue } from '../engine/finance/portfolio.ts';
import { RENTAL, rentalSale } from '../engine/finance/rental.ts';
import { AUTO_RENTAL_POLICY, nextFutureRentalReviewAge } from '../engine/life/autoRental.ts';
import { pensionFor } from '../engine/finance/credit.ts';
import { lifeExpectancy } from '../engine/demography/lifeTable.ts';
import { contentEvents } from '../engine/content/registry.ts';
import { autoProfile, decideAutoJobOffer } from '../engine/life/autoPlan.ts';
import { ITEMS, itemById, itemState, budget, lifestyleAt, LIFESTYLE, ROUTINES, spendOpen, situationSort, sellState, owned, heavyDebt, parentOld, autoHabits, bondOf, showInvestPrompt, type Item } from '../engine/life/spend.ts';
import { sameSecondConfigs, sameSecond, statusAt } from '../engine/life/sameSecond.ts';
import { startMusic, stopMusic, musicOn } from './music.ts';
import { focusStage, chipsFor, activeAlloc, mapToStage, focusEffects, autoAlloc, single, migrateSaveCfgHR, type Stage } from '../engine/life/focus.ts';
import { companions, ranks, summarize } from '../engine/life/companions.ts';
import { seedFromBytes, SEED_RE } from '../engine/rng/streams.ts';
import { PARAMS } from '../engine/params.ts';
import { loadSave, writeSave, clearSave, pastLives, addPastLife, storageAvailable, type PastLife, type PastRecord } from '../storage/save.ts';
import type { CountryIndex, CountryRec } from '../engine/data/types.ts';
import { birthShares, allShares, sharePct, birthOriginKey } from './logic/odds.ts';
import { ERA_CHOICES, resolveEra, oddsRange, type EraChoice } from './logic/era.ts';
import { rollIntervals, rollSequence } from './logic/roll.ts';
import { registryNo, folioLines } from './logic/cert.ts';
import { occInSentence } from './logic/occ-text.ts'; // v0.22.1
import { jobAutoShown } from './logic/auto-job.ts';
import { SPEEDS, SKIP_SPEED, speedForKey, autoCountdownSec, TRAGIC_EVENTS, logMore, DEFAULT_PACE_MIN, bornBy, revealStepMs, type Speed } from './logic/play.ts';
import { portraitSvg } from './logic/portrait.ts';
import { factFor } from './logic/facts.ts';
import { investGap, houseGap, loanGap, annuityGap, spendGap, type Gap } from './logic/fin-gap.ts';
import { forkCompare } from './logic/fork-compare.ts';
import { childhoodLines } from './logic/childhood.ts';
import { choiceDeltas, choiceDeltasAtYearStart, deltaParts, type ChoiceDelta } from './logic/choice-delta.ts';
import { drawShareCard, type ShareCard } from './share.ts';
import { playEnding, type EndingIn } from './ending.ts';
import { seeOff, hobbies, visited, memorable, type Mourner } from './logic/epilogue.ts';
import { sceneSpec, sceneSvg } from './logic/scene.ts';
import { parseTheme, nextTheme } from './logic/theme.ts';
import { createWakeLock, parseWakeMode, wantedWakeLock, type WakeStatus } from './logic/wake-lock.ts';
import { journalKey, parseJournal, setEntry, entries } from './logic/journal.ts';
import { milestonesIn } from './logic/milestones.ts';
import { playCue, setSfx, sfxOn } from './sfx.ts';
import { compareRows, e0Diff, DEFAULT_MY_COUNTRY, type CompareRow } from './logic/compare.ts';
import { enCountry, enEdu } from './logic/story-grammar.ts';
import { helpOrder } from './logic/help.ts';
import { utcDay, dailySeed, pickDaily, CRISES } from './logic/daily.ts';
import { payloadFrom, cfgFrom, replayLink, readHash, QR_MAX } from './logic/replay-link.ts';
import { EPITAPH_MAX, epitaphKey, cleanEpitaph } from './logic/epitaph.ts';

interface Run { feedback?: Map<string, ChoiceDelta>; s: LifeState; cfg: LifeConfig; paceMin: 30 | 60 | 90; speed: Speed; paused: boolean; acc: number; yearSec: number; raf: number; last: number; skipping: boolean }
let run: Run | null = null;
let bridgePrompted = -1;
let nudged = new Set<string>();
let root: HTMLElement;
let index: CountryIndex;
let choiceReturnFocus: HTMLElement | null = null;
let choiceResume = false;
let choiceSpeed: Speed | null = null;
let autoTimer = 0;
/** v0.8.1: true only while the player paused by hand (auto-choice never overrides a manual pause) */
let userPaused = false;
const starred = new Set<string>();
let logAll = false;
const K_AUTO = `${APP.storagePrefix}.auto.v1`, K_SPEED = `${APP.storagePrefix}.speed.v1`;
const pref = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const autoOn = () => pref.get(K_AUTO) === '1';
const K_WAKE = `${APP.storagePrefix}.wake.v1`;
let wakeMode = parseWakeMode(pref.get(K_WAKE));
let wakeInLife = false, pageHidden = false;
let wakeAutoState: LifeState | undefined, wakeAnnual = false;
const wakeMessages: Record<WakeStatus, Parameters<typeof t>[0]> = {
  idle: 'wakeIdle', requesting: 'wakeRequesting', active: 'wakeActive', unsupported: 'wakeUnsupported', unavailable: 'wakeUnavailable',
};
const wakeLock = createWakeLock(navigator.wakeLock ? () => navigator.wakeLock.request('screen') : undefined, renderWakeStatus);
function renderWakeStatus(): void {
  const status = document.querySelector<HTMLElement>('#wake-status');
  if (!status) return;
  const state = wakeLock.status();
  status.dataset.wakeStatus = state;
  status.textContent = t(wakeMessages[state]);
}
function syncWake(): void {
  const s = run?.s;
  if (s !== wakeAutoState) {
    wakeAutoState = s;
    wakeAnnual = !!s && lifestyleAt(s.actions, s.age).autoPlan === 'on';
  }
  const alive = wakeInLife && !!run && !run.s.death;
  const choosingAutomatically = alive && !userPaused && autoOn() && !!root.querySelector('#choice:not([hidden]) .autobar');
  const automaticRunning = alive && ((!run!.paused && (autoOn() || wakeAnnual)) || choosingAutomatically);
  wakeLock.update(wantedWakeLock(wakeMode, alive, automaticRunning), !pageHidden && document.visibilityState === 'visible');
}
document.addEventListener('visibilitychange', syncWake);
window.addEventListener('pagehide', () => { pageHidden = true; syncWake(); });
window.addEventListener('pageshow', () => { pageHidden = false; syncWake(); });
function wakeSetting(): string {
  const options = [['auto', 'wakeAuto'], ['on', 'wakeOn'], ['off', 'wakeOff']] as const;
  return `<div class="wake-setting"><label for="wake-mode">${esc(t('wakeLabel'))}</label><select id="wake-mode" aria-describedby="wake-status">${options.map(([mode, key]) => `<option value="${mode}"${mode === wakeMode ? ' selected' : ''}>${esc(t(key))}</option>`).join('')}</select><span class="wake-status small" id="wake-status" role="status" data-wake-status="${wakeLock.status()}">${esc(t(wakeMessages[wakeLock.status()]))}</span></div>`;
}
document.addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.id !== 'wake-mode') return;
  wakeMode = parseWakeMode(el.value); pref.set(K_WAKE, wakeMode); syncWake(); renderWakeStatus();
});
const K_THEME = `${APP.storagePrefix}.theme.v1`;
const theme = () => parseTheme(pref.get(K_THEME));
function applyTheme(): void { const v = theme(); if (v === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = v; }
applyTheme();
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const home = { era: 'now' as EraChoice, year: 'random' as number | 'random', pace: DEFAULT_PACE_MIN as 30 | 60 | 90 };
const pageOpened = performance.now();

// Slow-load action guard (fast home): one pending home/hall action at a time, so a double click or a
// second entry button cannot start a duplicate life/replay. navGen bumps whenever the user navigates
// to home/hall/about, so an action that finishes late finds itself stale and does not navigate.
let pendingAction: { gen: number } | null = null;
let navGen = 0;
const ACTION_BUTTONS = '#go, #daily-go, #cont, #reroll, .past-open, .hall-reopen';
function setActionButtons(disabled: boolean): void {
  root.querySelectorAll<HTMLButtonElement>(ACTION_BUTTONS).forEach((b) => {
    if (disabled && !b.disabled) { b.disabled = true; b.dataset.actionBusy = '1'; }
    else if (!disabled && b.dataset.actionBusy) { b.removeAttribute('data-action-busy'); b.disabled = false; }
  });
}
function beginAction(): { gen: number } | null {
  if (pendingAction && pendingAction.gen === navGen) return null; // a current action is already pending
  const act = { gen: navGen };
  pendingAction = act;
  const errs = root.querySelector('#errs'); if (errs) errs.innerHTML = '';
  root.querySelector('.load-error')?.remove();
  setActionButtons(true);
  const host = root.querySelector('#errs') ?? root.querySelector('.hall-page') ?? root.firstElementChild;
  if (host) {
    const status = document.createElement(host.tagName === 'UL' ? 'li' : 'p');
    status.className = 'game-load-status muted small'; status.setAttribute('role', 'status');
    status.textContent = t('gameDataLoading'); host.append(status);
  }
  return act;
}
const actionCurrent = (act: { gen: number }): boolean => pendingAction === act && act.gen === navGen;
function endAction(act: { gen: number }): void {
  if (pendingAction !== act) return; // a newer action owns the guard now
  pendingAction = null;
  root.querySelector('.game-load-status')?.remove();
  setActionButtons(false);
}
/** Surface a failed slow load in the screen's existing error slot (home #errs list, else an inline
 *  warn) and leave the action button enabled, so clicking it again retries the load. */
function showLoadError(msg: string = t('gameDataFailed')): void {
  const errs = root.querySelector('#errs');
  if (errs) { errs.innerHTML = `<li>${esc(msg)}</li>`; return; }
  root.querySelector('.load-error')?.remove();
  const host = root.querySelector('.hall-page') ?? root.firstElementChild;
  if (!host) return;
  const p = document.createElement('p');
  p.className = 'warn load-error'; p.setAttribute('role', 'alert'); p.textContent = msg;
  host.prepend(p);
}

export async function start(el: HTMLElement): Promise<void> {
  root = el;
  document.title = APP.title;
  document.documentElement.lang = getLang();
  index = await loadIndex(); // home needs the countries index; the finance files do not block it
  document.addEventListener('keydown', onKey);
  compactSkin.addEventListener('change', placeSkinSwitch);
  if (location.hash.startsWith('#r=')) { await openShared(location.hash); return; } // replay awaits full finance inside (see replay)
  intro();
  // Warm the files after rendering. If warm-up fails, the next play action retries the failed file.
  void loadFinance().catch(() => undefined);
}

// v0.21.0 (item 5 P1, B1): a shared life opened from its link — replayed read-only (never saved as a past life, the
// local save is untouched). Links from another version are refused (user decision: no old-version paths kept).
let sharedLife = false;
const appBase = () => location.origin + location.pathname + location.search;
async function openShared(hash: string): Promise<void> {
  history.replaceState(null, '', appBase());
  const r = await readHash(hash, APP_VERSION);
  const fail = (msg: string) => { intro(); const n = document.createElement('p'); n.className = 'warn replay-notice'; n.id = 'replay-notice'; n.setAttribute('role', 'alert'); n.textContent = msg; root.querySelector('.home')?.prepend(n); };
  if (!r.ok) { fail(r.reason === 'version' ? t('replayOld', { v: r.v ?? '?', cur: APP_VERSION }) : t('replayBad')); return; }
  const cfg = migrateSportsCfg(cfgFrom(r.p, NOW_YEAR, ENGINE_VERSION), 200);
  let s: LifeState | null;
  try { s = await replay(cfg, 200, r.p.actions); for (let i = 0; s && i < 200 && !s.death; i++) s = advanceYear(bundle(), s, contentEvents); } catch { s = null; } // malformed actions → notice, never a blank page
  if (!s?.death) { fail(t('replayBad')); return; }
  run = { s, cfg, paceMin: r.p.pace, speed: 1, paused: true, acc: 0, yearSec: 1, raf: 0, last: 0, skipping: false };
  sharedLife = true;
  death(false, true);
}

const compactSkin = window.matchMedia('(max-width: 700px)');

function placeSkinSwitch(): void {
  const toolbar = document.querySelector('.skin-toolbar');
  const skin = document.querySelector('.skin-switch');
  if (!toolbar || !skin) return;
  const menu = compactSkin.matches ? root.querySelector<HTMLElement>('#menu') : null;
  const target = menu ?? toolbar;
  const focused = skin.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  toolbar.toggleAttribute('hidden', !!menu);
  if (skin.parentElement === target) return;
  if (menu) menu.insertBefore(skin, menu.querySelector('#leave'));
  else toolbar.append(skin);
  // Resizing must not strand keyboard focus inside a closed menu.
  if (focused) {
    if (menu?.hidden) root.querySelector<HTMLElement>('#more')?.focus();
    else focused.focus();
  }
}

function view(html: string, focusSel = 'h1'): void {
  choiceReturnFocus = null;
  if (run) { cancelAnimationFrame(run.raf); }
  clearTimeout(autoTimer);
  const skinToolbar = document.querySelector('.skin-toolbar');
  skinToolbar?.querySelector('.kicker-line')?.remove();
  const menuSkin = root.querySelector('#menu .skin-switch');
  // Keep the initialized radios and their event listeners across view renders.
  if (menuSkin) skinToolbar?.append(menuSkin);
  root.innerHTML = html;
  wakeInLife = !!root.querySelector('#topbar');
  syncWake(); renderWakeStatus();
  const homeKicker = root.querySelector('.home .kicker-line');
  if (homeKicker) skinToolbar?.prepend(homeKicker);
  placeSkinSwitch();
  (root.querySelector(focusSel) as HTMLElement | null)?.focus();
}
const header = (sub = '') => `<header class="top"><span class="brand">${esc(APP.title)}</span>${sub}</header>`;
/** v0.11.1: stored (zh-TW) person names in the UI language, display only */
const pn = (x: string | undefined | null): string => (x ? personName(x, run?.s.family.region, getLang()) : '');
const pastName = (l: { name: string; iso: string }) => { const i = l.name.indexOf('（'); return i > 0 ? `${personName(l.name.slice(0, i), undefined, getLang())}（${nameOf(l.iso)}）` : personName(l.name, undefined, getLang()); };
const nameOf = (iso: string) => { const c = index.countries.find((x) => x.iso === iso); return c ? countryName(c.iso2, c.name) : iso; };
const fmtThousands = (k: number) => compact(k);

// ---------- home (H1, H4–H6, H8, H9, H11, X4)
function intro(): void {
  navGen++; // any pending home action is now stale
  sharedLife = false;
  const save = loadSave();
  const lives = pastLives();
  const dt = dailyToday();
  const [b0] = index.birthYears;
  const perSec = (birthShares(index, NOW_YEAR, NOW_YEAR).total * 1000) / (365.25 * 86400);
  view(`<div class="home">
<section class="hero">
  <p class="mono kicker-line">${esc(t('heroKicker', { ver: APP_VERSION }))}</p>
  <h1 tabindex="-1" class="wordmark" aria-label="${esc(APP.title)}"><span>${esc(t('heroA'))}</span><span>${esc(t('heroB'))}<em>${esc(t('heroC'))}</em></span></h1>
  <p class="hero-intro">${esc(t('heroIntro', { n: perSec.toFixed(1) }))}</p>
  <div class="counters"><div><b id="ctr-born" class="serif">0</b><small>${esc(t('counterBorn'))}</small></div><div><b class="serif">${lives.length}</b><small>${esc(t('counterLives'))}</small></div></div>
</section>
<aside class="odds card" id="odds" aria-live="polite"></aside>
<section class="home-controls">
  <div class="ctl"><span class="lbl mono">${esc(t('eraLabel'))}</span><div class="seg" role="radiogroup" aria-label="${esc(t('eraLabel'))}">${ERA_CHOICES.map((e) => `<button role="radio" data-era="${e}" aria-checked="${e === home.era}">${esc(t(('era_' + e) as 'era_now'))}</button>`).join('')}</div>
    <label class="yearsel" ${home.era === 'past' ? '' : 'hidden'}><span class="sr-only">${esc(t('year'))}</span><select id="year"><option value="random">${esc(t('yearRandom'))}</option>${Array.from({ length: NOW_YEAR - b0 }, (_, i) => NOW_YEAR - 1 - i).map((y) => `<option value="${y}" ${home.year === y ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
    <p class="hint" id="era-hint">${esc(t(('eraHint_' + home.era) as 'eraHint_now'))}</p></div>
  <div class="ctl"><span class="lbl mono">${esc(t('paceLabel'))}</span><div class="seg" role="radiogroup" aria-label="${esc(t('paceLabel'))}">${([30, 60, 90] as const).map((m) => `<button role="radio" data-pace="${m}" aria-checked="${m === home.pace}">${esc(t(('pace_' + m) as 'pace_60'))}</button>`).join('')}</div></div>
</section>
<details class="advanced"><summary>${esc(t('advanced'))}</summary>
  <form id="f" novalidate>
  <label class="block">${esc(t('countryPick'))} <select name="country" id="country"><option value="">${esc(t('countryRandom'))}</option><option value="@pop">${esc(t('countryRandomPop'))}</option>${[...index.countries].map((c) => ({ iso: c.iso, n: nameOf(c.iso) })).sort((a, b) => a.n.localeCompare(b.n, locale())).map((c) => `<option value="${c.iso}">${esc(c.n)}</option>`).join('')}</select></label>
  <p class="muted small">${esc(t('countryNote'))}</p>
  <label class="block">${esc(t('seed'))} <input name="seed" maxlength="64" autocomplete="off" placeholder="${esc(t('seedHint'))}"></label>
  </form>
</details>
<ul class="errors" id="errs" role="alert"></ul>
${dailyCard(dt, lives)}
${noticeSeen() ? '' : `<aside class="card notice" id="notice" aria-labelledby="notice-h"><h2 id="notice-h" class="small">${esc(t('noticeTitle'))}</h2><p class="small">${esc(t('noticeBody'))}</p><div class="row"><button class="link" id="notice-help">${esc(t('helpBtn'))}</button><button class="ghost" id="notice-ok">${esc(t('noticeOk'))}</button></div></aside>`}
<div class="cta-row">
  <button class="cta" id="go">${esc(t('bornCta'))} <span aria-hidden="true">→</span></button>
  ${save ? `<button class="ghost" id="cont">${esc(t('continue'))} <small>${esc(t('resumeAt', { n: save.years }))}</small></button>` : ''}
</div>
${storageAvailable() ? '' : `<p class="warn">${esc(t('storageOff'))}</p>`}
<section class="past-lives card"><h2>${esc(t('pastLives'))}</h2>
  ${lives.length ? `<p><button class="ghost" id="hall-open">${esc(t('hallOpen'))}</button></p>` : ''}
  ${lives.length ? `<ol class="past">${lives.slice(0, 10).map((l, i) => `<li><button class="link past-open" data-i="${i}" ${l.cfg ? '' : 'disabled'}>${esc(pastName(l))}${l.seed.startsWith('daily-') ? ` <span class="badge">${esc(t('dailyTag'))}</span>` : ''} · ${l.year}–${l.at} · ${esc(t('years', { n: l.age }))}</button> <span class="mono small">${esc(money(l.netWorth, l.iso))}</span></li>`).join('')}</ol>` : `<p class="muted">${esc(t('noPast'))}</p>`}
</section>
${!contentTranslated() ? `<p class="muted small content-note">${esc(t('contentNote'))}</p>` : ''}<footer class="foot"><button id="about" class="ghost">${esc(t('about'))}</button><button id="help-btn" class="ghost">${esc(t('helpBtn'))}</button>${musicBtn()}${sfxBtn()}${themeBtn()}${langPicker()}<a class="muted small release-notes-link" href="https://github.com/Larry-kang/epochs-of-one/blob/main/CHANGELOG.md" target="_blank" rel="noopener noreferrer"><span id="app-ver">v${esc(APP_VERSION)}</span> · <span>${getLang().startsWith('zh') ? '更新紀錄' : 'Release notes'}</span></a></footer>
</div>`);
  renderOdds();
  const ctr = root.querySelector('#ctr-born') as HTMLElement;
  const tick = () => { if (!ctr.isConnected) return; ctr.textContent = Math.floor(((performance.now() - pageOpened) / 1000) * perSec).toLocaleString(locale()); setTimeout(tick, 1000); };
  tick();
  root.querySelectorAll<HTMLButtonElement>('[data-era]').forEach((b) => b.addEventListener('click', () => {
    home.era = b.dataset.era as EraChoice;
    root.querySelectorAll('[data-era]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    (root.querySelector('.yearsel') as HTMLElement).hidden = home.era !== 'past';
    (root.querySelector('#era-hint') as HTMLElement).textContent = t(('eraHint_' + home.era) as 'eraHint_now');
    renderOdds();
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-pace]').forEach((b) => b.addEventListener('click', () => {
    home.pace = Number(b.dataset.pace) as 30 | 60 | 90;
    root.querySelectorAll('[data-pace]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  }));
  (root.querySelector('#year') as HTMLSelectElement).addEventListener('change', (e) => { const v = (e.target as HTMLSelectElement).value; home.year = v === 'random' ? 'random' : Number(v); renderOdds(); });
  root.querySelector('#country')?.addEventListener('change', renderOdds);
  on('#go', submitHome);
  on('#daily-go', () => void birth(dailyCfg(dt.seed, dt.year), home.pace, true));
  on('#cont', () => { if (save) void resume(save); });
  on('#about', about);
  on('#hall-open', hall);
  on('#help-btn', openHelp); on('#notice-help', openHelp);
  on('#notice-ok', () => { markNoticeSeen(); root.querySelector('#notice')?.remove(); });
  root.querySelectorAll<HTMLButtonElement>('.past-open').forEach((b) => b.addEventListener('click', () => { const l = lives[Number(b.dataset.i)]; if (l) void reopen(l); }));
}

// v0.18.0 (item 4): "@pop" in the country picker = random birthplace weighted by mid-year population (WPP 2024)
const POP = '@pop';
const homeByPop = (): boolean => (root.querySelector('#country') as HTMLSelectElement | null)?.value === POP;
const popWeight = (c: CountryRec, y: number): number => { const w = wppLoaded(); const v = w?.pop?.[c.iso]; return v && w ? v[Math.min(Math.max(y - w.from, 0), v.length - 1)]! : 0; };
const weightFor = (pop: boolean) => (pop ? popWeight : undefined);
function renderOdds(): void {
  const box = root.querySelector('#odds') as HTMLElement | null; if (!box) return;
  const [from, to] = oddsRange(home.era, home.year, NOW_YEAR, index.birthYears);
  const pop = homeByPop();
  if (pop && !wppLoaded()) {
    void loadWpp().then(renderOdds).catch(() => { if (root.querySelector('#odds') === box && homeByPop()) showLoadError(); });
    return;
  }
  const o = birthShares(index, from, to, 9, weightFor(pop));
  const bar = (share: number) => `<span class="bar"><i style="width:${(share * 100).toFixed(1)}%"></i></span>`;
  const title = home.era === 'now' ? t('oddsTitleNow') : from === to ? t('oddsTitleYear', { year: from }) : t('oddsTitleRange', { from, to });
  box.innerHTML = `<h2 class="serif">${esc(title)}</h2>
  <p class="mono cap">${esc(t(pop ? 'oddsCaptionPop' : from > NOW_YEAR ? 'oddsCaptionFuture' : 'oddsCaption', { total: fmtThousands(o.total) }))}</p>
  <ol class="bars">${o.rows.map((r) => `<li><span class="nm">${esc(nameOf(r.iso))}</span>${bar(r.share)}<span class="mono pc">${sharePct(r.share)}</span></li>`).join('')}
  <li class="other"><span class="nm">${esc(t('oddsOther', { n: o.otherN }))}</span>${bar(o.otherShare)}<span class="mono pc">${sharePct(o.otherShare)}</span></li></ol>
  <button class="ghost small" id="odds-all">${esc(t('oddsAll', { n: o.rows.length + o.otherN }))}</button>`;
  on('#odds-all', () => oddsTable(from, to, pop));
}

function oddsTable(from: number, to: number, pop = false): void {
  const rows = allShares(index, from, to, weightFor(pop)).map((r) => ({ ...r, gdp: seriesAt(index.countries.find((c) => c.iso === r.iso)!.series.gdpPcPpp, Math.min(to, NOW_YEAR)).v, n: nameOf(r.iso) }));
  const mid = Math.round((from + to) / 2);
  const ext = (iso: (typeof rows)[number]['iso']) => ({ e0: wppAt(wppLoaded(), 'e0', iso, mid) ?? -1, q5: wppAt(wppLoaded(), 'q5', iso, mid) ?? -1 });
  const dlg = document.createElement('dialog'); dlg.className = 'sheet'; dlg.id = 'odds-table';
  let key: 'share' | 'n' | 'gdp' | 'e0' | 'q5' = 'share';
  const draw = () => {
    const rx = rows.map((r) => ({ ...r, ...ext(r.iso) }));
    const sorted = rx.sort((a, b) => (key === 'n' ? a.n.localeCompare(b.n, locale()) : b[key] - a[key]));
    const opt = (v: number, d: number) => (v < 0 ? '—' : v.toFixed(d));
    dlg.innerHTML = `<h2 class="serif">${esc(t('oddsTableTitle'))} <small class="mono">${from === to ? from : `${from}–${to}`}</small></h2>
    <div class="tbl-wrap"><table><thead><tr><th><button class="link" data-k="n">${esc(t('colCountry'))}</button></th><th><button class="link" data-k="share">${esc(t('colShare'))}</button></th><th>${esc(t('colBirths'))}</th><th><button class="link" data-k="gdp">${esc(t('colGdp'))}</button></th><th><button class="link" data-k="e0">${esc(t('colE0'))}</button></th><th><button class="link" data-k="q5">${esc(t('colQ5'))}</button></th></tr></thead>
    <tbody>${sorted.map((r) => `<tr><td>${esc(r.n)}</td><td class="mono">${sharePct(r.share)}</td><td class="mono">${Math.round(r.births).toLocaleString(locale())}</td><td class="mono">${moneyUsd(r.gdp)}</td><td class="mono">${opt(r.e0, 1)}</td><td class="mono">${opt(r.q5, 0)}</td></tr>`).join('')}</tbody></table></div>
    <p class="mono cap">${esc(t('oddsCaption', { total: fmtThousands(rows.reduce((a, r) => a + r.births, 0)) }))} · ${esc(t('wdiCite'))}</p>
    <div class="row"><button class="primary" id="tbl-close">${esc(t('close'))}</button></div>`;
    dlg.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => b.addEventListener('click', () => { key = b.dataset.k as typeof key; draw(); }));
    dlg.querySelector('#tbl-close')!.addEventListener('click', () => dlg.close());
  };
  draw();
  if (!wppLoaded()) void loadWpp().then(() => { if (dlg.open) draw(); }).catch(() => undefined);
  dlg.addEventListener('close', () => dlg.remove());
  root.appendChild(dlg); dlg.showModal();
}

function submitHome(): void {
  const f = root.querySelector('#f') as HTMLFormElement;
  const fd = new FormData(f);
  const errs: string[] = [];
  let seed = String(fd.get('seed') ?? '').trim();
  if (seed && !SEED_RE.test(seed)) errs.push(t('seedBad') + t('seedHint'));
  (root.querySelector('#errs') as HTMLElement).innerHTML = errs.map((x) => `<li>${esc(x)}</li>`).join('');
  if (errs.length) { (root.querySelector('.advanced') as HTMLDetailsElement).open = true; return; }
  if (!seed) seed = seedFromBytes(crypto.getRandomValues(new Uint8Array(10)));
  const era = resolveEra(home.era, home.year, crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32);
  const pick = String(fd.get('country') ?? '');
  const byPop = pick === POP; const iso = byPop ? '' : pick;
  const constraints = iso ? { country: { kind: 'fixed' as const, value: iso }, sex: { kind: 'random' as const }, quintile: { kind: 'random' as const }, urban: { kind: 'random' as const } } : undefined;
  void birth({ seed, era, nowYear: NOW_YEAR, engineVersion: ENGINE_VERSION, occ: true, l2: true, hr: true, sportsFrom: 0, ...(constraints ? { constraints } : {}), ...(byPop ? { by: 'pop' as const } : {}) }, home.pace, true);
}

// v0.20.0 (item 5 P1, A1): daily theme — same seed and birth year for everyone on a UTC day; never a crisis (year, birthplace)
const dailyCfg = (seed: string, year: number): LifeConfig => ({ seed, era: { kind: 'past', year }, nowYear: NOW_YEAR, engineVersion: ENGINE_VERSION, occ: true, l2: true, hr: true, sportsFrom: 0 });
function dailyToday(): { day: string; seed: string; year: number } {
  const day = utcDay(new Date()), seed = dailySeed(day);
  return pickDaily(day, index.birthYears[0], NOW_YEAR - 1, (y) => { const b = drawBirth(index, dailyCfg(seed, y)); return 'infeasible' in b ? null : b.iso; });
}
function dailyCard(dt: { day: string; seed: string; year: number }, lives: PastLife[]): string {
  const done = lives.find((l) => l.seed === dt.seed);
  return `<section class="card daily" id="daily" data-seed="${esc(dt.seed)}" data-year="${dt.year}" aria-labelledby="daily-h"><h2 id="daily-h" class="small">${esc(t('dailyTitle'))} · <span class="mono">${esc(dt.day)}</span></h2>
<p class="small">${esc(t('dailyBody', { day: dt.day, year: dt.year }))}</p>${done ? `<p class="small" id="daily-done">${esc(t('dailyDone', { n: done.age }))}</p>` : ''}
<button class="ghost" id="daily-go">${esc(t(done ? 'dailyAgain' : 'dailyGo'))}</button></section>`;
}

// v0.16.0 (item 3): one-time content notice + official help lines (sources checked 2026-11-21, see logic/help.ts)
const K_NOTICE = 'epochs.notice.v1';
function noticeSeen(): boolean { try { return localStorage.getItem(K_NOTICE) === '1'; } catch { return false; } }
function markNoticeSeen(): void { try { localStorage.setItem(K_NOTICE, '1'); } catch { /* storage off: shows again next visit */ } }
function openHelp(): void {
  const opener = document.activeElement as HTMLElement | null;
  document.querySelector('#help-page')?.remove();
  const l = getLang();
  const dlg = document.createElement('dialog');
  dlg.id = 'help-page'; dlg.className = 'help-page card'; dlg.setAttribute('aria-labelledby', 'help-h');
  dlg.innerHTML = `<h2 id="help-h" class="serif">${esc(t('helpTitle'))}</h2><p class="small">${esc(t('helpIntro'))}</p>
<ul class="help-list">${helpOrder(l).map((h) => `<li class="help-item"><b>${esc(h.name[l])}</b> <a class="help-tel mono" href="tel:${h.tel.replace(/[^\d+]/g, '')}">${esc(h.tel)}</a><br><span class="muted small">${esc(h.note[l])} · <a class="help-src" href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">${esc(t('helpChecked', { d: h.checked }))}</a></span></li>`).join('')}</ul>
<p class="muted small">${esc(t('helpNone'))}</p><button id="back" class="ghost">${esc(t('back'))}</button>`;
  document.body.append(dlg);
  const close = (): void => { dlg.close(); dlg.remove(); if (opener?.isConnected) opener.focus(); };
  dlg.querySelector('#back')!.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.showModal();
  (dlg.querySelector('#back') as HTMLElement).focus();
}

// v0.22.0 (item 5 P1, C1): local memorial hall — past lives as stones; epitaphs only in this browser's localStorage
const epitaph = { get: (id: string) => cleanEpitaph(pref.get(epitaphKey(APP.storagePrefix, id)) ?? ''),
  set: (id: string, v: string) => { const k = epitaphKey(APP.storagePrefix, id); const c = cleanEpitaph(v); try { if (c) localStorage.setItem(k, c); else localStorage.removeItem(k); } catch { /* storage off */ } return c; } };
function hall(): void {
  navGen++; // any pending action from home is now stale
  const lives = pastLives();
  const biographies = lives.map(memorialBiography);
  view(`${header()}
<section class="hall-page" id="hall"><h1 tabindex="-1" class="serif">${esc(t('hallTitle'))}</h1>
<p class="small" id="hall-local">${esc(t('hallIntro'))}</p>
${lives.length ? `<ol class="hall">${lives.map((l, i) => { const ep = epitaph.get(l.id); return `<li class="stone card" data-id="${esc(l.id)}">
  <h2 class="serif stone-name">${esc(pastName(l))}</h2>
  <p class="mono small">${l.year}–${l.at} · ${esc(t('years', { n: l.age }))} · ${esc(money(l.netWorth, l.iso))}</p>
  <p class="epitaph serif${ep ? '' : ' muted'}">${esc(ep || t('hallNoEpitaph'))}</p>
  <label class="block small">${esc(t('epitaphLabel', { n: EPITAPH_MAX }))}<input class="ep-input" maxlength="${EPITAPH_MAX}" value="${esc(ep)}" autocomplete="off"></label>
  <div class="row"><button class="ghost ep-save">${esc(t('epitaphSave'))}</button><button class="link hall-reopen" data-i="${i}" ${l.cfg ? '' : 'disabled'}>${esc(t('hallReopen'))}</button></div>${biographies[i] ? `<button class="ghost hall-biography" data-i="${i}" aria-expanded="false" aria-controls="hall-bio-${i}">${esc(t('aiBioHallView'))}</button><p class="hall-biography-text small" id="hall-bio-${i}" lang="zh-TW" hidden></p>` : ''}</li>`; }).join('')}</ol>` : `<p class="muted">${esc(t('noPast'))}</p>`}
<button id="back" class="ghost">${esc(t('back'))}</button></section>`);
  on('#back', intro);
  root.querySelectorAll<HTMLLIElement>('.stone').forEach((li) => {
    const id = li.dataset.id!, out = li.querySelector('.epitaph') as HTMLElement, inp = li.querySelector('.ep-input') as HTMLInputElement;
    li.querySelector('.ep-save')!.addEventListener('click', () => { const c = epitaph.set(id, inp.value); inp.value = c; out.textContent = c || t('hallNoEpitaph'); out.classList.toggle('muted', !c); });
  });
  root.querySelectorAll<HTMLButtonElement>('.hall-biography').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.i), text = biographies[i];
    const out = root.querySelector<HTMLElement>('#hall-bio-' + i);
    if (!out || !text) return;
    const opening = out.hidden;
    out.textContent = text; out.hidden = !opening;
    b.setAttribute('aria-expanded', String(opening));
    b.textContent = t(opening ? 'aiBioHallHide' : 'aiBioHallView');
  }));
  root.querySelectorAll<HTMLButtonElement>('.hall-reopen').forEach((b) => b.addEventListener('click', () => { const l = lives[Number(b.dataset.i)]; if (l) void reopen(l); }));
}

function about(): void {
  navGen++; // any pending action from home is now stale
  view(`${header()}
<section class="card"><h1 tabindex="-1">${esc(t('aboutTitle'))}</h1>
<p>${esc(t('aboutBody'))}</p>
<p>${esc(t('aboutData'))}</p>
<p id="markets-sources">${esc(t('aboutMarkets'))}</p>
<p id="markets-sources-2">${esc(t('aboutMarkets2'))}</p>
<p id="m5-sources">${esc(t('aboutM5'))}</p>
<p id="l1-sources">${esc(t('aboutL1'))}</p>
<p id="l2-sources">${esc(t('aboutL2'))}</p>
<p id="twd-source">${esc(t('aboutTwd'))}</p>
<p id="daily-source">${esc(t('dailySource', { n: CRISES.length, d: '2026-11-21' }))}</p>
${BTC_FUTURE_DAMPENED ? `<p id="btc-future-about">${esc(t('aboutBtcFuture'))}</p>` : ''}
<p>${esc(t('aboutOffline'))}</p>
<p class="muted">${esc(t('money'))} ${esc(t('estNote'))}</p>
<p class="muted" id="about-ver">v${esc(APP_VERSION)} · engine ${ENGINE_VERSION} · data ${esc(index.dataVersion)}</p>
<button id="back">${esc(t('back'))}</button></section>`);
  on('#back', intro);
}

// ---------- roll (B1) + birth record (B2, B5)
function yearShare(iso: string, year: number, pop = false): { p: number; one: number } {
  const o = birthShares(index, year, year, Infinity, weightFor(pop)); const r = o.rows.find((x) => x.iso === iso);
  const p = r ? r.share : 0; return { p, one: p > 0 ? Math.round(1 / p) : 0 };
}
async function rollAnim(year: number, iso: string, pop = false): Promise<void> {
  const o = birthShares(index, year, year, 40, weightFor(pop));
  const seq = rollSequence(o.rows, iso, () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32);
  const iv = rollIntervals();
  view(`<section class="roll" aria-live="polite"><p class="mono cap">${esc(t('rollCaption'))}</p><h1 tabindex="-1" class="serif roll-name" id="roll-name">&nbsp;</h1><p class="mono" id="roll-p">&nbsp;</p></section>`);
  const el = root.querySelector('#roll-name') as HTMLElement, pe = root.querySelector('#roll-p') as HTMLElement;
  if (reduceMotion()) { el.textContent = nameOf(iso); return; }
  for (let i = 0; i < seq.length; i++) {
    el.textContent = nameOf(seq[i]!);
    await new Promise((r) => setTimeout(r, iv[i]));
  }
  pe.textContent = t('rollProb', { p: sharePct(yearShare(iso, year, pop).p) });
  await new Promise((r) => setTimeout(r, 450));
}

async function birth(cfg: LifeConfig, paceMin: 30 | 60 | 90, animate = false): Promise<void> {
  const act = beginAction(); if (!act) return; // cfg/paceMin were captured at the click; one slow action at a time
  return birthLoaded(cfg, paceMin, animate, act)
    .catch(() => { if (actionCurrent(act)) showLoadError(); }) // stay put, button re-enabled below: click again to retry
    .finally(() => endAction(act));
}
async function birthLoaded(cfg: LifeConfig, paceMin: 30 | 60 | 90, animate: boolean, act: { gen: number }): Promise<void> {
  await loadFinance(); // full prerequisites (markets + housing + WPP, incl. by:'pop') before any simulation
  if (!actionCurrent(act)) return; // navigated away while waiting: do not simulate or navigate
  const b = drawBirth(index, cfg, undefined, wppLoaded());
  if ('infeasible' in b) { alert(b.reason); return; }
  await preloadDemography(b.iso);
  if (!actionCurrent(act)) return;
  const s = newLife(bundle(), cfg);
  if ('infeasible' in s) { alert(s.reason); return; }
  setMoneyCountry(s.born.iso);
  if (animate) { await rollAnim(s.born.year, s.born.iso, cfg.by === 'pop'); if (!actionCurrent(act)) return; }
  const tbl = tableFor(bundle(), s);
  const e0 = lifeExpectancy(tbl);
  const demo = bundle().demography(s.born.iso);
  const q5 = demo.q5.T[Math.min(Math.max(s.born.year - demo.from, 0), demo.q5.T.length - 1)]!;
  const est = (k: string) => (s.born.estimated.includes(k) ? ` <span class="badge">${esc(t('est'))}</span>` : '');
  const yearSec = yearSecFor(s, paceMin);
  const ys = yearShare(s.born.iso, s.born.year);
  const country = nameOf(s.born.iso);
  const gdp = seriesAt(bundle().country(s.born.iso).series.gdpPcPpp, s.born.year).v;
  const originKey = birthOriginKey(cfg); // v0.24.0: only on a random start
  const dots = '●'.repeat(s.born.quintile) + '○'.repeat(5 - s.born.quintile);
  view(`<div class="cert-page">
<h1 tabindex="-1" class="sr-only">${esc(t('birthTitle'))}</h1>
<article class="cert" id="cert">
  <header class="band"><span class="serif">${esc(t('certTitle'))}</span><span class="mono">${esc(t('certNo', { no: registryNo(s.born.iso, s.born.year, s.seed) }))}</span></header>
  <div class="cert-body">
    <p class="mono lbl">${esc(t('f_name'))}</p>
    <p class="cert-name serif" id="b-name">${esc(pn(s.name.full))}</p>
    <p class="story">${esc(t('certStory', { year: s.born.year, country, place: t(s.born.urban ? 'urban' : 'rural'), sex: t(s.born.sex === 'M' ? 'boy' : 'girl'), q: t(`q${s.born.quintile}` as 'q1'), sib: s.family.siblings.length ? t('certSib', { n: s.family.siblings.length }) : t('certOnly') }))}</p>
    <p class="pace small">${esc(t('certPace', { min: paceMin, sec: yearSec.toFixed(0) }))}</p>
    <dl class="grid">
      <div><dt>${esc(t('f_sex'))}</dt><dd>${esc(t(s.born.sex === 'M' ? 'male' : 'female'))}</dd></div>
      <div><dt>${esc(t('f_country'))}</dt><dd id="b-country" dir="auto">${esc(country)} <small class="mono">${s.born.iso}</small></dd></div>
      <div><dt>${esc(t('f_place'))}</dt><dd>${esc(t(s.born.urban ? 'urban' : 'rural'))}${est('urban')}</dd></div>
      <div><dt>${esc(t('f_parents'))}</dt><dd>${esc(t('parentsAges', { ma: s.born.year - s.family.mother.born, fa: s.born.year - s.family.father.born }))}</dd></div>
      <div><dt>${esc(t('f_quintile'))}</dt><dd><span class="dots" aria-hidden="true">${dots}</span> ${esc(t('quintileOf', { q: s.born.quintile }))}</dd></div>
      <div><dt>${esc(t('familyLabel'))}</dt><dd id="b-family">${esc(t('familyLine', { father: pn(s.family.father.name), fa: s.born.year - s.family.father.born, mother: pn(s.family.mother.name), ma: s.born.year - s.family.mother.born }))}<br>${esc(s.family.siblings.length ? t('siblingsLine', { n: s.family.siblings.length, names: s.family.siblings.map((x) => pn(x.name)).join('、') }) : t('siblingsNone'))}</dd></div>
      <div><dt>${esc(t('f_e0'))}</dt><dd>${esc(t('years', { n: e0.toFixed(1) }))}${est('lifeTable')}</dd></div>
      <div><dt>${esc(t('f_q5'))}</dt><dd>${(q5 * 100).toFixed(1)}%</dd></div>
      <div><dt>${esc(t('f_gdp'))}</dt><dd>${esc(moneyUsd(gdp))}</dd></div>
    </dl>
    <p class="odds-line">${esc(t('certOdds', { p: sharePct(ys.p), country, n: ys.one.toLocaleString(locale()) }))}</p>
    ${originKey ? `<p class="pace small" id="b-origin">${esc(t(originKey))}</p>` : ''}
    <p class="mono cap">${esc(t('oddsCaption', { total: fmtThousands(birthShares(index, s.born.year, s.born.year).total) }))} · ${esc(t('seedWord'))} <code id="seed">${esc(s.seed)}</code></p>
  </div>
  <footer class="cert-foot"><button class="ghost" id="back" aria-label="${esc(t('home'))}">${esc(t('homeBack'))}</button><button class="ghost" id="reroll">${esc(t('reroll'))}</button><button class="ghost" id="share-birth">${esc(t('shareBirth'))}</button><button class="cta" id="begin">${esc(t('startThis'))} <span aria-hidden="true">→</span></button></footer>
</article></div>`);
  on('#back', intro);
  on('#reroll', () => { void birth({ ...cfg, seed: seedFromBytes(crypto.getRandomValues(new Uint8Array(10))) }, paceMin); });
  on('#share-birth', () => shareSheet({ app: APP.title, title: t('certTitle'), name: pn(s.name.full), span: String(s.born.year), country, cause: t('certOdds', { p: sharePct(ys.p), country, n: ys.one.toLocaleString(locale()) }).split('，')[0]!, facts: [t('f_e0') + ' ' + t('years', { n: e0.toFixed(1) }), t('f_quintile') + ' ' + t('quintileOf', { q: s.born.quintile }), t('f_gdp') + ' ' + moneyUsd(gdp)], map: [], e0, text: `${pn(s.name.full)} · ${country} · ${s.born.year} — ${APP.title}` }));
  on('#begin', () => startLife(s, cfg, paceMin, savedSpeed()));
  stageReveal(savedSpeed());
}
/** reveal the birth card field by field at a pace that follows the speed setting; a click or key shows everything */
function stageReveal(speed: number): void {
  const cert = root.querySelector('#cert') as HTMLElement | null; if (!cert || reduceMotion()) return;
  const items = [...cert.querySelectorAll<HTMLElement>('#b-name, .story, .pace, .grid > div, .odds-line, .cert-body > .cap')];
  items.forEach((el) => el.classList.add('stage-hide'));
  cert.dataset.reveal = 'running';
  const timers: number[] = [];
  const all = () => { timers.forEach(clearTimeout); items.forEach((el) => el.classList.remove('stage-hide')); cert.dataset.reveal = 'done'; document.removeEventListener('keydown', all); };
  const step = revealStepMs(speed);
  items.forEach((el, i) => timers.push(window.setTimeout(() => { el.classList.remove('stage-hide'); if (i === items.length - 1) all(); }, 250 + i * step)));
  cert.addEventListener('click', all, { once: true }); document.addEventListener('keydown', all, { once: true });
}
const savedSpeed = (): Speed => { const v = Number(pref.get(K_SPEED)); return (SPEEDS as readonly number[]).includes(v) ? (v as Speed) : 1; };
function yearSecFor(s: LifeState, paceMin: number): number {
  const e0 = Math.max(lifeExpectancy(tableFor(bundle(), s)), 60);
  return Math.min(Math.max((paceMin * 60) / e0, PARAMS.minYearSec.value), PARAMS.maxYearSec.value);
}

// ---------- play (P1–P4, P6, P7, P10, P11, P13, P16)
function startLife(s: LifeState, cfg: LifeConfig, paceMin: 30 | 60 | 90, speed: Speed): void {
  userPaused = false; setMoneyCountry(s.born.iso);
  run = { s, cfg, paceMin, speed, paused: false, acc: 0, yearSec: yearSecFor(s, paceMin), raf: 0, last: performance.now(), skipping: false };
  logAll = false; starred.clear(); sceneKey = '';
  peers = []; void loadPeers(s);
  lifeView();
  persist();
  showAutoJob();
  loop();
}

function lifeView(): void {
  const r = run!;
  nudged = new Set();
  view(`<header class="topbar" id="topbar">
  <div class="tb-left"><span class="tb-mark serif">${esc(APP.name)}</span><span class="tb-who"><span class="tb-age serif" id="age"></span><span class="tb-name" id="tb-name"></span></span>
    <div class="tb-meta"><span class="mono small" id="cal"></span><span class="tb-prog" aria-hidden="true"><i id="yprog"></i></span></div></div>
  <div class="tb-right" role="toolbar" aria-label="${esc(t('speed'))}">
    <button id="pause" class="pill">${esc(t('pause'))}</button>
    <span class="tb-speeds">${SPEEDS.map((x) => `<button class="pill spd" data-speed="${x}" aria-pressed="${x === r.speed}">${x}×</button>`).join('')}</span>
    <div class="tb-compact" role="group" aria-label="${esc(t('speedAuto'))}">
      <button class="pill tb-cur" id="spd-cycle" aria-label="${esc(t('speed'))}">${r.speed}×</button>
      <button class="pill" id="auto" aria-pressed="${autoOn()}">${esc(t('autoLabel'))}</button>
    </div>
    <button class="pill" id="skip-dec">${esc(t('skipDecision'))} »</button>
    ${musicBtn()}<div class="menu-wrap"><button class="pill" id="more" aria-haspopup="true" aria-expanded="false" aria-label="${esc(t('moreMenu'))}">⋯</button>
      <div class="menu" id="menu" hidden><button id="skip">${esc(t('skip'))}</button><button id="auto-m">${esc(t('autoLabel'))}</button><button id="auto-plan-m">${esc(t('autoLifeTitle'))}</button><button id="skip-dec-m">${esc(t('skipDecision'))}</button><button id="journal-m">${esc(t('journal'))}</button><button id="tree-m">${esc(t('familyTree'))}</button>${themeBtn()}${musicBtn()}${sfxBtn()}${wakeSetting()}<button id="leave">${esc(t('leave'))}</button>${langPicker()}</div></div>
  </div>
</header>
<div class="scene-banner" id="scene"></div>
<div class="play">
  <h1 tabindex="-1" class="sr-only">${esc(t('age'))}</h1>
  <aside class="col-left">
    <article class="idcard card" id="idcard"></article>
    <section class="card status"><h2 class="serif">${esc(t('statusTitle'))} <small class="mono">0–100</small><small class="smart-start-note" id="smart-start-note" hidden></small></h2>
      <div id="stats" class="stats"></div>
      <details class="explain"><summary>${esc(t('statsExplain'))}</summary><p class="small">${esc(t('statsExplainBody'))}</p></details>
      <p class="status-line"><span id="status" class="pill-s"></span> <span class="muted small" id="where"></span> <span class="sr-only" id="who"></span></p>
      <div class="money"><div><span class="muted">${esc(t('cash'))}</span><strong id="cash"></strong></div><div><span class="muted">${esc(t('liquid'))}</span><strong id="liq"></strong></div><div><span class="muted">${esc(t('invested'))}</span><strong id="inv"></strong></div><div><span class="muted">${esc(t('houseEq'))}</span><strong id="heq"></strong></div><div id="rental-summary" hidden><span class="muted">${esc(t('rentalEquity'))}</span><strong id="rental-summary-equity"></strong></div><div><span class="muted">${esc(t('debt'))}</span><strong id="debt"></strong></div><div><span class="muted">${esc(t('income'))}</span><strong id="inc"></strong></div></div>
    </section>
  </aside>
  <main class="col-mid">
    <section id="panel" class="panel card" hidden></section>
    <section class="card focuscard" id="focuscard" hidden><h2 class="serif">${esc(t('focusTitle'))} <small class="muted">${esc(t('focusNote'))}</small></h2><div class="focus-pills" id="focus-pills" role="radiogroup" aria-label="${esc(t('focusTitle'))}"></div><p class="small muted fc-feedback" id="fc-feedback" hidden></p></section>
    <section class="card spendcard" id="spendcard" hidden><button id="spend" class="primary wide spend-entry"></button><p class="muted small" id="spend-hint" hidden></p>
      <div class="fin-btns" id="fin-btns"><button id="invest" class="ghost">${esc(t('investBtn'))}</button><button id="house" class="ghost">${esc(t('houseBtn'))}</button><button id="loan" class="ghost">${esc(t('loanBtn'))}</button><button id="annuity" class="ghost">${esc(t('annuityBtn'))}</button></div></section>
    <section class="card logcard"><h2 class="serif">${esc(t('log'))}</h2><ol id="log" class="log" aria-live="polite"${contentLangAttr()}></ol>${!contentTranslated() ? `<p class="muted small content-note">${esc(t('contentNote'))}</p>` : ''}<button class="ghost small" id="log-more" hidden></button></section>
  </main>
  <aside class="col-right">
    <section class="card"><h2 class="serif">${esc(t('famTitle'))}</h2><dl id="family" class="fam"></dl></section>
    <section class="card"><h2 class="serif">${esc(t('peersTitle'))} <small class="mono">${esc(t('peersNote'))}</small></h2><ul id="peers" class="peers"><li class="muted small">${esc(t('peersLoading'))}</li></ul></section>
    <section class="card"><h2 class="serif">${esc(t('mapTitle'))} <small class="mono">${esc(t('mapNote'))}</small></h2><div id="lifemap" class="lifemap" role="img" aria-label="${esc(t('mapTitle'))}"></div></section>
  </aside>
</div>
<section id="choice" class="choice modal" hidden role="dialog"${contentLangAttr()}></section>
<div id="restore-bar" class="restore" hidden><button class="cta small" id="restore">${esc(t('restore'))}</button></div>
<div id="toast" class="toast" role="status" hidden></div>
<div id="toasts" class="toasts" aria-live="polite"${contentLangAttr()}></div>`, '#pause');
  on('#pause', togglePause);
  root.querySelectorAll<HTMLButtonElement>('.spd').forEach((b) => b.addEventListener('click', () => setSpeed(Number(b.dataset.speed) as Speed)));
  on('#spd-cycle', () => setSpeed(SPEEDS[(SPEEDS.indexOf(r.speed) + 1) % SPEEDS.length]!));
  const skipDec = () => { closeMenu(); r.skipping = true; r.paused = false; r.last = performance.now(); syncPause(); };
  on('#skip-dec', skipDec); on('#skip-dec-m', skipDec);
  const syncAutoButtons = () => {
    const pressed = String(autoOn());
    root.querySelector<HTMLElement>('#auto')?.setAttribute('aria-pressed', pressed);
    root.querySelector<HTMLElement>('#auto-m')?.setAttribute('aria-pressed', pressed);
  };
  const toggleAuto = () => {
    const nextOn = !autoOn();
    pref.set(K_AUTO, nextOn ? '1' : '0');
    syncAutoButtons();
    if (run && !run.s.death) {
      const settings = lifestyleAt(run.s.actions, run.s.age);
      if (nextOn && settings.autoPlan !== 'on') decide({ t: 'life', age: run.s.age, key: 'autoPlan', value: 'on' });
      else if (!nextOn && settings.autoPlan === 'on') decide({ t: 'life', age: run.s.age, key: 'autoPlan', value: 'off' });
    }
    syncWake(); closeMenu();
  };
  on('#auto', toggleAuto); on('#auto-m', toggleAuto);
  on('#auto-plan-m', () => { closeMenu(); autoPlanSheet(); });
  on('#more', () => { const m = root.querySelector('#menu') as HTMLElement; m.hidden = !m.hidden; (root.querySelector('#more') as HTMLElement).setAttribute('aria-expanded', String(!m.hidden)); });
  on('#skip', () => {
    closeMenu(); hideChoice();
    while (!r.s.death && !r.s.autoJob) advanceRun(r);
    persist();
    if (r.s.death) death(true);
    else { renderLife(true); showAutoJob(); }
  });
  on('#journal-m', () => { closeMenu(); journalSheet(); });
  on('#tree-m', () => { closeMenu(); treeSheet(); });
  on('#leave', () => { closeMenu(); persist(); cancelAnimationFrame(r.raf); run = null; intro(); });
  on('#invest', () => investPanel());
  on('#spend', () => spendSheet());
  on('#house', () => housePanel());
  on('#loan', () => loanPanel(false));
  on('#annuity', () => annuityPanel());
  on('#log-more', () => { logAll = !logAll; renderLog(); });
  on('#restore', () => {
    const box = root.querySelector<HTMLElement>('#choice');
    const bar = root.querySelector<HTMLElement>('#restore-bar');
    if (!box || box.hidden || !bar) return;
    bar.hidden = true; box.classList.remove('min'); activateChoice(box);
  });
  renderLife(true);
}
const closeMenu = () => {
  const m = root.querySelector<HTMLElement>('#menu');
  if (!m) return;
  m.hidden = true;
  root.querySelector('#more')?.setAttribute('aria-expanded', 'false');
};

/** Annual diagnoses are historical; next review uses the current control state. */
function rentalDiagnostics(s: LifeState): string {
  const state = readAutoRentalState(s);
  if (!state.optedIn) return '';
  const f = AUTO_RENTAL_YEAR_END_FLAGS;
  const reason = String(s.flags[f.diagReason] ?? '');
  const action = s.flags[f.diagAction];
  const labels: Record<string, Parameters<typeof t>[0]> = {
    ok: 'arReasonRoll', sell: 'arSold', liquidityOk: 'arHeld', optedOut: 'arPaused', paused: 'arPaused',
    manualLocked: 'arManual', noPreference: 'arNone', invalidData: 'arReasonData', quote: 'arReasonData',
    sameAgeTrade: 'arReasonTrade', cooldown: 'arReasonWait', outsideReviewWindow: 'arReasonWait',
    age: 'arReasonAge', eligibility: 'arReasonAge', credit: 'arReasonCredit', netWorth: 'arReasonFinancial',
    cashflow: 'arReasonFinancial', dsr: 'arReasonFinancial', cashReserve: 'arReasonCash',
    preferenceRoll: 'arReasonRoll', noPositiveProceeds: 'arReasonLoss', alreadyForeclosed: 'arReasonClosed',
  };
  const decision = action === 'buy' ? 'arBought' : action === 'sell' ? 'arSold' : labels[reason];
  const saleAges = s.events.filter(e => ['rentalSold', 'autoRentalSell', 'rentalForeclosure'].includes(e.id)).map(e => e.age);
  const lastSaleAge = saleAges.length ? Math.max(...saleAges) : undefined;
  const next = nextFutureRentalReviewAge({
    age: lastSaleAge === s.age ? s.age : s.age - 1,
    retireAge: pensionFor(bundle().hp, s.cur, s.born.sex).age,
    reviewOffset: state.reviewOffset, ...(lastSaleAge !== undefined ? { lastSaleAge } : {}),
  });
  const target = Number(s.flags[f.diagReserveTarget] ?? 0);
  const withheld = Number(s.flags[f.diagReserveWithheld] ?? 0);
  return `<div class="ar-diagnostics">
    ${decision ? `<p class="muted small">${esc(t('arDecision'))}${getLang() === 'zh-TW' || getLang() === 'ja' ? '：' : ': '}${esc(t(decision))}</p>` : ''}
    ${!s.rental && state.mode === 'auto' && state.preference !== 'none' ? `<p class="muted small">${esc(next === null ? t('arNoWindow') : t('arNext', { age: next }))}</p>` : ''}
    ${state.mode === 'auto' && target > 0 ? `<dl class="rental-facts"><dt>${esc(t('arFloor'))}</dt><dd>${esc(money(target))}</dd><dt>${esc(t('liquid'))}</dt><dd>${esc(money(s.econ.cash))}</dd><dt>${esc(t('arWithheld'))}</dt><dd>${esc(money(withheld))}</dd></dl><p class="muted small">${esc(t('arCashNote'))}</p>` : ''}
  </div>`;
}

/** Same rental control in both annual settings and property panel; all changes replay as life actions. */
function drawRentalControls(container: HTMLElement, r: Run, refresh: () => void): void {
  const state = readAutoRentalState(r.s);
  const modeLabel = { off: state.optedIn ? 'arPaused' : 'arOff', paused: 'arPaused', manual: 'arManual', auto: 'arAuto' } as const;
  const labels = { none: 'arNone', opportunity: 'arOpportunity', property: 'arProperty' } as const;
  container.innerHTML = `<h3>${esc(t('arTitle'))}</h3>
    <p class="rental-status" role="status"><strong>${esc(t(modeLabel[state.mode]))}</strong> · ${esc(t('arHolding', { count: r.s.rental ? 1 : 0 }))}</p>
    <p class="muted small" id="ar-intro">${esc(t(state.optedIn ? 'arContractNote' : 'arIntro'))}</p>
    ${state.lockedByPlayer && !r.s.rental ? `<p class="muted small">${esc(t('arManualEmpty'))}</p>` : ''}
    <label class="ar-toggle"><input id="ar-enable" type="checkbox" aria-describedby="ar-intro"${state.moduleEnabled ? ' checked' : ''}> ${esc(t('arEnable'))}</label>
    ${state.optedIn ? `<label class="rental-method"><span>${esc(t('arPreference'))}</span><select id="ar-preference">${Object.entries(labels).map(([v,label]) => `<option value="${v}"${state.preference === v ? ' selected' : ''}>${esc(t(label))}</option>`).join('')}</select></label>
      ${state.preference === 'none' && !r.s.rental ? `<p class="muted small">${esc(t('arNoInterest'))}</p>` : ''}
      <div class="row"><button class="ghost" id="ar-control">${esc(t(state.lockedByPlayer ? 'arHandBack' : 'arTakeOver'))}</button></div>` : ''}`;
  container.insertAdjacentHTML('beforeend', rentalDiagnostics(r.s));
  const dispatch = (key: string, value: string, focus: string) => {
    if (run !== r || r.s.death) return;
    decide({ t: 'life', age: r.s.age, key, value });
    refresh();
    container.ownerDocument.getElementById(focus)?.focus();
  };
  const enable = container.querySelector<HTMLInputElement>('#ar-enable')!;
  enable.addEventListener('change', () => dispatch(state.optedIn ? AUTO_RENTAL_LIFE_KEYS.module : AUTO_RENTAL_LIFE_KEYS.optIn,
    state.optedIn ? (enable.checked ? 'on' : 'off') : AUTO_RENTAL_OPT_IN_VALUE, 'ar-enable'));
  container.querySelector<HTMLSelectElement>('#ar-preference')?.addEventListener('change', (e) => {
    dispatch(AUTO_RENTAL_LIFE_KEYS.preference, (e.currentTarget as HTMLSelectElement).value, 'ar-preference');
  });
  container.querySelector('#ar-control')?.addEventListener('click', () => {
    dispatch(state.lockedByPlayer ? AUTO_RENTAL_LIFE_KEYS.handBack : AUTO_RENTAL_LIFE_KEYS.manualLock, 'on', 'ar-control');
  });
}

/** Integrated auto-mode settings: auto-choice + contextual annual planning modules. */
function autoPlanSheet(): void {
  const r = run;
  if (!r || document.querySelector('dialog[open]')) return;
  const wasPaused = r.paused;
  r.paused = true; syncPause();
  const d = document.createElement('dialog');
  d.id = 'auto-plan-sheet'; d.className = 'sheet';
  d.setAttribute('aria-labelledby', 'auto-plan-title');
  const modules = [
    ['autoInvest', 'autoLifeInvest'],
    ['autoHouse', 'autoLifeHouse'],
    ['autoLifestyle', 'autoLifeRoutine'],
    ['autoCareer', 'autoLifeCareer'],
    ['autoJobAuto', 'autoLifeJobAuto'],
  ] as const;
  d.innerHTML = `<h2 id="auto-plan-title">${esc(t('autoLifeTitle'))}</h2>
    <p class="muted">${esc(t('autoLifeNote'))}</p>
    <div><label><input id="ap-autoChoice" type="checkbox"> ${esc(t('autoLifeChoice'))}</label></div>
    <div><label><input id="ap-autoPlan" type="checkbox"> ${esc(t('autoLifeEnable'))}</label></div>
    <fieldset aria-label="${esc(t('autoLifeModules'))}">
      ${modules.map(([key, label]) => `<div><label><input id="ap-${key}" type="checkbox"> ${esc(t(label))}</label></div>`).join('')}
      <p id="auto-invest-handback" hidden><button id="auto-invest-return" class="ghost">${esc(t('autoLifeHandback'))}</button></p>
    </fieldset><section class="ar-controls" id="ar-plan"></section><div class="cta-row"><button id="auto-plan-close" class="primary">${esc(t('autoLifeClose'))}</button></div>`;
  const toggles = ['autoPlan', 'autoInvest', 'autoHouse', 'autoLifestyle', 'autoCareer', 'autoJobAuto'] as const;
  const choiceInput = d.querySelector<HTMLInputElement>('#ap-autoChoice')!;
  const update = () => {
    const settings = lifestyleAt(r.s.actions, r.s.age);
    const enabled = settings.autoPlan === 'on';
    choiceInput.checked = autoOn();
    for (const key of toggles) {
      const checked = key === 'autoPlan' ? enabled : key === 'autoJobAuto' ? jobAutoShown(settings[key], autoOn()) : settings[key] !== 'off';
      d.querySelector<HTMLInputElement>('#ap-' + key)!.checked = checked;
    }
    d.querySelector<HTMLFieldSetElement>('fieldset')!.disabled = !enabled;
    d.querySelector<HTMLInputElement>('#ap-autoJobAuto')!.disabled = !enabled || settings.autoCareer === 'off';
    d.querySelector<HTMLElement>('#auto-invest-handback')!.hidden = r.s.flags.autoInvestManual !== true;
    drawRentalControls(d.querySelector<HTMLElement>('#ar-plan')!, r, update);
  };
  choiceInput.addEventListener('change', () => {
    pref.set(K_AUTO, choiceInput.checked ? '1' : '0');
    const pressed = String(autoOn());
    root.querySelector<HTMLElement>('#auto')?.setAttribute('aria-pressed', pressed);
    root.querySelector<HTMLElement>('#auto-m')?.setAttribute('aria-pressed', pressed);
    update();
  });
  for (const key of toggles) {
    const input = d.querySelector<HTMLInputElement>('#ap-' + key)!;
    input.addEventListener('change', () => { decide({ t: 'life', age: r.s.age, key, value: input.checked ? 'on' : 'off' }); update(); });
  }
  d.querySelector('#auto-invest-return')!.addEventListener('click', () => {
    decide({ t: 'life', age: r.s.age, key: 'autoInvestManual', value: 'off' });
    update(); d.querySelector<HTMLInputElement>('#ap-autoInvest')?.focus();
  });
  d.querySelector('#auto-plan-close')!.addEventListener('click', () => d.close());
  d.addEventListener('close', () => {
    d.remove();
    if (run === r) { r.paused = wasPaused; r.last = performance.now(); syncPause(); root.querySelector<HTMLElement>('#more')?.focus(); }
  });
  update(); document.body.append(d); d.showModal();
}

/** A proposal stops play until explicitly answered, including skip-to-end and restored saves. */
function showAutoJob(): boolean {
  const r = run;
  const offer = r?.s.autoJob;
  if (!r || !offer) return false;
  if (document.getElementById('auto-job-sheet')) return true;
  // Issue #43 follow-up: toolbar auto-choice promises an unattended life, and it now also turns on the annual plan,
  // whose career module raises job proposals. While auto-choice is on, answer them with the same deterministic rule as
  // autoJobAuto instead of pausing on the sheet, unless the player explicitly switched full-auto job handling off.
  // With auto-choice off (explicit annual-plan opt-in), the proposal still waits for the player.
  const jobAutoSetting = lifestyleAt(r.s.actions, r.s.age).autoJobAuto;
  if (autoOn() && jobAutoSetting !== 'off') {
    const smart = typeof r.s.flags.autoProfileSmart === 'number' ? r.s.flags.autoProfileSmart : r.s.stats.smart;
    const prev = r.s.years[r.s.years.length - 1];
    const accept = decideAutoJobOffer({
      seed: r.s.seed, age: offer.age, offerId: `${offer.occ ?? 'same'}:${Math.round(offer.wage)}`, profile: autoProfile(r.s.seed, smart),
      employed: offer.currentWage > 0, wage: offer.wage, currentWage: offer.currentWage,
      quality: offer.quality, currentQuality: offer.currentQuality,
      cash: r.s.econ.cash, reserve: Math.max(0, (prev?.consumption ?? 0) + (prev?.debtService ?? 0)),
      hasFamily: !!r.s.family.spouse || r.s.family.children.length > 0,
    });
    decide({ t: 'autoJob', age: offer.age, accept });
    return false;
  }
  const wasPaused = r.paused;
  r.paused = true; r.skipping = false; syncPause();
  const d = document.createElement('dialog');
  d.id = 'auto-job-sheet'; d.className = 'sheet';
  d.setAttribute('aria-labelledby', 'auto-job-title');
  d.innerHTML = `<h2 id="auto-job-title">${esc(t('autoLifeJob'))}</h2>
    <p>${esc(offer.occ ? occN(offer.occ) : t('autoLifeSameJob'))}</p>
    <p>${esc(t('autoLifePay', { now: money(offer.currentWage), offer: money(offer.wage) }))}</p>
    <p class="muted">${esc(t('autoLifeQuality', { now: Math.round(offer.currentQuality), offer: Math.round(offer.quality) }))}</p>
    <div class="cta-row"><button id="auto-job-no" class="ghost" autofocus>${esc(t('autoLifeDecline'))}</button>
    <button id="auto-job-yes" class="primary">${esc(t('autoLifeAccept'))}</button></div>`;
  d.addEventListener('cancel', (e) => e.preventDefault());
  const pick = (accept: boolean) => {
    if (run === r) decide({ t: 'autoJob', age: offer.age, accept });
    d.close();
  };
  d.querySelector('#auto-job-yes')!.addEventListener('click', () => pick(true));
  d.querySelector('#auto-job-no')!.addEventListener('click', () => pick(false));
  d.addEventListener('close', () => {
    d.remove();
    if (run === r) { r.paused = wasPaused; r.last = performance.now(); syncPause(); root.querySelector<HTMLElement>('#pause')?.focus(); }
  });
  document.body.append(d); d.showModal();
  return true;
}

function syncPause(): void { const b = root.querySelector('#pause') as HTMLElement | null; if (b && run) b.textContent = t(run.paused ? 'resume' : 'pause'); syncWake(); }
function togglePause(): void { const r = run!; r.paused = !r.paused; userPaused = r.paused; r.skipping = false; r.last = performance.now(); syncPause(); persist(); }
function setSpeed(x: Speed): void {
  const r = run!; r.speed = x; pref.set(K_SPEED, String(x));
  root.querySelectorAll<HTMLElement>('.spd').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === x)));
  const c = root.querySelector('#spd-cycle'); if (c) c.textContent = `${x}×`;
  persist();
}
/** batch 3 #6: milestone toasts (stack of at most 3) with a generated sound cue */
function milestoneToasts(s: LifeState): void {
  const y = s.years.at(-1); const box = root.querySelector('#toasts') as HTMLElement | null; if (!y || !box) return;
  const ms = milestonesIn(y.eventIds); if (!ms.length) return;
  for (const m of ms) {
    const e = [...s.events].reverse().find((x) => x.id === m.id) ?? { id: m.id, age: s.age };
    const el = document.createElement('div'); el.className = `mtoast mt-${m.cue}`;
    el.innerHTML = `<span class="mono small">${esc(t('years', { n: e.age }))}</span> ${esc(evLine(e).replace(/\{\w+\}/g, '').slice(0, 80))}`;
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    window.setTimeout(() => el.remove(), 3500);
  }
  playCue(ms.some((m) => m.cue === 'sad') ? 'sad' : ms.some((m) => m.cue === 'big') ? 'big' : 'joy');
}
function toast(msg: string): void {
  const el = root.querySelector('#toast') as HTMLElement | null; if (!el) return;
  el.textContent = msg; el.hidden = false; setTimeout(() => { if (el.isConnected) el.hidden = true; }, 3500);
}
function onKey(e: KeyboardEvent): void {
  if (!run || run.s.death || (e.target as HTMLElement)?.closest?.('input, select, textarea, dialog')) return;
  const box = root.querySelector<HTMLElement>('#choice');
  const expanded = !!box && !box.hidden && !box.classList.contains('min');
  if (expanded && e.key === 'Tab' && box.contains(document.activeElement)) { keepChoiceFocus(e, box); return; }
  if (e.key !== 'Escape' && (e.target as HTMLElement)?.closest?.('.skin-switch')) return;
  const onButton = !!(e.target as HTMLElement)?.closest?.('button, a');
  if (e.key === 'Escape') {   // batch 3 #8: Esc closes the menu, a panel, a prompt (= "later") or minimises a decision
    const m = root.querySelector<HTMLElement>('#menu');
    if (m && !m.hidden) {
      e.preventDefault();
      const restoreMenuFocus = m.contains(document.activeElement);
      closeMenu();
      if (restoreMenuFocus) root.querySelector<HTMLElement>('#more')?.focus();
      return;
    }
    const pc = root.querySelector('#panel:not([hidden]) #p-cancel') as HTMLElement | null; if (pc) { e.preventDefault(); pc.click(); return; }
    if (expanded) { e.preventDefault(); ((box.querySelector('#nudge-later') ?? box.querySelector('#dec-min')) as HTMLElement | null)?.click(); return; }
  }
  if (e.key === 'Enter' && !onButton && expanded) {   // Enter takes the default choice / "later"
    const def = box.querySelector(`.opt[data-opt="${box.dataset.def ?? ''}"]`) ?? box.querySelector('#nudge-later');
    if (def) { e.preventDefault(); (def as HTMLElement).click(); return; }
  }
  if (box && !box.hidden) { const n = Number(e.key); const opts = box.querySelectorAll<HTMLButtonElement>('.opt'); if (expanded && n >= 1 && n <= opts.length) { e.preventDefault(); opts[n - 1]!.click(); } return; }
  if (!root.querySelector('#panel') || !(root.querySelector('#panel') as HTMLElement).hidden) return;
  const sp = speedForKey(e.key); if (sp) { e.preventDefault(); setSpeed(sp); return; }
  if (e.key === ' ') { e.preventDefault(); togglePause(); }
}

function loop(): void {
  const r = run!;
  r.raf = requestAnimationFrame((now) => {
    syncWake(); // catches panels that pause/resume without syncPause; the controller is edge-triggered.
    const dt = Math.min((now - r.last) / 1000, 1);
    r.last = now;
    // v0.8.1 auto-choice watchdog: overlapping prompts (bridge-loan panel + decision card) could restore each other's paused
    // state and leave an auto life paused with nothing open — resume when nothing is waiting and the player did not pause
    if (r.paused && autoOn() && !userPaused && !r.s.death && (root.querySelector('#choice') as HTMLElement | null)?.hidden !== false
      && (root.querySelector('#panel') as HTMLElement | null)?.hidden !== false && !document.querySelector('dialog[open]') && !root.querySelector('#ending')) { r.paused = false; syncPause(); }
    if (!r.paused) {
      r.acc += (dt * (r.skipping ? SKIP_SPEED : r.speed)) / r.yearSec;
      let steps = 0;
      while (r.acc >= 1 && steps < PARAMS.maxYearsPerFrame.value && !r.s.death) {
        if (pendingOffers(bundle(), r.s).length) { r.acc = Math.min(r.acc, 1); /* v0.7.1: keep the elapsed year so the card costs only its own wait */ if (r.skipping) { r.skipping = false; toast(t('toastDecision')); } const cb = root.querySelector('#choice') as HTMLElement | null; if (cb && !cb.hidden) { r.paused = true; syncPause(); } else showChoice(); break; } // v0.8.1: never re-render an open card every frame (resume while a card is open used to wipe its countdown and clicks)
        advanceRun(r);
        r.acc -= 1; steps++;
        if (!r.skipping) milestoneToasts(r.s);
        if (r.s.autoJob) break;
        if (r.skipping) { const sad = r.s.years.at(-1)!.eventIds.find((id) => TRAGIC_EVENTS.has(id)); if (sad) { r.skipping = false; r.paused = true; userPaused = true; syncPause(); toast(t('toastTragic', { what: eventText(sad, {}).replace(/\{\w+\}/g, '').slice(0, 40) })); break; } }
        if (nudgeDue()) { r.acc = Math.min(r.acc, 1); break; }
      }
      if (steps) { renderLife(false); persist(); }
      if (r.s.death) { death(true); return; }
      if (showAutoJob()) { loop(); return; }
      if (steps && nudgeDue()) { showNudge(); autoDismiss('#nudge-later', '#nudge-title'); }
      if (steps && r.s.econ.cash < 0 && bridgePrompted !== r.s.age) {
        bridgePrompted = r.s.age;
        if (decisionQuote(bundle(), r.s).loan.ok) { loanPanel(true); autoDismiss('#p-cancel', '#bridge-msg'); }
      }
    }
    const yp = root.querySelector('#yprog') as HTMLElement | null; if (yp) yp.style.width = `${Math.min(100, r.acc * 100).toFixed(1)}%`;
    loop();
  });
}

function statusText(s: LifeState): string {
  const y = s.years[s.years.length - 1];
  if (!y || (!y.inLabor && !y.pension && s.age < s.career.studyUntil + 1 && !s.econ.retired)) return y?.studying ? t(y.income > 0 ? 'studyingWork' : 'studying') : t('child');
  if (!y.inLabor) return y.pension > 0 ? t('retiredPension', { amount: money(y.pension) }) : t('retired');
  return t(y.unemployed ? 'unemployed' : 'employed');
}
const skinOf = (s: LifeState) => { const reg = s.family.region; return /africa|ssa/i.test(reg) ? 4 : /south|mena|latam/i.test(reg) ? 2 : /east|se/i.test(reg) ? 1 : 0; };
/** C0: occupation display name in the UI language (zh-TW table name for zh, English otherwise) */
const occN = (id: string | undefined) => occName(id, getLang(), run?.s.born.iso);
const OUTFIT: Record<string, number> = { public: 0, professional: 1, startup: 2, agri: 3, trades: 3, services: 1, special: 1 };
const outfitOf = (s: LifeState) => { const o = s.career.occ ? occById(s.career.occ) : undefined; return o ? OUTFIT[o.group] ?? 3 : s.career.trackSet ? ['stable', 'private', 'startup', 'informal'].indexOf(s.career.track) : 4; };
/** ID-card occupation cell: name · rung, plus the 推估 chip whose tooltip names the provenance */
function jobCell(s: LifeState): string {
  const o = occById(s.career.occ); if (!o) return s.career.trackSet ? esc(t(('track_' + s.career.track) as 'track_private')) : '—';
  const n = o.ladder.length; const r = Math.min(s.career.rung ?? 0, n - 1) + 1;
  return `<span id="id-job" data-occ="${esc(o.id)}">${esc(occN(o.id))}</span>${n > 1 ? ` <small class="mono">${esc(t('occRung', { r, n }))}</small>` : ''}${o.est ? ` <span class="badge occ-est" title="${esc(t('occSrc'))}" tabindex="0">${esc(t('occEst'))}</span>` : ''}${provChip(s)}`;
}
/** L2: conscription row while serving (term is a cited law fact; lottery shares / pay are 推估) */
function serviceRow(s: LifeState): string {
  const left = s.flags.csLeft; if (typeof left !== 'number' || left <= 0) return '';
  return `<dt>${esc(t('f_service'))}</dt><dd id="id-service">${esc(t(s.flags.csAlt ? 'csAltServing' : 'csServing', { months: Number(s.flags.csMonths ?? 0) }))}${s.flags.csEst ? ` <span class="badge occ-est" title="${esc(t('csEstNote'))}" tabindex="0">${esc(t('occEst'))}</span>` : ''}</dd>`;
}
/** L3: health insurance and pension scheme in force (TW/US/JP/KR), labour-market note as tooltip */
function instRow(s: LifeState, cal: number): string {
  if (!INST[s.born.iso] || s.age < 18 || !s.flags.occ) return '';
  const lang = getLang(); const h = instAt(s.born.iso, 'health', cal), p = instAt(s.born.iso, 'pension', cal);
  const nm = (r: typeof h, key: string) => (r ? instName(`${s.born.iso}|${key}|${r.from}`, lang) : '');
  const jp = s.born.iso === 'JPN' && s.flags.jpReg ? ` <span class="badge" id="id-jpreg">${esc(t(s.flags.jpReg === 'n' ? 'jpNonReg' : 'jpReg'))}</span>` : '';
  return `<dt>${esc(t('f_inst'))}</dt><dd id="id-inst" title="${esc(labourNote(s.born.iso, lang))}">${esc([nm(h, 'health'), nm(p, 'pension')].filter(Boolean).join(' · '))}${jp}</dd>`;
}
/** L1 provenance chip: the sex weight in entry odds comes from ILOSTAT (year shown) or, without data, is a 推估 */
function provChip(s: LifeState): string {
  const c = iloCell(s.born.iso, s.born.year + Math.max(s.age, 18));
  return c ? ` <span class="badge occ-src" id="id-job-src" title="${esc(t('occIloSrc', { year: c.y }))}" tabindex="0">${esc(t('occIlo'))}</span>`
    : ` <span class="badge occ-est" id="id-job-src" title="${esc(t('occSexEst'))}" tabindex="0">${esc(t('occEst'))}</span>`;
}
const portraitOf = (s: LifeState, px = 64) => portraitSvg({ age: s.age, sex: s.born.sex, skin: skinOf(s), outfit: outfitOf(s) }, px);

function renderLife(full: boolean): void {
  void full; // the log is re-rendered grouped by age each time
  const r = run!; const s = r.s; setMoneyCountry(s.born.iso);
  const q = (id: string) => root.querySelector('#' + id) as HTMLElement;
  const cal = s.born.year + s.age;
  q('where').textContent = nameOf(s.cur);
  q('who').textContent = pn(s.name.full);
  q('age').textContent = t('years', { n: s.age });
  { const nm = q('tb-name'); if (nm.textContent !== pn(s.name.full)) { nm.textContent = pn(s.name.full); nm.title = pn(s.name.full); } }
  q('cal').textContent = `${t('yearOf', { year: cal })} · ${pn(s.name.full)} · ${t('paceShort', { min: r.paceMin })}`;
  q('status').textContent = statusText(s);
  renderFocus(); renderSpendCard(); renderPeers(); renderScene();
  const [l1, l2] = folioLines(s.name.given ? s.name.full.normalize('NFKD') : 'X', s.born.iso, s.born.year, s.born.sex, s.seed);
  q('idcard').innerHTML = `<header class="band small"><span>${esc(t('idTitle'))} · <span class="mono">${s.cur}</span></span><span class="mono">${cal}</span></header>
    <div class="id-body">${portraitOf(s)}<div><p class="serif id-name">${esc(pn(s.name.full))}</p><dl class="kv">
    <dt>${esc(t('f_sex'))}</dt><dd>${esc(t(s.born.sex === 'M' ? 'male' : 'female'))}</dd>
    <dt>${esc(t('f_born'))}</dt><dd>${esc(nameOf(s.born.iso))} · ${s.born.year}</dd>
    <dt>${esc(t('f_lives'))}</dt><dd>${esc(nameOf(s.cur))} · ${esc(t(s.career.city || s.born.urban ? 'urban' : 'rural'))}</dd>
    <dt>${esc(t('f_quintile'))}</dt><dd class="dots">${'●'.repeat(s.born.quintile)}${'○'.repeat(5 - s.born.quintile)}</dd>
    <dt>${esc(t('f_edu'))}</dt><dd>${esc(t(('edu_' + s.career.plan) as 'edu_none'))}</dd>
    ${s.career.trackSet ? `<dt>${esc(t('f_job'))}</dt><dd>${jobCell(s)}</dd>` : ''}${serviceRow(s)}${instRow(s, cal)}</dl></div></div>
    <p class="folio mono" aria-hidden="true">${esc(l1)}<br>${esc(l2)}</p>`;
  const COL: Record<string, string> = { health: 'var(--good)', happy: 'var(--gold)', smart: 'var(--stamp)', social: 'var(--bad)' };
  q('stats').innerHTML = (['health', 'happy', 'smart', 'social'] as const).map((k) =>
    `<div class="stat"><span>${esc(t(k))}</span><span class="bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.stats[k]}" aria-label="${esc(t(k))}"><i style="width:${s.stats[k]}%;background:${COL[k]}"></i></span><b class="mono">${s.stats[k]}</b></div>`).join('');
  // Issue #44c: at age 0 the starting 學識 is easy to misread; say directly that it reflects family resources and the starting point.
  const startNote = q('smart-start-note');
  startNote.hidden = s.age !== 0;
  startNote.textContent = s.age === 0 ? t('smartStartNote') : '';
  const last = s.years[s.years.length - 1];
  const inv = investedValue(s.portfolio);
  const heq = s.house ? s.house.value - s.house.balance : 0;
  const debt = s.loans.filter((l) => l.status === 'active').reduce((a, l) => a + l.balance, 0) + s.credit.unsecuredDebt;
  const req = s.rental ? s.rental.value - s.rental.balance : 0;
  const nwNow = s.econ.cash + inv + heq + req - debt;
  const estBadge = last && last.est.length && Math.round(nwNow) !== 0 ? ` <span class="badge" title="${esc(last.est.join(', '))}">${esc(t('est'))}</span>` : '';
  q('cash').innerHTML = esc(money(nwNow)) + estBadge;
  q('heq').textContent = money(heq);
  q('rental-summary').hidden = !s.rental;
  q('rental-summary-equity').textContent = money(req);
  q('debt').textContent = money(debt);
  q('liq').textContent = money(s.econ.cash);
  q('inv').textContent = money(inv);
  q('inc').textContent = money(last?.income ?? 0);
  renderFamily(); renderMap(); renderLog();
}

const BIG = new Set(['first_paycheck', 'graduated', 'retire', 'promotion', 'ch_marry_marry', 'ch_child_have', 'wedding', 'windfall']);
const kindOf = (id: string) => (id.startsWith('ch_') ? 'decision' : TRAGIC_EVENTS.has(id) || /illness|loss|default|foreclos|margin|rentalPaymentMissed/i.test(id) ? 'bad' : BIG.has(id) ? 'big' : id.startsWith('fl_') ? 'note' : 'good');
function evLine(e: { id: string; vars?: Record<string, unknown> }): string {
  const vars = Object.fromEntries(Object.entries(e.vars ?? {}).map(([a, v]) => [a, (a === 'name' || a === 'spouse' || a === 'child' || a === 'sib') && typeof v === 'string' ? pn(v) : (a === 'occ' || a === 'from' || a === 'to') && typeof v === 'string' && occById(v) ? occInSentence(occN(v), e.id === 'oc_biz_start' ? 'kind' : 'inline') : a === 'inst' && typeof v === 'string' ? instName(v, getLang()) : e.id === 'fc_switch' && (a === 'from' || a === 'to') ? String(v).split('+').map((c) => (c === '-' ? t('focusClear') : t(('focus_' + c) as 'focus_none'))).join('、') : typeof v === 'number' && /amount|cost|loss|price|pay|pension/.test(a) ? money(v) : a === 'edu' ? t(('edu_' + v) as 'edu_none') : v]));
  const text = eventText(e.id, vars as Record<string, string | number>);
  return e.id === 'autoRentalBuy' && typeof e.vars?.term === 'number' ? text + ' (' + t(e.vars.term === 0 ? 'rentalCash' : 'rentalMortgage') + ')' : text;
}
// #45 feedback is UI-only. Reconstruct previously completed years once on resume;
// then capture actual per-choice deltas on a private draft before each live year.
const deltaKey = (age: number, id: string) => `${age}:${id}`;
function feedbackFor(r: Run): Map<string, ChoiceDelta> {
  if (!r.feedback) r.feedback = new Map(choiceDeltas(bundle(), r.cfg, r.s.actions, r.s.years.length)
    .map((d) => [deltaKey(d.age, d.eventId), d]));
  return r.feedback;
}
function advanceRun(r: Run): void {
  const feedback = feedbackFor(r);
  const deltas = choiceDeltasAtYearStart(bundle(), r.s);
  r.s = advanceYear(bundle(), r.s, contentEvents);
  for (const d of deltas) feedback.set(deltaKey(d.age, d.eventId), d);
}
function logByAge(s: LifeState): Map<number, LifeState['events']> {
  const byAge = new Map<number, LifeState['events']>();
  for (const e of s.events) {
    const a = byAge.get(e.age) ?? []; a.push(e); byAge.set(e.age, a);
  }
  // These are imagined childhood notes, not new engine events or save actions.
  for (const line of childhoodLines({ bornYear: s.born.year, quintile: s.born.quintile, urban: s.born.urban }, Math.min(s.age, s.death?.age ?? s.age))) {
    const a = byAge.get(line.age) ?? []; a.push({ age: line.age, id: line.key }); byAge.set(line.age, a);
  }
  return byAge;
}
function logYearsHtml(byAge: Map<number, LifeState['events']>, ages: number[], stars: boolean, s: LifeState): string {
  const feedback = run && run.s === s ? feedbackFor(run) : new Map<string, ChoiceDelta>();
  return ages.map((age) => `<li class="yr"><span class="la mono">${esc(t('years', { n: age }))}</span><ul>${byAge.get(age)!.map((e) => {
    if (e.id.startsWith('cm_')) return `<li class="ev ev-child"><span aria-hidden="true" class="star">·</span><span>${esc(tMaybe(e.id))}</span></li>`;
    const k = deltaKey(e.age, e.id);
    const d = feedback.get(k);
    const parts = d ? deltaParts(d, (id) => tMaybe(id), (amount) => money(amount, s.born.iso)) : [];
    const change = parts.length ? `<span class="ev-delta">${esc(parts.join(' · '))}</span>` : '';
    return `<li data-k="${esc(k)}" class="ev ev-${kindOf(e.id)}${starred.has(k) ? ' starred' : ''}">${stars ? `<button class="star" aria-label="${esc(t('star'))}" aria-pressed="${starred.has(k)}">${starred.has(k) ? '★' : '☆'}</button>` : `<span class="star" aria-hidden="true">${starred.has(k) ? '★' : '·'}</span>`}<span>${esc(evLine(e))}${change}</span></li>`;
  }).join('')}</ul></li>`).join('');
}
let sceneKey = '';
function renderScene(): void {
  const s = run!.s; const box = root.querySelector('#scene') as HTMLElement | null; if (!box) return;
  const cal = s.born.year + s.age; const urban = s.career.city || s.born.urban;
  const sp = sceneSpec(cal, s.age, urban, s.seed);
  const label = `${t(('era_' + sp.era) as 'era_now')} · ${nameOf(s.cur)} · ${t(urban ? 'urban' : 'rural')}`;
  const key = `${sp.era}|${sp.phase}|${urban}|${s.cur}|${locale()}`;
  if (key !== sceneKey) { sceneKey = key; box.innerHTML = `${sceneSvg(sp, esc(label))}<span class="scene-label mono">${esc(label)}</span><span class="scene-year mono" id="scene-year"></span>`; box.dataset.era = sp.era; box.dataset.phase = sp.phase; }
  (box.querySelector('#scene-year') as HTMLElement).textContent = String(cal);
}
function renderLog(): void {
  const s = run!.s; const log = root.querySelector('#log') as HTMLElement;
  const byAge = logByAge(s);
  const ages = [...byAge.keys()].sort((a, b) => b - a);
  const LIMIT = 8; const shown = logAll ? ages : ages.slice(0, LIMIT);
  log.innerHTML = logYearsHtml(byAge, shown, true, s);
  log.querySelectorAll<HTMLButtonElement>('button.star').forEach((b) => b.addEventListener('click', () => { const k = (b.parentElement as HTMLElement).dataset.k!; if (starred.has(k)) starred.delete(k); else starred.add(k); renderLog(); }));
  const more = root.querySelector('#log-more') as HTMLElement;
  const lm = logMore(ages.length, LIMIT, logAll); more.hidden = lm.hidden; more.textContent = lm.expanded ? t('logLess') : t('logEarlier', { n: lm.earlier });
}
function stageOf(s: LifeState): Stage {
  const k = s.career; const y = s.years.at(-1);
  const studying = s.age >= k.entry && s.age < k.studyUntil && k.plan !== 'none';
  return focusStage({ age: s.age, studying, uni: studying && (k.plan === 'tertiary' || k.plan === 'graduate'), inLabor: !s.econ.retired && s.age >= Math.max(15, k.studyUntil), unemployed: !!y?.unemployed, retired: s.econ.retired });
}
let autoFocusStage = '';
/** v0.8.1 yearly feedback line from the engine's last focus summary (flags.fcLast) */
function focusFeedback(s: LifeState): string {
  if (typeof s.flags.fcLast !== 'string') return '';
  const f = JSON.parse(s.flags.fcLast) as Record<string, number>; const sg = (v: number) => (v > 0 ? `+${v}%` : `${v}%`);
  const parts = [f.inc ? t('fcfInc', { v: sg(f.inc) }) : '', f.grow ? t('fcfGrow', { v: f.grow }) : '', f.promo ? t('fcfPromo', { v: sg(f.promo) }) : '',
    f.hz ? t('fcfHz', { v: sg(f.hz) }) : '', f.cost ? t('fcfCost', { v: f.cost }) : '', f.marry ? t('fcfMarry', { v: f.marry + '%' }) : '', f.bond ? t('fcfBond', { v: Math.round(f.bond * 10) / 10 }) : '', f.school ? t('fcfSchool', { v: f.school + '%' }) : '', f.part ? t('fcfPart', { v: f.part + '%' }) : ''].filter(Boolean);
  return parts.length ? t('fcFeedback') + parts.join(' · ') : '';
}

function renderFocus(): void {
  const s = run!.s; const card = root.querySelector('#focuscard') as HTMLElement;
  const st = s.death ? 'none' : stageOf(s); const chips = chipsFor(st);
  card.hidden = !chips.length; if (!chips.length) return;
  const intended = activeAlloc(s.actions, s.age); const eff = mapToStage(intended, st);
  // auto-choice: pick a focus for a new stage when nothing chosen applies here
  if (autoOn() && !Object.keys(eff).length && autoFocusStage !== `${s.age}:${st}`) {
    autoFocusStage = `${s.age}:${st}`;
    decide({ t: 'focus', age: s.age, w: single(autoAlloc(st, s.stats, s.seed, s.age)) }); return;
  }
  const ar = (v: number) => (v > 0 ? '↑' : '↓');
  const hint = (c: string) => { const f = focusEffects({ [c]: 1 });
    return [...(Object.entries(f.fx) as [string, number][]).filter(([, v]) => v).map(([k, v]) => t(k as 'health') + ar(v)),
      ...(f.incomeMult > 1 ? [t('incomeShort') + '↑'] : []), ...(f.promoMult !== 1 ? [t('focusPromo') + ar(f.promoMult - 1)] : []), ...(f.costShare > 0 ? [t('focusCost') + '↑'] : [])].join(' '); };
  // v0.8.1 single-select: exactly one chip is on; picking another replaces it
  const pill = (c: string) => { const on = (eff[c] ?? 0) > 0; return `<button class="fpill" role="radio" data-focus="${c}" aria-pressed="${on}" aria-checked="${on}" data-n="${on ? 1 : 0}"><b>${esc(t(('focus_' + c) as 'focus_none'))}</b><small class="mono">${esc(hint(c))}</small></button>`; };
  const fb = root.querySelector('#fc-feedback') as HTMLElement; fb.textContent = focusFeedback(s); fb.hidden = !fb.textContent;
  (root.querySelector('#focus-pills') as HTMLElement).innerHTML = chips.map(pill).join('') + `<button class="fpill clear" role="radio" aria-checked="${!Object.keys(eff).length}" data-focus="" aria-pressed="${!Object.keys(eff).length}"><b>${esc(t('focusClear'))}</b></button>`;
  root.querySelectorAll<HTMLButtonElement>('.fpill').forEach((b) => b.addEventListener('click', () => {
    const c = b.dataset.focus!;
    if (!c) { if (Object.keys(eff).length) decide({ t: 'focus', age: s.age, w: {} }); return; }
    if ((eff[c] ?? 0) > 0 && Object.keys(eff).length === 1) return; // already the one focus
    decide({ t: 'focus', age: s.age, w: { [c]: 1 } });
  }));
}
// ---------- batch 2 P14 spend & lifestyle sheet (time pauses while open)
/** v0.8.0 entry card under the ID card / focus area: "花錢·投資" from 15 (spend + invest/house/loan/annuity merged) */
function renderSpendCard(): void {
  const s = run!.s; const card = root.querySelector('#spendcard') as HTMLElement | null; if (!card) return;
  card.hidden = !!s.death || !spendOpen(s.age); if (card.hidden) return; // v0.8.1: only from 15
  const open = spendOpen(s.age);
  (root.querySelector('#spend') as HTMLElement).textContent = t(open ? 'spendInvBtn' : 'spendBtn');
  (root.querySelector('#fin-btns') as HTMLElement).hidden = !open;
  const hint = root.querySelector('#spend-hint') as HTMLElement;
  const h = !open ? '' : heavyDebt(bundle(), s) ? t('spendHintDebt') : parentOld(s) && itemState(bundle(), s, 'allowance').ok ? t('spendHintOld') : '';
  hint.hidden = !h; hint.textContent = h;
  // auto-choice manages spending habits (recorded so replays match)
  const ls = lifestyleAt(s.actions, s.age);
  if (open && (ls.auto === 'on') !== autoOn()) decide({ t: 'life', age: s.age, key: 'auto', value: autoOn() ? 'on' : 'off' });
}
function spendSheet(tab0: 'spend' | 'fin' | 'habits' = 'spend'): void {
  const r = run!; const wasRunning = !r.paused; r.paused = true; syncPause();
  const dlg = document.createElement('dialog'); dlg.className = 'sheet spend'; dlg.id = 'spend-sheet';
  let tab = tab0; let more = false; let handoff = false;
  const chips = (it: Item) => [...(Object.entries(it.fx) as [string, number][]).map(([k, v]) => `<span class="chip ${v > 0 ? 'up' : 'down'}">${esc(t(k as 'health'))}${v > 0 ? '↑' : '↓'}${Math.abs(v)}</span>`),
    ...(it.bond ? [`<span class="chip up">${esc(t('bond'))}↑</span>`] : [])].join('');
  const row = (key: string) => {
    const s = r.s;
    if (key.startsWith('sell:')) { const id = key.slice(5); const st = sellState(bundle(), s, id); const name = t(('it_' + id) as 'it_gym');
      return `<li class="item sell"><div><b>${esc(t('spendSell', { name }))}</b><div class="chips"><span class="chip">${esc(t('spendOwned'))}</span></div></div><div class="buy"><span class="mono">+${esc(money(st.value))}</span><button class="small" data-sell="${id}">${esc(t('spendSellBtn'))}</button></div></li>`; }
    const it = itemById(key)!; const st = itemState(bundle(), s, it.id);
    const tag = `<span class="cat cat-${it.cat}">${esc(t(('cat_' + it.cat) as 'cat_fun'))}</span>`;
    const btn = it.id === 'house' ? `<button class="small primary" data-house>${esc(t('spendHouseGo'))}</button>`
      : st.ok ? `<button class="small primary" data-buy="${it.id}">${esc(t('spendBuy'))}</button>`
      : `<small class="muted">${esc(gapText('spend', spendGap(st, it, budget(bundle(), s), s.age), s.born.iso))}</small>`;
    return `<li class="item${st.ok || it.id === 'house' ? '' : ' off'}"><div><b>${esc(t(('it_' + it.id) as 'it_gym'))}</b> ${tag}${owned(s, it.id) ? ` <small class="muted">· ${esc(t('spendOwned'))}</small>` : ''}<div class="chips">${chips(it)}</div></div>
      <div class="buy"><span class="mono">${st.price > 0 ? esc(money(st.price)) : esc(t('spendFree'))}</span>${btn}</div></li>`;
  };
  const draw = () => {
    const s = r.s; const open = spendOpen(s.age); if (!open) tab = 'spend';
    const ls = lifestyleAt(s.actions, s.age); const auto = autoOn();
    const sorted = situationSort(bundle(), s);
    const houseRow = open && s.age >= (itemById('house')?.from ?? 22) && !s.house ? ['house'] : [];
    const rest = ITEMS.filter((i) => i.id !== 'house' && !sorted.includes(i.id) && s.age <= i.to && s.age >= i.from).map((i) => i.id);
    const shown = sorted.slice(0, 8);
    const seg = (key: string, opts: string[]) => `<div class="ls-row"><span>${esc(t(('ls_' + key) as 'ls_diet'))}</span><div class="seg" role="radiogroup">${opts.map((o) => `<button role="radio" data-ls="${key}" data-v="${o}" aria-checked="${ls[key] === o}">${esc(t(('ls_' + key + '_' + o) as 'ls_diet_normal'))}</button>`).join('')}</div></div>`;
    const habits = auto ? autoHabits(s) : [];
    const tabs = open ? `<div class="tabs seg" role="tablist">${(['spend', 'fin', 'habits'] as const).map((k) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${esc(t(k === 'spend' ? 'tabSpend' : k === 'fin' ? 'tabFinance' : 'tabHabits'))}</button>`).join('')}</div>` : '';
    const hint = heavyDebt(bundle(), s) ? t('spendHintDebt') : parentOld(s) && sorted[0] === 'allowance' ? t('spendHintOld') : '';
    const invRow = open && showInvestPrompt(s, !!bundle().markets)
      ? `<div class="spend-invest card-lite"><div><b>${esc(t('spendInvestRow'))}</b><p class="muted small">${esc(t('spendInvestHint'))}</p></div><button class="small primary" data-fin="invest" id="spend-invest">${esc(t('investBtn'))}</button></div>` : '';
    const body = tab === 'spend' ? `${hint ? `<p class="spend-hint small">${esc(hint)}</p>` : ''}${invRow}<h3>${esc(t('spendNow'))}</h3><ul class="items" id="spend-list">${[...shown, ...houseRow].map(row).join('')}</ul>
        <details${more ? ' open' : ''} id="spend-more"><summary>${esc(t('spendMore', { n: sorted.length - shown.length + rest.length }))}</summary><ul class="items">${[...sorted.slice(8), ...rest].map(row).join('')}</ul></details>`
      : tab === 'fin' ? `<div class="fin-btns sheet-fin"><button class="ghost" data-fin="invest">${esc(t('investBtn'))}</button><button class="ghost" data-fin="house">${esc(t('houseBtn'))}</button><button class="ghost" data-fin="rentals">${esc(t('rentalTitle'))}</button><button class="ghost" data-fin="loan">${esc(t('loanBtn'))}</button><button class="ghost" data-fin="annuity">${esc(t('annuityBtn'))}</button></div>`
      : `<div class="lifestyle">${LIFESTYLE.map((l) => seg(l.key, l.opts)).join('')}
        <p class="small">${esc(t('lsRoutines'))}</p>${auto ? `<p class="muted small" id="auto-habits">${esc(t('spendAutoOn'))}</p>` : ''}
        <div class="routines">${ROUTINES.map((id) => `<label><input type="checkbox" data-rt="${id}" ${(auto ? habits.includes(id) : ls['rt:' + id] === 'on') ? 'checked' : ''}${auto ? ' disabled' : ''}> ${esc(t(('it_' + id) as 'it_gym'))}</label>`).join('')}</div>
        <p class="muted small">${esc(t('lsNote'))}</p></div>`;
    dlg.innerHTML = `<header class="sheet-head"><h2 class="serif">${esc(t(open ? 'spendInvTitle' : 'spendTitle'))}</h2><span class="muted small">${esc(t('spendPaused'))}</span></header>
      <p class="spend-sum"><span>${esc(t('liquid'))} <b class="mono">${esc(money(s.econ.cash))}</b></span><span>${esc(t('spendIncome'))} <b class="mono">${esc(money(s.econ.incomeReal))}</b></span>${open ? `<span>${esc(t('bond'))} <b class="mono">${bondOf(s)}</b></span>` : ''}</p>
      ${tabs}${body}
      <div class="row"><button class="primary" id="spend-close">${esc(t('close'))}</button></div>`;
    dlg.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab as typeof tab; draw(); }));
    dlg.querySelector('#spend-more')?.addEventListener('toggle', (e) => { more = (e.currentTarget as HTMLDetailsElement).open; });
    dlg.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => { decide({ t: 'buy', age: r.s.age, id: b.dataset.buy! }); toast(t('spendBought', { name: t(('it_' + b.dataset.buy) as 'it_gym') })); draw(); }));
    dlg.querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((b) => b.addEventListener('click', () => { decide({ t: 'sell', age: r.s.age, id: b.dataset.sell! }); toast(t('spendSold', { name: t(('it_' + b.dataset.sell) as 'it_gym') })); draw(); }));
    dlg.querySelector('[data-house]')?.addEventListener('click', () => { dlg.close(); housePanel(); });
    const fin: Record<string, () => void> = { invest: () => investPanel(), house: () => housePanel(), loan: () => loanPanel(false), annuity: () => annuityPanel() };
    dlg.querySelectorAll<HTMLButtonElement>('[data-fin]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.fin === 'rentals') { handoff = true; dlg.close(); rentalSheet(r, wasRunning); }
      else { dlg.close(); fin[b.dataset.fin!]!(); }
    }));
    dlg.querySelectorAll<HTMLButtonElement>('[data-ls]').forEach((b) => b.addEventListener('click', () => { decide({ t: 'life', age: r.s.age, key: b.dataset.ls!, value: b.dataset.v! }); draw(); }));
    dlg.querySelectorAll<HTMLInputElement>('[data-rt]').forEach((c) => c.addEventListener('change', () => { decide({ t: 'life', age: r.s.age, key: 'rt:' + c.dataset.rt!, value: c.checked ? 'on' : 'off' }); }));
    dlg.querySelector('#spend-close')!.addEventListener('click', () => dlg.close());
  };
  draw();
  dlg.addEventListener('close', () => { dlg.remove(); if (!handoff && wasRunning && run === r) { r.paused = false; syncPause(); } });
  root.appendChild(dlg); dlg.showModal();
}
// ---------- batch 2 P12 same-second companions (computed once per life, read live by calendar year)
let peers: LifeState[] = [];
async function loadPeers(s: LifeState): Promise<void> {
  const cfgs = sameSecondConfigs(s);
  for (const c of cfgs) { const b = drawBirth(index, c); if (!('infeasible' in b)) await preloadDemography(b.iso); }
  if (run?.s.seed !== s.seed) return;
  peers = sameSecond(bundle(), s, cfgs);
  renderPeers(); renderPeers('#dp-peers');
}
function renderPeers(sel = '#peers'): void {
  const ul = root.querySelector(sel) as HTMLElement | null; if (!ul || !run || !peers.length) return;
  const cal = run.s.born.year + run.s.age;
  ul.innerHTML = peers.map((p) => { const st = statusAt(p, cal);
    return `<li class="${st.alive ? '' : 'gone'}"><span>${esc(pn(st.name))} <small class="muted">${esc(nameOf(st.iso))}</small></span><span class="mono small">${st.alive ? `${esc(t('years', { n: st.age }))} · ${esc(t(('stage_' + st.stage) as 'stage_work'))}` : `† ${esc(t('years', { n: st.age }))}`}</span></li>`; }).join('');
}
const FX_NAME: Record<string, string> = { h: 'health', ha: 'happy', sm: 'smart', so: 'social' };
function minorChips(id: string, opt: string): string {
  const fx = minorById(id)?.opts.find((o) => o.id === opt)?.fx; if (!fx) return '';
  return Object.entries(fx).map(([k, v]) => (k === '$' ? `${t('cash')}${v > 0 ? '↑' : '↓'}` : `${t(FX_NAME[k] as 'health')}${v > 0 ? '↑' : '↓'}`)).join(' ');
}
// ---------- batch 2 X1 language picker (one translation table; re-renders the current screen)
function langPicker(): string {
  return `<label class="lang small"><span class="sr-only">${esc(t('langLabel'))}</span><select class="lang-sel" aria-label="${esc(t('langLabel'))}">${LANGS.map((l) => `<option value="${l}" ${l === getLang() ? 'selected' : ''}>${esc(LANG_NAMES[l])}</option>`).join('')}</select></label>`;
}
/** a sheet that pauses time while open and restores the previous state on close */
function pausedSheet(id: string, html: string, wire: (dlg: HTMLDialogElement) => void): void {
  const r = run!; const wasRunning = !r.paused; r.paused = true; syncPause();
  const dlg = document.createElement('dialog'); dlg.className = 'sheet'; dlg.id = id;
  dlg.innerHTML = html + `<div class="row"><button class="primary" data-close>${esc(t('close'))}</button></div>`;
  dlg.querySelector('[data-close]')!.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { dlg.remove(); if (wasRunning && run) { run.paused = false; run.last = performance.now(); syncPause(); } });
  root.appendChild(dlg); wire(dlg); dlg.showModal();
}
function journalSheet(): void {
  const s = run!.s; const key = journalKey(APP.storagePrefix, s.id);
  let j = parseJournal(pref.get(key));
  const list = () => { const es = entries(j); const st = s.events.filter((e) => starred.has(`${e.age}:${e.id}`));
    return es.length || st.length ? `<ol class="mem">${[...es.map((e) => ({ age: e.age, html: `✎ ${esc(e.text)}` })), ...st.map((e) => ({ age: e.age, html: `★ ${esc(evLine(e))}` }))].sort((a, b) => a.age - b.age).map((x) => `<li><span class="mono la">${esc(t('years', { n: x.age }))}</span> ${x.html}</li>`).join('')}</ol>` : `<p class="muted">${esc(t('journalEmpty'))}</p>`; };
  pausedSheet('journal', `<h2 class="serif">${esc(t('journalTitle'))}</h2><p class="muted small">${esc(t('journalNote'))}</p>
    <label class="block"><textarea id="j-text" rows="3" maxlength="2000" placeholder="${esc(t('journalPlaceholder', { age: s.age }))}">${esc(j[String(s.age)] ?? '')}</textarea></label>
    <div class="row"><button class="ghost" id="j-save">${esc(t('journalSave'))}</button></div><div id="j-list">${list()}</div>`, (dlg) => {
    dlg.querySelector('#j-save')!.addEventListener('click', () => {
      j = setEntry(j, s.age, (dlg.querySelector('#j-text') as HTMLTextAreaElement).value); pref.set(key, JSON.stringify(j));
      (dlg.querySelector('#j-list') as HTMLElement).innerHTML = list();
    });
  });
}
function treeSheet(): void {
  const s = run!.s; const f = s.family; const cal = s.born.year + s.age;
  const node = (rel: string, name: string, born: number, cls = '') => `<li class="tn ${cls}"><small class="muted">${esc(rel)}</small><b>${esc(name)}</b><span class="mono small">${born}</span></li>`;
  const kids = bornBy(f.children, cal);
  pausedSheet('tree', `<h2 class="serif">${esc(t('familyTree'))}</h2><div class="tree">
    <p class="tg mono">${esc(t('treeParents'))}</p><ul class="tr">${node(t('rel_father'), pn(f.father.name), f.father.born)}${node(t('rel_mother'), pn(f.mother.name), f.mother.born)}</ul>
    <p class="tg mono">${esc(t('treeYourGen'))}</p><ul class="tr">${[...bornBy(f.siblings, cal).filter((x) => x.born < s.born.year).map((x) => node(t('rel_sibling'), pn(x.name), x.born)), node(t('treeYou'), pn(s.name.full), s.born.year, 'me'), ...(f.spouse ? [node(t('rel_spouse'), pn(f.spouse.name), f.spouse.born)] : []), ...bornBy(f.siblings, cal).filter((x) => x.born >= s.born.year).map((x) => node(t('rel_sibling'), pn(x.name), x.born))].join('')}</ul>
    <p class="tg mono">${esc(t('treeChildren'))}</p>${kids.length ? `<ul class="tr">${kids.map((c) => node(t('rel_child'), pn(c.name), c.born)).join('')}</ul>` : `<p class="muted small">${esc(t('treeNone'))}</p>`}
  </div>`, () => undefined);
}
const K_SFX = `${APP.storagePrefix}.sfx.v1`;
setSfx(pref.get(K_SFX) !== '0');
function sfxBtn(): string { return `<button class="pill sfx-t" aria-pressed="${sfxOn()}">🔔 ${esc(t(sfxOn() ? 'sfxOn' : 'sfxOff'))}</button>`; }
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('.sfx-t'); if (!b) return;
  setSfx(!sfxOn()); pref.set(K_SFX, sfxOn() ? '1' : '0'); if (sfxOn()) playCue('joy');
  document.querySelectorAll('.sfx-t').forEach((x) => { x.setAttribute('aria-pressed', String(sfxOn())); x.textContent = `🔔 ${t(sfxOn() ? 'sfxOn' : 'sfxOff')}`; });
});
function themeBtn(): string { return `<button class="pill theme-t" data-theme-v="${theme()}" aria-label="${esc(t('themeLabel'))}">◐ ${esc(t(('theme_' + theme()) as 'theme_auto'))}</button>`; }
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('.theme-t'); if (!b) return;
  pref.set(K_THEME, nextTheme(theme())); applyTheme();
  document.querySelectorAll('.theme-t').forEach((x) => { (x as HTMLElement).dataset.themeV = theme(); x.textContent = `◐ ${t(('theme_' + theme()) as 'theme_auto')}`; });
});
function musicBtn(): string { return `<button class="pill music-t" aria-pressed="${musicOn()}">♪ ${esc(t(musicOn() ? 'musicOn' : 'musicOff'))}</button>`; }
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('.music-t'); if (!b) return;
  if (musicOn()) stopMusic(); else startMusic(run ? run.s.born.year : 1);
  document.querySelectorAll('.music-t').forEach((x) => { x.setAttribute('aria-pressed', String(musicOn())); x.textContent = `♪ ${t(musicOn() ? 'musicOn' : 'musicOff')}`; });
});
document.addEventListener('change', (e) => {
  const el = e.target as HTMLElement;
  if (!el.classList.contains('lang-sel')) return;
  setLang((el as HTMLSelectElement).value as Lang);
  if (run && !run.s.death) { lifeView(); renderLife(true); } else intro();
});
function renderFamily(): void {
  const s = run!.s; const f = s.family; const cal = s.born.year + s.age;
  const row = (rel: string, name: string, born: number, dead = false) => `<div><dt>${esc(rel)}</dt><dd>${esc(name)} <span class="mono small">${dead ? `† ${esc(t('deceased'))}` : esc(t('years', { n: cal - born }))}</span></dd></div>`;
  const parentsDead = !f.parentsAlive;
  (root.querySelector('#family') as HTMLElement).innerHTML = [row(t('rel_mother'), pn(f.mother.name), f.mother.born, parentsDead), row(t('rel_father'), pn(f.father.name), f.father.born, parentsDead),
    ...bornBy(f.siblings, cal).map((x) => row(t('rel_sibling'), pn(x.name), x.born)), ...(f.spouse ? [row(t('rel_spouse'), pn(f.spouse.name), f.spouse.born)] : []), ...bornBy(f.children, cal).map((x) => row(t('rel_child'), pn(x.name), x.born))].join('');
}
function lifeMapHtml(s: LifeState, e0: number): string {
  const n = Math.max(Math.ceil(e0) + 1, s.years.length + 1, 60);
  const keyLine = (age: number) => { const e = s.events.find((x) => x.age === age); return e ? evLine(e) : ''; };
  return Array.from({ length: Math.min(n, 120) }, (_, i) => {
    const y = s.years[i];
    const cls = `cell${y ? ' on' : ''}${i === Math.round(e0) ? ' e0' : ''}`;
    return `<span class="${cls}" ${y ? `style="opacity:${(0.25 + 0.75 * y.stats.happy / 100).toFixed(2)}" title="${lifeMapTitle(i, keyLine(i))}"` : ''}></span>`;
  }).join('');
}
function renderMap(): void {
  const s = run!.s; (root.querySelector('#lifemap') as HTMLElement).innerHTML = lifeMapHtml(s, lifeExpectancy(tableFor(bundle(), s)));
}

// ---------- decision modal (P4, P16)
// The choice card is non-modal: pointer users can still use the existing time controls.
function scrollStatusForSheet(box: HTMLElement): void {
  if (box.classList.contains('min') || !window.matchMedia('(max-width: 700px)').matches) return;
  const tb = root.querySelector<HTMLElement>('.topbar');
  const st = root.querySelector<HTMLElement>('.status');
  if (!tb || !st) return;
  const tbRect = tb.getBoundingClientRect();
  const stRect = st.getBoundingClientRect();
  const topbarH = Math.ceil(tbRect.height);
  if (topbarH > 0) document.documentElement.style.setProperty('--topbar-h', `${topbarH}px`);
  const targetY = Math.max(0, window.scrollY + stRect.top - tbRect.bottom - 8);
  window.scrollTo({ top: targetY, behavior: 'auto' });
}
function activateChoice(box: HTMLElement): void {
  const title = box.querySelector<HTMLElement>('h2[id]');
  if (!title) return;
  box.setAttribute('aria-labelledby', title.id);
  if (!box.classList.contains('min')) {
    title.focus({ preventScroll: true });
    scrollStatusForSheet(box);
  }
}
function keepChoiceFocus(e: KeyboardEvent, box: HTMLElement): void {
  const stops = [...box.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((node) => node.getClientRects().length);
  const first = stops[0]; const last = stops.at(-1);
  if (!first || !last) { e.preventDefault(); box.querySelector<HTMLElement>('h2')?.focus(); return; }
  const focused = document.activeElement;
  if (!stops.some((node) => node === focused) || focused === (e.shiftKey ? first : last)) {
    e.preventDefault(); (e.shiftKey ? last : first).focus();
  }
}
function showChoice(): void {
  const r = run!; const box = root.querySelector('#choice') as HTMLElement | null;
  if (!box) return;
  const offers = pendingOffers(bundle(), r.s);
  if (!offers.length) { hideChoice(); return; }
  if (box.hidden) {
    choiceReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    choiceResume = !r.paused; choiceSpeed = r.speed; r.paused = true; syncPause();
  }
  const o: ChoiceOffer = offers[0]!;
  const forks = forkCompare(bundle(), r.s, o);
  const optionFork = (op: string) => forks?.find((row) => row.opt === op);
  const forkHtml = (op: string) => {
    const row = optionFork(op);
    return row ? `<span class="fork-cmp">${row.items.map((item) => `<span class="fc-row"><span class="fc-k">${esc(tMaybe(item.k))}</span><span class="fc-v">${esc(item.v)}</span></span>`).join('')}</span>` : '';
  };
  const k = (p: string) => (p + o.id) as 'ct_hs';
  const cal = r.s.born.year + r.s.age;
  const fact = factFor(o.id, bundle().country(r.s.cur), nameOf(r.s.cur), cal, bundle().demography(r.s.born.iso), bundle().wpp);
  const label = ['vaccine', 'school', 'parents'].includes(o.id) ? 'dec_family' : ['treat', 'move'].includes(o.id) || o.id.startsWith('d_') ? 'dec_small' : 'dec_major';
  const pre = defaultPick(r.s.seed, r.s.age, o);
  box.dataset.def = pre; box.dataset.id = o.id;
  const body = tMaybe('cb_' + o.id);
  const auto = autoOn();
  box.classList.remove('min');
  box.innerHTML = `<header class="dec-head"><span class="kicker">${esc(t(label))}</span><span class="mono small">${esc(t('years', { n: r.s.age }))} · ${cal}</span></header>
    <h2 tabindex="-1" id="choice-title" class="serif">${esc(t(k('ct_')))}</h2>${body ? `<p>${esc(body)}</p>` : ''}
    ${fact ? `<aside class="fact"><p>${esc(fact.text)}${fact.est ? ` <span class="badge">${esc(t('est'))}</span>` : ''}</p><p class="mono cite">${esc(t('factSrc'))}：${esc(fact.cite)}</p></aside>` : ''}
    ${forks ? `<p class="fork-note">${esc(t('forkNote'))}</p>` : ''}
    <div class="opts">${o.opts.map((op, i) => `<button class="opt${auto && op === pre ? ' pre' : ''}" data-opt="${op}"><span class="mono num">${i + 1}</span><span><b>${esc(optionFork(op)?.label || tMaybe('o_' + o.id + '_' + op) || occN(op) || op)}</b><small>${esc(tMaybe('c_' + o.id + '_' + op) || minorChips(o.id, op))}</small>${forkHtml(op)}</span></button>`).join('')}</div>
    ${auto ? `<div class="autobar" aria-hidden="true"><i id="auto-i"></i></div><div class="row"><button class="ghost small" id="auto-stop">${esc(t('autoStop'))}</button></div>` : `<div class="row"><button class="ghost small" id="auto-now">${esc(t('autoFromNow'))}</button></div>`}
    <div class="row dec-foot"><button class="link small muted" id="dec-min">${esc(t('minimise'))}</button></div>`; // v0.8.1: collapse is last and secondary (was first; easy to tap by mistake)
  box.hidden = false; activateChoice(box);
  const pick = (opt: string) => { clearTimeout(autoTimer); decide({ t: 'choice', age: r.s.age, id: o.id, opt }); showChoice(); };
  box.querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => b.addEventListener('click', () => pick(b.dataset.opt!)));
  on('#dec-min', () => {
    box.classList.add('min');
    const bar = root.querySelector<HTMLElement>('#restore-bar');
    if (bar) { bar.hidden = false; bar.querySelector('button')?.focus(); }
  });
  clearTimeout(autoTimer);
  if (auto) {
    const sec = autoCountdownSec(t(k('ct_')).length + body.length + (fact?.text.length ?? 0), r.speed);
    const bar = box.querySelector('#auto-i') as HTMLElement;
    bar.style.transitionDuration = `${sec}s`; requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = '100%'; }));
    autoTimer = window.setTimeout(() => pick(pre), sec * 1000);
    const stop = () => { clearTimeout(autoTimer); box.querySelector('.autobar')?.remove(); box.querySelector('.opt.pre')?.classList.remove('pre'); };
    box.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button')) stop(); }, { once: true });
    on('#auto-stop', stop);
  } else on('#auto-now', () => {
    pref.set(K_AUTO, '1');
    root.querySelector<HTMLElement>('#auto')?.setAttribute('aria-pressed', 'true');
    root.querySelector<HTMLElement>('#auto-m')?.setAttribute('aria-pressed', 'true');
    showChoice();
  });
}
function hideChoice(): void {
  const r = run; const box = root.querySelector('#choice') as HTMLElement | null;
  clearTimeout(autoTimer);
  if (!r || !box || box.hidden) return;
  const rb = root.querySelector<HTMLElement>('#restore-bar');
  const active = document.activeElement;
  const restore = box.contains(active) || !!rb?.contains(active) || active === document.body;
  box.hidden = true; box.innerHTML = ''; box.classList.remove('min');
  if (rb) rb.hidden = true;
  if (restore) {
    const target = choiceReturnFocus;
    if (target && target !== document.body && target.isConnected && target.getClientRects().length && !target.closest('[inert]') && !target.matches(':disabled')) target.focus();
    else root.querySelector<HTMLElement>('#pause')?.focus();
  }
  choiceReturnFocus = null;
  if (choiceSpeed !== null) { setSpeed(choiceSpeed); choiceSpeed = null; }
  if (choiceResume) { r.paused = false; r.last = performance.now(); }
  choiceResume = false;
  syncPause();
}

// ---------- decisions (M4: allocation). Every decision is a recorded Action → deterministic replay.
const ASSET_LABEL: Record<InvestAsset, Parameters<typeof t>[0]> = { eqHome: 'a_eqHome', eqUS: 'a_eqUS', eqWorld: 'a_eqWorld', gold: 'a_gold', btc: 'a_btc', levEq: 'a_levEq' };
function decide(a: Action): void {
  const r = run!;
  r.s = applyAction(bundle(), r.s, a);
  persist();
  renderLife(false);
}
function investPanel(): void {
  const r = run!; const s = r.s; const m = bundle().markets;
  const panel = root.querySelector('#panel') as HTMLElement;
  if (!m) return;
  const wasPaused = r.paused; r.paused = true;
  const calYear = s.born.year + s.age;
  const tgt = s.portfolio.target;
  const rows = INVEST_ASSETS.map((a) => {
    const av = available(m, a, s.cur, calYear, s.age, { levBase: s.portfolio.levBase, cooldownUntil: s.portfolio.cooldownUntil, frozenUntil: s.credit.frozenUntil });
    const proxy = a === 'eqHome' && !m.eq[s.cur] && s.cur !== 'USA';
    // v0.10.0: US / world equity (and countries proxying them) use the nominal-GDP model (no open index licence) → 推估 + tooltip
    const modelled = (a === 'eqUS' && !!m.eq.USA?.est) || (a === 'eqWorld' && !!m.world.est)
      || (a === 'eqHome' && (s.cur === 'USA' ? !!m.eq.USA?.est : m.eq[s.cur] ? !!m.eq[s.cur]!.est : !!m.world.est));
    const est = av.est || proxy || modelled;
    const v = Math.round((tgt[a] ?? 0) * 100);
    return `<div class="alloc-row"><label for="w-${a}">${esc(t(ASSET_LABEL[a]))}${est ? ` <span class="badge${modelled ? ' eq-model' : ''}"${modelled ? ` title="${esc(t('eqModel'))}" tabindex="0"` : ''}>${esc(t('est'))}</span>` : ''}</label>
      <input type="number" id="w-${a}" data-a="${a}" min="0" max="100" step="5" value="${v}" ${av.ok ? '' : 'disabled'} inputmode="numeric"> %
      ${av.ok ? '' : `<small class="why fin-why" role="status">${esc(gapText('invest', investGap(av, s.age, s), s.born.iso))}</small>`}
      ${a === 'eqHome' && proxy && av.ok ? `<small class="why">${esc(t('proxyWorld'))}</small>` : ''}
      ${a === 'btc' && av.ok && calYear > LAST_DATA_YEAR && BTC_FUTURE_DAMPENED ? `<small class="why" id="btc-future">${esc(t('btcFuture'))}</small>` : ''}</div>`;
  }).join('');
  panel.innerHTML = `<h2 tabindex="-1">${esc(t('investTitle', { year: calYear }))}</h2>
    <p class="muted">${esc(t('investHelp'))}</p>
    <div class="alloc">${rows}</div>
    <label class="inline">${esc(t('levBase'))} <select id="lev-base">${(['eqHome', 'eqUS', 'eqWorld'] as PriceAsset[]).map((b) => `<option value="${b}" ${s.portfolio.levBase === b ? 'selected' : ''}>${esc(t(ASSET_LABEL[b as InvestAsset]))}</option>`).join('')}</select></label>
    <p class="warn small">${esc(t('levRisk'))}</p>
    <ul class="errors" id="alloc-errs" role="alert"></ul>
    <div class="row"><button class="primary" id="alloc-ok">${esc(t('apply'))}</button><button id="alloc-cancel">${esc(t('cancel'))}</button></div>`;
  panel.hidden = false;
  (panel.querySelector('h2') as HTMLElement).focus();
  const close = () => { panel.hidden = true; panel.innerHTML = ''; r.paused = wasPaused; r.last = performance.now(); };
  panel.querySelector('#alloc-cancel')!.addEventListener('click', close);
  panel.querySelector('#alloc-ok')!.addEventListener('click', () => {
    const target: Partial<Record<InvestAsset, number>> = {};
    let sum = 0; const errs: string[] = [];
    panel.querySelectorAll<HTMLInputElement>('input[data-a]').forEach((inp) => {
      const v = Number(inp.value);
      if (!Number.isFinite(v) || v < 0 || v > 100) errs.push(t('allocRange'));
      else if (v > 0 && !inp.disabled) { target[inp.dataset.a as InvestAsset] = v / 100; sum += v; }
    });
    if (sum > 100) errs.push(t('allocSum', { n: sum }));
    panel.querySelector('#alloc-errs')!.innerHTML = [...new Set(errs)].map((x) => `<li>${esc(x)}</li>`).join('');
    if (errs.length) return;
    const levBase = (panel.querySelector('#lev-base') as HTMLSelectElement).value as PriceAsset;
    decide({ t: 'alloc', age: s.age, target, levBase });
    close();
  });
}

function openPanel(html: string, onOk: ((panel: HTMLElement) => boolean | void) | null): void {
  const r = run!;
  const panel = root.querySelector('#panel') as HTMLElement;
  const wasPaused = r.paused; r.paused = true;
  const pauseBtn = root.querySelector('#pause') as HTMLElement;
  pauseBtn.textContent = t('resume');
  panel.innerHTML = html + `<ul class="errors" id="p-errs" role="alert"></ul><div class="row">${onOk ? `<button class="primary" id="p-ok">${esc(t('apply'))}</button>` : ''}<button id="p-cancel">${esc(t(onOk ? 'cancel' : 'close'))}</button></div>`;
  panel.hidden = false;
  (panel.querySelector('h2') as HTMLElement | null)?.focus();
  const close = () => { panel.hidden = true; panel.innerHTML = ''; r.paused = wasPaused; r.last = performance.now(); pauseBtn.textContent = t(r.paused ? 'resume' : 'pause'); renderLife(false); };
  panel.querySelector('#p-cancel')!.addEventListener('click', close);
  panel.querySelector('#p-ok')?.addEventListener('click', () => { if (onOk!(panel) !== false) close(); });
}
const pctR = (x: number) => `${(x * 100).toFixed(1)}%`;
const whyText = (k?: string) => (k ? t(('w5_' + k) as 'w5_age') : '');
function gapText(panel: 'invest' | 'house' | 'loan' | 'annuity' | 'spend', g: Gap, iso: string): string {
  switch (g.kind) {
    case 'ok': return '';
    case 'age': {
      const key = panel === 'invest' ? 'finAgeInvest'
        : panel === 'house' ? 'finAgeHouse'
        : panel === 'loan' ? 'finAgeLoan'
        : panel === 'annuity' ? 'finAgeAnnuity'
        : null;
      return key ? t(key, { n: g.minAge, k: g.yearsLeft }) : t('why_age');
    }
    case 'noincome': return t(panel === 'house' ? 'finNoincomeHouse' : 'finNoincomeLoan');
    case 'cash': return t(panel === 'house' ? 'finDownShort' : 'finSpendShort', { amount: money(g.shortfall, iso) });
    case 'income': return t('finIncomeShort', { amount: money(g.shortfall, iso) });
    case 'frozen': return t('finFrozenUntil', { year: g.untilYear });
    case 'cooldown': return t('finCooldownUntil', { year: g.untilYear });
    case 'other': return panel === 'invest' || panel === 'spend'
      ? t(('why_' + g.why) as 'why_age')
      : whyText(g.why);
  }
}
function housePanel(): void {
  const s = run!.s;
  if (s.house) {
    const h = s.house;
    openPanel(`<h2 tabindex="-1">${esc(t('houseTitle'))}</h2>
      <dl class="facts"><dt>${esc(t('houseValue'))}</dt><dd id="h-value">${esc(money(h.value))}${h.est ? ` <span class="badge">${esc(t('est'))}</span>` : ''}</dd>
      <dt>${esc(t('mortgageLeft'))}</dt><dd>${esc(money(h.balance))}${esc(t('termLeft', { n: h.termLeft }))}</dd>
      <dt>${esc(t('sellNet'))}</dt><dd>${esc(money(h.value * (1 - PARAMS.sellCost.value) - h.balance))}</dd></dl>
      <p class="muted">${esc(t('sellHelp'))}</p>`, () => { decide({ t: 'sellHouse', age: s.age }); });
    (root.querySelector('#p-ok') as HTMLElement).textContent = t('sellHouse');
    return;
  }
  let term: number = houseTerm;
  const render = () => {
    const q2 = decisionQuote(bundle(), s, term).house;
    return `<label class="inline">${esc(t('termLabel'))} <select id="h-term">${MORTGAGE_TERMS.map((n) => `<option value="${n}" ${n === term ? 'selected' : ''}>${esc(t('termYears', { n }))}</option>`).join('')}</select></label>
    <dl class="facts"><dt>${esc(t('housePrice'))}</dt><dd id="h-price">${esc(money(q2.price))}${q2.est ? ` <span class="badge">${esc(t('est'))}</span>` : ''}</dd>
    <dt>${esc(t('downPay'))}</dt><dd>${esc(money(q2.down))}</dd>
    <dt>${esc(t('mortgage'))}</dt><dd>${esc(money(q2.loan))} · ${esc(t('termYears', { n: q2.term }))} · ${esc(t('floatRate'))} ${pctR(q2.rate)}</dd>
    <dt>${esc(t('yearPay'))}</dt><dd id="h-pmt">${esc(money(q2.pmt))}</dd>
    <dt>${esc(t('needIncome'))}</dt><dd id="h-need-inc">${esc(money(q2.needIncome))} <small class="muted">${esc(t('needIncomeNote'))}</small></dd>
    <dt>${esc(t('yourIncome'))}</dt><dd>${esc(money(s.econ.employed ? s.econ.incomeReal : 0))}</dd>
    <dt>${esc(t('needDown'))}</dt><dd id="h-need-down">${esc(money(q2.needDown))}（${esc(t('liquid'))} ${esc(money(s.econ.cash))}）</dd></dl>
    <p class="muted">${esc(t('houseHelp'))}</p>
    ${q2.ok ? '' : `<p class="warn fin-why" id="h-why" role="status">${esc(gapText('house', houseGap(q2, s), s.born.iso))}</p>`}`;
  };
  const q0 = decisionQuote(bundle(), s, term).house;
  openPanel(`<h2 tabindex="-1">${esc(t('houseTitle'))}</h2><div id="h-body">${render()}</div>`, () => {
    const qq = decisionQuote(bundle(), s, term).house;
    if (!qq.ok) return false;
    houseTerm = term; decide({ t: 'buyHouse', age: s.age, term }); return true;
  });
  const okBtn = root.querySelector('#p-ok') as HTMLButtonElement;
  okBtn.textContent = t('buyHouse'); okBtn.disabled = !q0.ok;
  const bind = () => root.querySelector('#h-term')?.addEventListener('change', (e) => {
    term = Number((e.target as HTMLSelectElement).value);
    (root.querySelector('#h-body') as HTMLElement).innerHTML = render(); bind();
    okBtn.disabled = !decisionQuote(bundle(), s, term).house.ok;
  });
  bind();
}
/** One manual rental, kept separate from the player's own home and annual policy. */
function rentalSheet(r: Run, wasRunning: boolean): void {
  const d = document.createElement('dialog');
  d.id = 'rental-sheet'; d.className = 'sheet rental';
  d.setAttribute('aria-labelledby', 'rental-title');
  let term: 0 | 30 = 30;
  let review: 'buy' | 'sell' | null = null;
  const facts = (entries: [Parameters<typeof t>[0], string, string?][]) => `<dl class="rental-facts">${entries
    .map(([key, value, id]) => `<dt>${esc(t(key))}</dt><dd${id ? ' id="' + id + '"' : ''}>${esc(value)}</dd>`).join('')}</dl>`;
  const draw = (focus?: string) => {
    const s = r.s; const owned = s.rental; const quote = rentalQuote(bundle(), s, term);
    const rentalIntro = t(readAutoRentalState(s).mode === 'auto' ? 'arRentalIntro' : 'rentalIntro');
    const sale = owned ? rentalSale(owned) : 0;
    const reason = quote.why && (quote.why === 'reserve' ? t('rentalWhyReserve')
      : quote.why === 'closed' ? t('rentalWhyClosed') : quote.why === 'nodown' ? t('rentalWhyDown')
        : quote.why === 'dsr' ? t('rentalWhyDsr') : whyText(quote.why));
    const acquisition = facts([
      ['rentalPrice', money(quote.price)], ['rentalPayNow', money(quote.down)], ['rentalLoanAmount', money(quote.loan)],
      ['rentalCashAfter', money(quote.cashAfter)], ['rentalReserve', money(quote.reserve)],
    ]);
    const ownerLedger = owned ? facts([
      ['houseValue', money(owned.value)], ['mortgageLeft', money(owned.balance)],
      ['rentalEquity', money(owned.value - owned.balance), 'rental-equity'], ['rentalSaleNet', money(sale)],
      ...(owned.balance > 0 ? [['rentalFixedRate', pctR(owned.rate)] as [Parameters<typeof t>[0], string]] : []),
      ...(owned.lastCashflow !== undefined ? [
        ...((): [Parameters<typeof t>[0], string][] => {
          const last = s.years.at(-1);
          return last?.rentalIncome !== undefined && last.rentalCost !== undefined && last.rentalCashflow !== undefined
            ? [['arRentActual', money(last.rentalIncome)], ['arCostActual', money(last.rentalCost)], ['arPaymentActual', money(Math.max(0, last.rentalIncome - last.rentalCost - last.rentalCashflow))]] : [];
        })(),
        ['rentalLastYear', money(owned.lastCashflow)], ['rentalMonths', String(owned.lastOccupiedMonths ?? 0)], ['rentalRepairs', money(owned.lastRepair ?? 0)],
      ] as [Parameters<typeof t>[0], string][] : []),
    ]) : '';
    const reviewCopy = review === 'sell' ? 'rentalReviewSell' : 'rentalReviewBuy';
    const canQuote = !owned && quote.why !== 'nodata' && quote.why !== 'closed';
    d.innerHTML = `<h2 class="serif" id="rental-title" tabindex="-1">${esc(t('rentalTitle'))}</h2>${
      review ? `<section class="rental-review"><h3 tabindex="-1" id="rental-review-title">${esc(t(review === 'buy' ? 'rentalBuyReview' : 'rentalSellReview'))}</h3>
        ${review === 'buy' ? facts([['rentalMethod', t(term ? 'rentalMortgage' : 'rentalCash')], ['rentalPayNow', money(quote.down)], ['rentalCashAfter', money(quote.cashAfter)]]) : facts([['rentalSaleNet', money(sale)]])}
        <p>${esc(t(reviewCopy))}</p>${readAutoRentalState(s).optedIn ? `<p class="muted small">${esc(t('arManualTrade'))}</p>` : ''}</section><div class="row"><button id="rental-back">${esc(t('cancel'))}</button><button class="primary" id="rental-confirm">${esc(t(review === 'buy' ? 'rentalBuyNow' : 'rentalSellNow'))}</button></div>`
      : owned ? `<p class="muted">${esc(rentalIntro)} ${esc(nameOf(owned.country))}</p>${ownerLedger}
        ${owned.lastCashflow === undefined ? `<p class="muted">${esc(t(s.events.some(e => e.id === 'autoRentalBuy' && e.age === s.age - 1) ? 'arEndYear' : 'rentalPending'))}</p>` : ''}${owned.missed ? `<p class="warn">${esc(t('rentalDelinquent'))}</p>` : ''}
        <div class="row"><button id="rental-close">${esc(t('close'))}</button><button id="rental-sell" class="primary">${esc(t('rentalSell'))}</button></div>` :
        `<p class="muted">${esc(rentalIntro)}</p>
        ${canQuote ? `<label class="rental-method" for="rental-term"><span>${esc(t('rentalMethod'))}</span>
          <select id="rental-term"><option value="0"${term === 0 ? ' selected' : ''}>${esc(t('rentalCash'))}</option><option value="30"${term === 30 ? ' selected' : ''}>${esc(t('rentalMortgage'))}</option></select></label>
        ${acquisition}<section class="rental-ledger"><h3>${esc(t('rentalAnnual'))}</h3>${facts([
          ['rentalGross', money(quote.gross)], ['rentalCosts', money(quote.operatingCost)],
          ['yearPay', money(quote.pmt)], ...(term ? [['rentalFixedRate', pctR(quote.rate)] as [Parameters<typeof t>[0], string]] : []),
          ['rentalCashflow', money(quote.cashflow)], ['arExpected', money(quote.price * (RENTAL.grossYield * AUTO_RENTAL_POLICY.expectedOccupiedMonths / 12 - RENTAL.upkeep - 0.08 * RENTAL.bigRepair) - quote.pmt)], ['rentalStress', money(quote.stressCashflow)],
        ])}<p class="muted small">${esc(t('rentalAssumptions'))} ${esc(t('arExpectedNote'))}</p></section>` : ''}
        ${reason ? `<p class="warn" id="rental-why" role="status">${esc(reason)}</p>` : ''}
        <div class="row"><button id="rental-close">${esc(t('close'))}</button><button class="primary" id="rental-buy"${quote.ok ? '' : ' disabled aria-describedby="rental-why"'}>${esc(t('rentalBuy'))}</button></div>`}`;
    if (!review) {
      const controls = document.createElement('section');
      controls.className = 'ar-controls';
      d.querySelector('#rental-title')!.after(controls);
      drawRentalControls(controls, r, () => draw());
    }
    d.querySelector<HTMLSelectElement>('#rental-term')?.addEventListener('change', (e) => {
      term = (e.currentTarget as HTMLSelectElement).value === '0' ? 0 : 30; draw('#rental-term');
    });
    d.querySelector('#rental-close')?.addEventListener('click', () => d.close());
    d.querySelector('#rental-buy')?.addEventListener('click', () => { review = 'buy'; draw('#rental-review-title'); });
    d.querySelector('#rental-sell')?.addEventListener('click', () => { review = 'sell'; draw('#rental-review-title'); });
    d.querySelector('#rental-back')?.addEventListener('click', () => {
      const cancel = review === 'buy' ? '#rental-buy' : '#rental-sell'; review = null; draw(cancel);
    });
    d.querySelector('#rental-confirm')?.addEventListener('click', () => {
      const choice = review; review = null;
      if (run !== r) { d.close(); return; }
      if (choice === 'buy' && rentalQuote(bundle(), r.s, term).ok) decide({ t: 'buyRental', age: r.s.age, term });
      else if (choice === 'sell' && r.s.rental) decide({ t: 'sellRental', age: r.s.age });
      draw('#rental-title');
    });
    if (focus) d.querySelector<HTMLElement>(focus)?.focus();
  };
  d.addEventListener('cancel', (e) => {
    if (!review) return;
    e.preventDefault(); d.querySelector<HTMLButtonElement>('#rental-back')?.click();
  });
  d.addEventListener('close', () => {
    d.remove();
    if (run === r) { r.paused = !wasRunning; r.last = performance.now(); syncPause(); root.querySelector<HTMLElement>('#spend')?.focus(); }
  });
  draw(); root.appendChild(d); d.showModal(); d.querySelector<HTMLElement>('#rental-title')?.focus();
}

let houseTerm = 30;
function loanPanel(bridge: boolean): void {
  const s = run!.s; const q = decisionQuote(bundle(), s).loan;
  const iso = s.born.iso, { rate, sym } = currencyOf(iso);
  const max = Math.floor(q.max * rate), ok = q.ok && max >= 1;
  const limit = money(max / rate, iso);
  const def = bridge ? Math.min(max, Math.ceil(q.bridgeNeed * rate)) : Math.floor(max / 2);
  openPanel(`<h2 tabindex="-1">${esc(t(bridge ? 'bridgeTitle' : 'loanTitle'))}</h2>
    ${bridge ? `<p class="prompt" id="bridge-msg">${esc(t('bridgeMsg', { amount: money(q.bridgeNeed, iso) }))}</p>` : ''}
    <dl class="facts"><dt>${esc(t('loanMax'))}</dt><dd id="l-max">${ok ? esc(limit) : '—'}${ok && q.src === 'proxy' ? ` <span class="badge">${esc(t('est'))}</span>` : ''}</dd>
    <dt>${esc(t('floatRate'))}</dt><dd>${pctR(q.rate)} <span class="badge" title="${esc(t('rateTitle'))}">${esc(t('est'))}</span></dd>
    ${q.noteKey && q.noteKey !== 'none' ? `<dt>${esc(t('ruleNote'))}</dt><dd><small id="l-rule">${esc(t(('rn_' + q.noteKey) as 'rn_tw'))}</small></dd>` : ''}</dl>
    ${ok ? `<label class="inline">${esc(t('loanAmt'))}${esc(t('finInputUnit', { sym }))} <input type="number" id="l-amt" min="1" max="${max}" value="${Math.max(1, def)}" inputmode="numeric"></label>
    <label class="inline">${esc(t('loanTerm'))} <input type="number" id="l-term" min="1" max="7" value="${bridge ? 3 : PARAMS.creditTerm.value}" inputmode="numeric"></label>
    ${bridge ? '' : `<fieldset><legend>${esc(t('loanUse'))}</legend><label><input type="radio" name="l-use" value="cash" checked> ${esc(t('useCash'))}</label><label><input type="radio" name="l-use" value="invest"> ${esc(t('useInvest'))}</label></fieldset>`}
    <p class="warn small">${esc(t('loanRisk'))}</p>` : `<p class="warn fin-why" id="l-why" role="status">${esc(gapText('loan', loanGap(q.ok ? { ...q, ok: false, why: q.why ?? 'cap' } : q, s), iso))}</p>`}`,
  ok ? (panel) => {
    const amt = Number((panel.querySelector('#l-amt') as HTMLInputElement).value), term = Number((panel.querySelector('#l-term') as HTMLInputElement).value);
    const errs: string[] = [];
    if (!Number.isSafeInteger(amt) || amt < 1 || amt > max) errs.push(t('loanAmtErr', { max: limit }));
    if (!Number.isInteger(term) || term < 1 || term > 7) errs.push(t('loanTermErr'));
    panel.querySelector('#p-errs')!.innerHTML = errs.map((x) => `<li>${esc(x)}</li>`).join('');
    if (errs.length) return false;
    const use = bridge ? 'bridge' : ((panel.querySelector('input[name=l-use]:checked') as HTMLInputElement).value as 'cash' | 'invest');
    decide({ t: 'loan', age: s.age, amount: amt / rate, term, purpose: use });
    return true;
  } : null);
  if (bridge && ok) (root.querySelector('#p-ok') as HTMLElement).textContent = t('bridgeOk');
}
function annuityPanel(): void {
  const s = run!.s; const q = decisionQuote(bundle(), s).annuity;
  const iso = s.born.iso, { rate, sym } = currencyOf(iso);
  const max = Math.floor(q.max * rate), ok = q.ok && max >= 1;
  const limit = money(max / rate, iso);
  openPanel(`<h2 tabindex="-1">${esc(t('annuityTitle'))}</h2>
    <p class="muted">${esc(t('annuityHelp'))}</p>
    ${ok ? `<p id="a-rate">${esc(t('annuityRate', { principal: money(10_000 / rate, iso), amount: money(q.per1000 * 10 / rate, iso) }))}</p>
    <label class="inline">${esc(t('annuityAmt'))}${esc(t('finInputUnit', { sym }))} <input type="number" id="a-amt" min="1" max="${max}" value="${Math.max(1, Math.floor(max / 2))}" inputmode="numeric"></label>` : `<p class="warn fin-why" id="a-why" role="status">${esc(gapText('annuity', annuityGap(q.ok ? { ...q, ok: false, why: q.why ?? 'nocash' } : q, s), iso))}</p>`}
    ${s.econ.annuity > 0 ? `<p>${esc(t('annuityHave', { amount: money(s.econ.annuity) }))}</p>` : ''}`,
  ok ? (panel) => {
    const amt = Number((panel.querySelector('#a-amt') as HTMLInputElement).value);
    if (!Number.isSafeInteger(amt) || amt < 1 || amt > max) { panel.querySelector('#p-errs')!.innerHTML = `<li>${esc(t('loanAmtErr', { max: limit }))}</li>`; return false; }
    decide({ t: 'annuity', age: s.age, amount: amt / rate });
    return true;
  } : null);
}

// ---------- P0-3 life choices & finance nudges (pause the clock; answers are recorded actions → replay)

/** v0.7.1: with auto-choice on, prompts the game raises by itself (nudges, bridge-loan offer) close after the same
 *  speed-scaled countdown as a decision card, instead of stopping time until a click. */
function autoDismiss(btnSel: string, textSel: string): void {
  if (!autoOn() || !run) return;
  const len = (root.querySelector(textSel)?.textContent ?? '').length;
  window.setTimeout(() => { (root.querySelector(btnSel) as HTMLElement | null)?.click(); }, autoCountdownSec(len, run.speed) * 1000);
}
function nudgeDue(): string | null {
  const s = run!.s; if (s.death) return null;
  const last = s.age - 1;
  const had = (id: string) => s.events.some((e) => e.age === last && e.id === id);
  // v0.8.1: no standalone first-salary invest prompt — investing lives in the spend·invest sheet (top row until a target is set)
  if (!nudged.has('house') && had('ch_marry_marry') && !s.house) return 'house';
  if (!nudged.has('annuity') && s.age === PARAMS.annuityMinAge.value + 5 && s.econ.cash > 0) return 'annuity';
  return null;
}
function showNudge(): void {
  const r = run!; const key = nudgeDue(); const box = root.querySelector('#choice') as HTMLElement | null;
  if (!key || !box) return;
  nudged.add(key);
  choiceReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  choiceResume = !r.paused; r.paused = true; syncPause();
  box.innerHTML = `<p class="kicker">${esc(t('years', { n: r.s.age }))}</p><h2 tabindex="-1" id="nudge-title">${esc(t(('nudge_' + key) as 'nudge_invest'))}</h2>
    <div class="row"><button class="primary" id="nudge-open">${esc(t('nudgeOpen'))}</button><button id="nudge-later">${esc(t('nudgeLater'))}</button></div>`;
  box.hidden = false; activateChoice(box);
  on('#nudge-later', hideChoice);
  on('#nudge-open', () => { const resume = choiceResume; hideChoice(); r.paused = true; if (key === 'invest') investPanel(); else if (key === 'house') housePanel(); else annuityPanel(); void resume; });
}


/** v0.9.0: non-blocking "new version — refresh" banner; refresh saves the life first, then reloads under the new worker */
export function showUpdatePrompt(w: SwLike): void {
  if (document.getElementById('update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar'; bar.className = 'update-bar'; bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>${esc(t('updateAvail'))}</span><button class="primary small" id="update-go">${esc(t('updateRefresh'))}</button><button class="ghost small" id="update-x" aria-label="${esc(t('updateLater'))}">${esc(t('updateLater'))}</button>`;
  document.body.appendChild(bar);
  bar.querySelector('#update-x')!.addEventListener('click', () => bar.remove());
  bar.querySelector('#update-go')!.addEventListener('click', () => {
    if (run) run.paused = true;
    applyUpdate(w, navigator.serviceWorker, persist, () => location.reload());
  });
}

function persist(): void {
  if (!run) return;
  writeSave({ v: 1, cfg: run.cfg, paceMin: run.paceMin, years: run.s.years.length, speed: run.speed, actions: run.s.actions.filter((a) => 'age' in a) });
}

async function replay(cfg: LifeConfig, years: number, acts: Action[]): Promise<LifeState | null> {
  await loadFinance(); // markets + housing + WPP before simulating (shared-link path arrives here too; single-flight makes repeats free)
  const b = drawBirth(index, cfg, undefined, wppLoaded());
  if ('infeasible' in b) return null;
  await preloadDemography(b.iso);
  let s = newLife(bundle(), cfg);
  if ('infeasible' in s) return null;
  const applyAt = (st: LifeState) => { for (const a of acts) if ('age' in a && a.age === st.age) st = applyAction(bundle(), st, a); return st; };
  for (let i = 0; i < years && !s.death; i++) { s = applyAt(s); s = advanceYear(bundle(), s, contentEvents); }
  if (!s.death) s = applyAt(s);
  return s;
}
// X4: resume the life in progress (deterministic replay of the recorded recipe)
async function resume(raw: NonNullable<ReturnType<typeof loadSave>>): Promise<void> {
  const sv = { ...raw, cfg: migrateSportsCfg(migrateSaveCfgHR(migrateSaveCfgL2(migrateSaveCfg(raw.cfg, raw.years), raw.years), raw.years), raw.years + (raw.actions?.some(a => a.t === 'choice' && a.age === raw.years) ? 1 : 0)) }; // C0: pre-v0.9.0 saves switch to occupations from here on; v0.24.0: pre-v0.24 saves keep the old health dynamics for their recorded years
  const act = beginAction(); if (!act) return;
  try {
    const s = await replay(sv.cfg, sv.years, sv.actions ?? []); // replay awaits the full finance prerequisites first
    if (!actionCurrent(act)) return; // navigated away while waiting: leave that screen (and the save) alone
    if (!s) { clearSave(); intro(); return; }
    if (s.death) { run = { s, cfg: sv.cfg, paceMin: sv.paceMin, speed: 1, paused: true, acc: 0, yearSec: 1, raf: 0, last: 0, skipping: false }; death(false); return; }
    startLife(s, sv.cfg, sv.paceMin, (SPEEDS as readonly number[]).includes(sv.speed) ? (sv.speed as Speed) : 1);
  } catch {
    if (actionCurrent(act)) showLoadError(); // save untouched: clicking Continue again retries
  } finally { endAction(act); }
}
// H11: reopen a past life's death record
async function reopen(l: PastLife): Promise<void> {
  if (!l.cfg) { toast(t('reopenNA')); return; }
  const cfg = migrateSportsCfg(migrateSaveCfgHR(l.cfg, 200), 200); // v0.24.0: a life recorded before health recovery replays with the old health dynamics
  const years = l.years ?? 200, acts = l.actions ?? [], paceMin = l.paceMin ?? 60, rec = l.rec; // captured at the click
  const act = beginAction(); if (!act) return;
  try {
    let s = await replay(cfg, years, acts); // replay awaits the full finance prerequisites first
    if (!actionCurrent(act)) return; // navigated away while waiting
    if (!s) { showLoadError(t('reopenNA')); return; }
    // v0.8.1: never depend on the recorded year count — if the replay stops short of death, run the life on to its end
    for (let i = 0; i < 200 && !s.death; i++) s = advanceYear(bundle(), s, contentEvents);
    if (!s.death) { showLoadError(t('reopenNA')); return; }
    run = { s, cfg, paceMin, speed: 1, paused: true, acc: 0, yearSec: 1, raf: 0, last: 0, skipping: false };
    death(false, true, rec, l);
  } catch {
    if (actionCurrent(act)) showLoadError(); // button re-enabled in finally: click again to retry
  } finally { endAction(act); }
}

// ---------- final moments (E1) + death record (E2) + share (E4)
function death(withEnding = false, reopened = false, rec?: PastRecord, reopenedLife?: PastLife): void {
  syncWake();
  const r = run!; const s = r.s; const d = s.death!; setMoneyCountry(s.born.iso);
  cancelAnimationFrame(r.raf);
  clearTimeout(autoTimer);
  const me = summarize(s);
  // v0.8.1: a reopened record renders from its stored snapshot (old saves without one fall back to re-simulating the peers)
  const peersN = rec?.peersN ?? 0;
  const peers = rec ? [] : companions(bundle(), s, PARAMS.companionsN.value, contentEvents);
  const rk = rec?.rk ?? ranks(me, peers);
  const nPeers = rec ? peersN : peers.length;
  const biography = biographyFor(s, rk.finalNetWorth);
  let pastLife = reopenedLife;
  if (!reopened) {
    clearSave();
    pastLife = { id: s.id, seed: s.seed, iso: s.born.iso, name: `${pn(s.name.full)}（${nameOf(s.born.iso)}）`, year: s.born.year, age: d.age, netWorth: me.finalNetWorth, at: s.born.year + d.age, cfg: r.cfg, years: s.years.length, actions: s.actions.filter((a) => 'age' in a), paceMin: r.paceMin, rec: { rk, peersN: peers.length } };
    addPastLife(pastLife);
  }
  const estYears = s.years.filter((y) => y.est.length).length;
  const calls = s.events.filter((e) => e.id === 'marginCall').length;
  const mktEst = s.years.filter((y) => y.est.some((k) => k.startsWith('mkt:'))).length;
  const end = ending(s, seriesAt(bundle().country(s.born.iso).series.gdpPcPpp, d.year).v);
  const pctOr = (x: number | null) => (x === null ? esc(t('pctNA')) : pctText(x));
  const adult = d.age >= 18;
  const hap = end.happiest;
  // v0.8.1: fill the happiest-year line from that year's own event vars (amounts were empty: 「孝親費（）」); drop leftover empty brackets
  const hapEv = hap?.eventId ? s.events.find((e) => e.age === hap.age && e.id === hap.eventId) ?? { id: hap.eventId } : undefined;
  const hapLine = hapEv ? evLine(hapEv).replace(/\{\w+\}/g, '').replace(/[（(]\s*[）)]/g, '') : '';
  const country = nameOf(s.born.iso);
  const en = getLang() === 'en';
  const cause = t(('dc_' + end.cause) as 'dc_heart');
  const e0 = lifeExpectancy(tableFor(bundle(), { ...s, age: 0 }));
  const diff = Math.round(d.age - e0);
  const edu = t(('edu_' + s.career.plan) as 'edu_none');
  const eduLine = s.career.plan === 'none' ? t('ds_edu_none') : t('ds_edu', { edu: en ? enEdu(s.career.plan, edu) : edu });
  const track = s.career.occ && occById(s.career.occ) ? occInSentence(occN(s.career.occ), 'inline') : s.career.trackSet ? t(('track_' + s.career.track) as 'track_private') : '';
  const story = t('deathStory', { name: pn(s.name.full), year: s.born.year, country: en ? enCountry(country) : country, age: d.age,
    edu: adult ? eduLine : '', work: adult && track ? t('ds_work', { track }) : '',
    family: s.family.spouse ? (s.family.children.length ? t('ds_family_kids', { spouse: pn(s.family.spouse.name), n: s.family.children.length }) : t('ds_family_spouse', { spouse: pn(s.family.spouse.name) })) : '' });
  const longer = 1 - rk.lifespan;
  const countries = [...new Set([s.born.iso, s.cur])].map(nameOf).join('、');
  // v0.13.0: "compare with my country" card — remembered choice, else the UI language's default
  const hasIso = (iso: string) => index.countries.some((c) => c.iso === iso);
  const myCountry = (): string => { const v = pref.get('epochs.mycountry.v1'); if (v && hasIso(v)) return v; const d = DEFAULT_MY_COUNTRY[getLang()]; return hasIso(d) ? d : 'USA'; };
  let myIso = myCountry();
  const cmpOptions = [...index.countries].map((c) => ({ iso: c.iso, n: nameOf(c.iso) })).sort((a, b) => a.n.localeCompare(b.n, locale())).map((c) => `<option value="${c.iso}" ${c.iso === myIso ? 'selected' : ''}>${esc(c.n)}</option>`).join('');
  view(`<div class="death-page">
<div class="dp-top"><button class="ghost" id="home-top">${esc(t('homeBack'))}</button></div>
${sharedLife ? `<p class="card replay-banner" id="replay-banner" role="status">${esc(t('replayBanner'))}</p>` : ''}
<h1 tabindex="-1" class="sr-only">${esc(t('deathPage'))}</h1>
<article class="cert death-cert" id="record" aria-label="${esc(t('recTitle'))}">
  <header class="band dark"><span class="serif">${esc(t('deathRecTitle'))}</span><span class="mono">${esc(t('certNo', { no: registryNo(s.born.iso, s.born.year, s.seed, 'D') }))}</span></header>
  <div class="cert-body">
    <p class="mono lbl">${esc(country)} · ${esc(t(s.born.sex === 'M' ? 'male' : 'female'))}</p>
    <h2 class="cert-name serif" id="rec-name">${esc(pn(s.name.full))}</h2>
    <p class="lead" id="died">${esc(country)} · ${esc(t('bornDied', { born: s.born.year, died: d.year }))} · ${esc(t('diedAt', { year: d.year, age: d.age }))}</p>
    <p class="story">${esc(story)}</p>
    <p class="cause-line serif" id="cause">${esc(cause)} <span class="badge" title="${esc(t('causeTitle'))}">${esc(t('est'))}</span></p>
    <p class="ctx">${esc(t('ctxLonger', { p: pctText(longer) }))} ${esc(t('ctxVsE0', { e0: e0.toFixed(1), diff: diff > 0 ? t('ctxMore', { n: diff }) : diff < 0 ? t('ctxLess', { n: -diff }) : t('ctxSame') }))}</p>
    <dl class="grid">
      <div><dt>${esc(t('g_span'))}</dt><dd>${s.born.year}–${d.year}</dd></div>
      <div><dt>${esc(t('g_place'))}</dt><dd>${esc(nameOf(s.cur))}</dd></div>
      ${adult ? `<div><dt>${esc(t('g_edu'))}</dt><dd>${esc(edu)}</dd></div><div><dt>${esc(t('g_job'))}</dt><dd>${esc(track || t('none'))}</dd></div>` : ''}
      <div><dt>${esc(t('g_partner'))}</dt><dd>${esc(pn(s.family.spouse?.name) || t('none'))}</dd></div>
      <div><dt>${esc(t('g_kids'))}</dt><dd id="rec-kids">${esc(s.family.children.length ? s.family.children.map((c) => pn(c.name)).join('、') : t('none'))}</dd></div>
      ${hap ? `<div><dt>${esc(t('g_happiest'))}</dt><dd id="happiest">${esc(t('happiestLine', { age: hap.age, year: hap.year }))}${hapLine ? `<br><small>${esc(hapLine)}</small>` : ''}</dd></div>` : ''}
      <div><dt>${esc(t('g_countries'))}</dt><dd>${esc(countries)}</dd></div>
      <div><dt>${esc(t('g_estate'))}</dt><dd>${esc(money(me.finalNetWorth))}</dd></div>
    </dl>
    <blockquote id="last-words"><span class="muted small">${esc(t('lastWords'))}</span><br>${esc(t(end.lastWords as 'lw_generic1', { ...end.vars, child: pn(end.vars.child), spouse: pn(end.vars.spouse) }))}</blockquote>
  </div>
</article>
<div class="dp-actions"><button class="ghost" id="share-open">${esc(t('shareOpen'))}</button><button class="ghost" id="replay-end">${esc(t('endReplay'))}</button></div>
${biographyMarkup(biography)}
<section class="card compare" id="compare" aria-live="polite"><h2 class="serif">${esc(t('cmpTitle'))}</h2><label class="small">${esc(t('cmpPick'))} <select id="cmp-country">${cmpOptions}</select></label><div id="cmp-body"></div><p class="muted small">${esc(t('cmpSrc'))}</p></section>
${epilogueHtml(s)}
<section class="card after">
<h2 class="serif">${esc(t('deathTitle'))}</h2>
<dl class="facts">
  <dt>${esc(t('lifetimeIncome'))}</dt><dd>${esc(money(me.lifetimeIncome))}</dd>
  <dt>${esc(t('taxPaid'))}</dt><dd id="tax">${esc(money(s.years.reduce((a, y) => a + y.tax, 0)))}</dd>
  <dt>${esc(t('finalNetWorth'))}</dt><dd id="nw">${esc(money(me.finalNetWorth))}</dd>
  <dt>${esc(t('pctLifespan'))}</dt><dd>${pctText(rk.lifespan)}</dd>
  <dt>${esc(t('pctIncome'))}</dt><dd>${pctOr(rk.lifetimeIncome)}</dd>
  <dt>${esc(t('pctNetWorth'))}</dt><dd id="pct-nw">${pctOr(rk.finalNetWorth)}</dd>
  <dt>${esc(t('lifePension'))}</dt><dd id="pen">${esc(money(s.years.reduce((a, y) => a + y.pension, 0)))}</dd>
  ${s.credit.defaults ? `<dt>${esc(t('defaults'))}</dt><dd id="defaults">${s.credit.defaults}</dd>` : ''}
  ${s.actions.some((a) => a.t === 'alloc') ? `<dt>${esc(t('marginCalls'))}</dt><dd id="calls">${calls}</dd><dt>${esc(t('mktEstYears'))}</dt><dd>${mktEst}</dd>` : ''}
</dl>
<p class="muted small">${esc(t('beatsNote'))}</p>
<p class="muted">${esc(t('peersLine', { n: nPeers }))}${estYears ? esc(t('peersEst', { n: estYears })) : ''}</p>
<h3 class="serif">${esc(t('mapTitle'))} <small class="mono">${esc(t('mapNote'))}</small></h3><div class="lifemap">${lifeMapHtml(s, e0)}</div>
${lineChart(s.years.map((y) => y.netWorth), { label: t('chartNetWorth'), color: '#2F5D8A' })}
${s.years.some((y) => y.debt > 0) ? lineChart(s.years.map((y) => y.debt), { label: t('chartDebt'), color: '#8E3B5A' }) : ''}
${lineChart(s.years.map((y) => y.income), { label: t('chartIncome'), color: '#B8902E' })}
<p class="muted">${esc(t('money'))}</p>
<p class="muted">${esc(t('seedWord'))} <code id="seed">${esc(s.seed)}</code> <button id="copy" class="link">${esc(t('copySeed'))}</button></p>
</section>
<p class="muted small death-help"><button class="link" id="death-help">${esc(t('deathHelp'))}</button></p>
<div class="row end-row"><button class="cta" id="again">${esc(t('again'))} <span aria-hidden="true">→</span></button><button class="ghost" id="home">${esc(t('home'))}</button></div>
<div class="sticky-foot"><button class="ghost" id="share-foot">${esc(t('shareOpen'))}</button><button class="cta" id="again-foot">${esc(t('again'))}</button></div>
</div>`);
  mountBiography(root, biography, pastLife, !reopened);
  // v0.13.0: fill the compare card (WPP data loads in the background; '—' until then)
  const drawCompare = (): void => {
    const w = wppLoaded();
    if (!w) void loadWpp().then(drawCompare).catch(() => { /* offline without the WPP file: keep '—' */ });
    const rows = compareRows(index, w, s.born.iso, myIso, s.born.year);
    const myName = nameOf(myIso);
    const labelOf = (k: CompareRow['key']) => t((k === 'e0' ? 'cmpE0' : k === 'q5' ? 'cmpQ5' : 'cmpGdp') as 'cmpE0');
    const val = (v: number | null, k: CompareRow['key']): string =>
      v === null ? '—' : k === 'e0' ? t('years', { n: v.toFixed(1) }) : k === 'q5' ? String(Math.round(v)) : moneyUsd(v);
    const rowHtml = (r: CompareRow): string => `<tr><td>${esc(labelOf(r.key))}</td><td>${esc(val(r.born, r.key))}</td><td>${esc(val(r.mine, r.key))}</td></tr>`;
    const diff = e0Diff(rows);
    const line = diff === null ? '' : s.born.iso === myIso ? t('cmpSame', { country: myName })
      : diff > 0 ? t('cmpMore', { country: myName, year: s.born.year, n: diff.toFixed(1) })
      : diff < 0 ? t('cmpLess', { country: myName, year: s.born.year, n: (-diff).toFixed(1) })
      : t('cmpEqual', { country: myName, year: s.born.year });
    const body = root.querySelector('#cmp-body') as HTMLElement | null;
    if (body) body.innerHTML = `<p id="cmp-line">${esc(line)}</p><table class="cmp-table"><thead><tr><th></th><th>${esc(nameOf(s.born.iso))}</th><th>${esc(myName)}</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table>`;
  };
  const cmpSel = root.querySelector('#cmp-country') as HTMLSelectElement | null;
  cmpSel?.addEventListener('change', () => { pref.set('epochs.mycountry.v1', cmpSel.value); myIso = cmpSel.value; drawCompare(); });
  drawCompare();
  const card: ShareCard = { app: APP.title, title: t('deathRecTitle'), name: pn(s.name.full), span: `${s.born.year}–${d.year} · ${t('years', { n: d.age })}`, country, cause, e0,
    facts: [t('shareFact1', { v: money(me.lifetimeIncome) }), hap ? t('shareFact2', { age: hap.age }) : edu, t('shareFact3', { p: pctText(rk.lifespan) })], map: s.years.map((y) => y.stats.happy),
    text: t('shareTextT', { name: pn(s.name.full), born: s.born.year, died: d.year, country, age: d.age, cause, app: APP.title }) };
  const again = () => { run = null; intro(); };
  on('#again', again); on('#again-foot', again); on('#death-help', openHelp);
  on('#home', () => { run = null; intro(); }); on('#home-top', () => { run = null; intro(); });
  on('#copy', () => { void navigator.clipboard?.writeText(s.seed).then(() => { (root.querySelector('#copy') as HTMLElement).textContent = t('copied'); }); });
  const link = () => replayLink(appBase(), payloadFrom(r.cfg, r.paceMin, s.actions, APP_VERSION));
  on('#share-open', () => void shareSheet(card, link)); on('#share-foot', () => void shareSheet(card, link));
  const fm = finalMoments(s, country, hap);
  const endingIn: EndingIn = { years: s.years.map((y) => y.calYear), portrait: portraitOf(s, 192), captions: fm.map((m) => m.caption), final: t('cap_final', { age: d.age, cause }), labels: { arm: t('endSkipArm'), done: t('endDone') },
    moments: fm.map((m) => ({ ...m, portrait: portraitOf({ ...s, age: m.age }, 192) })),
    lived: { n: esc(t('livedN', { n: d.age })), label: esc(t('livedLabel')), sub: esc(t('livedSub', { name: pn(s.name.full), born: s.born.year, died: d.year, country })) } };
  if (peers.length && peers[0] && run?.s.seed === s.seed) renderPeers('#dp-peers'); else void loadPeers(s);
  on('#replay-end', () => { playEnding(document.body, endingIn, () => undefined); });
  if (withEnding) playEnding(document.body, endingIn, (skipped) => { if (!skipped) void shareSheet(card, link); });
}
function epilogueHtml(s: LifeState): string {
  const relName = (m: Mourner) => (m.rel === 'friends' ? t('friendsN', { n: m.n ?? 0 }) : `${t(('rel_' + m.rel) as 'rel_child')} ${pn(m.name)}`);
  const mo = seeOff(s);
  const v = visited(s, index.countries.map((c) => c.iso));
  const mem = memorable(s, starred, BIG);
  const byAge = logByAge(s);
  const ages = [...byAge.keys()].sort((a, b) => a - b);
  return `<section class="card epilogue" id="epilogue"><h2 class="serif">${esc(t('epiTitle'))}</h2>
  <div class="epi-grid">
    <div id="dp-seeoff"><h3 class="serif">${esc(t('seeOffTitle'))}</h3>${mo.length ? `<ul class="chips-l">${mo.map((m) => `<li>${esc(relName(m))}</li>`).join('')}</ul>` : `<p class="muted">${esc(t('seeOffAlone'))}</p>`}</div>
    <div id="dp-hobbies"><h3 class="serif">${esc(t('hobbiesTitle'))}</h3><ul class="chips-l">${hobbies(s).map((h) => `<li>${esc(t(('hob_' + h) as 'hob_music'))}</li>`).join('')}</ul></div>
    <div id="dp-visited"><h3 class="serif">${esc(t('visitedTitle'))}</h3><p>${esc(t('livedIn', { list: v.lived.map(nameOf).join('、') }))}</p><p>${esc(v.trips.length ? t('tripsTo', { list: v.trips.map(nameOf).join('、') }) : t('noTrips'))}</p></div>
    <div><h3 class="serif">${esc(t('sameSecTitle'))}</h3><ul id="dp-peers" class="peers"><li class="muted small">${esc(t('peersLoading'))}</li></ul></div>
  </div>
  <h3 class="serif">${esc(t('memTitle'))}</h3>${mem.length ? `<ol class="mem" id="dp-mem"${contentLangAttr()}>${mem.map((e) => `<li><span class="mono la">${esc(t('years', { n: e.age }))}</span> ${e.starred ? '★ ' : ''}${esc(evLine(e))}</li>`).join('')}</ol>` : `<p class="muted" id="dp-mem">${esc(t('memEmpty'))}</p>`}
  <details class="full-log" id="dp-log"><summary class="serif">${esc(t('fullLogTitle'))} <small class="mono">${ages.length}</small></summary><ol class="log"${contentLangAttr()}>${logYearsHtml(byAge, ages, false, s)}</ol></details>
</section>`;
}
function finalMoments(s: LifeState, country: string, hap: { age: number } | undefined): { age: number; caption: string }[] {
  const out = [{ age: 0, caption: t('cap_born', { year: s.born.year, country }) }];
  const first = (id: string) => s.events.find((e) => e.id === id);
  for (const [id, key] of [['graduated', 'cap_graduated'], ['first_paycheck', 'cap_first_paycheck'], ['ch_marry_marry', 'cap_wedding'], ['ch_child_have', 'cap_child'], ['promotion', 'cap_promotion'], ['retire', 'cap_retire']] as const) {
    const e = first(id); if (e) out.push({ age: e.age, caption: t(key, { age: e.age }) });
  }
  if (hap) out.push({ age: hap.age, caption: t('cap_happiest', { age: hap.age }) });
  return out.sort((a, b) => a.age - b.age).slice(0, 7);
}
async function shareSheet(card: ShareCard, linkFor?: () => Promise<string | null>): Promise<void> {
  // v0.21.0 (B1+B2): death records get a replay link; the QR encodes it when short enough, else the site address
  const link = linkFor ? await linkFor().catch(() => null) : null;
  if (linkFor) card = { ...card, qr: link && link.length <= QR_MAX ? { text: link, label: t('qrReplay'), kind: 'replay' } : { text: appBase(), label: t('qrSite', { app: APP.nameEn }), kind: 'site' } };
  document.querySelector('#share-sheet')?.remove();
  const dlg = document.createElement('dialog'); dlg.className = 'sheet share'; dlg.id = 'share-sheet';
  const cv = document.createElement('canvas');
  drawShareCard(cv, card);
  const linkHtml = !linkFor ? '' : link ? `<label class="block small share-link">${esc(t('shareLink'))}<input id="sh-link-url" readonly value="${esc(link)}"></label><button class="ghost" id="sh-link">${esc(t('copyLink'))}</button>` : `<p class="muted small" id="sh-link-long">${esc(t('linkTooLong'))}</p>`;
  const url = cv.toDataURL('image/png');
  dlg.innerHTML = `<div class="share-grid"><img id="share-img" alt="${esc(card.name)}" src="${url}"${card.qr ? ` data-qr="${card.qr.kind}"` : ''}><div><h2 class="serif">${esc(t('shareTitle'))}</h2><p class="small">${esc(card.text)}</p>
    <div class="col-btns"><button class="cta" id="sh-share">${esc(t('shareImage'))}</button><a class="btn ghost" id="sh-save" download="${esc(card.name)}.png" href="${url}">${esc(t('saveImage'))}</a><button class="ghost" id="sh-copy">${esc(t('copyText'))}</button><button class="ghost" id="sh-close">${esc(t('close'))}</button></div>${linkHtml}
    <p class="muted small">${esc(t('longPress'))}</p></div></div>`;
  dlg.addEventListener('close', () => dlg.remove());
  root.appendChild(dlg); dlg.showModal();
  dlg.querySelector('#sh-close')!.addEventListener('click', () => dlg.close());
  dlg.querySelector('#sh-link')?.addEventListener('click', () => { void navigator.clipboard?.writeText(link ?? '').then(() => { (dlg.querySelector('#sh-link') as HTMLElement).textContent = t('linkCopied'); }); });
  dlg.querySelector('#sh-copy')!.addEventListener('click', () => { void navigator.clipboard?.writeText(card.text).then(() => { (dlg.querySelector('#sh-copy') as HTMLElement).textContent = t('copiedText'); }); });
  dlg.querySelector('#sh-share')!.addEventListener('click', () => {
    cv.toBlob((b) => {
      if (!b) return;
      const file = new File([b], `${card.name}.png`, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) void nav.share({ files: [file], text: card.text }).catch(() => undefined);
      else (dlg.querySelector('#sh-save') as HTMLElement).click();
    });
  });
}

function on(sel: string, fn: () => void): void {
  root.querySelector(sel)?.addEventListener('click', fn);
}
