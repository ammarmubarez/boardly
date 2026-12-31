/**
 * Searching by name, for every search box: accents, capitals and punctuation don't matter ("mokafe" finds "Mokafé"),
 * and neither does a simple typo ("stienway" finds "Steinway") or a missing space ("bayridge" finds "Bay Ridge").
 */

const ASCII_CLEAN = /^[a-z0-9 .]+$/;
/** Text as it's compared: "Mokafé - Bay Ridge" → "mokafe bay ridge". */
export function fold(s: string): string {
  const low = s.toLowerCase();
  if (ASCII_CLEAN.test(low)) return low.replace(/  +/g, " ").trim();
  return low.normalize("NFD").replace(/\p{M}/gu, "").replace(/['’`]/g, "").replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
}

let dBefore = new Int32Array(128);
let dLast = new Int32Array(128);
let dRow = new Int32Array(128);

/**
 * Whether `a` is within `max` Damerau-Levenshtein edits of ANY prefix `b.slice(0, n)` where
 * `max(1, a.length - max) <= n <= min(b.length, a.length + max)`. One single banded DP pass
 * computes all prefix lengths simultaneously instead of running DP `2*max + 1` times.
 */
function closePrefix(a: string, b: string, max: number): boolean {
  const al = a.length;
  const maxN = Math.min(b.length, al + max);
  const minN = Math.max(1, al - max);
  if (maxN < minN) return false;
  if (maxN + 1 > dLast.length) {
    const sz = maxN + 64;
    dBefore = new Int32Array(sz);
    dLast = new Int32Array(sz);
    dRow = new Int32Array(sz);
  }
  let before = dBefore, last = dLast, row = dRow;
  for (let j = 0; j <= maxN; j++) last[j] = j;
  for (let i = 1; i <= al; i++) {
    const lo = Math.max(1, i - max);
    const hi = Math.min(maxN, i + max);
    row[0] = i;
    if (lo > 1) row[lo - 1] = max + 1;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    const caPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = lo; j <= hi; j++) {
      const cb = b.charCodeAt(j - 1);
      let d = last[j - 1] + (ca === cb ? 0 : 1);
      const up = j <= i - 1 + max ? last[j] + 1 : max + 1;
      const left = row[j - 1] + 1;
      if (up < d) d = up;
      if (left < d) d = left;
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && caPrev === cb) {
        const trans = before[j - 2] + 1;
        if (trans < d) d = trans;
      }
      row[j] = d;
      if (d < rowMin) rowMin = d;
    }
    if (rowMin > max) return false;
    const tmp = before; before = last; last = row; row = tmp;
  }
  for (let n = minN; n <= maxN; n++) if (last[n] <= max) return true;
  return false;
}

/** Typos allowed in a word: none in a short one or in a number (a price, a store code), two in a long one. */
const typos = (w: string) => (/\d/.test(w) || w.length < 4 ? 0 : w.length < 8 ? 1 : 2);

/** The word is in the text with a typo, whole or as far as it's been typed. */
function close(w: string, max: number, words: string[]) {
  if (!max) return false;
  for (let i = 0; i < words.length; i++) {
    if (closePrefix(w, words[i], max)) return true;
  }
  return false;
}

function fitPre(q: string, typedWords: string[], maxes: number[], allowFuzzy: boolean, text: string): 0 | 1 | 2 | 3 {
  const t = fold(text);
  if (t.startsWith(q)) return 3;
  let joined: string | null = null;
  let allExact = true;
  for (let i = 0; i < typedWords.length; i++) {
    const w = typedWords[i];
    if (t.includes(w)) continue;
    if (w.length > 4) {
      if (joined === null) joined = t.replace(/ /g, "");
      if (joined.includes(w)) continue;
    }
    allExact = false;
    break;
  }
  if (allExact) return 2;
  if (!allowFuzzy) return 0;
  const words = t.split(" ");
  for (let i = 0; i < typedWords.length; i++) {
    const w = typedWords[i];
    if (t.includes(w)) continue;
    if (w.length > 4) {
      if (joined === null) joined = t.replace(/ /g, "");
      if (joined.includes(w)) continue;
    }
    if (!close(w, maxes[i], words)) return 0;
  }
  return 1;
}

/** How well a text fits what was typed: 3 it starts with it, 2 has every word, 1 has them with typos, 0 doesn't. */
export function fit(typed: string, text: string): 0 | 1 | 2 | 3 {
  const q = fold(typed);
  if (!q) return 2;
  const typedWords = q.split(" ");
  const maxes = typedWords.map(typos);
  return fitPre(q, typedWords, maxes, true, text);
}

/**
 * The entries of a list that fit what was typed, in the list's order. Entries that only fit with a typo show when
 * nothing fits exactly; with `near`, always (for names, which can have the typo themselves).
 */
export function find<T>(list: T[], typed: string, text: (x: T) => string, near = false): T[] {
  const q = fold(typed);
  if (!q) return list;
  const typedWords = q.split(" ");
  const maxes = typedWords.map(typos);
  const exact: T[] = [];
  const fuzzy: T[] = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    const allowFuzzy = near || exact.length === 0;
    const f = fitPre(q, typedWords, maxes, allowFuzzy, text(x));
    if (f >= 2) {
      exact.push(x);
      if (near) fuzzy.push(x);
    } else if (f === 1) {
      fuzzy.push(x);
    }
  }
  if (near) return fuzzy;
  return exact.length ? exact : fuzzy;
}
