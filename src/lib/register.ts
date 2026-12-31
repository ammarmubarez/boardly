import { words, type PriceEntry } from "./prices";
import type { SqItem } from "./square";

/**
 * A register's items the way a menu lists them. Registers are filled in by hand, each shop its own way: "Sm Iced
 * Latte" and "Med Iced Latte" as two items, "Latte" with variations "Hot 12 oz" and "Iced 16 oz", "Wings (10 pc)",
 * "Merlot - Bottle". Here they become one dish ("Latte") with a price per size and, for drinks, hot and iced, so they
 * can be matched to a board's rows (matchRows) and put on a board as one row (src/lib/add-items.ts). Nothing here knows
 * any particular shop's menu.
 */
export type Temp = "hot" | "iced" | "";
export interface Cell { id: string; temp: Temp; /** "Small", "12 oz", "" for the only size */ size: string; rank: number; cents: number | null }
export interface Dish { /** the first of its register ids: stable enough to name it in a request */ id: string; name: string; category: string; /** the name says so and nothing else is sold under it ("Iced Honey Americano") */ only: Temp; /** its name without hot or iced */ base: string; cells: Cell[]; /** when the register last changed it (ISO) */ changed: string }

const SIZE_MAP = new Map<string, { label: string; rank: number }>([
  ["extra small", { label: "Extra small", rank: 5 }], ["x-small", { label: "Extra small", rank: 5 }], ["xsmall", { label: "Extra small", rank: 5 }], ["xs", { label: "Extra small", rank: 5 }],
  ["kid", { label: "Kids", rank: 8 }], ["kids", { label: "Kids", rank: 8 }], ["kid's", { label: "Kids", rank: 8 }], ["kids'", { label: "Kids", rank: 8 }],
  ["child", { label: "Kids", rank: 8 }], ["childs", { label: "Kids", rank: 8 }], ["children", { label: "Kids", rank: 8 }], ["childrens", { label: "Kids", rank: 8 }], ["children's", { label: "Kids", rank: 8 }],
  ["junior", { label: "Kids", rank: 8 }], ["jr", { label: "Kids", rank: 8 }],
  ["mini", { label: "Mini", rank: 9 }],
  ["small", { label: "Small", rank: 10 }], ["sm", { label: "Small", rank: 10 }], ["sml", { label: "Small", rank: 10 }],
  ["short", { label: "Short", rank: 11 }],
  ["regular", { label: "Regular", rank: 20 }], ["reg", { label: "Regular", rank: 20 }],
  ["medium", { label: "Medium", rank: 21 }], ["med", { label: "Medium", rank: 21 }], ["md", { label: "Medium", rank: 21 }],
  ["tall", { label: "Tall", rank: 22 }],
  ["large", { label: "Large", rank: 30 }], ["lg", { label: "Large", rank: 30 }], ["lrg", { label: "Large", rank: 30 }], ["lge", { label: "Large", rank: 30 }],
  ["grande", { label: "Grande", rank: 31 }],
  ["extra large", { label: "Extra large", rank: 40 }], ["x-large", { label: "Extra large", rank: 40 }], ["xlarge", { label: "Extra large", rank: 40 }], ["xl", { label: "Extra large", rank: 40 }], ["xlg", { label: "Extra large", rank: 40 }],
  ["venti", { label: "Venti", rank: 41 }],
  ["family", { label: "Family", rank: 50 }], ["family size", { label: "Family", rank: 50 }],
  ["party", { label: "Party", rank: 60 }], ["party size", { label: "Party", rank: 60 }],
  ["slice", { label: "Slice", rank: 6 }], ["half", { label: "Half", rank: 15 }],
  ["full", { label: "Whole", rank: 35 }], ["whole", { label: "Whole", rank: 35 }],
  ["cup", { label: "Cup", rank: 12 }], ["bowl", { label: "Bowl", rank: 25 }],
  ["glass", { label: "Glass", rank: 12 }], ["gls", { label: "Glass", rank: 12 }],
  ["carafe", { label: "Carafe", rank: 26 }], ["bottle", { label: "Bottle", rank: 36 }], ["btl", { label: "Bottle", rank: 36 }],
  ["pint", { label: "Pint", rank: 24 }], ["quart", { label: "Quart", rank: 34 }], ["pitcher", { label: "Pitcher", rank: 45 }],
  ["single", { label: "Single", rank: 10 }], ["double", { label: "Double", rank: 20 }], ["triple", { label: "Triple", rank: 30 }], ["quad", { label: "Quad", rank: 40 }],
]);
/** words that are a size only as a variation's name: in an item's name they are the dish ("Double Cheeseburger") */
const ONLY_VARIATION = new Set(["Single", "Double", "Triple", "Quad", "Mini", "Short", "Regular", "Tall"]);
const MEASURE = /^(\d+(?:\.\d+)?)\s*(oz|ounces?|in|inch(?:es)?|"|”|''|pcs?|pieces?|ct|count|lbs?|ml|cl|l|g)\.?$/;
const TWO_SIZE = /^([a-z]+(?: [a-z]+)?)\s+(\d.*)$/;
const UNIT = (u: string) => (u.charCodeAt(0) === 111 ? " oz" : (u.startsWith("in") || u === "\"" || u === "”" || u === "''") ? "\"" : (u.charCodeAt(0) === 112 || u === "ct" || u === "count") ? " pc" : u === "l" ? " L" : u.startsWith("lb") ? " lb" : ` ${u}`);

/** "Sm" → Small, "12OZ" → 12 oz; null when it isn't a size. */
export function sizeOf(s: string): { label: string; rank: number } | null {
  const t = s.toLowerCase().replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const hit = SIZE_MAP.get(t);
  if (hit) return hit;
  const c0 = t.charCodeAt(0);
  if (c0 >= 48 && c0 <= 57) {
    const m = MEASURE.exec(t);
    if (m) return { label: `${Number(m[1])}${UNIT(m[2])}`, rank: 1000 + Number(m[1]) };
    return null;
  }
  // "Small 12"", "Large (16 oz)": both
  const two = TWO_SIZE.exec(t);
  if (two) {
    const a = SIZE_MAP.get(two[1]);
    if (a) {
      const b = MEASURE.exec(two[2]);
      if (b) return { label: `${a.label} ${Number(b[1])}${UNIT(b[2])}`, rank: 1000 + Number(b[1]) };
    }
  }
  return null;
}
/** a column headed just "S", "M", "L" (never read out of an item's name) */
const LETTER: Record<string, string> = { s: "small", m: "medium", l: "large" };
const headSize = (s: string) => sizeOf(LETTER[s.trim().toLowerCase()] ?? s);
const HOT = /^hot$/i, ICED = /^(?:iced|ice|cold)$/i;
const END_SIZE_RE = /^(.*?\S)\s*(?:\(([^()]+)\)|[-–:,/]\s*([^-–:,/()]+))$/;
const START_SIZE_RE = /^((?:extra|x)[ -](?:small|large)|\d+(?:\.\d+)?\s*(?:oz|in|inch|pcs?|pc|ct|lb)\.?|\d+["”]|[A-Za-z']+)\.?\s+(.+)$/i;
const TRAIL_SIZE_RE = /^(.+?)\s+((?:extra|x)[ -](?:small|large)|\d+(?:\.\d+)?\s*(?:oz|in|inch|pcs?|pc|ct|lb)\.?|\d+["”]|[A-Za-z']+)$/i;
const TEMP_WORD_RE = /^\(?(?:hot|iced)\)?,?$/i;

/** SHOUTED names in ordinary capitals; others as they are, without doubled spaces. */
export function tidyName(s: string): string {
  const t = s.replace(/\s+/g, " ").replace(/\s+([,)])/g, "$1").replace(/^[\s\-–:,/]+|[\s\-–:,/]+$/g, "").trim();
  return t.length > 4 && t === t.toUpperCase() && /[A-Z]{3}/.test(t) ? t.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : t;
}

interface Parsed { name: string; temp: Temp; size: { label: string; rank: number } | null }
/** An item's name taken apart: a size at its start or end, and hot or iced. */
export function parseName(raw: string): Parsed {
  let t = raw.replace(/\s+/g, " ").trim(), size: Parsed["size"] = null, temp: Temp = "";
  const take = (s: string) => { const z = sizeOf(s); return z && !ONLY_VARIATION.has(z.label) ? z : null; };
  const end = END_SIZE_RE.exec(t);
  if (end) {
    const z = take(end[2] ?? end[3]);
    if (z) { size = z; t = end[1]; }
  }
  if (!size) {
    const m1 = START_SIZE_RE.exec(t);
    const z1 = m1 && take(m1[1]);
    if (m1 && z1) { size = z1; t = m1[2]; }
    else {
      const m2 = TRAIL_SIZE_RE.exec(t);
      const z2 = m2 && take(m2[2]);
      if (m2 && z2) { size = z2; t = m2[1]; }
    }
  }
  // hot or iced, wherever it stands ("Cardamom Hot Matcha")
  const w = t.split(" ");
  if (w.length > 1) {
    const at = w.findIndex((x) => TEMP_WORD_RE.test(x));
    if (at >= 0) { temp = /hot/i.test(w[at]) ? "hot" : "iced"; w.splice(at, 1); }
  }
  return { name: tidyName(w.join(" ")), temp, size };
}
/** A variation's name taken apart: "Iced, 16 oz" → iced, 16 oz; a flavour stays as it is. */
function parseVariation(raw: string, at: number): { temp: Temp; size: string; rank: number } {
  let temp: Temp = "";
  const rest = raw.split(/[\s,/·-]+/).filter((w) => { if (HOT.test(w)) { temp = "hot"; return false; } if (ICED.test(w)) { temp = "iced"; return false; } return !!w; }).join(" ");
  const z = headSize(rest);
  return { temp, size: z?.label ?? (temp ? rest : raw.trim()), rank: z?.rank ?? 500 + at };
}

const NON_ASCII_RE = /[^\x00-\x7f]/;
export const same = (s: string) => (NON_ASCII_RE.test(s) ? s.normalize("NFKD").replace(/[̀-ͯ]/g, "") : s).toLowerCase().replace(/[^a-z0-9]+/g, "");
const cache = new WeakMap<SqItem[], Dish[]>();

/** The register's items as dishes. An item is only split up when that joins it to another ("Sm …" needs its "Med …"). */
export function dishesOf(items: SqItem[]): Dish[] {
  const had = cache.get(items);
  if (had) return had;
  /** the same shelf: one category, or one of the two was never given one */
  const beside = (a: string, b: string) => !a || !b || a === b;
  type Unit = Dish & { temp: Temp; sized: boolean; sameBase: string };
  const units: Unit[] = [];
  const byName = new Map<string, Unit[]>();
  for (let idx = 0; idx < items.length; idx++) {
    const i = items[idx];
    const p = parseName(i.name);
    const many = i.variations.length > 1;
    const k = `${p.temp}|${same(p.name)}`;
    let mates = byName.get(k);
    // "Sm Iced Latte" and "Med Iced Latte": one drink, two sizes
    const mate = !many && p.size && mates
      ? mates.find((u) => u.sized && beside(u.category, i.category) && !u.cells.some((c) => c.size === p.size!.label))
      : undefined;
    const cells: Cell[] = i.variations.map((v, at) => {
      const pv = many ? parseVariation(v.name, at) : { temp: "" as Temp, size: p.size?.label ?? (/^regular$/i.test(v.name.trim()) ? "" : v.name.trim()), rank: p.size?.rank ?? 0 };
      return { id: v.id, temp: pv.temp || p.temp, size: pv.size, rank: pv.rank, cents: v.cents };
    });
    if (mate) {
      mate.cells.push(...cells);
      mate.category ||= i.category;
      if ((i.changed ?? "") > mate.changed) mate.changed = i.changed!;
      continue;
    }
    const u: Unit = { id: cells[0]?.id ?? i.id, name: tidyName(i.name), category: i.category, only: "", cells, changed: i.changed ?? "", base: p.name, temp: p.temp, sized: !many && !!p.size, sameBase: "" };
    units.push(u);
    if (mates) mates.push(u);
    else byName.set(k, [u]);
  }
  const byBase = new Map<string, Unit[]>();
  for (let idx = 0; idx < units.length; idx++) {
    const u = units[idx];
    if (u.sized) {
      // a size nothing else shares is part of the name ("Kids Meal", "Small Plates")
      if (u.cells.length === 1) { u.cells[0].size = ""; u.cells[0].rank = 0; u.base = u.name; }
      else u.name = u.temp ? `${u.temp === "hot" ? "Hot" : "Iced"} ${u.base}` : u.base;
    }
    const sb = same(u.base);
    u.sameBase = sb;
    let bucket = byBase.get(sb);
    if (bucket) bucket.push(u);
    else byBase.set(sb, [u]);
  }
  // hot and iced of the same drink are one dish; one that doesn't say, beside an iced one, is the hot one
  const dishes: Dish[] = [];
  const done = new Set<Unit>();
  for (let idx = 0; idx < units.length; idx++) {
    const u = units[idx];
    if (done.has(u)) continue;
    const bucket = byBase.get(u.sameBase)!;
    let other: Unit | undefined;
    if (bucket.length > 1) {
      const uMulti = u.sized ? u.cells.length > 1 : true;
      const uIced = u.temp === "iced";
      for (let j = 0; j < bucket.length; j++) {
        const x = bucket[j];
        if (x === u || done.has(x)) continue;
        if ((x.temp === "iced") === uIced) continue;
        if ((x.sized ? x.cells.length > 1 : true) !== uMulti) continue;
        if (!beside(x.category, u.category)) continue;
        if (x.cells.length + u.cells.length > 2) {
          let bad = false;
          for (let c = 0; c < x.cells.length; c++) { const z = x.cells[c]; if (z.temp === "" && z.rank >= 500 && z.rank < 1000) { bad = true; break; } }
          if (!bad) for (let c = 0; c < u.cells.length; c++) { const z = u.cells[c]; if (z.temp === "" && z.rank >= 500 && z.rank < 1000) { bad = true; break; } }
          if (bad) continue;
        }
        other = x;
        break;
      }
    }
    done.add(u);
    if (other) done.add(other);
    const cells: Cell[] = [];
    for (let c = 0; c < u.cells.length; c++) { const z = u.cells[c]; cells.push({ ...z, temp: z.temp || (other ? "hot" : "") }); }
    if (other) for (let c = 0; c < other.cells.length; c++) { const z = other.cells[c]; cells.push({ ...z, temp: z.temp || "hot" }); }
    if (!other && cells.some((c) => c.temp === "iced")) for (let c = 0; c < cells.length; c++) if (!cells[c].temp) cells[c].temp = "hot";
    let only: Temp = cells.length ? cells[0].temp : "";
    for (let c = 1; c < cells.length; c++) if (cells[c].temp !== only) { only = ""; break; }
    cells.sort((a, b) => (a.temp === b.temp ? a.rank - b.rank : a.temp === "iced" ? 1 : b.temp === "iced" ? -1 : 0));
    const ch = other && other.changed > u.changed ? other.changed : u.changed;
    dishes.push({ id: u.id, name: other ? u.base : u.name, base: u.base, category: u.category || other?.category || "", only, cells, changed: ch });
  }
  cache.set(items, dishes);
  return dishes;
}

// ---------------------------------------------------------------- matching a board's rows

let dpPrev = new Int32Array(128);
let dpCurr = new Int32Array(128);

/** One letter off ("Mufawar" and "Mofawar"), or two in a long word. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const al = a.length, bl = b.length;
  const minL = al < bl ? al : bl;
  const max = minL >= 8 ? 2 : minL >= 5 ? 1 : 0;
  if (!max) return false;
  const diff = al - bl;
  if (diff > max || diff < -max) return false;

  // O(L) zero-allocation check for max === 1
  if (max === 1) {
    let i = 0;
    while (i < minL && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    if (al === bl) {
      i++;
      while (i < al && a.charCodeAt(i) === b.charCodeAt(i)) i++;
      return i === al;
    }
    const longer = al > bl ? a : b, shorter = al > bl ? b : a;
    while (i < shorter.length && longer.charCodeAt(i + 1) === shorter.charCodeAt(i)) i++;
    return i === shorter.length;
  }

  // Banded Levenshtein for max === 2 with reusable Int32Array buffers
  if (bl + 1 > dpPrev.length) {
    dpPrev = new Int32Array(bl + 64);
    dpCurr = new Int32Array(bl + 64);
  }
  let prev = dpPrev, curr = dpCurr;
  const hi0 = Math.min(bl, max);
  for (let j = 0; j <= hi0; j++) prev[j] = j;
  for (let i = 1; i <= al; i++) {
    const lo = Math.max(1, i - max);
    const hi = Math.min(bl, i + max);
    curr[0] = i;
    if (lo > 1) curr[lo - 1] = max + 1;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = lo; j <= hi; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let d = prev[j - 1] + cost;
      const up = j <= i - 1 + max ? prev[j] + 1 : max + 1;
      const left = curr[j - 1] + 1;
      if (up < d) d = up;
      if (left < d) d = left;
      curr[j] = d;
      if (d < rowMin) rowMin = d;
    }
    if (rowMin > max) return false;
    const tmp = prev; prev = curr; curr = tmp;
  }
  return prev[bl] <= max;
}

const usedMark = new Uint8Array(64);
function alike(a: string[], b: string[], aJoin?: string, bJoin?: string, minScore = 0): number {
  const al = a.length, bl = b.length;
  if (!al || !bl) return 0;
  const aj = aJoin ?? a.join(""), bj = bJoin ?? b.join("");
  if (near(aj, bj)) return 1;
  const total = al + bl;
  const needHits = minScore > 0 ? Math.ceil((minScore * total) / 2 - 1e-9) : 0;
  if (needHits > al || needHits > bl) return 0;
  const used = bl <= 64 ? usedMark : new Uint8Array(bl);
  for (let j = 0; j < bl; j++) used[j] = 0;
  let hit = 0;
  for (let i = 0; i < al; i++) {
    if (needHits > 0 && hit + (al - i) < needHits) return 0;
    const w = a[i];
    let found = -1;
    for (let j = 0; j < bl; j++) {
      if (!used[j] && b[j] === w) { found = j; break; }
    }
    if (found < 0 && w.length >= 5) {
      for (let j = 0; j < bl; j++) {
        if (!used[j] && near(w, b[j])) { found = j; break; }
      }
    }
    if (found >= 0) { used[found] = 1; hit++; }
  }
  return (2 * hit) / total;
}

/** How alike two names are, 0–1: shared words, a letter or two off counting too. */
export const likeness = (a: string, b: string) => alike(words(a), words(b));

/** A price's size on the board: "HOT 12 oz" → hot, "12 oz". */
export function boardSize(e: Pick<PriceEntry, "size">): { temp: Temp; size: string } {
  const p = e.size.split(/\s+/).filter(Boolean);
  const temp: Temp = p.length && HOT.test(p[0]) ? "hot" : p.length && ICED.test(p[0]) ? "iced" : "";
  const rest = (temp ? p.slice(1) : p).join(" ");
  return { temp, size: headSize(rest)?.label ?? rest };
}

/**
 * The register item each price on the boards probably is, worked out a row at a time: the dish with (nearly) the same
 * words, then its sizes in order ("16 oz" and "24 oz" on the board are "Small" and "Medium" at the register). Only a
 * clear best counts, and only where every size has its place. Suggestions: prices follow them once someone confirms.
 */
export function matchRows(entries: PriceEntry[], items: SqItem[]): Map<string, string> {
  const out = new Map<string, string>();
  const rawDishes = dishesOf(items);
  const dishes = rawDishes.map((d) => {
    const w = words(d.name), bw = words(d.base), dc = words(d.category);
    const sameNameBase = w.length === bw.length && w.every((x, i) => x === bw[i]);
    const hot: Cell[] = [], iced: Cell[] = [], plain: Cell[] = [];
    for (let i = 0; i < d.cells.length; i++) {
      const c = d.cells[i];
      if (c.temp === "hot") hot.push(c);
      else if (c.temp === "iced") iced.push(c);
      else plain.push(c);
    }
    return {
      d, w, wJoin: w.join(""), bw, bwJoin: bw.join(""), sameNameBase,
      dc, dcJoin: dc.join(""), dcSet: new Set(dc),
      hot, iced, plain,
    };
  });

  const rows = new Map<string, { e: PriceEntry; temp: Temp; size: string }[]>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const k = `${e.category}|${e.name}`.toLowerCase();
    const row = rows.get(k);
    const item = { e, ...boardSize(e) };
    if (row) row.push(item);
    else rows.set(k, [item]);
  }
  // the sizes that go together on a board: a row with only its "12 oz" filled in stands in a "12 oz, 16 oz" table
  const sets = new Map<string, Map<string, number>>();
  const setKey = (r: { temp: Temp; size: string }[], temp: Temp) => [...new Set(r.filter((x) => x.temp === temp).map((x) => x.size))].join("|");
  for (const r of rows.values()) for (const temp of new Set(r.map((x) => x.temp))) {
    const k = setKey(r, temp), c = `${temp}|${r[0].e.category.toLowerCase()}`;
    let m = sets.get(c);
    if (!m) { m = new Map(); sets.set(c, m); }
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  const tableCache = new Map<string, string[]>();
  const table = (category: string, temp: Temp, size: string) => {
    const tk = `${temp}|${category.toLowerCase()}|${size}`;
    const hit = tableCache.get(tk);
    if (hit) return hit;
    const res = [...(sets.get(`${temp}|${category.toLowerCase()}`) ?? [])].map(([k, n]) => ({ s: k.split("|"), n })).filter((x) => x.s.includes(size))
      .sort((a, b) => b.s.length - a.s.length || b.n - a.n)[0]?.s ?? [size];
    tableCache.set(tk, res);
    return res;
  };

  // Pigeonhole-exact candidate index: any string `a` with `near(a, b)` MUST share at least one
  // exact word (len < 5), 2-gram (len 5 or 8), or 3-gram (len >= 6, len != 8) with `b`.
  const exactIdx = new Map<string, number[]>();
  const gram2Idx = new Map<string, number[]>();
  const gram3Idx = new Map<string, number[]>();
  const addIdx = (m: Map<string, number[]>, k: string, di: number) => {
    let arr = m.get(k);
    if (!arr) { arr = [di]; m.set(k, arr); }
    else if (arr[arr.length - 1] !== di) arr.push(di);
  };
  const indexStr = (s: string, di: number) => {
    if (!s) return;
    addIdx(exactIdx, s, di);
    const L = s.length;
    if (L >= 4) {
      // 2-grams cover max=1 (len 5) and max=2 (len 8)
      for (let i = 0; i <= L - 2; i++) addIdx(gram2Idx, s.slice(i, i + 2), di);
    }
    if (L >= 6) {
      // 3-grams cover max=1 (len 6..7) and max=2 (len >= 9)
      for (let i = 0; i <= L - 3; i++) addIdx(gram3Idx, s.slice(i, i + 3), di);
    }
  };
  for (let di = 0; di < dishes.length; di++) {
    const item = dishes[di];
    for (let i = 0; i < item.w.length; i++) indexStr(item.w[i], di);
    indexStr(item.wJoin, di);
    if (!item.sameNameBase) {
      for (let i = 0; i < item.bw.length; i++) indexStr(item.bw[i], di);
      indexStr(item.bwJoin, di);
    }
  }
  const seenStamp = new Int32Array(dishes.length);
  let stamp = 0;
  const candList: number[] = [];
  const collectStr = (s: string) => {
    const L = s.length;
    if (!L) return;
    if (L < 5) {
      const a = exactIdx.get(s);
      if (a) for (let i = 0; i < a.length; i++) { const d = a[i]; if (seenStamp[d] !== stamp) { seenStamp[d] = stamp; candList.push(d); } }
      return;
    }
    if (L === 5) {
      // max=1: two disjoint 2-grams (0..2 and 3..5) must have at least one intact match
      for (const g of [s.slice(0, 2), s.slice(3, 5)]) {
        const a = gram2Idx.get(g);
        if (a) for (let i = 0; i < a.length; i++) { const d = a[i]; if (seenStamp[d] !== stamp) { seenStamp[d] = stamp; candList.push(d); } }
      }
      return;
    }
    if (L <= 7) {
      // max=1: two disjoint 3-grams (0..3 and 3..6)
      for (const g of [s.slice(0, 3), s.slice(3, 6)]) {
        const a = gram3Idx.get(g);
        if (a) for (let i = 0; i < a.length; i++) { const d = a[i]; if (seenStamp[d] !== stamp) { seenStamp[d] = stamp; candList.push(d); } }
      }
      return;
    }
    if (L === 8) {
      // max=2: three disjoint 2-grams (0..2, 3..5, 6..8)
      for (const g of [s.slice(0, 2), s.slice(3, 5), s.slice(6, 8)]) {
        const a = gram2Idx.get(g);
        if (a) for (let i = 0; i < a.length; i++) { const d = a[i]; if (seenStamp[d] !== stamp) { seenStamp[d] = stamp; candList.push(d); } }
      }
      return;
    }
    // L >= 9, max=2: three disjoint 3-grams
    const m = (L / 3) | 0;
    for (const g of [s.slice(0, 3), s.slice(m, m + 3), s.slice(L - 3, L)]) {
      const a = gram3Idx.get(g);
      if (a) for (let i = 0; i < a.length; i++) { const d = a[i]; if (seenStamp[d] !== stamp) { seenStamp[d] = stamp; candList.push(d); } }
    }
  };

  for (const r of rows.values()) {
    const p = parseName(r[0].e.name), category = r[0].e.category, cat = words(category);
    const catJoin = cat.join(""), catSet = new Set(cat);
    const isColdCat = /\b(?:cold|iced)\b/i.test(category);
    const plain = p.name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    const asks = new Set(r.map((x) => x.temp || p.temp));
    for (const temp of asks) {
      const mine = r.filter((x) => (x.temp || p.temp) === temp);
      // ways to read the board's name; one with a word taken off as a size ("Oreo Cream Cup") counts a little less
      const rawNames: { n: string[]; less: number }[] = [
        ...(p.size ? [] : [{ n: words(p.name), less: 0 }]),
        { n: words(r[0].e.name), less: 0 },
        ...(p.size ? [{ n: words(p.name), less: 0.06 }] : []),
        ...(plain && plain !== p.name ? [{ n: words(plain), less: 0 }] : []),
        ...(r.length === 1 && r[0].size ? [{ n: words(`${p.name} ${r[0].size}`), less: 0 }] : []),
      ];
      // deduplicate identical word arrays (keeping lowest `less`)
      const seenName = new Map<string, number>();
      const names: { n: string[]; join: string; set: Set<string>; less: number }[] = [];
      for (const rn of rawNames) {
        const nk = rn.n.join(" ");
        const prevIdx = seenName.get(nk);
        if (prevIdx !== undefined) {
          if (rn.less < names[prevIdx].less) names[prevIdx].less = rn.less;
        } else {
          seenName.set(nk, names.length);
          names.push({ n: rn.n, join: rn.n.join(""), set: new Set(rn.n), less: rn.less });
        }
      }

      // Collect all candidate dishes that can possibly have alike > 0 with any query name
      stamp++;
      candList.length = 0;
      for (let ni = 0; ni < names.length; ni++) {
        const { n, join } = names[ni];
        collectStr(join);
        for (let wi = 0; wi < n.length; wi++) collectStr(n[wi]);
      }

      let bestCells: Cell[] | null = null, bestS = -1, nextS = -1;
      for (let ci = 0; ci < candList.length; ci++) {
        const item = dishes[candList[ci]];
        const { d, w, wJoin, bw, bwJoin, sameNameBase, dc, dcJoin, dcSet, hot, iced, plain: plainCells } = item;
        const tempCells = temp === "hot" ? hot : temp === "iced" ? iced : plainCells;
        // hot or iced as the board says; if it doesn't, as its section does ("Cold Beverages"); a board with both needs both told apart
        const cells = temp
          ? (tempCells.length ? tempCells : asks.size === 1 && !d.only && plainCells.length === d.cells.length ? plainCells : null)
          : (d.only || plainCells.length === d.cells.length ? d.cells : (isColdCat ? iced : hot));
        if (!cells || !cells.length) continue;

        const tempBonus = temp && tempCells.length ? 0.05 : 0;
        const maxBonus = tempBonus + (cat.length ? 0.04 : 0);
        // Any candidate below 0.77 can never be `best` (>= 0.8) nor `next` within 0.03 of `best`.
        const cutoff = (bestS >= 0.8 ? Math.max(0.77, bestS - 0.031) : 0.769) - maxBonus;

        // "Mango" under "Refreshers" is "Mango Refresher", and "Everything Croissant" is "Everything" on the Croissants shelf
        let s = -1;
        for (let ni = 0; ni < names.length; ni++) {
          const { n, join: nJoin, set: nSet, less } = names[ni];
          const minA = Math.max(0, Math.max(cutoff, s) + less);
          const targets = sameNameBase ? 1 : 2;
          for (let ti = 0; ti < targets; ti++) {
            const t = ti === 0 ? w : bw;
            const tJoin = ti === 0 ? wJoin : bwJoin;
            let bestT = alike(n, t, nJoin, tJoin, minA);
            if (catSet.size && bestT < 1) {
              let drop = false;
              for (let k = 0; k < t.length; k++) if (catSet.has(t[k]) && !nSet.has(t[k])) { drop = true; break; }
              if (drop) {
                const lean = t.filter((x) => !catSet.has(x) || nSet.has(x));
                if (lean.length) {
                  const v = alike(n, lean, nJoin, undefined, Math.max(minA, bestT) + 0.03) - 0.03;
                  if (v > bestT) bestT = v;
                }
              }
            }
            if (dcSet.size && bestT < 1) {
              let drop = false;
              for (let k = 0; k < n.length; k++) if (dcSet.has(n[k]) && !t.includes(n[k])) { drop = true; break; }
              if (drop) {
                const leanWant = n.filter((x) => !dcSet.has(x) || t.includes(x));
                if (leanWant.length) {
                  const v = alike(leanWant, t, undefined, tJoin, Math.max(minA, bestT) + 0.03) - 0.03;
                  if (v > bestT) bestT = v;
                }
              }
            }
            const score = bestT - less;
            if (score > s) s = score;
          }
        }
        if (s < cutoff) continue;
        s += tempBonus;
        if (cat.length && alike(cat, dc, catJoin, dcJoin, 0.6) >= 0.6) s += 0.04;
        if (s > bestS) { nextS = bestS; bestS = s; bestCells = cells; }
        else if (s > nextS) { nextS = s; }
      }
      if (!bestCells || bestS < 0.8 || (nextS >= 0 && bestS - nextS < 0.03)) continue;
      const inOrder = bestCells.every((y) => y.rank < 500 || y.rank >= 1000);
      const cellSame = bestCells.map((c) => same(c.size));
      for (const x of mine) {
        const xs = same(x.size);
        let exactHit: Cell | undefined, exactCount = 0;
        for (let ci = 0; ci < bestCells.length; ci++) {
          if (cellSame[ci] === xs) { exactHit = bestCells[ci]; exactCount++; }
        }
        let c: Cell | undefined;
        if (exactCount === 1) c = exactHit;
        else if (bestCells.length === 1) c = mine.length === 1 ? bestCells[0] : undefined;
        else if (inOrder) {
          const on = table(category, x.temp, x.size);
          if (on.length === bestCells.length) c = bestCells[on.indexOf(x.size)];
        }
        if (c) out.set(x.e.key, c.id);
      }
    }
  }
  return out;
}

/** The register item with exactly this name and size once both are written the same way ("Iced Latte", "Small" = "Sm Iced Latte"). */
export function exactMatch(e: Pick<PriceEntry, "name" | "size">, items: SqItem[]): string | null {
  const { temp, size } = boardSize(e), p = parseName(e.name);
  if (!size) return null;
  const want = temp || p.temp;
  const eSame = same(e.name), pSame = same(p.name), sSame = same(size);
  let hit: string | null = null;
  for (const d of dishesOf(items)) {
    if (same(d.name) !== eSame && same(d.base) !== pSame) continue;
    for (const c of d.cells) {
      if (same(c.size) === sSame && (want ? c.temp === want || !c.temp : c.temp !== "iced")) {
        if (hit !== null) return null;
        hit = c.id;
      }
    }
  }
  return hit;
}
