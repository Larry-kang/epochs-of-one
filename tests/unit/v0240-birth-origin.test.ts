// v0.24.0: the birth card explains how a random birthplace was drawn — only for a random start, never for a picked country.
import { describe, it, expect } from 'vitest';
import { birthOriginKey } from '../../src/ui/logic/odds.ts';
import table from '../../src/content/i18n/table.json' with { type: 'json' };

const ui = (table as unknown as { strings: { ui: Record<string, (string | null)[]> } }).strings.ui;

describe('birth card origin line', () => {
  it('random start (no constraints) → drawn by births', () => {
    expect(birthOriginKey({})).toBe('certOriginBirths');
    expect(birthOriginKey({ constraints: { country: { kind: 'random' }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } })).toBe('certOriginBirths');
  });
  it('random by population → population line', () => {
    expect(birthOriginKey({ by: 'pop' })).toBe('certOriginPop');
  });
  it('manually picked country → no line', () => {
    expect(birthOriginKey({ constraints: { country: { kind: 'fixed', value: 'JPN' }, sex: { kind: 'random' }, quintile: { kind: 'random' }, urban: { kind: 'random' } } })).toBeNull();
  });
  it('translated for zh-TW, en, ja, ko', () => {
    for (const k of ['certOriginBirths', 'certOriginPop']) {
      const row = ui[k]; expect(row, k).toBeDefined();
      for (const i of [0, 1, 2, 3]) expect(row![i], k + ':' + i).toBeTruthy();
    }
    expect(ui.certOriginBirths![0]).toBe('你的出生地依全球出生數隨機抽出');
  });
});
