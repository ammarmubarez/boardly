import { canvasOf, fillsCanvas, tableHeight, uid, type Design, type El, type MenuEl, type Slide, type TableColumn, type TableEl } from "./design";
import { scaleTable } from "./fit";
import { isBackgroundArt, wear } from "./looks";
import { extractPrices, priceLike } from "./prices";
import type { Cell, Dish } from "./register";
import { dressSection, inkFor, matchStyle, sectionLook, type SectionLook } from "./section-looks";

/**
 * A category at the register as a section of a menu: one box (a price table, two when its items don't share their
 * sizes) that can be moved, resized and restyled like any other, each price remembering the register item it is
 * (`pos`, linked when the menu is saved: src/lib/menu-save.ts). Used by the editor, the assistant and Import.
 */
export interface DishTable { columns: TableColumn[]; rows: { name: string; cells: (Cell | undefined)[] }[] }

const colKey = (c: Cell) => `${c.temp}|${c.size}`;
const temp = (d: Dish, t: Cell["temp"]): Dish => ({ ...d, cells: d.cells.map((c) => ({ ...c, temp: t })) });
/** a drink that doesn't say hot or iced, whose name does */
const COLD = /\b(?:shaken|cold|frapp\w*|frozen|lemonade|refresher|smoothie|spritz\w*|juice|slush\w*|milkshake)\b/i;
/** Dishes as tables: those whose sizes go together share one, the largest sets of sizes first; dishes with one price come last. */
export function tablesOf(list: Dish[]): DishTable[] {
  const out: DishTable[] = [], rows: DishTable["rows"] = [];
  const groups: { cells: Cell[]; dishes: Dish[] }[] = [];
  // "Hot Latte" beside "Espresso" says it in its name: only a list with hot and iced needs them as headings
  const iced = list.some((d) => d.cells.some((c) => c.temp === "iced")), hot = list.some((d) => d.cells.some((c) => c.temp === "hot"));
  list = list.map((d) => (iced && hot ? (COLD.test(d.name) && d.cells.length > 1 && d.cells.every((c) => !c.temp) ? temp(d, "iced") : d) : d.only ? temp(d, "") : d));
  for (const d of list.filter((x) => x.cells.length > 1).sort((a, b) => b.cells.length - a.cells.length)) {
    const g = groups.find((x) => d.cells.every((c) => x.cells.some((y) => colKey(y) === colKey(c))));
    if (g) g.dishes.push(d); else groups.push({ cells: d.cells, dishes: [d] });
  }
  const inOrder = (ds: Dish[]) => [...ds].sort((a, b) => list.indexOf(a) - list.indexOf(b));
  for (const g of groups) {
    const temps = new Set(g.cells.map((c) => c.temp)).size;
    if (g.cells.length > (temps > 1 ? 6 : 4)) {
      // too many to stand side by side: a row for each
      for (const d of inOrder(g.dishes)) for (const c of d.cells) rows.push({ name: [d.base, c.temp && (c.temp === "hot" ? "Hot" : "Iced"), c.size].filter(Boolean).join(" "), cells: [c] });
      continue;
    }
    out.push({
      columns: g.cells.map((c) => ({ label: c.size || (c.temp === "hot" ? "Hot" : c.temp === "iced" ? "Iced" : ""), ...(temps > 1 && c.size && c.temp ? { group: c.temp === "hot" ? "HOT" : "ICED" } : null) })),
      rows: inOrder(g.dishes).map((d) => ({ name: temps > 1 ? d.base : d.name, cells: g.cells.map((c) => d.cells.find((x) => colKey(x) === colKey(c))) })),
    });
  }
  for (const d of list.filter((x) => x.cells.length === 1)) rows.push({ name: d.name, cells: [d.cells[0]] });
  if (rows.length) out.push({ columns: [{ label: "" }], rows });
  return out;
}

/** How a menu writes its prices ("4.5", "$4.50"): the way most of them are. */
export function priceSample(design: Design): string {
  const shape = (p: string) => p.trim().replace(/\d+/g, "0"), count = new Map<string, { n: number; p: string }>();
  for (const { price } of extractPrices(design)) if (/\d/.test(price)) { const c = count.get(shape(price)) ?? { n: 0, p: price }; c.n++; count.set(shape(price), c); }
  const best = [...count.values()].sort((a, b) => b.n - a.n)[0]?.p;
  // a board that writes "6" and "6.5" is told apart from one that writes "$6.00" by any price with a decimal
  return best && !/[.,]/.test(best) ? extractPrices(design).find((e) => /[.,]\d/.test(e.price) && shape(e.price).replace(/[.,]0/, "") === shape(best))?.price ?? best : best ?? "0.00";
}

/** "match" copies the menu's own style; anything else is one of SECTION_LOOKS. */
export type SectionStyle = string;
const CH = 0.55;
const longest = (xs: string[]) => Math.max(0, ...xs.map((x) => x.length));

/** The section's tables, dressed, one under the other from 0,0 (not on a slide yet). */
export function buildSection(design: Design, at: number, dishes: Dish[], o: { title: string; style: SectionStyle; takes?: string; tone?: "light" | "dark" }): TableEl[] {
  const like = matchStyle(design, at, o.tone), ink = inkFor(design, at, o.tone), sample = priceSample(design), c = canvasOf(design);
  const wide = (columns: number) => c.tvW * (c.tvW > c.tvH ? (columns > 2 ? 0.62 : 0.46) : 0.9);
  const make = (t: DishTable, i: number): TableEl => {
    const base: TableEl = {
      id: uid(), type: "table", x: 0, y: 0, w: 0, h: 0, title: i ? "" : o.title, columns: t.columns.map((x) => ({ id: uid(), ...x })),
      rows: t.rows.map((r) => ({ id: uid(), name: r.name, prices: r.cells.map((x) => (x?.cents ? priceLike(sample, x.cents) : "")), pos: r.cells.map((x) => (x?.cents ? x.id : "")) })),
      fontFamily: "", titleSize: 46, itemSize: 32, colWidth: 90, uppercase: false, titleGlow: "", titleColor: ink.title, headerColor: ink.header, color: ink.text, priceColor: ink.price,
      ...(o.takes ? { takes: o.takes } : null),
    };
    const look = sectionLook(o.style);
    let el: TableEl;
    if (look) el = dressSection({ ...base, itemSize: Math.min(40, Math.max(26, like?.itemSize ?? 32)) }, look, ink);
    else {
      const m = like ?? { style: sectionLook("clean")!.style(ink, 32), itemSize: 32, titleSize: 46 };
      el = { ...wear(base, m.style), itemSize: m.itemSize, titleSize: m.titleSize, ...("rowHeight" in m && m.rowHeight ? { rowHeight: m.rowHeight } : null), ...("noteSize" in m && m.noteSize ? { noteSize: m.noteSize } : null), ...("gap" in m && m.gap !== undefined ? { gap: m.gap } : null) };
    }
    const s = el.itemSize, caps = el.uppercase ? 1.15 : 1;
    el.colWidth = Math.round(Math.max(s * 2.3, (Math.max(longest(el.rows.flatMap((r) => r.prices)), longest(el.columns.map((x) => x.label))) * CH + 0.9) * s));
    const names = longest(el.rows.map((r) => r.name)) * CH * caps * s + s, title = el.title.length * CH * caps * el.titleSize * 0.95 + s;
    el.w = Math.round(Math.max(300, Math.min(wide(el.columns.length), Math.max(names, title) + el.columns.length * el.colWidth)));
    el.h = tableHeight(el);
    return el;
  };
  const parts = tablesOf(dishes).map(make), group = uid(), els = parts.length > 1 ? parts.map((e) => ({ ...e, group })) : parts, w = Math.max(...els.map((e) => e.w));
  let y = 0;
  return els.map((e) => { const el = { ...e, w, y }; y += el.h + Math.round(el.itemSize * 0.8) + 2 * (el.panel?.pad ?? 0); return el; });
}

const size = (els: TableEl[]) => { const pad = els[0].panel?.pad ?? 0; return { pad, w: Math.max(...els.map((e) => e.w)) + 2 * pad, h: Math.max(...els.map((e) => e.y + e.h)) + 2 * pad }; };
const shrink = (els: TableEl[], k: number): TableEl[] => {
  if (k === 1) return els;
  let y = 0;
  return els.map((e) => {
    const p = e.panel && { ...e.panel, pad: Math.round(e.panel.pad * k), ...(e.panel.radius ? { radius: Math.round(e.panel.radius * k) } : null) };
    const t = { ...scaleTable({ ...e, ...(p ? { panel: p } : null) }, k), w: Math.round(e.w * k), y };
    y += t.h + Math.round(t.itemSize * 0.8) + 2 * (p?.pad ?? 0);
    return t;
  });
};

/** A long section side by side in n columns. Only the first says its title: the ones after belong to it (src/lib/prices.ts). */
function inColumns(els: TableEl[], n: number): TableEl[][] {
  if (n === 1) return [els];
  const group = els[0].group ?? uid();
  const rows = els.flatMap((e) => e.rows.map((row) => ({ e, row }))), per = Math.ceil(rows.length / n), out: TableEl[][] = [];
  for (let i = 0; i < rows.length; i += per) {
    const part = rows.slice(i, i + per), col: TableEl[] = [];
    let y = 0;
    for (const e of els) {
      const mine = part.filter((p) => p.e === e).map((p) => p.row);
      if (!mine.length) continue;
      const first = mine[0] === els[0].rows[0], last = mine[mine.length - 1] === e.rows[e.rows.length - 1];
      const { takes, ...same } = e, t: TableEl = { ...same, group, ...(takes && last ? { takes } : null), id: first ? e.id : uid(), title: first ? e.title : "", rows: mine, y };
      t.h = tableHeight(t);
      y += t.h + Math.round(t.itemSize * 0.8) + 2 * (t.panel?.pad ?? 0);
      col.push(t);
    }
    out.push(col);
  }
  return out;
}

/** The first free place for a w × h box on a slide, from the top left; null when it would cover something. */
export function freeSpot(slide: Slide, c: { w: number; h: number }, w: number, h: number): { x: number; y: number } | null {
  const M = Math.round(Math.min(c.w, c.h) * 0.045), G = 26;
  const things = slide.elements.filter((e) => !fillsCanvas(e, c.w, c.h) && !(e.type === "image" && isBackgroundArt(e)) && !(e.type === "shape" && e.w * e.h > c.w * c.h * 0.15))
    .map((e) => { const p = (e.type === "table" || e.type === "menu") && e.panel ? e.panel.pad : 0; return { x: e.x - p, y: e.y - p, r: e.x + e.w + p, b: e.y + e.h + p }; });
  const xs = [M, ...things.map((t) => t.r + G), ...things.map((t) => t.x)], ys = [M, ...things.map((t) => t.b + G), ...things.map((t) => t.y)];
  const free = ys.flatMap((y) => xs.map((x) => ({ x: Math.round(x), y: Math.round(y) }))).filter(({ x, y }) => x >= M - 1 && y >= 12 && x + w <= c.w - Math.min(M, 24) && y + h <= c.h - 20
    && !things.some((t) => x < t.r + 8 && x + w > t.x - 8 && y < t.b + 8 && y + h > t.y - 8));
  return free.sort((a, b) => a.y - b.y || a.x - b.x)[0] ?? null;
}

/**
 * The menu with the section in a free place on the slide, a little smaller if that's what it takes. A slide with no
 * room gets a new one after it, on the same background.
 */
export function addSection(design: Design, at: number, els: TableEl[], spot?: { x: number; y: number; w?: number }): { design: Design; slide: number; id: string; how: "" | "smaller" | "slide" } {
  const c = canvasOf(design), slide = design.slides[at];
  const put = (list: TableEl[], p: { x: number; y: number }, pad: number): El[] => list.map((e) => ({ ...e, x: p.x + pad, y: p.y + pad + e.y }));
  if (spot) {
    // where someone said, as wide as they said
    const list = shrink(els, spot.w ? Math.max(0.3, Math.min(4, spot.w / size(els).w)) : 1), placed = put(list, spot, size(list).pad);
    return { slide: at, id: placed[0].id, how: "", design: { ...design, slides: design.slides.map((x, i) => (i === at ? { ...x, elements: [...x.elements, ...placed] } : x)) } };
  }
  const bare = slide.elements.length > 0 && slide.elements.every((e) => fillsCanvas(e, c.w, c.h));
  for (const k of [1, 0.94, 0.88, 0.82, 0.76, 0.7]) {
    const list = shrink(els, k), s = size(list), fits = s.w < c.tvW * 0.94 && s.h < c.h * 0.9;
    // on a bare picture: the middle, away from what's drawn along its edges
    const p = bare ? (fits ? { x: Math.round((c.tvW - s.w) / 2), y: Math.round((c.h - s.h) / 2) } : null) : freeSpot(slide, c, s.w, s.h);
    if (!p) continue;
    const placed = put(list, p, s.pad);
    return { slide: at, id: placed[0].id, how: k === 1 ? "" : "smaller", design: { ...design, slides: design.slides.map((x, i) => (i === at ? { ...x, elements: [...x.elements, ...placed] } : x)) } };
  }
  const { elements, transition: _t, ...same } = slide;
  const fresh: Slide = { ...same, id: uid(), elements: elements.filter((e) => e.type === "image" && isBackgroundArt(e) && !fillsCanvas(e, c.w, c.h)).map((e) => ({ ...e, id: uid() })) };
  // a slide of its own: in as many columns as keep the letters biggest
  const tries = [1, 2, 3].map((n) => {
    const cols = inColumns(els, n), sizes = cols.map(size), gap = 60;
    const w = sizes.reduce((a, s) => a + s.w, 0) + gap * (cols.length - 1), h = Math.max(...sizes.map((s) => s.h));
    return { cols, k: Math.min(Math.max(1, 46 / els[0].itemSize), (c.h * 0.88) / h, (c.tvW * 0.9) / w), gap };
  });
  const { cols, k, gap } = tries.reduce((a, b) => (b.k > a.k + 0.02 ? b : a));
  const lists = cols.map((x) => shrink(x, k)), sizes = lists.map(size), h = Math.max(...sizes.map((s) => s.h));
  let x = Math.round((c.tvW - sizes.reduce((a, s) => a + s.w, 0) - gap * k * (cols.length - 1)) / 2);
  const placed = lists.flatMap((list, i) => { const at = { x, y: Math.round((c.h - h) / 2) }; x += Math.round(sizes[i].w + gap * k); return put(list, at, sizes[i].pad); });
  return { slide: at + 1, id: placed[0].id, how: "slide", design: { ...design, slides: [...design.slides.slice(0, at + 1), { ...fresh, elements: [...fresh.elements, ...placed] }, ...design.slides.slice(at + 1)] } };
}

/** A price table or list made bigger or smaller as a whole: letters, columns, lines and the box behind it. */
export function resizeSection<T extends El>(el: T, k: number): T {
  if (el.type !== "table" && el.type !== "menu") return el;
  const panel = el.panel && { ...el.panel, pad: Math.round(el.panel.pad * k), ...(el.panel.radius ? { radius: Math.round(el.panel.radius * k) } : null) };
  if (el.type === "table") return { ...scaleTable({ ...el, ...(panel ? { panel } : null) }, k), w: Math.round(el.w * k) } as T;
  return { ...el, ...(panel ? { panel } : null), itemSize: Math.round(el.itemSize * k * 2) / 2, titleSize: Math.round(el.titleSize * k * 2) / 2, w: Math.round(el.w * k), h: Math.round(el.h * k) } as T;
}

/** A price table's rows a little closer or further apart, so it's `h` high; never closer than the letters are. */
export function spaceRows(t: TableEl, h: number): TableEl {
  const row = t.rowHeight ?? t.itemSize * 1.3, n = Math.max(1, t.rows.length);
  const next = { ...t, rowHeight: Math.round(Math.max(t.itemSize * 1.02, row + (h - tableHeight(t)) / n) * 2) / 2 };
  return { ...next, h: tableHeight(next) };
}

/** A section already on the menu in another design ("match": like the rest of the menu), at the size it has. */
export function restyleSection(design: Design, at: number, el: TableEl | MenuEl, style: SectionStyle, tone?: "light" | "dark"): TableEl | MenuEl {
  const rest: Design = { ...design, slides: design.slides.map((s) => ({ ...s, elements: s.elements.filter((e) => e.id !== el.id) })) };
  const look = sectionLook(style);
  if (look) return dressSection(el, look, inkFor(rest, at, tone));
  const m = matchStyle(rest, at, tone);
  if (!m) return el;
  const em = el.itemSize / (sectionLook(el.dress)?.size ?? 1), itemSize = Math.round(em * (sectionLook(m.style.dress)?.size ?? 1) * 2) / 2;
  const next = { ...wear(el, m.style), itemSize, titleSize: Math.round(((itemSize * m.titleSize) / m.itemSize) * 2) / 2 };
  return next.type === "table" ? { ...next, h: tableHeight(next) } : next;
}

/** Every price table on these slides in one lettering, in its own colours and no taller than it was. */
export function letterSlides(slides: Slide[], look: SectionLook): Slide[] {
  return slides.map((s) => ({ ...s, elements: s.elements.map((e): El => {
    if (e.type !== "table") return e;
    let t = dressSection(e, look, { title: e.titleBg || e.titleColor, header: e.headerColor, text: e.color, price: e.priceColor });
    for (let i = 0; i < 4 && t.h > e.h; i++) t = scaleTable(t, (e.h / t.h) * (i ? 0.985 : 1));
    return { ...t, x: e.x, y: e.y, w: e.w, colWidth: Math.min(t.colWidth, e.colWidth) };
  }) }));
}
