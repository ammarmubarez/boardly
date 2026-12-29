import { canvasOf, fillsCanvas, fontNamed, tableHeight, tableMetrics, type Design, type MenuEl, type Slide, type TableEl } from "./design";
import { contrast, luminance } from "./color";
import { scaleTable } from "./fit";
import { mainTable, wear } from "./looks";

/**
 * Ready-made designs for one section of a menu (a price table or a price list): its letters, a box behind it, lines
 * between the items. The colours come from the menu it's on, so a section suits the board; the ones with a box bring
 * their own and can be read on anything, a photo included. "match" isn't one of these: it copies the menu's own style.
 */
export interface Ink { title: string; header: string; text: string; price: string }
type Style = Parameters<typeof wear>[1];
export interface SectionLook {
  id: string; name: string; note: string;
  /** how big these letters must be to read as well as ordinary ones, and the title beside them */
  size: number; title: number;
  boxed?: boolean;
  /** `em`: the item size, for the box's edge */
  style: (i: Ink, em: number) => Style;
}
const plain = (i: Ink): Style => ({ titleColor: i.title, titleGlow: "", headerColor: i.header, color: i.text, priceColor: i.price, uppercase: false });
const line = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}38` : "rgba(128,128,128,.3)");
const SANS = "Helvetica, Arial, sans-serif";

export const SECTION_LOOKS: SectionLook[] = [
  { id: "clean", name: "Clean", note: "Plain, easy letters", size: 1, title: 1.45, style: (i) => ({ ...plain(i), fontFamily: SANS }) },
  { id: "cursive", name: "Cursive", note: "A brush-script title over plain items", size: 1, title: 1.7,
    style: (i) => ({ ...plain(i), fontFamily: fontNamed("Friendly"), titleFont: fontNamed("Pacifico") }) },
  { id: "elegant", name: "Elegant", note: "A flowing title and fine serif items", size: 1, title: 2.2,
    style: (i) => ({ ...plain(i), fontFamily: fontNamed("Playfair"), titleFont: fontNamed("Great Vibes") }) },
  { id: "handwritten", name: "Handwritten", note: "As if written by hand", size: 1.28, title: 1.45, style: (i) => ({ ...plain(i), fontFamily: fontNamed("Caveat") }) },
  { id: "chalkboard", name: "Chalkboard", note: "Chalk letters on a slate board", size: 1.05, title: 1.5, boxed: true,
    style: (_i, em) => ({ ...plain({ title: "#ffe08a", header: "#b9cfc3", text: "#f5f3ea", price: "#ffffff" }), fontFamily: fontNamed("Cabin Sketch"),
      panel: { fill: "#22302b", pad: Math.round(em * 0.95), radius: 14, border: "#8a6a48", borderWidth: Math.max(4, Math.round(em * 0.2)) } }) },
  { id: "card", name: "Paper card", note: "Dark letters on a cream card", size: 1, title: 1.45, boxed: true,
    style: (_i, em) => ({ ...plain({ title: "#8a4b1f", header: "#7c6a58", text: "#2a2019", price: "#8a4b1f" }), fontFamily: SANS, titleFont: fontNamed("League Spartan"), rowLine: "#2a201926",
      panel: { fill: "#fbf5e9", pad: Math.round(em * 0.95), radius: Math.round(em * 0.7) } }) },
  { id: "glass", name: "Dark glass", note: "A see-through box, for on top of a picture", size: 1, title: 1.5, boxed: true,
    style: (_i, em) => ({ ...plain({ title: "#ffd98a", header: "#d6d3cc", text: "#ffffff", price: "#ffd98a" }), fontFamily: SANS,
      panel: { fill: "rgba(12,12,14,.72)", pad: Math.round(em * 0.95), radius: Math.round(em * 0.6) } }) },
  { id: "sign", name: "Shop sign", note: "The title on a solid sign", size: 1, title: 1.35,
    style: (i) => ({ ...plain(i), fontFamily: fontNamed("League Spartan"), uppercase: true, titleBg: i.title, titleColor: /^#[0-9a-f]{6}$/i.test(i.title) && luminance(i.title) > 0.4 ? "#1a1a1a" : "#ffffff" }) },
  { id: "retro", name: "Retro diner", note: "A diner title, with a line under each item", size: 1, title: 1.75,
    style: (i) => ({ ...plain(i), fontFamily: fontNamed("Friendly"), titleFont: fontNamed("Lobster"), rowLine: line(i.text) }) },
  { id: "tall", name: "Tall and bold", note: "Tall capitals that fit long names", size: 1.08, title: 1.35, style: (i) => ({ ...plain(i), fontFamily: fontNamed("Oswald"), uppercase: true }) },
  { id: "classic", name: "Classic", note: "Roman capitals over a serif", size: 1, title: 1.4,
    style: (i) => ({ ...plain(i), fontFamily: fontNamed("Classic Serif"), titleFont: fontNamed("Cinzel"), rowLine: line(i.text) }) },
];
export const sectionLook = (id: string | undefined) => SECTION_LOOKS.find((l) => l.id === id);

const half = (n: number) => Math.round(n * 2) / 2;

/** A section in one of the designs, at the size it had: its words, prices, width and line spacing stay. */
export function dressSection<T extends TableEl | MenuEl>(el: T, look: SectionLook, ink: Ink): T {
  const em = el.itemSize / (sectionLook(el.dress)?.size ?? 1), k = (em * look.size) / el.itemSize;
  const itemSize = half(em * look.size), titleSize = half(em * look.title), style = { ...look.style(ink, em), dress: look.id };
  if (el.type === "menu") {
    const { titleGlow: _g, headerColor: _h, uppercase: _u, titleBg: _b, ...rest } = style;
    // a list has no sign behind its title: the sign's colour is the title's
    return { ...wear(el, { ...rest, titleColor: _b || rest.titleColor }), itemSize, titleSize } as T;
  }
  const was: TableEl = el, row = tableMetrics(was).rowH;
  const t: TableEl = { ...wear(was, style), itemSize, titleSize, colWidth: Math.round(was.colWidth * k), rowHeight: Math.max(row, half(itemSize * 1.12)), ...(was.noteSize ? { noteSize: half(was.noteSize * k) } : null) };
  return { ...t, h: tableHeight(t) } as T;
}

/** Colours that read on a slide: those of its own sections, else ones that stand out from its background. `tone`: what its full-screen picture is like. */
export function inkFor(design: Design, at: number, tone?: "light" | "dark"): Ink {
  const slide = design.slides[at] ?? design.slides[0], c = canvasOf(design);
  const picture = slide.elements.some((e) => fillsCanvas(e, c.w, c.h));
  const main = mainTable([slide]) ?? (picture ? null : mainTable(design.slides.filter((s) => s.background === slide.background)));
  if (main && !main.style.panel) {
    const s = main.style;
    return { title: s.titleBg || s.titleColor, header: s.headerColor, text: s.color, price: s.priceColor };
  }
  const list = slide.elements.find((e): e is MenuEl => e.type === "menu" && !e.panel);
  if (list) return { title: list.titleColor, header: list.color, text: list.color, price: list.priceColor };
  const hexes = slide.background.match(/#[0-9a-f]{6}\b/gi) ?? [];
  const light = picture ? tone === "light" : hexes.length > 0 && hexes.reduce((n, h) => n + luminance(h), 0) / hexes.length > 0.4;
  const ink: Ink = light ? { title: "#1a1a1a", header: "#4a4a4a", text: "#1a1a1a", price: "#1a1a1a" } : { title: "#ffd166", header: "#c0c5ce", text: "#ffffff", price: "#ffd166" };
  // a heading's own colour for the title, where it can be read
  const big = slide.elements.find((e) => e.type === "text" && e.fontSize >= 50 && /^#[0-9a-f]{6}$/i.test(e.color));
  if (big?.type === "text" && !picture && hexes[0] && contrast(big.color, hexes[0]) >= 3) ink.title = big.color;
  return ink;
}

/**
 * How the rest of the menu looks: the style and sizes of its sections (this slide's first), or, on a menu with none
 * yet, its headings' and texts' letters. Null when the menu has nothing to match.
 */
export function matchStyle(design: Design, at: number, tone?: "light" | "dark"): { style: Style; itemSize: number; titleSize: number; rowHeight?: number; noteSize?: number; gap?: number } | null {
  const slide = design.slides[at] ?? design.slides[0];
  const own = mainTable([slide]), main = own ?? mainTable(design.slides);
  if (main) {
    // on a slide without sections the letters are the menu's and the colours ones that can be read there
    const i = inkFor(design, at, tone), c = canvasOf(design), style = own || main.style.panel ? main.style : { ...main.style, headerColor: i.header, color: i.text, priceColor: i.price, ...(main.style.titleBg ? null : { titleColor: i.title }) };
    const like = main.like, alone = !own && slide.elements.some((e) => fillsCanvas(e, c.w, c.h)), t = alone && like.itemSize < 34 ? scaleTable(like, 34 / like.itemSize) : like;
    return { style, itemSize: t.itemSize, titleSize: t.titleSize, ...(t.rowHeight ? { rowHeight: t.rowHeight } : null), ...(t.noteSize ? { noteSize: t.noteSize } : null), ...(t.gap !== undefined ? { gap: t.gap } : null) };
  }
  const all: Slide[] = [slide, ...design.slides];
  const list = all.flatMap((s) => s.elements).find((e): e is MenuEl => e.type === "menu");
  const ink = inkFor(design, at, tone);
  if (list) {
    return { style: { fontFamily: list.fontFamily, titleColor: list.titleColor, titleGlow: "", headerColor: list.color, color: list.color, priceColor: list.priceColor, uppercase: false,
      ...(list.titleFont ? { titleFont: list.titleFont } : null), ...(list.panel ? { panel: list.panel } : null), ...(list.rowLine ? { rowLine: list.rowLine } : null) }, itemSize: list.itemSize, titleSize: list.titleSize };
  }
  const texts = all.flatMap((s) => s.elements).filter((e) => e.type === "text");
  if (!texts.length) return null;
  const big = texts.reduce((a, b) => (b.fontSize > a.fontSize ? b : a)), small = texts.reduce((a, b) => (b.fontSize < a.fontSize ? b : a));
  return { style: { ...plain(ink), fontFamily: small.fontFamily, ...(big.fontFamily !== small.fontFamily ? { titleFont: big.fontFamily } : null) }, itemSize: Math.min(40, Math.max(26, small.fontSize)), titleSize: Math.min(72, Math.max(38, big.fontSize * 0.6)) };
}
