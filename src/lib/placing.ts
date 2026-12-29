import { canvasOf, tableHeight, uid, type Design, type El, type MenuEl, type Slide, type TableEl } from "./design";
import { scaleTable } from "./fit";
import { priceLike, walk, words } from "./prices";
import { boardSize, likeness, same, type Cell, type Dish, type Temp } from "./register";

/**
 * Putting an item from the register on a board: which section it belongs in (guessSection), which of the section's
 * columns each of its sizes goes under, and making room for the row (place). Works on any table or price list; it
 * looks at the board itself and the items already on it, and knows no particular shop's sections.
 */
export type SectionEl = TableEl | MenuEl;
export interface SectionInfo { slide: number; el: SectionEl; title: string }
/** What a price on the boards follows at the register: board key → the item's size, hot or iced, and category. */
export type Followed = Map<string, { cell: Cell; category: string }>;

const isSection = (e: El): e is SectionEl => e.type === "table" || e.type === "menu";
const namesOf = (el: SectionEl) => (el.type === "table" ? el.rows : el.items).map((r) => r.name);

/** The tables and price lists of a menu that a new row can go in. */
export function sectionsOf(design: Design): SectionInfo[] {
  return design.slides.flatMap((s, slide) => {
    let last = "";
    return s.elements.flatMap((el) => {
      if (!isSection(el)) return [];
      if (el.title.trim()) last = el.title.trim();
      return namesOf(el).length ? [{ slide, el, title: last || namesOf(el).slice(0, 2).join(", ") }] : [];
    });
  });
}

const share = (list: string[], word: string) => list.filter((n) => words(n).includes(word)).length / Math.max(1, list.length);
const number = (p: string) => Number(/\d+(?:[.,]\d+)?/.exec(p)?.[0].replace(",", ".") ?? NaN);

/**
 * How well a dish fits each section, best first: where the items beside it at the register already are, how alike the
 * category and the title are, and how alike it is to the section's items ("… Latte" among lattes). 0.45 and up is a
 * fair guess.
 */
export function rankSections<T extends SectionInfo>(d: Dish, sections: T[], follows: (s: T) => { cell: Cell; category: string }[]): { s: T; score: number }[] {
  const kin = sections.map((s) => (d.category ? follows(s).filter((f) => f.category === d.category).length : 0)), all = kin.reduce((a, b) => a + b, 0);
  const w = words(d.base), kind = w[w.length - 1] ?? "";
  const both = new Set(d.cells.map((c) => c.temp)).size > 1, cents = d.cells.find((c) => c.cents)?.cents ?? 0;
  return sections.map((s, i) => {
    const names = namesOf(s.el), title = words(s.title);
    const prices = (s.el.type === "table" ? s.el.rows.flatMap((r) => r.prices) : s.el.items.map((x) => x.price)).map(number).filter((n) => n > 0);
    const near = prices.length && cents ? prices.some((p) => Math.abs(p - cents / 100) / p <= 0.3) : true;
    const temps = s.el.type === "table" ? new Set(s.el.columns.map((c) => boardSize({ size: [c.group, c.label].filter(Boolean).join(" ") }).temp)) : new Set<Temp>();
    const against = d.only === "iced" ? /\bhot\b/i.test(s.title) : d.only === "hot" ? /\b(?:cold|iced)\b/i.test(s.title) : false;
    return { s, score: (all ? 0.5 * Math.min(1, all / 2) * (kin[i] / all) : 0) + 0.35 * (d.category ? likeness(d.category, s.title) : 0)
      + 0.25 * Math.max(0, ...names.map((n) => likeness(d.base, n))) + (kind ? 0.35 * Math.max(share(names, kind), title.includes(kind) ? 1 : 0) : 0)
      + ((both ? temps.size > 1 : d.only && temps.has(d.only)) ? 0.1 : 0) + (near ? 0.05 : -0.2) - (against ? 0.4 : 0) };
  }).sort((a, b) => b.score - a.score);
}
export const FAIR = 0.45, CLEAR = 0.15;
/** The section a dish surely belongs in: a good fit, and well ahead of the next. */
export function clearSection<T>(ranked: { s: T; score: number }[]): T | null {
  const [a, b] = ranked;
  return a && a.score >= 0.6 && (!b || a.score - b.score >= CLEAR) ? a.s : null;
}

/** A dish's name in a section, the way its other rows are named: "Refresher" goes under "Refreshers", "Iced" beside hot and iced columns. */
export function nameIn(d: Dish, s: SectionInfo): string {
  const names = namesOf(s.el), temps = s.el.type === "table" && s.el.columns.some((c) => boardSize({ size: [c.group, c.label].filter(Boolean).join(" ") }).temp);
  const says = names.filter((n) => /^(?:iced|hot)\b/i.test(n)).length > names.length / 3;
  const cold = /\b(?:cold|iced)\b/i.test(s.title), both = new Set(d.cells.map((c) => c.temp)).size > 1;
  let name = temps ? d.base : both && says ? `${cold ? "Iced" : "Hot"} ${d.base}` : d.name;
  const parts = name.split(" "), end = words(parts[parts.length - 1])[0];
  if (parts.length > 1 && end && likeness(d.category, s.title) >= 0.6 && words(s.title).includes(end) && share(names, end) < 0.34) name = parts.slice(0, -1).join(" ");
  return name;
}

/** Which size goes under each column. `sure`: every size has a column that is clearly its own. */
function columnsFor(d: Dish, s: SectionInfo, followed: Followed): { cells: (Cell | undefined)[]; sure: boolean } {
  const el = s.el as TableEl;
  const cols = el.columns.map((c) => boardSize({ size: [c.group, c.label].filter(Boolean).join(" ") }));
  // what the rows already there have under each column: "24 oz" follows the register's "Medium"
  const learned = cols.map(() => new Map<string, number>());
  walk({ slides: [{ id: "", duration: 1, background: "", elements: [{ ...el, title: s.title }] }] } as Design, (e, _set, _row, _el, i) => {
    const f = followed.get(e.key);
    if (f && i !== undefined) learned[i].set(same(f.cell.size), (learned[i].get(same(f.cell.size)) ?? 0) + 1);
  });
  const usual = learned.map((m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0]);
  const sold = d.cells.filter((c) => c.cents), temps = new Set(cols.map((c) => c.temp));
  const out: (Cell | undefined)[] = cols.map(() => undefined);
  let sure = true;
  for (const temp of temps) {
    const has = (t: Temp) => sold.filter((c) => c.temp === t);
    const mine = temp ? has(temp) : temps.size > 1 || d.only || has("").length === sold.length ? sold : has(/\b(?:cold|iced)\b/i.test(s.title) ? "iced" : "hot");
    // a drink that doesn't say hot or iced, in a table with both
    const cells = mine.length || !temp ? mine : temp === "hot" && has("").length ? (sure = false, has("")) : [];
    const at = cols.flatMap((c, i) => (c.temp === temp ? [i] : []));
    const left = new Set(cells);
    for (const how of [(c: Cell, i: number) => same(c.size) === same(cols[i].size), (c: Cell, i: number) => !!usual[i] && same(c.size) === usual[i]]) {
      for (const i of at) if (!out[i]) { const c = [...left].find((x) => how(x, i)); if (c) { out[i] = c; left.delete(c); } }
    }
    const free = at.filter((i) => !out[i]);
    if (left.size && left.size !== free.length) sure = false;
    [...left].forEach((c, n) => { if (free[n] !== undefined) out[free[n]] = c; });
  }
  return { cells: out, sure };
}

export interface Placed {
  design: Design;
  slide: number;
  /** each new price and the register's size it follows */
  links: { key: string; id: string; size: string; price: string }[];
  /** false: a size had to go under a column that may not be its own */
  sure: boolean;
  /** what was done to make room; "" for nothing */
  room: "" | "closer" | "smaller";
}
/** Why a row can't go somewhere, in words to show. */
export class CantPlace extends Error {}

/**
 * The menu with the dish as a new row at the end of a section, its prices written like the ones there. `cents` gives
 * a size's price as the boards show it.
 */
export function place(design: Design, at: { slide: number; el: string }, d: Dish, name: string, cents: (c: Cell) => number | null, followed: Followed): Placed {
  const s = sectionsOf(design).find((x) => x.slide === at.slide && x.el.id === at.el);
  if (!s) throw new CantPlace("That section isn't on the menu any more");
  if (namesOf(s.el).some((n) => same(n) === same(name))) throw new CantPlace(`“${s.title}” already has “${name}”`);
  const write = (c: Cell, like: string) => { const p = cents(c); return p == null ? "" : priceLike(like, p); };
  const any = (el: SectionEl, i = 0) => (el.type === "table" ? el.rows.map((r) => r.prices[i] ?? "").concat(el.rows.flatMap((r) => r.prices)) : el.items.map((x) => x.price)).find((p) => /\d/.test(p)) ?? "0.00";
  let el: SectionEl, sure = true;
  const put: { name: string; col: number; cell: Cell }[] = [];
  const several = d.cells.filter((c) => c.cents);
  if (s.el.type === "table" && s.el.columns.length > 1) {
    const t = s.el, fit = columnsFor(d, s, followed);
    if (!fit.cells.some(Boolean)) throw new CantPlace(`“${s.title}” has no column for its sizes`);
    sure = fit.sure;
    fit.cells.forEach((cell, col) => { if (cell) put.push({ name, col, cell }); });
    el = { ...t, rows: [...t.rows, { id: uid(), name, prices: t.columns.map((_, i) => (fit.cells[i] ? write(fit.cells[i]!, any(t, i)) : "")) }] };
  } else {
    // one price to a row: a row for each size
    const rows = several.map((cell) => ({ name: several.length > 1 ? `${name} (${[cell.temp && new Set(several.map((c) => c.temp)).size > 1 ? (cell.temp === "hot" ? "Hot" : "Iced") : "", cell.size].filter(Boolean).join(" ")})` : name, cell }));
    if (rows.length > 3) throw new CantPlace(`“${s.title}” has one price for each item, and this one has ${rows.length}`);
    sure = rows.length === 1;
    for (const r of rows) put.push({ name: r.name, col: 0, cell: r.cell });
    el = s.el.type === "table" ? { ...s.el, rows: [...s.el.rows, ...rows.map((r) => ({ id: uid(), name: r.name, prices: [write(r.cell, any(s.el))] }))] }
      : { ...s.el, items: [...s.el.items, ...rows.map((r) => ({ id: uid(), name: r.name, price: write(r.cell, any(s.el)) }))] };
  }
  const room = makeRoom(design.slides[s.slide], s.el, el, canvasOf(design).h);
  if (!room) throw new CantPlace(`There's no room left in “${s.title}”. Take something off it first, or put this in another section.`);
  const next: Design = { ...design, slides: design.slides.map((x, i) => (i === s.slide ? room.slide : x)) };
  const links: Placed["links"] = [];
  walk(next, (e, _set, _row, on, col) => {
    if (on?.id !== el.id) return;
    const p = put.find((x) => x.name === e.name && x.col === col);
    if (p) links.push({ key: e.key, id: p.cell.id, size: e.size, price: e.price });
  });
  return { design: next, slide: s.slide, links, sure, room: room.how };
}

const listHeight = (m: MenuEl) => (m.title ? m.titleSize * 1.1 + m.itemSize * 0.5 : 0)
  + m.items.reduce((n, it) => n + m.itemSize * (1.2 + 0.45) + (it.description ? m.itemSize * 0.62 * 1.25 * Math.ceil((it.description.length * m.itemSize * 0.62 * 0.5) / m.w) + 2 : 0), 0) - m.itemSize * 0.45;
/** how much smaller a section may get for one more row before it's better to say it's full */
const LEAST = 0.86;

/**
 * Fits a section that got longer: into the space under it, then by moving what's below down, then with its rows a
 * little closer, then a little smaller. Null when that isn't enough.
 */
function makeRoom(slide: Slide, was: SectionEl, el: SectionEl, H: number): { slide: Slide; how: Placed["room"] } | null {
  const height = (e: SectionEl) => (e.type === "table" ? tableHeight(e) : listHeight(e));
  const before = was.type === "table" ? tableHeight(was) : Math.max(was.h, 0), need = height(el);
  const bottom = was.y + before;
  // what stands under it: other sections, text and custom boards (pictures and shapes are backdrops as often as not)
  const under = slide.elements.filter((e) => e.id !== was.id && !["shape", "image", "video"].includes(e.type) && e.x < was.x + was.w - 4 && e.x + e.w > was.x + 4 && e.y + e.h / 2 > bottom);
  const edge = Math.max(H - Math.max(24, H * 0.025), Math.min(H, bottom));
  const space = (list: El[], y: number) => (list.length ? Math.min(...list.map((e) => e.y)) - 12 : edge) - y;
  const save = (e: SectionEl, shift: number, how: Placed["room"]) => ({ how, slide: { ...slide, elements: slide.elements.map((x) => (x.id === e.id ? { ...e, h: e.type === "table" ? tableHeight(e) : Math.max(e.h, Math.round(height(e))) } : shift && under.includes(x) ? { ...x, y: x.y + shift } : x)) } });
  let free = Math.max(space(under, was.y), before);
  if (need <= free) return save(el, 0, "");
  const spare = under.length ? Math.max(0, Math.floor(edge - Math.max(...under.map((e) => e.y + (e.type === "table" ? tableHeight(e) : e.h))))) : 0;
  const shift = Math.min(spare, Math.ceil(need - free));
  free += shift;
  if (need <= free) return save(el, shift, "");
  if (el.type === "table") {
    const rowH = el.rowHeight && el.rowHeight > 0 ? el.rowHeight : Math.round(el.itemSize * 1.3);
    const closer = Math.floor(((rowH - (need - free) / el.rows.length)) * 2) / 2;
    if (closer >= el.itemSize * 1.12 && closer >= rowH * 0.8) return save({ ...el, rowHeight: closer }, shift, "closer");
    let t: TableEl = { ...el, rowHeight: Math.max(Math.min(rowH, el.itemSize * 1.15), rowH * 0.8) };
    const from = t.itemSize;
    for (let i = 0; i < 4 && tableHeight(t) > free; i++) t = scaleTable(t, (free / tableHeight(t)) * (i ? 0.985 : 1));
    return tableHeight(t) <= free + 1 && t.itemSize >= from * LEAST ? save(t, shift, "smaller") : null;
  }
  const k = free / need;
  return k >= LEAST ? save({ ...el, itemSize: Math.floor(el.itemSize * k * 2) / 2, titleSize: Math.floor(el.titleSize * k * 2) / 2 }, shift, "smaller") : null;
}
