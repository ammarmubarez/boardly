import { CANVAS_H, CANVAS_W, FONTS, tableMetrics, uid, type El, type ImageEl, type Slide, type TableEl, type TextEl } from "./design";
import { fitSlide } from "./fit";
import { dishesOf, type Cell, type Dish } from "./register";

/**
 * A menu as Boardly reads it, before it is a board: sections with their size columns, items and prices, the
 * colours and type it was in, and where things sat on the screen. Every way of bringing a store's menu in ends
 * here: a picture or PDF page read by the AI (/api/import/read), a menu list typed or pasted (parseMenuText), the
 * point of sale's items (fromCatalog). readToSlides lays one out as ordinary slides (tables, text, pictures), so
 * Suggested Looks, the editor, the Prices pages and POS sync all work on it.
 */
export interface ReadBox { x: number; y: number; w: number; h: number } // 0-1000 across and down the screen
export interface ReadColumn { label: string; group: string }
export interface ReadItem { name: string; note: string; prices: string[] }
export interface ReadSection { title: string; note: string; columns: ReadColumn[]; items: ReadItem[]; box: ReadBox | null }
export interface ReadPhoto { box: ReadBox; what: string; /** the cut-out picture, once there is one (an upload, or a preview id) */ assetId?: string }
export type TextRole = "brand" | "heading" | "info";
export interface ReadText { text: string; role: TextRole; box: ReadBox | null; /** its own colour, "" for the board's */ color: string }
/** a solid band or panel of colour (a header bar, a panel behind a section) */
export interface ReadShape { box: ReadBox; color: string }
export const READ_FONTS = ["sans", "serif", "display", "rounded", "mono", "geometric"] as const;
export type ReadFont = (typeof READ_FONTS)[number];
export interface MenuRead {
  background: string;
  colors: { title: string; header: string; text: string; price: string };
  /** a solid colour behind each section title, like a sign ("" for none) */
  titleBadge: string;
  font: ReadFont;
  sections: ReadSection[];
  photos: ReadPhoto[];
  texts: ReadText[];
  shapes: ReadShape[];
  /** what the AI couldn't read, in its words */
  unclear: string[];
  /** a photo of a TV rather than the screen itself: where the screen's corners are (top-left, top-right, bottom-right, bottom-left) */
  screen?: { photo: boolean; corners: { x: number; y: number }[] };
}

/** What a price the AI couldn't read is written as. */
export const UNREADABLE = "?";
export const unreadable = (p: string) => p.includes(UNREADABLE);

// ---------------------------------------------------------------- reading a picture (the AI's instructions)

const BOX = { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"],
  properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } };
const OPT_BOX = { anyOf: [BOX, { type: "null" }] };
/** The JSON the AI answers with (all fields required: OpenAI's strict mode needs that). */
export const READ_SCHEMA: Record<string, unknown> = {
  type: "object", additionalProperties: false,
  required: ["background", "colors", "titleBadge", "font", "sections", "photos", "texts", "shapes", "unclear", "screen"],
  properties: {
    background: { type: "string", description: "The board's main background colour as #rrggbb" },
    colors: { type: "object", additionalProperties: false, required: ["title", "header", "text", "price"],
      properties: { title: { type: "string" }, header: { type: "string" }, text: { type: "string" }, price: { type: "string" } } },
    titleBadge: { type: "string", description: "#rrggbb of a solid band or badge behind section titles, or \"\"" },
    font: { type: "string", enum: [...READ_FONTS] },
    sections: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "note", "columns", "items", "box"],
      properties: {
        title: { type: "string" }, note: { type: "string" },
        columns: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "group"], properties: { label: { type: "string" }, group: { type: "string" } } } },
        items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "note", "prices"],
          properties: { name: { type: "string" }, note: { type: "string" }, prices: { type: "array", items: { type: "string" } } } } },
        box: OPT_BOX,
      } } },
    photos: { type: "array", items: { type: "object", additionalProperties: false, required: ["box", "what"], properties: { box: BOX, what: { type: "string" } } } },
    texts: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "role", "box", "color"],
      properties: { text: { type: "string" }, role: { type: "string", enum: ["brand", "heading", "info"] }, box: OPT_BOX, color: { type: "string" } } } },
    shapes: { type: "array", items: { type: "object", additionalProperties: false, required: ["box", "color"], properties: { box: BOX, color: { type: "string" } } } },
    unclear: { type: "array", items: { type: "string" } },
    screen: { type: "object", additionalProperties: false, required: ["photo", "corners"], properties: {
      photo: { type: "boolean" },
      corners: { type: "array", items: { type: "object", additionalProperties: false, required: ["x", "y"], properties: { x: { type: "number" }, y: { type: "number" } } } },
    } },
  },
};

export const READ_SYSTEM = `You read restaurant and café menu boards for Boardly, which rebuilds them as editable digital menu boards. You get one picture: a screen of a digital menu (an image or PDF page exported from a USB stick, a screenshot) or a photo of a menu board or printed menu. Answer with JSON only.

Transcribe EXACTLY what is there; never invent, translate, correct or drop items or prices.
- sections: every group of items in reading order (top to bottom, left to right column by column). title as written ("" if a group has none). note: a line that belongs to the whole section ("All pizzas come with mozzarella"), else "".
- columns: the size or option headings a section's prices sit under, left to right: e.g. Small / Medium / Large, 10" / 14" / 18", Slice / Whole, 12 oz / 16 oz. group: a heading spanning several columns (HOT, ICED), else "". A section with one price per item has ONE column with label "".
- items: name as written; note: the small description under or beside it (ingredients, "comes with fries"), using "\\n" between lines, else "". prices: one string per column, as written including any "$" ("12.99", "$12.99", "12"), "" where the item has no price in that column. A list of toppings or add-ons with one price ("Extra toppings $2 each") is an item too.
- A price or word you cannot read with confidence: write "?" for it (e.g. "1?.99" or "?"). Never guess a digit. List each such thing in unclear ("Pepperoni large price is cut off").
- box: where the section sits on the picture, from its title to its last item, as x, y, w, h on a 0-1000 scale across and down the picture. null if you can't tell.
- photos: food or drink pictures, illustrations and logos (what: "logo", "pepperoni pizza"…), each with its box. Not background textures or decorations.
- texts: words that are not sections: the brand or store name (role "brand"), slogans and banners ("heading"), phone numbers, hours, addresses, small print ("info"), each with its box (null if you can't tell) and its colour as #rrggbb.
- shapes: solid bands or panels of colour that stand out from the background (a header bar, a coloured panel behind a section), each with its box and #rrggbb colour. Not thin lines, not photos.
- background, colors (title = section titles, header = column headings, text = item names, price = prices), titleBadge: the colours as #rrggbb, as close as you can to the picture. font: the overall type style of item names (sans, serif, display = heavy condensed or poster type, rounded, mono, geometric).
- screen: photo is true only if this is a photograph of a TV, monitor or board in a room (you can see the bezel, wall, glare or perspective); then corners are the four corners of the screen's picture area on the same 0-1000 scale, in the order top-left, top-right, bottom-right, bottom-left. Otherwise photo is false and corners is [].
If the picture is not a menu at all, answer with empty sections and say why in unclear.`;

// ---------------------------------------------------------------- tidying what comes back

const HEX = /^#[0-9a-f]{6}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+$/g, "").slice(0, max) : "");
const color = (v: unknown, d: string) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (HEX.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  return d;
};
function box(v: any): ReadBox | null {
  if (!v || typeof v !== "object") return null;
  const n = (k: string) => (typeof v[k] === "number" && Number.isFinite(v[k]) ? v[k] : NaN);
  let [x, y, w, h] = [n("x"), n("y"), n("w"), n("h")];
  if ([x, y, w, h].some(Number.isNaN)) return null;
  x = Math.min(1000, Math.max(0, x)); y = Math.min(1000, Math.max(0, y));
  w = Math.min(1000 - x, Math.max(0, w)); h = Math.min(1000 - y, Math.max(0, h));
  return w >= 5 && h >= 5 ? { x, y, w, h } : null;
}

/** Relative luminance of #rrggbb (0 dark – 1 light), and how far apart two colours are (1–21). */
export function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** a colour that reads on `bg`: `want` if it does, else white or near-black */
const readable = (want: string, bg: string, min = 3) => (contrast(want, bg) >= min ? want : luminance(bg) > 0.4 ? "#1a1a1a" : "#ffffff");

/** A read from an untrusted source (the AI, a pasted file), checked and tidied: sizes limited, columns and prices lined up. */
export function cleanRead(raw: any): MenuRead {
  const background = color(raw?.background, "#141414");
  const dark = luminance(background) < 0.4;
  const c = raw?.colors ?? {};
  const colors = {
    title: readable(color(c.title, dark ? "#ffd166" : "#1a1a1a"), background),
    header: readable(color(c.header, dark ? "#cfcfcf" : "#444444"), background),
    text: readable(color(c.text, dark ? "#ffffff" : "#1a1a1a"), background, 4.5),
    price: readable(color(c.price, dark ? "#ffd166" : "#1a1a1a"), background, 4.5),
  };
  const titleBadge = typeof raw?.titleBadge === "string" && raw.titleBadge.trim() ? color(raw.titleBadge, "") : "";
  if (titleBadge) colors.title = readable(colors.title, titleBadge, 4.5);
  const font: ReadFont = READ_FONTS.includes(raw?.font) ? raw.font : "sans";
  const sections: ReadSection[] = (Array.isArray(raw?.sections) ? raw.sections : []).slice(0, 40).map((s: any) => {
    let columns: ReadColumn[] = (Array.isArray(s?.columns) ? s.columns : []).slice(0, 6).map((col: any) => ({ label: str(col?.label, 40).trim(), group: str(col?.group, 40).trim() }));
    const items: ReadItem[] = (Array.isArray(s?.items) ? s.items : []).slice(0, 120).map((it: any) => ({
      name: str(it?.name, 140).trim(), note: str(it?.note, 400).replace(/\\n/g, "\n").trim(),
      prices: (Array.isArray(it?.prices) ? it.prices : []).slice(0, 6).map((p: unknown) => str(p, 24).trim()),
    })).filter((it: ReadItem) => it.name || it.prices.some(Boolean));
    const width = Math.max(1, columns.length, ...items.map((it) => it.prices.length));
    while (columns.length < width) columns.push({ label: "", group: "" });
    // a section with several columns but every price in the first: one column
    if (width > 1 && items.length && items.every((it) => it.prices.slice(1).every((p) => !p)) && columns.slice(1).every((col) => !col.label)) columns = columns.slice(0, 1);
    for (const it of items) { it.prices = columns.map((_, i) => it.prices[i] ?? ""); }
    return { title: str(s?.title, 80).trim(), note: str(s?.note, 300).trim(), columns, items, box: box(s?.box) };
  }).filter((s: ReadSection) => s.items.length || s.title);
  const photos: ReadPhoto[] = (Array.isArray(raw?.photos) ? raw.photos : []).slice(0, 24).flatMap((p: any) => {
    const b = box(p?.box);
    return b ? [{ box: b, what: str(p?.what, 80), ...(typeof p?.assetId === "string" ? { assetId: p.assetId } : {}) }] : [];
  });
  const texts: ReadText[] = (Array.isArray(raw?.texts) ? raw.texts : []).slice(0, 24).map((t: any) => ({
    text: str(t?.text, 300).replace(/\\n/g, "\n").trim(), role: (["brand", "heading", "info"].includes(t?.role) ? t.role : "info") as TextRole, box: box(t?.box),
    color: typeof t?.color === "string" && t.color.trim() ? color(t.color, "") : "",
  })).filter((t: ReadText) => t.text);
  const shapes: ReadShape[] = (Array.isArray(raw?.shapes) ? raw.shapes : []).slice(0, 16).flatMap((sh: any) => {
    const b = box(sh?.box), col = color(sh?.color, "");
    return b && col && b.w * b.h >= 400 ? [{ box: b, color: col }] : [];
  });
  const unclear = (Array.isArray(raw?.unclear) ? raw.unclear : []).slice(0, 40).map((u: unknown) => str(u, 200)).filter(Boolean);
  const corners = Array.isArray(raw?.screen?.corners) ? raw.screen.corners.slice(0, 4).map((p: any) => ({ x: Number(p?.x), y: Number(p?.y) })) : [];
  const screen = { photo: raw?.screen?.photo === true && corners.length === 4 && corners.every((p: { x: number; y: number }) => Number.isFinite(p.x) && Number.isFinite(p.y)), corners };
  return { background, colors, titleBadge, font, sections, photos, texts, shapes, unclear, screen };
}

/** How many prices still say "?", and every item and price on it (for the check list). */
export function readCounts(r: MenuRead) {
  let prices = 0, toCheck = 0;
  for (const s of r.sections) for (const it of s.items) for (const p of it.prices) { if (p) prices++; if (unreadable(p) || unreadable(it.name)) toCheck++; }
  return { sections: r.sections.length, items: r.sections.reduce((n, s) => n + s.items.length, 0), prices, toCheck };
}

// ---------------------------------------------------------------- a menu typed or pasted as text

/**
 * The plain menu-list format (what the prompt kit asks any AI for, and easy to type by hand):
 *
 *   # PIZZAS | Small | Medium | Large      a section, with its size columns after "|"
 *   > All pizzas are hand-tossed            a note for the section
 *   Margherita | 12.99 | 15.99 | 18.99     an item and its prices, one per column
 *   - Fresh mozzarella, basil              a note under the item above
 *   Garlic Knots ......... $6.50           one price may also follow dots, spaces or a dash
 *   ! Tony's Pizzeria                      the brand name (! for a heading, ~ for small print)
 *
 * JSON in the MenuRead shape is taken as it is. Null if nothing in it looks like a menu.
 */
export function parseMenuText(text: string): MenuRead | null {
  const t = text.trim();
  if (!t) return null;
  if (t.startsWith("{")) {
    try { const r = cleanRead(JSON.parse(t)); return r.sections.length ? r : null; } catch { /* not JSON: read it as text */ }
  }
  const sections: ReadSection[] = [];
  const texts: ReadText[] = [];
  let cur: ReadSection | null = null;
  const section = () => (cur ??= (sections.push({ title: "", note: "", columns: [{ label: "", group: "" }], items: [], box: null }), sections[sections.length - 1]));
  const PRICE = /^\$?\s?\d{1,4}(?:[.,]\d{1,2})?\s?(?:€|£)?$|^[€£]\s?\d{1,4}(?:[.,]\d{1,2})?$|^\?$/;
  for (const raw0 of t.split(/\r?\n/)) {
    const raw = raw0.replace(/\t/g, " | ").trim();
    if (!raw) continue;
    const m = /^(#{1,3}|!{1,2}|~|>|-|\*|•)\s*(.*)$/.exec(raw);
    const mark = m?.[1] ?? "";
    const rest = m ? m[2].trim() : raw;
    if (mark.startsWith("#")) {
      const [title, ...labels] = rest.split("|").map((x) => x.trim());
      cur = { title: title.replace(/[:\s]+$/, ""), note: "", columns: labels.length ? labels.map((l) => colOf(l)) : [{ label: "", group: "" }], items: [], box: null };
      sections.push(cur);
      continue;
    }
    if (mark === "!") { texts.push({ text: rest, role: "brand", box: null, color: "" }); continue; }
    if (mark === "!!") { texts.push({ text: rest, role: "heading", box: null, color: "" }); continue; }
    if (mark === "~") { texts.push({ text: rest, role: "info", box: null, color: "" }); continue; }
    if (mark === ">") { const s = section(); s.note = s.note ? `${s.note} ${rest}` : rest; continue; }
    if ((mark === "-" || mark === "*" || mark === "•") && cur?.items.length && !/\|/.test(rest) && !PRICE.test(rest.split(/\s{2,}|\.{2,}/).pop()?.trim() ?? "")) {
      const it = cur.items[cur.items.length - 1];
      it.note = it.note ? `${it.note}\n${rest}` : rest;
      continue;
    }
    const s = section();
    let cells = rest.split("|").map((x) => x.trim());
    if (cells.length === 1) {
      // "Garlic Knots ....... $6.50", "Garlic Knots  6.50", "Garlic Knots - 6.50", "Margherita 12.99 / 15.99 / 18.99"
      const one = /^(.*?)(?:\s*\.{2,}\s*|\s+[-–—]\s+|\s{2,}|\s+)((?:\$?\d{1,4}(?:[.,]\d{1,2})?|\?)(?:\s*\/\s*\$?\d{1,4}(?:[.,]\d{1,2})?)*)$/.exec(rest);
      cells = one ? [one[1].trim(), ...one[2].split("/").map((x) => x.trim())] : [rest];
    }
    const [name, ...prices] = cells;
    if (!name && !prices.some(Boolean)) continue;
    s.items.push({ name, note: "", prices });
  }
  const read = cleanRead({ background: "#141414", sections, texts, photos: [], unclear: [] });
  return read.sections.some((s) => s.items.length) ? read : null;
}
/** "HOT 12 oz" in a heading: a group and a label ("HOT: 12 oz" too) */
function colOf(l: string): ReadColumn {
  const m = /^([A-Z]{3,}):?\s+(.+)$/.exec(l);
  return m ? { group: m[1], label: m[2] } : { label: l, group: "" };
}

// ---------------------------------------------------------------- a point of sale's items

export interface CatalogItem { name: string; category: string; variations: { name: string; cents: number | null }[] }

/**
 * Sections from a point of sale's items: one per category (in the order they come). Items are read as dishes first
 * (src/lib/register.ts), so "Sm Iced Latte", "Med Iced Latte" and "Sm Hot Latte" make one row with a price under HOT and
 * ICED and each size. Dishes with other sizes, or one price, get their own list under the same title.
 */
export function fromCatalog(items: CatalogItem[], o: { brand?: string; categories?: string[] } = {}): MenuRead {
  const money = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));
  const chosen = items.filter((it) => (!o.categories || o.categories.includes(it.category.trim() || "Menu")) && it.variations.some((v) => v.cents != null));
  const dishes = dishesOf(chosen.map((it, n) => ({ id: `${n}`, name: it.name, category: it.category.trim(), everywhere: true, only: [], except: [],
    variations: it.variations.flatMap((v, m) => (v.cents == null ? [] : [{ id: `${n}.${m}`, name: v.name, cents: v.cents, at: {}, everywhere: true, only: [], except: [] }])) })));
  const byCat = new Map<string, Dish[]>();
  for (const d of dishes) byCat.set(d.category || "Menu", [...(byCat.get(d.category || "Menu") ?? []), d]);
  const sections: ReadSection[] = [];
  const col = (c: Cell) => `${c.temp}|${c.size}`;
  for (const [title, list] of byCat) {
    // dishes whose sizes go together share a table: the largest sets of sizes first, smaller ones join them
    const groups: { cells: Cell[]; dishes: Dish[] }[] = [];
    for (const d of list.filter((x) => x.cells.length > 1).sort((a, b) => b.cells.length - a.cells.length)) {
      const g = groups.find((x) => d.cells.every((c) => x.cells.some((y) => col(y) === col(c))));
      if (g) g.dishes.push(d); else groups.push({ cells: d.cells, dishes: [d] });
    }
    const inOrder = (ds: Dish[]) => [...ds].sort((a, b) => list.indexOf(a) - list.indexOf(b));
    const lone = list.filter((x) => x.cells.length === 1);
    const rows: ReadItem[] = [];
    for (const g of groups) {
      const temps = new Set(g.cells.map((c) => c.temp)).size;
      if (g.cells.length > (temps > 1 ? 6 : 4)) {
        // too many to stand side by side: a row for each
        for (const d of inOrder(g.dishes)) for (const c of d.cells) rows.push({ name: [d.base, c.temp && (c.temp === "hot" ? "Hot" : "Iced"), c.size].filter(Boolean).join(" "), note: "", prices: [money(c.cents)] });
        continue;
      }
      sections.push({ title, note: "", box: null,
        columns: g.cells.map((c) => ({ label: c.size || (c.temp === "hot" ? "Hot" : c.temp === "iced" ? "Iced" : ""), group: temps > 1 && c.size ? (c.temp === "hot" ? "HOT" : c.temp === "iced" ? "ICED" : "") : "" })),
        items: inOrder(g.dishes).map((d) => ({ name: temps > 1 ? d.base : d.name, note: "", prices: g.cells.map((c) => money(d.cells.find((x) => col(x) === col(c))?.cents)) })) });
    }
    for (const d of lone) rows.push({ name: d.name, note: "", prices: [money(d.cells[0].cents)] });
    if (rows.length) sections.push({ title, note: "", columns: [{ label: "", group: "" }], items: rows, box: null });
  }
  return cleanRead({ background: "#141414", sections, texts: o.brand ? [{ text: o.brand, role: "brand", box: null }] : [], photos: [], unclear: [] });
}

// ---------------------------------------------------------------- laying a read out as slides

export const FONT_OF: Record<ReadFont, string> = {
  sans: FONTS[0].value, serif: FONTS[1].value, display: FONTS[2].value, rounded: FONTS[3].value, mono: FONTS[4].value, geometric: FONTS[6].value,
};
/** rough width of a character at 1px, for sizing (bold sans); the TV squeezes what's a little wider */
const CH = 0.56;
const longest = (xs: string[]) => Math.max(0, ...xs.map((x) => x.length));

/** A section as a price table at item size `s`, `w` wide. */
function tableFor(sec: ReadSection, r: MenuRead, s: number, x: number, y: number, w: number): TableEl {
  const labels = sec.columns.map((c) => c.label);
  const priceLen = Math.max(longest(sec.items.flatMap((it) => it.prices)), longest(labels));
  const colWidth = Math.round(Math.max(s * 2.2, (priceLen * CH + 0.9) * s));
  const titleSize = Math.round(Math.min(s * 1.4, (w * 0.96) / Math.max(4, sec.title.length * CH * 1.1)));
  const el: TableEl = {
    id: uid(), type: "table", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: 0,
    title: sec.title, columns: sec.columns.map((c) => ({ label: c.label, ...(c.group ? { group: c.group } : {}) })),
    rows: sec.items.map((it) => ({ name: it.name, ...(it.note ? { note: it.note } : {}), prices: it.prices })),
    fontFamily: FONT_OF[r.font], titleSize: Math.max(s, titleSize), itemSize: s, colWidth, uppercase: false,
    titleColor: r.colors.title, titleGlow: "", ...(r.titleBadge ? { titleBg: r.titleBadge } : {}),
    headerColor: r.colors.header, color: r.colors.text, priceColor: r.colors.price,
  };
  el.h = Math.ceil(tableMetrics(el).total);
  return el;
}
/** whether a section fits `w` wide at item size `s`: the names beside the price columns */
const fitsWide = (sec: ReadSection, s: number, w: number, colWidth: number) =>
  longest(sec.items.map((it) => it.name)) * CH * s * 0.8 + sec.columns.length * colWidth <= w;
const noteH = (sec: ReadSection, s: number) => (sec.note ? Math.round(s * 0.75 * 1.3 * Math.ceil(sec.note.length / 70)) + Math.round(s * 0.3) : 0);

/** The biggest item size (14–64) at which these sections, one under the other, fit in w × h. */
function sizeFor(secs: ReadSection[], r: MenuRead, w: number, h: number, gap = 1.1): number {
  for (let s = 64; s > 14; s--) {
    let total = 0, ok = true;
    for (const [i, sec] of secs.entries()) {
      const t = tableFor(sec, r, s, 0, 0, w);
      if (!fitsWide(sec, s, w, t.colWidth)) { ok = false; break; }
      total += t.h + noteH(sec, s) + (i ? Math.round(s * gap) : 0);
    }
    if (ok && total <= h) return s;
  }
  return 14;
}

function textEl(t: string, x: number, y: number, w: number, h: number, size: number, r: MenuRead, o: Partial<TextEl> = {}): TextEl {
  return { id: uid(), type: "text", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), text: t,
    fontSize: Math.round(size), fontWeight: 700, fontFamily: FONT_OF[r.font], color: r.colors.text, align: "left", ...o };
}

/** Whether the read says where things were, well enough to lay the board out like the original. */
export const hasLayout = (r: MenuRead) => r.sections.length > 0 && r.sections.filter((s) => s.box).length >= r.sections.length * 0.7;

export type LayoutMode = "original" | "columns";

/**
 * The read as slides on a w × h canvas. "original" puts sections, pictures and words where they were on the picture;
 * "columns" lays the sections out in balanced columns under the brand name, over as many slides as it takes to
 * keep items at a readable size.
 */
export function readToSlides(r: MenuRead, mode: LayoutMode = hasLayout(r) ? "original" : "columns", canvas = { w: CANVAS_W, h: CANVAS_H }): Slide[] {
  const slides = mode === "original" && hasLayout(r) ? [originalSlide(r, canvas)] : columnSlides(r, canvas);
  return slides.map((s) => fitSlide(s, canvas).slide);
}

function originalSlide(r: MenuRead, c: { w: number; h: number }): Slide {
  const px = (b: ReadBox) => ({ x: (b.x / 1000) * c.w, y: (b.y / 1000) * c.h, w: (b.w / 1000) * c.w, h: (b.h / 1000) * c.h });
  const els: El[] = [];
  for (const sh of r.shapes) {
    const b = px(sh.box);
    els.push({ id: uid(), type: "shape", x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), fill: sh.color, radius: 0, opacity: 1 });
  }
  /** what's behind a point: the last shape over it, else the board */
  const under = (x: number, y: number) => [...r.shapes].reverse().find((sh) => x >= sh.box.x && x <= sh.box.x + sh.box.w && y >= sh.box.y && y <= sh.box.y + sh.box.h)?.color ?? r.background;
  for (const p of r.photos) {
    if (!p.assetId) continue;
    const b = px(p.box);
    els.push({ id: uid(), type: "image", x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), assetId: p.assetId, fit: "cover", radius: 0,
      ...(/logo/i.test(p.what) ? { logo: true } : {}) } as ImageEl);
  }
  for (const t of r.texts) {
    if (!t.box) continue;
    const b = px(t.box);
    const lines = t.text.split("\n").length;
    const size = Math.max(14, Math.min(t.role === "brand" ? 160 : 90, (b.h / lines) * 0.78, (b.w * 0.98) / Math.max(3, longest(t.text.split("\n")) * CH)));
    const bg = under(t.box.x + t.box.w / 2, t.box.y + t.box.h / 2);
    const want = t.color || (t.role === "brand" || t.role === "heading" ? r.colors.title : r.colors.text);
    els.push(textEl(t.text, b.x, b.y, Math.max(b.w, size * 2), Math.max(b.h, size * 1.25 * lines), size, r, {
      color: readable(want, bg, 3), fontWeight: t.role === "info" ? 400 : t.role === "brand" ? 900 : 700,
      align: b.x + b.w / 2 > c.w * 0.4 && b.x + b.w / 2 < c.w * 0.6 ? "center" : b.x > c.w * 0.6 ? "right" : "left",
    }));
  }
  // sections with a place go there, sized to fill it; any without one go under the lowest
  let lowest = 0;
  for (const sec of r.sections) {
    if (!sec.box) continue;
    const b = px(sec.box);
    const s = sizeFor([sec], r, Math.max(160, b.w), Math.max(60, b.h - noteH(sec, 20)));
    const t = tableFor(sec, r, s, b.x, b.y, Math.max(160, b.w));
    els.push(t);
    if (sec.note) els.push(textEl(sec.note, b.x, b.y + t.h + s * 0.2, t.w, noteH(sec, s), s * 0.75, r, { fontWeight: 400, color: r.colors.header }));
    lowest = Math.max(lowest, b.y + t.h + noteH(sec, s));
  }
  const rest = r.sections.filter((sec) => !sec.box);
  if (rest.length) {
    const top = Math.min(c.h - 200, lowest + 30);
    const s = sizeFor(rest, r, c.w - 120, c.h - top - 40);
    let y = top;
    for (const sec of rest) { const t = tableFor(sec, r, s, 60, y, c.w - 120); els.push(t); y += t.h + noteH(sec, s) + s; }
  }
  return { id: uid(), duration: 15, background: r.background, elements: els };
}

/** Sections in 1–3 balanced columns per slide, as big as they fit; more slides when even 3 columns would be too small. */
function columnSlides(r: MenuRead, c: { w: number; h: number }): Slide[] {
  const M = Math.round(c.w * 0.035);
  const brand = r.texts.find((t) => t.role === "brand");
  const heading = r.texts.find((t) => t.role === "heading");
  const info = r.texts.filter((t) => t.role === "info").map((t) => t.text.replace(/\n/g, " · ")).join("   ·   ");
  const head = brand || heading ? Math.round(c.h * 0.15) : 0;
  const foot = info ? Math.round(c.h * 0.06) : 0;
  const top = M + head, bottom = c.h - M - foot;
  const H = bottom - top;
  const portrait = c.h > c.w;

  // split into column groups balanced by row count, keeping the menu's order
  const weight = (s: ReadSection) => s.items.length + 2 + s.items.filter((it) => it.note).length * 0.6;
  const split = (secs: ReadSection[], n: number): ReadSection[][] => {
    const total = secs.reduce((a, s) => a + weight(s), 0);
    const cols: ReadSection[][] = [[]];
    let acc = 0;
    for (const s of secs) {
      if (cols[cols.length - 1].length && acc + weight(s) / 2 > (total / n) * cols.length && cols.length < n) cols.push([]);
      cols[cols.length - 1].push(s); acc += weight(s);
    }
    return cols;
  };
  const layout = (secs: ReadSection[]) => {
    let best = { size: 0, cols: [secs] as ReadSection[][] };
    for (let n = 1; n <= Math.min(portrait ? 2 : 3, secs.length); n++) {
      const cols = split(secs, n);
      const w = (c.w - M * 2 - M * (cols.length - 1)) / cols.length;
      const size = Math.min(...cols.map((col) => sizeFor(col, r, w, H)));
      if (size > best.size + 1) best = { size, cols };
    }
    return best;
  };
  // fewer sections per slide until items are at least 26px (or one section per slide)
  const pages: ReadSection[][] = [];
  const queue = [r.sections.filter((s) => s.items.length)];
  while (queue.length) {
    const secs = queue.shift()!;
    if (secs.length > 1 && layout(secs).size < 26 && pages.length + queue.length < 8) {
      const half = Math.ceil(secs.length / 2);
      queue.unshift(secs.slice(0, half), secs.slice(half));
    } else pages.push(secs);
  }
  return pages.map((secs) => {
    const { size, cols } = layout(secs);
    const els: El[] = [];
    const band = r.shapes.find((sh) => sh.box.y < 60 && sh.box.w > 700 && sh.box.h < 300);
    const onBand = band ? band.color : r.background;
    if (band && (brand || heading)) els.push({ id: uid(), type: "shape", x: 0, y: 0, w: c.w, h: M + head - Math.round(M * 0.3), fill: band.color, radius: 0, opacity: 1 });
    if (brand || heading) {
      const t = (brand ?? heading)!;
      const sub = brand && heading ? heading.text : "";
      els.push(textEl(t.text.replace(/\n/g, " "), M, M, c.w - M * 2, head * (sub ? 0.62 : 0.85), Math.min(head * (sub ? 0.5 : 0.62), (c.w - M * 2) / Math.max(4, t.text.length * CH * 1.1)), r,
        { color: readable(t.color || r.colors.title, onBand), fontWeight: 900, align: "center" }));
      if (sub) els.push(textEl(sub, M, M + head * 0.6, c.w - M * 2, head * 0.32, head * 0.22, r, { color: readable(heading!.color || r.colors.header, onBand), fontWeight: 400, align: "center" }));
    }
    const w = (c.w - M * 2 - M * (cols.length - 1)) / cols.length;
    cols.forEach((col, i) => {
      let y = top;
      const x = M + i * (w + M);
      for (const sec of col) {
        const t = tableFor(sec, r, size, x, y, w);
        els.push(t); y += t.h;
        if (sec.note) { els.push(textEl(sec.note, x, y + size * 0.2, w, noteH(sec, size), size * 0.75, r, { fontWeight: 400, color: r.colors.header })); y += noteH(sec, size); }
        y += Math.round(size * 1.1);
      }
    });
    if (info) els.push(textEl(info, M, c.h - M - foot * 0.8, c.w - M * 2, foot * 0.8, foot * 0.5, r, { fontWeight: 400, color: r.colors.header, align: "center" }));
    return { id: uid(), duration: 15, background: r.background, elements: els };
  });
}
