// Childhood recollection lines. Pure and deterministic: no Math.random, no engine imports.

export interface ChildhoodInput {
  seed: string;
  age: number;
  bornYear: number;
  quintile: 1 | 2 | 3 | 4 | 5;
  urban: boolean;
  iso: string;
  siblings: number;
}

export interface ChildhoodLine {
  age: number;
  key: string;
  vars?: Record<string, string | number>;
}

export function childhoodLines(i: ChildhoodInput, upToAge: number): ChildhoodLine[] {
  const out: ChildhoodLine[] = [];
  if (upToAge >= 0) {
    out.push({
      age: 0,
      key: i.quintile <= 2 ? 'cm_home_tight' : i.quintile === 3 ? 'cm_home_modest' : 'cm_home_welloff',
    });
    out.push({
      age: 0,
      key: i.bornYear < 1970 ? 'cm_era_pre1970' : i.bornYear < 2000 ? 'cm_era_1970s' : 'cm_era_2000s',
    });
  }
  if (upToAge >= 3) {
    out.push({
      age: 3,
      key:
        i.bornYear < 1970
          ? 'cm_care_family'
          : i.bornYear < 2000
            ? i.quintile >= 4 || i.urban
              ? 'cm_care_preschool_some'
              : 'cm_care_family'
            : 'cm_care_preschool',
    });
  }
  return out;
}
