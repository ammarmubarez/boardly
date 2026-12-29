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

const SIZES: [RegExp, string, number][] = [
  [/^(?:extra small|x-?small|xs)$/, "Extra small", 5], [/^(?:kids?|kid's|kids'|child|childs?|children'?s?|junior|jr)$/, "Kids", 8], [/^mini$/, "Mini", 9],
  [/^(?:small|sm|sml)$/, "Small", 10], [/^short$/, "Short", 11], [/^(?:regular|reg)$/, "Regular", 20], [/^(?:medium|med|md)$/, "Medium", 21], [/^tall$/, "Tall", 22],
  [/^(?:large|lg|lrg|lge)$/, "Large", 30], [/^grande$/, "Grande", 31], [/^(?:extra large|x-?large|xl|xlg)$/, "Extra large", 40], [/^venti$/, "Venti", 41], [/^family(?: size)?$/, "Family", 50], [/^party(?: size)?$/, "Party", 60],
  [/^slice$/, "Slice", 6], [/^half$/, "Half", 15], [/^(?:full|whole)$/, "Whole", 35], [/^cup$/, "Cup", 12], [/^bowl$/, "Bowl", 25],
  [/^(?:glass|gls)$/, "Glass", 12], [/^carafe$/, "Carafe", 26], [/^(?:bottle|btl)$/, "Bottle", 36], [/^pint$/, "Pint", 24], [/^quart$/, "Quart", 34], [/^pitcher$/, "Pitcher", 45],
  [/^single$/, "Single", 10], [/^double$/, "Double", 20], [/^triple$/, "Triple", 30], [/^quad$/, "Quad", 40],
];
/** words that are a size only as a variation's name: in an item's name they are the dish ("Double Cheeseburger") */
const ONLY_VARIATION = new Set(["Single", "Double", "Triple", "Quad", "Mini", "Short", "Regular", "Tall"]);
const MEASURE = /^(\d+(?:\.\d+)?)\s*(oz|ounces?|in|inch(?:es)?|"|”|''|pcs?|pieces?|ct|count|lbs?|ml|cl|l|g)\.?$/;
const UNIT = (u: string) => (/^o/.test(u) ? " oz" : /^(in|"|”|'')/.test(u) ? "\"" : /^(p|c[to])/.test(u) ? " pc" : u === "l" ? " L" : u.startsWith("lb") ? " lb" : ` ${u}`);

/** "Sm" → Small, "12OZ" → 12 oz; null when it isn't a size. */
export function sizeOf(s: string): { label: string; rank: number } | null {
  const t = s.toLowerCase().replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const m = MEASURE.exec(t);
  if (m) return { label: `${Number(m[1])}${UNIT(m[2])}`, rank: 1000 + Number(m[1]) };
  // "Small 12"", "Large (16 oz)": both
  const two = /^([a-z]+(?: [a-z]+)?)\s+(\d.*)$/.exec(t);
  const a = two && SIZES.find(([re]) => re.test(two[1])), b = two && MEASURE.exec(two[2]);
  if (a && b) return { label: `${a[1]} ${Number(b[1])}${UNIT(b[2])}`, rank: 1000 + Number(b[1]) };
  const hit = SIZES.find(([re]) => re.test(t));
  return hit ? { label: hit[1], rank: hit[2] } : null;
}
/** a column headed just "S", "M", "L" (never read out of an item's name) */
const LETTER: Record<string, string> = { s: "small", m: "medium", l: "large" };
const headSize = (s: string) => sizeOf(LETTER[s.trim().toLowerCase()] ?? s);
const HOT = /^hot$/i, ICED = /^(?:iced|ice|cold)$/i;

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
  const end = /^(.*?\S)\s*(?:\(([^()]+)\)|[-–:,/]\s*([^-–:,/()]+))$/.exec(t);
  if (end && take(end[2] ?? end[3])) { size = take(end[2] ?? end[3]); t = end[1]; }
  for (const [re, cut] of [[/^((?:extra|x)[ -](?:small|large)|\d+(?:\.\d+)?\s*(?:oz|in|inch|pcs?|pc|ct|lb)\.?|\d+["”]|[A-Za-z']+)\.?\s+(.+)$/i, 1], [/^(.+?)\s+((?:extra|x)[ -](?:small|large)|\d+(?:\.\d+)?\s*(?:oz|in|inch|pcs?|pc|ct|lb)\.?|\d+["”]|[A-Za-z']+)$/i, 2]] as const) {
    if (size) break;
    const m = re.exec(t);
    const z = m && take(m[cut]);
    if (m && z) { size = z; t = m[cut === 1 ? 2 : 1]; }
  }
  // hot or iced, wherever it stands ("Cardamom Hot Matcha")
  const w = t.split(" ");
  const at = w.findIndex((x) => /^\(?(?:hot|iced)\)?,?$/i.test(x));
  if (w.length > 1 && at >= 0) { temp = /hot/i.test(w[at]) ? "hot" : "iced"; w.splice(at, 1); }
  return { name: tidyName(w.join(" ")), temp, size };
}
/** A variation's name taken apart: "Iced, 16 oz" → iced, 16 oz; a flavour stays as it is. */
function parseVariation(raw: string, at: number): { temp: Temp; size: string; rank: number } {
  let temp: Temp = "";
  const rest = raw.split(/[\s,/·-]+/).filter((w) => { if (HOT.test(w)) { temp = "hot"; return false; } if (ICED.test(w)) { temp = "iced"; return false; } return !!w; }).join(" ");
  const z = headSize(rest);
  return { temp, size: z?.label ?? (temp ? rest : raw.trim()), rank: z?.rank ?? 500 + at };
}

export const same = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const cache = new WeakMap<SqItem[], Dish[]>();

/** The register's items as dishes. An item is only split up when that joins it to another ("Sm …" needs its "Med …"). */
export function dishesOf(items: SqItem[]): Dish[] {
  const had = cache.get(items);
  if (had) return had;
  const parsed = items.map((i) => ({ i, p: parseName(i.name) }));
  /** the same shelf: one category, or one of the two was never given one */
  const beside = (a: string, b: string) => !a || !b || a === b;
  type Unit = Dish & { temp: Temp; sized: boolean };
  const units: Unit[] = [];
  const byName = new Map<string, Unit[]>();
  for (const { i, p } of parsed) {
    const many = i.variations.length > 1;
    const k = `${p.temp}|${same(p.name)}`;
    const mates = byName.get(k) ?? [];
    // "Sm Iced Latte" and "Med Iced Latte": one drink, two sizes
    const mate = !many && p.size ? mates.find((u) => u.sized && beside(u.category, i.category) && !u.cells.some((c) => c.size === p.size!.label)) : undefined;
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
    const u: Unit = { id: cells[0]?.id ?? i.id, name: tidyName(i.name), category: i.category, only: "", cells, changed: i.changed ?? "", base: p.name, temp: p.temp, sized: !many && !!p.size };
    units.push(u);
    byName.set(k, [...mates, u]);
  }
  for (const u of units) {
    if (!u.sized) continue;
    // a size nothing else shares is part of the name ("Kids Meal", "Small Plates")
    if (u.cells.length === 1) { u.cells[0].size = ""; u.cells[0].rank = 0; u.base = u.name; }
    else u.name = u.temp ? `${u.temp === "hot" ? "Hot" : "Iced"} ${u.base}` : u.base;
  }
  // hot and iced of the same drink are one dish; one that doesn't say, beside an iced one, is the hot one
  const dishes: Dish[] = [];
  const done = new Set<Unit>();
  for (const u of units) {
    if (done.has(u)) continue;
    const other = units.find((x) => x !== u && !done.has(x) && same(x.base) === same(u.base) && beside(x.category, u.category) && (x.temp === "iced") !== (u.temp === "iced")
      && (x.sized ? x.cells.length > 1 : true) === (u.sized ? u.cells.length > 1 : true) && ![...x.cells, ...u.cells].some((c) => c.temp === "" && x.cells.length + u.cells.length > 2 && c.rank >= 500 && c.rank < 1000));
    const both = other ? [u, other] : [u];
    for (const x of both) done.add(x);
    const cells = both.flatMap((x) => x.cells.map((c) => ({ ...c, temp: c.temp || (other ? "hot" as Temp : "" as Temp) })));
    if (!other && cells.some((c) => c.temp === "iced")) for (const c of cells) if (!c.temp) c.temp = "hot";
    const temps = new Set(cells.map((c) => c.temp));
    const only = temps.size === 1 ? [...temps][0] : "";
    cells.sort((a, b) => (a.temp === b.temp ? a.rank - b.rank : a.temp === "iced" ? 1 : b.temp === "iced" ? -1 : 0));
    dishes.push({ id: u.id, name: other ? u.base : u.name, base: u.base, category: u.category || other?.category || "", only, cells, changed: [u.changed, other?.changed ?? ""].sort()[1] });
  }
  cache.set(items, dishes);
  return dishes;
}

// ---------------------------------------------------------------- matching a board's rows

/** One letter off ("Mufawar" and "Mofawar"), or two in a long word. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const max = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= max;
}
function alike(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  if (near(a.join(""), b.join(""))) return 1;
  const left = [...b];
  let hit = 0;
  for (const w of a) { const i = left.findIndex((x) => near(w, x)); if (i >= 0) { left.splice(i, 1); hit++; } }
  return (2 * hit) / (a.length + b.length);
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
  const dishes = dishesOf(items).map((d) => ({ d, w: words(d.name), cat: words(d.category) }));
  const rows = new Map<string, { e: PriceEntry; temp: Temp; size: string }[]>();
  for (const e of entries) {
    const k = `${e.category}|${e.name}`.toLowerCase();
    rows.set(k, [...(rows.get(k) ?? []), { e, ...boardSize(e) }]);
  }
  // the sizes that go together on a board: a row with only its "12 oz" filled in stands in a "12 oz, 16 oz" table
  const sets = new Map<string, Map<string, number>>();
  const setKey = (r: { temp: Temp; size: string }[], temp: Temp) => [...new Set(r.filter((x) => x.temp === temp).map((x) => x.size))].join("|");
  for (const r of rows.values()) for (const temp of new Set(r.map((x) => x.temp))) {
    const k = setKey(r, temp), c = `${temp}|${r[0].e.category.toLowerCase()}`;
    if (!sets.has(c)) sets.set(c, new Map());
    sets.get(c)!.set(k, (sets.get(c)!.get(k) ?? 0) + 1);
  }
  const table = (category: string, temp: Temp, size: string) => [...(sets.get(`${temp}|${category.toLowerCase()}`) ?? [])].map(([k, n]) => ({ s: k.split("|"), n })).filter((x) => x.s.includes(size))
    .sort((a, b) => b.s.length - a.s.length || b.n - a.n)[0]?.s ?? [size];

  for (const r of rows.values()) {
    const p = parseName(r[0].e.name), category = r[0].e.category, cat = words(category);
    const plain = p.name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    const asks = new Set(r.map((x) => x.temp || p.temp));
    for (const temp of asks) {
      const mine = r.filter((x) => (x.temp || p.temp) === temp);
      // ways to read the board's name; one with a word taken off as a size ("Oreo Cream Cup") counts a little less
      const names = [...(p.size ? [] : [{ n: words(p.name), less: 0 }]), { n: words(r[0].e.name), less: 0 }, ...(p.size ? [{ n: words(p.name), less: 0.06 }] : []),
        ...(plain && plain !== p.name ? [{ n: words(plain), less: 0 }] : []), ...(r.length === 1 && r[0].size ? [{ n: words(`${p.name} ${r[0].size}`), less: 0 }] : [])];
      const offered = dishes.flatMap(({ d, w, cat: dc }) => {
        const has = (t: Temp) => d.cells.filter((c) => c.temp === t);
        // hot or iced as the board says; if it doesn't, as its section does ("Cold Beverages"); a board with both needs both told apart
        const cells = temp ? (has(temp).length ? has(temp) : asks.size === 1 && !d.only && has("").length === d.cells.length ? has("") : [])
          : d.only || has("").length === d.cells.length ? d.cells : has(/\b(?:cold|iced)\b/i.test(category) ? "iced" : "hot");
        if (!cells.length) return [];
        // "Mango" under "Refreshers" is "Mango Refresher", and "Everything Croissant" is "Everything" on the Croissants shelf
        const s = Math.max(...names.flatMap(({ n, less }) => [w, words(d.base)].map((t) => {
          const lean = t.filter((x) => !cat.includes(x) || n.includes(x)), leanWant = n.filter((x) => !dc.includes(x) || t.includes(x));
          return Math.max(alike(n, t), lean.length ? alike(n, lean) - 0.03 : 0, leanWant.length ? alike(leanWant, t) - 0.03 : 0) - less;
        }))) + (temp && has(temp).length ? 0.05 : 0);
        return [{ cells, s: s + (cat.length && alike(cat, dc) >= 0.6 ? 0.04 : 0) }];
      }).sort((a, b) => b.s - a.s);
      const [best, next] = offered;
      if (!best || best.s < 0.8 || (next && best.s - next.s < 0.03)) continue;
      const inOrder = best.cells.every((y) => y.rank < 500 || y.rank >= 1000);
      for (const x of mine) {
        const exact = best.cells.filter((c) => same(c.size) === same(x.size));
        const on = table(category, x.temp, x.size);
        const c = exact.length === 1 ? exact[0]
          : best.cells.length === 1 ? (mine.length === 1 ? best.cells[0] : undefined)
          : on.length === best.cells.length && inOrder ? best.cells[on.indexOf(x.size)] : undefined;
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
  const hits = dishesOf(items).flatMap((d) => (same(d.name) === same(e.name) || same(d.base) === same(p.name) ? d.cells : [])
    .filter((c) => same(c.size) === same(size) && (want ? c.temp === want || !c.temp : c.temp !== "iced")));
  return hits.length === 1 ? hits[0].id : null;
}
