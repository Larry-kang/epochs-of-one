// Issue #44b: future years beyond the last data year carry the latest value forward; the fact text must not call it 「當年」.
import { describe, it, expect, afterEach } from 'vitest';
import { loadBundleFromDisk } from '../../src/engine/data/nodeLoader.ts';
import { factFor } from '../../src/ui/logic/facts.ts';
import { setLang, type Lang } from '../../src/ui/i18n.ts';

const data = loadBundleFromDisk();
const c = data.country('TWN');
const demo = data.demography('TWN');
const lastGdp = c.series.gdpPcPpp.from + c.series.gdpPcPpp.v.length - 1;
const lastUnemp = c.series.unemp.from + c.series.unemp.v.length - 1;

afterEach(() => setLang('zh-TW'));

describe('Issue #44b future-year fact wording', () => {
  it('data ends in a known year so the future case is real', () => {
    expect(lastGdp).toBeGreaterThanOrEqual(2023);
    expect(lastUnemp).toBeGreaterThanOrEqual(2023);
  });

  it('zh-TW: future-year GDP and unemployment facts say 「最近一年資料（推估）」 instead of 「當年」', () => {
    setLang('zh-TW');
    const gdp = factFor('d_lost_wallet', c, '台灣', lastGdp + 5, demo, data.wpp);
    const career = factFor('career', c, '台灣', lastUnemp + 5, demo, data.wpp)!;
    for (const f of [gdp!, career]) {
      expect(f.text).toContain('最近一年資料（推估）');
      expect(f.text).not.toContain('當年');
      expect(f.est).toBe(true);
    }
  });

  it('zh-TW: real historical years keep 「當年」', () => {
    setLang('zh-TW');
    expect(factFor('career', c, '台灣', 2000, demo, data.wpp)!.text).toContain('當年');
    expect(factFor('career', c, '台灣', 2000, demo, data.wpp)!.text).not.toContain('最近一年資料');
  });

  it('zh-TW: the last data year itself is not treated as future', () => {
    setLang('zh-TW');
    expect(factFor('career', c, '台灣', lastUnemp, demo, data.wpp)!.text).not.toContain('最近一年資料');
  });

  for (const [lang, thatYear] of [['en', /that year/], ['ja', /その年/], ['ko', /그해/]] as [Lang, RegExp][]) {
    it(`${lang}: future-year unemployment fact drops the "that year" phrasing`, () => {
      setLang(lang);
      const f = factFor('career', c, 'Taiwan', lastUnemp + 5, demo, data.wpp)!;
      expect(f.text).not.toMatch(thatYear);
      expect(f.text).not.toMatch(/NaN|undefined/);
    });
  }
});
