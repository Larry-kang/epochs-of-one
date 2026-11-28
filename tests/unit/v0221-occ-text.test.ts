// v0.22.1: occupation names with a category prefix (創業：… / Startup: … / 起業：… / 창업: …) must not double up inside sentences.
import { describe, it, expect } from 'vitest';
import { occInSentence } from '../../src/ui/logic/occ-text.ts';
import { occName } from '../../src/engine/life/occupation.ts';

describe('occInSentence', () => {
  it('kind mode drops the category (sentence already says startup)', () => {
    expect(occInSentence('創業：科技新創', 'kind')).toBe('科技新創');
    expect(occInSentence('Startup: tech startup', 'kind')).toBe('tech startup');
    expect(occInSentence('起業：テックスタートアップ', 'kind')).toBe('テックスタートアップ');
    expect(occInSentence('창업: 기술 스타트업', 'kind')).toBe('기술 스타트업');
  });
  it('inline mode puts the category in brackets (full-width for CJK colon)', () => {
    expect(occInSentence('創業：科技新創', 'inline')).toBe('科技新創（創業）');
    expect(occInSentence('起業：テックスタートアップ', 'inline')).toBe('テックスタートアップ（起業）');
    expect(occInSentence('창업: 기술 스타트업', 'inline')).toBe('기술 스타트업(창업)');
    expect(occInSentence('Startup: tech startup', 'inline')).toBe('tech startup (startup)');
  });
  it('leaves names without a prefix alone', () => {
    for (const n of ['軟體工程師', 'Software developer', '9급 공무원', 'Nurse (RN)', '']) {
      expect(occInSentence(n, 'inline')).toBe(n); expect(occInSentence(n, 'kind')).toBe(n);
    }
  });
  it('every startup occupation, in every language, yields a colon-free sentence form', () => {
    for (const id of ['tech_su', 'food_retail_su', 'studio_su', 'franchise_su'])
      for (const lang of ['zh-TW', 'en', 'ja', 'ko', 'vi']) {
        const n = occName(id, lang, 'KOR');
        expect(n).toMatch(/[:：]/);
        expect(occInSentence(n, 'inline')).not.toMatch(/[:：]/);
        expect(occInSentence(n, 'kind')).not.toMatch(/[:：]/);
      }
  });
});
