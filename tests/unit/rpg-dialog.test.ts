// Epochs v2 option 2 "Dialog RPG" = the 「像素」(pixel) SKIN of a skin switcher; default 「經典」(classic) = current look.
// Direction change approved by the user 2026-12-08 23:33. Static checks on the shipped files. Written first (red).
// Attribute names: data-theme = light/dark (existing); data-skin = classic/pixel (new). Skin storage key: "eoo-theme".
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const has = (p: string) => existsSync(join(root, p));

const PIXEL_CSS = 'src/ui/pixel.css';
const ICONS_CSS = 'src/ui/pixel-icons.css';
const A11Y_CSS = 'src/ui/a11y.css';
const BOOT = 'public/skin-boot.js';
const SKIN_TS = 'src/ui/logic/skin.ts';
// sha256 of the approved draft font: Cubic 11 subset, 857 glyphs, renamed "EO Pixel Heading"
const FONT_SHA256 = '3e0dfc7f1721e9790cc6589aaa24aab67a62468a9a843e2e3c475510d3573b69';

/** selector preludes of a stylesheet (paren/brace aware; skips at-rule preludes and @font-face bodies) */
function selectorPreludes(css: string): string[] {
  const s = stripComments(css); const out: string[] = [];
  const walk = (text: string) => {
    let buf = ''; let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '{') {
        const prelude = buf.trim(); buf = '';
        let j = i + 1, d = 1;
        while (j < text.length && d > 0) { if (text[j] === '{') d++; else if (text[j] === '}') d--; j++; }
        if (prelude.startsWith('@media') || prelude.startsWith('@supports') || prelude.startsWith('@layer')) walk(text.slice(i + 1, j - 1));
        else if (!prelude.startsWith('@')) out.push(prelude);
        i = j; continue;
      }
      if (c !== '}') buf += c;
      i++;
    }
  };
  walk(s);
  return out;
}
function topLevelParts(sel: string): string[] {
  const parts: string[] = []; let d = 0, cur = '';
  for (const c of sel) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && d === 0) { parts.push(cur.trim()); cur = ''; } else cur += c; }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

describe('skins: font + licence', () => {
  it('ships the approved pixel heading subset and its OFL text in public/fonts', () => {
    const font = join(root, 'public/fonts/pixel-heading.woff2');
    expect(existsSync(font), 'public/fonts/pixel-heading.woff2').toBe(true);
    expect(createHash('sha256').update(readFileSync(font)).digest('hex')).toBe(FONT_SHA256);
    expect(read('public/fonts/OFL-pixel-heading.txt')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
  });

  it('licences/ASSETS.md lists the pixel heading font and the pixel icons', () => {
    const a = read('licences/ASSETS.md');
    expect(a).toMatch(/public\/fonts\/pixel-heading\.woff2/);
    expect(a).toMatch(/src\/ui\/pixel-icons\.css/);
  });

  it('exactly 6 woff2 files live in public/fonts (the offline precache count; public/ is precached regardless of skin)', () => {
    expect(readdirSync(join(root, 'public/fonts')).filter((f) => f.endsWith('.woff2')).sort()).toEqual([
      'fraunces.woff2', 'inter.woff2', 'mono.woff2', 'pixel-heading.woff2', 'sans-tc.woff2', 'serif-tc.woff2',
    ]);
  });
});

describe('skins: index.html markup (skip link, safe area, boot script, switch, theme-color)', () => {
  it('viewport allows safe-area insets (viewport-fit=cover)', () => {
    expect(read('index.html')).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover" \/>/);
  });

  it('has a skip link to #app as the first element in <body>, before the skin switch and <main>; <main id="app"> can receive focus', () => {
    const html = read('index.html');
    const skip = html.indexOf('<a class="skip-link" href="#app">跳到主要內容</a>');
    const sw = html.indexOf('class="skin-switch"');
    const main = html.search(/<main id="app"[^>]*>/);
    expect(skip, 'skip link').toBeGreaterThan(-1);
    expect(skip).toBeLessThan(main);
    expect(sw, 'skin switch').toBeGreaterThan(-1);
    expect(html.search(/<body>\s*<a class="skip-link"/), 'skip link first in body').toBeGreaterThan(-1);
    expect(skip).toBeLessThan(sw);
    expect(html).toMatch(/<main id="app" tabindex="-1" aria-live="polite">/);
  });

  it('loads the external classic boot script in <head> (CSP script-src \'self\' forbids inline scripts)', () => {
    const html = read('index.html');
    expect(html).toMatch(/<script src="\.\/skin-boot\.js"><\/script>/);
    const boot = html.indexOf('<script src="./skin-boot.js">');
    expect(boot).toBeLessThan(html.indexOf('</head>'));
    expect(boot).toBeLessThan(html.search(/<script type="module"/)); // module may sit in <body> on main
    expect(html).not.toMatch(/<script>(?!\s*<\/script>)/);
    expect(has(BOOT), BOOT).toBe(true);
  });

  it('skin switch is a radiogroup 「經典／像素」 outside #app, classic checked by default in markup (no JS → classic)', () => {
    const html = read('index.html');
    const m = /<div class="skin-switch" role="radiogroup" aria-label="[^"]+">([\s\S]*?)<\/div>/.exec(html);
    expect(m, 'radiogroup').not.toBeNull();
    const inner = m![1]!;
    expect(inner).toMatch(/<button type="button" role="radio" data-skin="classic" aria-checked="true">經典<\/button>/);
    expect(inner).toMatch(/<button type="button" role="radio" data-skin="pixel" aria-checked="false">像素<\/button>/);
    expect(html).not.toMatch(/<html[^>]*data-skin=/); // no JS → classic
    const body = html.slice(html.indexOf('<body'));
    const mainEnd = body.indexOf('</main>');
    expect(body.indexOf('class="skin-switch"'), 'skin switch after </main> (phones: in flow at the end of the page)').toBeGreaterThan(mainEnd);
  });

  it('static theme-color metas are the classic colours (light/dark), so no JS → classic', () => {
    const html = read('index.html');
    expect(html).toMatch(/<meta name="theme-color" content="#F6F1E7" media="\(prefers-color-scheme: light\)" \/>/);
    expect(html).toMatch(/<meta name="theme-color" content="#14161C" media="\(prefers-color-scheme: dark\)" \/>/);
  });
});

describe('skins: registry + boot', () => {
  it('registry lists classic and pixel with labels 經典/像素 and does not reuse the light/dark key', () => {
    expect(has(SKIN_TS), SKIN_TS).toBe(true);
    const ts = read(SKIN_TS);
    expect(ts).toMatch(/SKIN_KEY = 'eoo-theme'/);
    expect(ts).toMatch(/id: 'classic', label: '經典'/);
    expect(ts).toMatch(/id: 'pixel', label: '像素'/);
    expect(ts).toMatch(/setAttribute\('data-skin'/);
    expect(ts).not.toMatch(/setAttribute\('data-theme'|epochs\.theme\.v1/);
    expect(read('src/ui/logic/theme.ts')).toMatch(/epochs\.theme\.v1|Theme/); // existing light/dark module untouched in role
  });

  it('boot script reads eoo-theme, sets data-skin before paint, and its skin list matches the registry', () => {
    const boot = read(BOOT);
    expect(boot).toMatch(/localStorage\.getItem\('eoo-theme'\)/);
    expect(boot).toMatch(/setAttribute\('data-skin'/);
    expect(boot).not.toMatch(/data-theme/);
    const list = (src: string) => [...src.matchAll(/'(classic|pixel)'/g)].map((x) => x[1]);
    const bootList = /SKINS\s*=\s*\[([^\]]*)\]/.exec(boot)?.[1] ?? '';
    const regList = /SKINS[^=]*=\s*\[([\s\S]*?)\];/.exec(read(SKIN_TS))?.[1] ?? '';
    expect([...new Set(list(bootList))]).toEqual(['classic', 'pixel']);
    expect([...new Set([...regList.matchAll(/id: '(classic|pixel)'/g)].map((x) => x[1]))]).toEqual(['classic', 'pixel']);
  });

  it('the draft switcher pixel.ts does not exist and nothing references data-px / ?px / epochs.px', () => {
    expect(has('src/ui/pixel.ts')).toBe(false);
    for (const f of ['src/main.ts', 'index.html', BOOT, SKIN_TS, PIXEL_CSS, A11Y_CSS]) if (has(f)) expect(read(f), f).not.toMatch(/data-px|epochs\.px|[?&]px=/);
  });
});

describe('skins: stylesheet wiring and scoping', () => {
  it('main.ts imports style.css → a11y.css → pixel-icons.css → pixel.css and initialises the skin switch', () => {
    const m = read('src/main.ts');
    expect(m).toMatch(/import '\.\/ui\/style\.css';\nimport '\.\/ui\/a11y\.css';\nimport '\.\/ui\/pixel-icons\.css';\nimport '\.\/ui\/pixel\.css';\n/);
    expect(m).toMatch(/initSkinSwitch\(\)/);
    expect(m).toMatch(/watchForUpdate/); // main's v0.9.0 update prompt wiring must survive
  });

  it('every selector in pixel.css (except @font-face) is scoped to [data-skin="pixel"]', () => {
    const preludes = selectorPreludes(read(PIXEL_CSS));
    expect(preludes.length).toBeGreaterThan(50);
    const unscoped = preludes.flatMap(topLevelParts).filter((p) => !p.includes('[data-skin="pixel"]'));
    expect(unscoped).toEqual([]);
  });

  it('pixel.css defines the opt2 "blue hour + coin gold" palette, the pixel heading face and the opt2 RPG hooks', () => {
    const css = stripComments(read(PIXEL_CSS));
    for (const v of ['light-dark(#E8EDF6, #0D1426)', 'light-dark(#12203B, #E8EEFF)', 'light-dark(#F0B323, #FFC83D)', 'light-dark(#1F4E9C, #8DB4FF)']) expect(css, v).toContain(v);
    for (const v of ['#F7F5EF', '#0D6B68', '#D9E5C8', '--ledger-line', '--ledger-margin']) expect(css, v).not.toContain(v);
    expect(css).toMatch(/@font-face \{ font-family: "EO Pixel Heading"; src: url\("\/fonts\/pixel-heading\.woff2"\) format\("woff2"\);/);
    expect(css).toMatch(/:root\[data-skin="pixel"\] :is\(\.dec-head, \.modal > \.kicker, \.sheet-head\)/);
    expect(css).toMatch(/:root\[data-skin="pixel"\] \.opt::before\{/);
    expect(css).toMatch(/repeating-linear-gradient\(90deg, transparent 0 calc\(10% - 2px\)/);
    expect(css).toMatch(/--i: var\(--ico-heart\)/);
    expect(css).toMatch(/:root\[data-skin="pixel"\] \.stats\{ grid-template-columns: 7em 1fr 2\.4em; \}/);
    expect(existsSync(join(root, ICONS_CSS)), ICONS_CSS).toBe(true);
    expect(read(ICONS_CSS)).toMatch(/--ico-coin: url\("data:image\/svg\+xml/);
  });

  it('a11y.css carries the shared accessibility fixes for BOTH skins (focus ring, scroll padding, safe area, 44px, star hit area, skip link, scene labels)', () => {
    const css = stripComments(read(A11Y_CSS));
    expect(css).toMatch(/outline: 3px solid var\(--ring\)/);
    expect(css).toMatch(/html \{ scroll-padding-top: 84px; touch-action: manipulation; \}/);
    expect(css).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(css).toMatch(/@media \(max-width: 700px\), \(pointer: coarse\)/);
    expect(css).toMatch(/min-height: 44px/);
    expect(css).toMatch(/\.ev \.star::after \{ content: ""; position: absolute; inset: -12px -10px; \}/);
    expect(css).toMatch(/\.skip-link:focus-visible \{ top: 8px;/);
    expect(css).toMatch(/:root \.scene-banner :is\(\.scene-label, \.scene-year\) \{ background: rgba\(20, 22, 28, \.85\);/);
    expect(css).toMatch(/overscroll-behavior: contain/);
    expect(css).toMatch(/text-wrap: balance/);
  });

  it('classic-only contrast fixes are scoped to :not([data-skin="pixel"]) (ink3, badge, dots, dark band, ring)', () => {
    const css = stripComments(read(A11Y_CSS));
    expect(css).toMatch(/:root:root:not\(\[data-skin="pixel"\]\) \{ --ink3: #676C7D; \}/);
    expect(css).toMatch(/--ink3: #8A8C95;/);
    expect(css).toMatch(/:root:not\(\[data-skin="pixel"\]\) \.badge \{ color: var\(--ink2\); \}/);
    expect(css).toMatch(/:root:not\(\[data-skin="pixel"\]\) \.dots \{ color: var\(--ink2\); \}/);
    expect(css).toMatch(/--band: #537396;/);
    expect(css).toMatch(/:root:root:not\(\[data-skin="pixel"\]\) \{ --ring: #2F5D8A; \}/);
  });

  it('classic light .chip.up (spend sheet effects) uses a darker green, dark theme keeps --good (found by the all-states contrast sweep: 4.28:1)', () => {
    const css = stripComments(read(A11Y_CSS));
    expect(css).toMatch(/:root:not\(\[data-skin="pixel"\]\):not\(\[data-theme="dark"\]\) \.chip\.up \{ color: #467043; \}/);
    expect(css).toMatch(/prefers-color-scheme: dark\) \{ :root:not\(\[data-skin="pixel"\]\):not\(\[data-theme="light"\]\) \.chip\.up \{ color: var\(--good\); \} \}/);
  });

  it('the skin switch itself is at least 44px tall', () => {
    expect(stripComments(read(A11Y_CSS))).toMatch(/\.skin-switch button \{ min-height: 44px; min-width: 44px;/);
  });
});
