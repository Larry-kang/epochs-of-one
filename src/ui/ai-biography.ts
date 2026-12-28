import { t, esc } from './i18n.ts';
import { biographyEnabled, biographyFields, readBiography, requestBiography, writeBiography, rememberMemorialBiography, readMemorialBiography, type BiographyFields } from './logic/ai-biography.ts';
import type { LifeState } from '../engine/life/state.ts';
import type { PastLife } from '../storage/save.ts';

interface Turnstile {
  render(container: HTMLElement, options: {
    sitekey: string; callback(token: string): void; 'error-callback'(): void;
    'expired-callback'(): void; 'timeout-callback'(): void; 'before-interactive-callback'(): void; 'unsupported-callback'(): void;
    'refresh-expired': 'never'; 'refresh-timeout': 'never'; 'response-field': false;
    appearance: 'interaction-only'; retry: 'never'; size: 'flexible';
  }): string;
  remove(widget: string): void;
}
const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() as string | undefined;
const enabled = biographyEnabled(import.meta.env.VITE_AI_BIOGRAPHY, siteKey);
function turnstileApi(): Turnstile | undefined {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}
let loading: Promise<Turnstile> | undefined;
function loadTurnstile(): Promise<Turnstile> {
  const existing = turnstileApi();
  if (existing) return Promise.resolve(existing);
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl; script.async = true; script.defer = true;
    const fail = () => { clearTimeout(timer); script.remove(); reject(new Error('Turnstile unavailable')); };
    const timer = window.setTimeout(fail, 15000);
    script.onload = () => {
      const api = turnstileApi();
      if (!api) { fail(); return; }
      clearTimeout(timer); resolve(api);
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch((error: unknown) => { loading = undefined; throw error; });
  return loading;
}
function challenge(host: HTMLElement, signal: AbortSignal, automatic: boolean): Promise<string> {
  return loadTurnstile().then((api) => new Promise<string>((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Cancelled')); return; }
    let widget: string | undefined;
    let complete = false;
    function finish(token?: string): void {
      if (complete) return;
      complete = true; clearTimeout(timer); signal.removeEventListener('abort', abort);
      if (widget !== undefined) { try { api.remove(widget); } catch { /* already removed */ } }
      if (token) resolve(token); else reject(new Error('Verification failed'));
    }
    const abort = () => finish();
    const timer = window.setTimeout(abort, automatic ? 12000 : 120000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      widget = api.render(host, {
        sitekey: siteKey!, callback: finish, 'error-callback': abort, 'expired-callback': abort,
        'timeout-callback': abort, 'unsupported-callback': abort,
        'before-interactive-callback': () => { if (automatic) abort(); },
        'refresh-expired': 'never', 'refresh-timeout': 'never', 'response-field': false,
        appearance: 'interaction-only', retry: 'never', size: 'flexible',
      });
      if (complete) { try { api.remove(widget); } catch { /* callback completed synchronously */ } }
    } catch { finish(); }
  }));
}
const cache = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
};
export function biographyMarkup(fields: BiographyFields | null): string {
  const cached = fields && readBiography(cache, fields);
  if (!enabled && !cached) return '';
  return `<section class="card ai-biography" id="ai-biography" aria-labelledby="ai-biography-title">
    <h2 class="serif" id="ai-biography-title">${esc(t('aiBioTitle'))}</h2>
    <p class="small muted">${esc(t(cached ? 'aiBioLocalNotice' : 'aiBioNotice'))}</p>
    ${fields && enabled ? `<button class="ghost" type="button" id="ai-biography-generate">${esc(t('aiBioGenerate'))}</button>` : ''}
    <div id="ai-biography-challenge"></div>
    <p id="ai-biography-status" class="small muted" role="status">${fields ? '' : esc(t('aiBioUnsupported'))}</p>
    <p id="ai-biography-result" lang="zh-TW" hidden></p>
  </section>`;
}
export function biographyFor(s: LifeState, wealthRank: number | null): BiographyFields | null {
  // Cache reads remain available even if the network feature is disabled.
  return biographyFields(s, wealthRank);
}
export function memorialBiography(life: PastLife): string | null {
  return readMemorialBiography(cache, life);
}
export function mountBiography(root: HTMLElement, fields: BiographyFields | null, life?: PastLife, automatic = true): void {
  if (!fields) return;
  const section = root.querySelector<HTMLElement>('#ai-biography');
  const button = section?.querySelector<HTMLButtonElement>('#ai-biography-generate');
  const host = section?.querySelector<HTMLElement>('#ai-biography-challenge');
  const status = section?.querySelector<HTMLElement>('#ai-biography-status');
  const result = section?.querySelector<HTMLElement>('#ai-biography-result');
  if (!section || !host || !status || !result) return;
  const show = (text: string): void => {
    // Generated output is never interpolated into HTML or passed through Markdown.
    result.textContent = text; result.hidden = false; if (button) button.hidden = true;
    status.textContent = t('aiBioReady');
    if (life) rememberMemorialBiography(cache, life, fields);
  };
  const cached = readBiography(cache, fields);
  if (cached) { show(cached); return; }
  if (!enabled || !button) return;
  let running = false;
  const generate = async (background: boolean): Promise<void> => {
    if (running || !section.isConnected) return;
    const existing = readBiography(cache, fields);
    if (existing) { show(existing); return; }
    running = true; button.disabled = true; button.hidden = background;
    status.textContent = t('aiBioVerify');
    const controller = new AbortController();
    const observer = new MutationObserver(() => { if (!section.isConnected) controller.abort(); });
    observer.observe(root, { childList: true, subtree: true });
    let deadline = 0;
    try {
      let token: string;
      try { token = await challenge(host, controller.signal, background); } catch {
        if (section.isConnected) status.textContent = t('aiBioVerificationFailed');
        return;
      }
      if (!section.isConnected || controller.signal.aborted) return;
      status.textContent = t('aiBioLoading');
      deadline = window.setTimeout(() => controller.abort(), 20000);
      const reply = await requestBiography(fetch, fields, token, controller.signal);
      if (!section.isConnected) return;
      if (reply.kind === 'ok' && !controller.signal.aborted) { writeBiography(cache, fields, reply.text); show(reply.text); }
      else status.textContent = t(reply.kind === 'limited' ? 'aiBioLimited' : reply.kind === 'unavailable' ? 'aiBioUnavailable' : reply.kind === 'verify' ? 'aiBioVerificationFailed' : 'aiBioFailed');
    } finally {
      observer.disconnect(); clearTimeout(deadline); host.replaceChildren(); running = false;
      if (section.isConnected) { button.disabled = false; button.hidden = !result.hidden; }
    }
  };
  button.addEventListener('click', () => { void generate(false); });
  if (automatic) void generate(true);
}
