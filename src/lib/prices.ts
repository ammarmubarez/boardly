import type { Design, El, HtmlEl } from "./design";

/**
 * Prices live inside menu designs (price tables, price lists, HTML boards). This module finds every price in a
 * design and gives it a stable key — "category|item|size" — so the Prices page, per-store prices and the AI
 * assistant can read and change prices without knowing how the board is laid out.
 */
export interface PriceEntry {
  key: string;
  category: string;
  name: string;
  size: string;
  price: string;
}

const norm = (s: string | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
export const priceKey = (category: string, name: string, size = "") => `${norm(category)}|${norm(name)}|${norm(size)}`;

/** Visit every price in the design, in board order. `set` replaces that price in the (mutable) element. */
export function walk(design: Design, visit: (e: PriceEntry, set: (price: string) => void, row?: object, el?: El, col?: number) => void) {
  for (const slide of design.slides) {
    let lastTitle = ""; // an untitled table/list belongs to the section above it (e.g. Mokafé's "6 oz" espresso block)
    for (const el of slide.elements as El[]) {
      if (el.type === "table") {
        const category = el.title?.trim() || lastTitle;
        if (el.title?.trim()) lastTitle = el.title.trim();
        el.rows.forEach((r) =>
          el.columns.forEach((c, ci) => {
            const price = r.prices[ci] ?? "";
            if (!price.trim()) return;
            const size = [c.group, c.label].filter(Boolean).join(" ");
            visit({ key: priceKey(category, r.name, size), category, name: r.name, size, price }, (p) => { r.prices[ci] = p; }, r, el, ci);
          }),
        );
      } else if (el.type === "menu") {
        const category = el.title?.trim() || lastTitle;
        if (el.title?.trim()) lastTitle = el.title.trim();
        el.items.forEach((it) => {
          if (!it.price.trim()) return;
          visit({ key: priceKey(category, it.name), category, name: it.name, size: "", price: it.price }, (p) => { it.price = p; }, it, el, 0);
        });
      } else if (el.type === "html") {
        for (const slot of el.prices) {
          visit({ key: priceKey(slot.category, slot.name, slot.size), category: slot.category, name: slot.name, size: slot.size ?? "", price: slot.price },
            (p) => { slot.price = p; });
        }
      }
    }
  }
}

/** Every distinct price on the board (the first occurrence wins when an item appears twice). */
export function extractPrices(design: Design): PriceEntry[] {
  const seen = new Map<string, PriceEntry>();
  walk(design, (e) => { if (!seen.has(e.key)) seen.set(e.key, e); });
  return [...seen.values()];
}

/**
 * A copy of the design with prices replaced (`changes` maps key -> new price). Every occurrence of a key
 * changes. Returns the new design and the keys that matched nothing.
 */
export function applyPrices(design: Design, changes: Record<string, string>): { design: Design; changed: number; missing: string[] } {
  const copy: Design = JSON.parse(JSON.stringify(design));
  const hit = new Set<string>();
  let changed = 0;
  walk(copy, (e, set) => {
    if (!(e.key in changes)) return;
    hit.add(e.key);
    if (changes[e.key] !== e.price) { set(changes[e.key]); changed++; }
  });
  return { design: copy, changed, missing: Object.keys(changes).filter((k) => !hit.has(k)) };
}

/**
 * A design without the prices in `off` (items a store's register has removed or sold out): the row goes, or just that
 * size's price when its other sizes are still sold. A custom HTML board can't lose a row, so it says "Sold out".
 */
export function leaveOut(design: Design, off: ReadonlySet<string>): Design {
  if (!off.size) return design;
  const copy: Design = JSON.parse(JSON.stringify(design));
  const cut = new Set<object>();
  walk(copy, (e, set, row) => { if (off.has(e.key)) { set(row ? "" : "Sold out"); if (row) cut.add(row); } });
  for (const slide of copy.slides) {
    slide.elements = (slide.elements as El[]).filter((el) => {
      if (el.type === "table") { const n = el.rows.length; el.rows = el.rows.filter((r) => !cut.has(r) || r.prices.some((p) => p.trim())); return el.rows.length > 0 || n === 0; }
      if (el.type === "menu") { const n = el.items.length; el.items = el.items.filter((it) => !cut.has(it)); return el.items.length > 0 || n === 0; }
      return true;
    });
  }
  return copy;
}

/** A design as one store shows it: its own prices, without what its register no longer sells (price null). */
export function asStore(design: Design, rows: { key: string; price: string | null }[]): Design {
  const own = rows.filter((r) => r.price !== null);
  return leaveOut(own.length ? applyPrices(design, Object.fromEntries(own.map((r) => [r.key, r.price!]))).design : design, new Set(rows.filter((r) => r.price === null).map((r) => r.key)));
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The full document drawn for an HTML board: placeholders filled, page margins removed. */
export function htmlBoardDoc(el: Pick<HtmlEl, "html" | "prices">, origin = ""): string {
  const byId = new Map(el.prices.map((p) => [p.id, p.price]));
  const body = el.html
    .replace(/\{\{\s*price:([\w-]+)\s*\}\}/g, (_, id) => escapeHtml(byId.get(id) ?? ""))
    .replace(/\{\{\s*asset:([0-9a-f-]{36})\s*\}\}/g, (_, id) => `${origin}/api/assets/${id}`);
  // CSP: no scripts, and nothing loaded from other sites (fonts from Google Fonts are allowed)
  const self = origin || "'self'";
  const csp = `default-src 'none'; img-src ${self} data:; media-src ${self}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`
    + `<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}</style></head><body>${body}</body></html>`;
}

/**
 * Add an amount or a percentage to a price, keeping its style: "$4.50" + 0.25 -> "$4.75", "7.0" + 10% -> "7.7",
 * "6" + 5% -> "6.30". Returns the price unchanged if it has no number in it.
 */
export function bumpPrice(price: string, amount: number, mode: "add" | "percent"): string {
  const m = /^(\D*?)(\d+(?:\.\d+)?)(.*)$/.exec(price.trim());
  if (!m) return price;
  const [, pre, n, post] = m;
  const value = parseFloat(n);
  const decimals = (n.split(".")[1] ?? "").length;
  const next = mode === "add" ? value + amount : value * (1 + amount / 100);
  const amountDecimals = mode === "add" ? (String(amount).split(".")[1] ?? "").length : 0;
  let places = Math.max(decimals, amountDecimals);
  if (mode === "percent" && !Number.isInteger(Math.round(next * 100) / 100) && places === 0) places = 2;
  const rounded = Math.max(0, Math.round(next * 10 ** places) / 10 ** places);
  return `${pre}${rounded.toFixed(Math.max(places, Number.isInteger(rounded) ? decimals : Math.min(2, Math.max(places, 1))))}${post}`;
}

/**
 * A point-of-sale price with the card surcharge taken off: the cash price. Clover's cash discount raises the prices
 * kept in its inventory (Fresh Mozz $8.50 cash is $8.84 there at 4%), so the cash price isn't stored anywhere and
 * is worked out: 884 × 100 / 104 = 850, to the nearest cent.
 */
export function cashCents(cents: number, fee: number | string | null | undefined): number {
  const f = Number(fee) || 0;
  return f > 0 ? Math.round((cents * 100) / (100 + f)) : cents;
}
export const MAX_CARD_FEE = 10;

/** How often Boardly can check a point of sale for new prices (minutes), and how often it does unless told. */
export const SYNC_CHOICES = [1, 2, 5, 10, 15, 30] as const;
export const syncEvery = (c: { provider?: string; sync_minutes?: number | null }) => c.sync_minutes ?? (c.provider === "square" ? 10 : 2);

/** Words of a name, for likeness: lower case, no accents, common shorthand spelled out, plurals as singular. */
const SHORT: Record<string, string> = { sm: "small", sml: "small", med: "medium", md: "medium", lg: "large", lrg: "large", reg: "regular", xl: "extralarge",
  w: "with", "&": "and", n: "and", choc: "chocolate", bfast: "breakfast", sandwhich: "sandwich", sammy: "sandwich", pc: "piece", pcs: "piece", ozs: "oz", pie: "pizza", za: "pizza", moka: "mocha", mochas: "mocha", capp: "cappuccino" };
const STOP = new Set(["the", "a", "an", "and", "with", "of", "our", "house", "fresh", "classic"]);
const NON_ASCII = /[^\x00-\x7f]/;
const HAS_MEASURE_HINT = /\d(?:\s*(?:oz|in|inch|"|”|pc|pcs|lb)\b|(?:oz|in|pc)\b)|["”]/;
export function words(s: string): string[] {
  let low = s.toLowerCase();
  if (NON_ASCII.test(low)) low = low.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  if (HAS_MEASURE_HINT.test(low)) {
    low = low.replace(/(\d+)\s*(oz|in|inch|"|”|pc|pcs|lb)\b/g, "$1 $2").replace(/["”]/g, " in ").replace(/(\d)(oz|in|pc)\b/g, "$1 $2");
  }
  const parts = low.split(/[^a-z0-9&]+/);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    let w = parts[i];
    if (!w) continue;
    w = SHORT[w] ?? w;
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    if (w && !STOP.has(w)) out.push(w);
  }
  return out;
}

/**
 * Square's price written the way the board writes it: "$4.50" → "$4.75", "4.5" → "4.8" only when it ends in 0,
 * "7" → "7" or "7.25". A board price without a number becomes a plain "4.75".
 */
export function priceLike(board: string, cents: number): string {
  const value = cents / 100;
  const m = /^(\D*?)(\d+(?:[.,]\d+)?)(.*)$/.exec(board.trim());
  if (!m) return value.toFixed(2);
  const [, pre, n, post] = m;
  const comma = n.includes(",");
  const dec = (n.split(/[.,]/)[1] ?? "").length;
  const places = dec === 0 ? (cents % 100 === 0 ? 0 : 2) : dec === 1 && cents % 10 === 0 ? 1 : 2;
  const num = value.toFixed(places);
  return `${pre}${comma ? num.replace(".", ",") : num}${post}`;
}
