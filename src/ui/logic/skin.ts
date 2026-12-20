/** Skin (visual theme) registry — 經典 (classic, default) / 像素 (pixel, v2 option 2 "Dialog RPG").
 *  Independent of light/dark, which keeps its own existing attribute + storage key (see logic/theme.ts).
 *  Skin uses html[data-skin="pixel"] (absent = classic) + localStorage "eoo-theme".
 *  Adding a skin = one entry here + one variable block in its CSS + the same id in public/skin-boot.js. */
export interface Skin { id: string; label: string; themeColor: { light: string; dark: string } }
export const SKIN_KEY = 'eoo-theme';
const CLASSIC: Skin = { id: 'classic', label: '經典', themeColor: { light: '#F6F1E7', dark: '#14161C' } };
export const SKINS: readonly Skin[] = [
  { id: 'classic', label: '經典', themeColor: { light: '#F6F1E7', dark: '#14161C' } },
  { id: 'pixel', label: '像素', themeColor: { light: '#E8EDF6', dark: '#0D1426' } },
];

export function readSkin(): string {
  try { const v = localStorage.getItem(SKIN_KEY); const hit = SKINS.find((s) => s.id === v);
    return hit ? hit.id : 'classic'; } catch { return 'classic'; }
}

export function applySkin(id: string): void {
  const skin = SKINS.find((s) => s.id === id) ?? CLASSIC;
  const root = document.documentElement;
  if (skin.id === 'classic') root.removeAttribute('data-skin'); else root.setAttribute('data-skin', skin.id);
  try { localStorage.setItem(SKIN_KEY, skin.id); } catch { /* storage blocked: still applied for this page */ }
  document.querySelectorAll<HTMLButtonElement>('.skin-switch [role="radio"]').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.skin === skin.id));
  });
  syncThemeColor(skin);
}

/** One <meta name="theme-color"> per prefers-color-scheme, colours from the skin registry. */
export function syncThemeColor(skin: Skin = SKINS.find((s) => s.id === readSkin()) ?? CLASSIC): void {
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m) => {
    const dark = (m.getAttribute('media') ?? '').includes('dark');
    m.setAttribute('content', dark ? skin.themeColor.dark : skin.themeColor.light);
  });
}

/** Wire the persistent switch from index.html; the app moves the same node between header and menu. */
export function initSkinSwitch(): void {
  applySkin(readSkin());
  const group = document.querySelector<HTMLElement>('.skin-switch');
  if (!group) return;
  group.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="radio"]');
    if (b?.dataset.skin) { applySkin(b.dataset.skin); b.focus(); }
  });
  group.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const i = radios.findIndex((r) => r === document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = radios[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? radios.length - 1 : 1)) % radios.length];
    if (!next) return;
    applySkin(next.dataset.skin ?? 'classic'); next.focus();
  });
}
