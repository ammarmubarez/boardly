/**
 * Searching by name, for every search box: accents, capitals and punctuation don't matter ("mokafe" finds "Mokafé"),
 * and neither does a simple typo ("stienway" finds "Steinway") or a missing space ("bayridge" finds "Bay Ridge").
 */

/** Text as it's compared: "Mokafé - Bay Ridge" → "mokafe bay ridge". */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}.]+/gu, " ").trim();

/** How many letters have to change, be added, dropped or swapped with a neighbour to turn a into b; more than `max` counts as max + 1. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      row.push(d);
    }
    if (Math.min(...row) > max) return max + 1;
    before = last; last = row;
  }
  return last[b.length];
}

/** Typos allowed in a word: none in a short one or in a number (a price, a store code), two in a long one. */
const typos = (w: string) => (/\d/.test(w) || w.length < 4 ? 0 : w.length < 8 ? 1 : 2);

/** The word is in the text with a typo, whole or as far as it's been typed. */
function close(w: string, words: string[]) {
  const max = typos(w);
  if (!max) return false;
  return words.some((t) => {
    for (let n = Math.max(1, w.length - max); n <= Math.min(t.length, w.length + max); n++) if (edits(w, t.slice(0, n), max) <= max) return true;
    return false;
  });
}

/** How well a text fits what was typed: 3 it starts with it, 2 has every word, 1 has them with typos, 0 doesn't. */
export function fit(typed: string, text: string): 0 | 1 | 2 | 3 {
  const q = fold(typed), t = fold(text);
  if (!q) return 2;
  if (t.startsWith(q)) return 3;
  const joined = t.replace(/ /g, ""), words = t.split(" ");
  const has = (w: string) => t.includes(w) || (w.length > 4 && joined.includes(w));
  const typedWords = q.split(" ");
  if (typedWords.every(has)) return 2;
  return typedWords.every((w) => has(w) || close(w, words)) ? 1 : 0;
}

/**
 * The entries of a list that fit what was typed, in the list's order. Entries that only fit with a typo show when
 * nothing fits exactly; with `near`, always (for names, which can have the typo themselves).
 */
export function find<T>(list: T[], typed: string, text: (x: T) => string, near = false): T[] {
  if (!fold(typed)) return list;
  const scored = list.map((x) => [x, fit(typed, text(x))] as const);
  const least = near || !scored.some(([, f]) => f > 1) ? 1 : 2;
  return scored.filter(([, f]) => f >= least).map(([x]) => x);
}
