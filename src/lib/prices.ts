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
function walk(design: Design, visit: (e: PriceEntry, set: (price: string) => void) => void) {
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
            visit({ key: priceKey(category, r.name, size), category, name: r.name, size, price }, (p) => { r.prices[ci] = p; });
          }),
        );
      } else if (el.type === "menu") {
        const category = el.title?.trim() || lastTitle;
        if (el.title?.trim()) lastTitle = el.title.trim();
        el.items.forEach((it) => {
          if (!it.price.trim()) return;
          visit({ key: priceKey(category, it.name), category, name: it.name, size: "", price: it.price }, (p) => { it.price = p; });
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
