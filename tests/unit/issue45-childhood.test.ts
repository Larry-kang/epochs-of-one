// OC-1: childhood narration lines (age 0 home/era, age 3 care) driven by seed + birth context.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { childhoodLines, type ChildhoodInput } from '../../src/ui/logic/childhood.ts';

function base(over: Partial<ChildhoodInput> = {}): ChildhoodInput {
  return { seed: 's1', age: 10, bornYear: 1990, quintile: 3, urban: false, iso: 'TWN', siblings: 1, ...over };
}

const homeKey = (i: Partial<ChildhoodInput>) =>
  childhoodLines(base(i), 0).find((l) => l.key.startsWith('cm_home_'))?.key;
const eraKey = (i: Partial<ChildhoodInput>) =>
  childhoodLines(base(i), 0).find((l) => l.key.startsWith('cm_era_'))?.key;
const careKey = (i: Partial<ChildhoodInput>) =>
  childhoodLines(base(i), 3).find((l) => l.key.startsWith('cm_care_'))?.key;

describe('issue45 childhood lines', () => {
  it('age-0 home line reflects wealth quintile', () => {
    expect(homeKey({ quintile: 1 })).toBe('cm_home_tight');
    expect(homeKey({ quintile: 2 })).toBe('cm_home_tight');
    expect(homeKey({ quintile: 3 })).toBe('cm_home_modest');
    expect(homeKey({ quintile: 4 })).toBe('cm_home_welloff');
    expect(homeKey({ quintile: 5 })).toBe('cm_home_welloff');
    expect(homeKey({ quintile: 1 })).not.toBe(homeKey({ quintile: 5 }));
  });

  it('age-0 era line reflects birth year', () => {
    expect(eraKey({ bornYear: 1960 })).toBe('cm_era_pre1970');
    expect(eraKey({ bornYear: 1985 })).toBe('cm_era_1970s');
    expect(eraKey({ bornYear: 2010 })).toBe('cm_era_2000s');
  });

  it('age-3 care line reflects era, wealth and urbanisation', () => {
    expect(careKey({ bornYear: 1960 })).toBe('cm_care_family');
    expect(careKey({ bornYear: 1985, urban: false, quintile: 3 })).toBe('cm_care_family');
    expect(careKey({ bornYear: 1985, urban: true, quintile: 3 })).toBe('cm_care_preschool_some');
    expect(careKey({ bornYear: 1985, urban: false, quintile: 4 })).toBe('cm_care_preschool_some');
    expect(careKey({ bornYear: 2010 })).toBe('cm_care_preschool');
  });

  it('omits the age-3 line until upToAge reaches 3', () => {
    const hasCare = (n: number) => childhoodLines(base(), n).some((l) => l.age === 3);
    expect(hasCare(0)).toBe(false);
    expect(hasCare(2)).toBe(false);
    expect(hasCare(3)).toBe(true);
  });

  it('is deterministic across repeated calls', () => {
    expect(childhoodLines(base(), 3)).toEqual(childhoodLines(base(), 3));
  });

  it('only returns keys that exist in the UI translation table', () => {
    const ui = JSON.parse(readFileSync('src/content/i18n/table.json', 'utf8')).strings.ui;
    for (const quintile of [1, 2, 3, 4, 5] as const)
      for (const bornYear of [1960, 1985, 2010])
        for (const urban of [false, true])
          for (const line of childhoodLines(base({ quintile, bornYear, urban }), 3))
            expect(ui, line.key).toHaveProperty(line.key);
  });
});
