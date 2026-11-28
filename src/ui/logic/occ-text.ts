// v0.22.1: occupation names may carry a category prefix (zh「創業：科技新創」, en "Startup: tech startup",
// ja「起業：…」, ko "창업: …"). Inside a sentence that prefix doubles up (ko "직업: 창업: …", zh「拿出積蓄創業：創業：…」).
// 'kind'   → just the part after the prefix (the sentence already names the category, e.g. oc_biz_start)
// 'inline' → "kind（cat）" for a full-width colon, "kind (cat)" otherwise (ko keeps no space, as Korean writes it).
const PREFIX = /^([^:：]{1,10})([:：])\s*(.+)$/u;
export type OccTextMode = 'kind' | 'inline';
export function occInSentence(name: string, mode: OccTextMode): string {
  const m = PREFIX.exec(name);
  if (!m) return name;
  const [, cat, colon, kind] = m as unknown as [string, string, string, string];
  if (mode === 'kind') return kind;
  if (colon === '：') return `${kind}（${cat}）`;
  if (/[가-힣]/u.test(cat)) return `${kind}(${cat})`;
  return `${kind} (${cat.toLowerCase()})`;
}
