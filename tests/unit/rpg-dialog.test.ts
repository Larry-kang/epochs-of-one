// v2 option 2 "Dialog RPG" pixel style — static checks on the shipped files (assets, markup, stylesheet, no draft switcher).
// Written first (red) before the style is ported; see /workspace/epochs-pr/opencode-spec.md.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const PIXEL_CSS = 'src/ui/pixel.css';
const ICONS_CSS = 'src/ui/pixel-icons.css';
// sha256 of the approved draft font: Cubic 11 subset, 857 glyphs, renamed "EO Pixel Heading"
const FONT_SHA256 = '3e0dfc7f1721e9790cc6589aaa24aab67a62468a9a843e2e3c475510d3573b69';

describe('RPG dialog: font + licence', () => {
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

  it('exactly 6 woff2 files live in public/fonts (the offline precache count)', () => {
    expect(readdirSync(join(root, 'public/fonts')).filter((f) => f.endsWith('.woff2')).sort()).toEqual([
      'fraunces.woff2', 'inter.woff2', 'mono.woff2', 'pixel-heading.woff2', 'sans-tc.woff2', 'serif-tc.woff2',
    ]);
  });
});

describe('RPG dialog: index.html markup', () => {
  it('viewport allows safe-area insets (viewport-fit=cover)', () => {
    expect(read('index.html')).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover" \/>/);
  });

  it('has a skip link to #app before <main>, and <main id="app"> can receive focus', () => {
    const html = read('index.html');
    const skip = html.indexOf('<a class="skip-link" href="#app">跳到主要內容</a>');
    const main = html.search(/<main id="app"[^>]*>/);
    expect(skip, 'skip link').toBeGreaterThan(-1);
    expect(skip).toBeLessThan(main);
    expect(html).toMatch(/<main id="app" tabindex="-1" aria-live="polite">/);
  });

  it('theme-color follows the OS scheme with the opt2 paper colours', () => {
    const html = read('index.html');
    expect(html).toMatch(/<meta name="theme-color" content="#E8EDF6" media="\(prefers-color-scheme: light\)" \/>/);
    expect(html).toMatch(/<meta name="theme-color" content="#0D1426" media="\(prefers-color-scheme: dark\)" \/>/);
    expect(html).not.toMatch(/content="#F6F1E7"/);
  });
});

describe('RPG dialog: stylesheet wiring, opt2 only, no draft switcher', () => {
  it('main.ts imports the icon masks and pixel.css right after style.css and never calls a switcher', () => {
    const m = read('src/main.ts');
    expect(m).toMatch(/import '\.\/ui\/style\.css';\nimport '\.\/ui\/pixel-icons\.css';\nimport '\.\/ui\/pixel\.css';\n/);
    expect(m).not.toMatch(/pixel\.ts|initPixel|VITE_PX|epochs\.px/);
    expect(m).toMatch(/watchForUpdate/); // main's v0.9.0 update prompt wiring must survive
  });

  it('the draft switcher pixel.ts does not exist and nothing references data-px / ?px', () => {
    expect(existsSync(join(root, 'src/ui/pixel.ts'))).toBe(false);
    for (const f of ['src/main.ts', 'index.html']) expect(read(f), f).not.toMatch(/data-px|epochs\.px|[?&]px=/);
    if (existsSync(join(root, PIXEL_CSS))) expect(stripComments(read(PIXEL_CSS))).not.toMatch(/data-px/);
    expect(existsSync(join(root, PIXEL_CSS)), PIXEL_CSS).toBe(true);
  });

  it('pixel.css defines the opt2 "blue hour + coin gold" palette and no opt1 / opt3 palette', () => {
    const css = stripComments(read(PIXEL_CSS));
    for (const v of ['light-dark(#E8EDF6, #0D1426)', 'light-dark(#12203B, #E8EEFF)', 'light-dark(#F0B323, #FFC83D)', 'light-dark(#1F4E9C, #8DB4FF)']) expect(css, v).toContain(v);
    for (const v of ['#F7F5EF', '#0D6B68', '#D9E5C8', '--ledger-line', '--ledger-margin']) expect(css, v).not.toContain(v);
    expect(css).toMatch(/@font-face \{ font-family: "EO Pixel Heading"; src: url\("\/fonts\/pixel-heading\.woff2"\) format\("woff2"\);/);
  });

  it('pixel.css keeps the opt2 RPG hooks: dialog title bar, ▶ cursor, HP segments, icons', () => {
    const css = stripComments(read(PIXEL_CSS));
    expect(css).toMatch(/:root:root :is\(\.dec-head, \.modal > \.kicker, \.sheet-head\)/);
    expect(css).toMatch(/:root:root \.opt::before \{/);
    expect(css).toMatch(/repeating-linear-gradient\(90deg, transparent 0 calc\(10% - 2px\)/);
    expect(css).toMatch(/--i: var\(--ico-heart\)/);
    expect(existsSync(join(root, ICONS_CSS)), ICONS_CSS).toBe(true);
    expect(read(ICONS_CSS)).toMatch(/--ico-coin: url\("data:image\/svg\+xml/);
  });

  it('HP-bar column template sits on .stats (main v0.13.1 made .stat a subgrid)', () => {
    const css = stripComments(read(PIXEL_CSS));
    expect(css).toMatch(/:root:root \.stats \{ grid-template-columns: 7em 1fr 2\.4em; \}/);
    expect(css).not.toMatch(/\.stat \{[^}]*grid-template-columns/);
  });

  it('pixel.css carries the web-design-guidelines fixes (focus ring, scroll padding, safe area, 44px touch, skip link)', () => {
    const css = stripComments(read(PIXEL_CSS));
    expect(css).toMatch(/outline: 3px solid var\(--ring\)/);
    expect(css).toMatch(/html \{ scroll-padding-top: 84px; touch-action: manipulation; \}/);
    expect(css).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(css).toMatch(/@media \(max-width: 700px\), \(pointer: coarse\)/);
    expect(css).toMatch(/min-height: 44px/);
    expect(css).toMatch(/\.ev \.star::after \{ content: ""; position: absolute; inset: -12px -10px; \}/);
    expect(css).toMatch(/\.skip-link:focus-visible \{ top: 8px;/);
    expect(css).toMatch(/:root \.scene-banner :is\(\.scene-label, \.scene-year\) \{ background: rgba\(20, 22, 28, \.85\); color: #fff;/);
    expect(css).toMatch(/:root \.dots \{ color: var\(--accent-text\); \}/);
  });
});
