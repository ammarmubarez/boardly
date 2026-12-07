"use client";
import type { PriceSlot } from "./design";

/**
 * A menu design written as HTML (by someone's own AI, or a designer) made into a Boardly custom board: every price
 * becomes a slot ({{price:p1}}), so it shows on the Prices pages, can differ per store and follows the point of sale.
 *  - Prices marked the way the prompt kit asks — <span data-price data-item="Margherita" data-size="Large"
 *    data-section="Pizzas">$18.99</span> — come in exactly.
 *  - Otherwise every amount like $12.99 or 12.99 is found, named after the words beside it and the heading above
 *    it (guessed: the wizard shows the list to check).
 * Scripts, event handlers and anything loaded from other sites (except Google Fonts) are taken out; pictures it
 * names (<img src="pizza.jpg">) are listed, to be added as files.
 */
export interface HtmlImport { html: string; prices: PriceSlot[]; guessed: boolean; pictures: string[]; removed: string[] }

const PRICE = /(?:[$€£]\s?\d{1,4}(?:[.,]\d{1,2})?|\b\d{1,3}[.,]\d{2}\b)/g;
const HAS_PRICE = new RegExp(PRICE.source);
const HEADING = /^(h[1-6])$/i;
const HEADING_CLASS = /title|heading|header|section|category|cat\b/i;

export function importHtml(source: string): HtmlImport {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const removed: string[] = [];
  doc.querySelectorAll("script, iframe, object, embed, form, meta, base, noscript").forEach((n) => { removed.push(`<${n.tagName.toLowerCase()}>`); n.remove(); });
  doc.querySelectorAll("link").forEach((n) => {
    const href = n.getAttribute("href") ?? "";
    if (!/^https:\/\/fonts\.googleapis\.com\//.test(href)) { removed.push(`a link to ${href || "a file"}`); n.remove(); }
  });
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) { el.removeAttribute(a.name); removed.push(`the ${a.name} attribute`); }
    }
  });

  const prices: PriceSlot[] = [];
  const add = (category: string, name: string, size: string, price: string) => {
    const id = `p${prices.length + 1}`;
    prices.push({ id, category: tidy(category, 60), name: tidy(name, 80) || `Item ${prices.length + 1}`, size: tidy(size, 30), price: price.trim() });
    return `{{price:${id}}}`;
  };

  const marked = [...doc.querySelectorAll<HTMLElement>("[data-price]")];
  for (const el of marked) {
    const price = el.getAttribute("data-price")?.trim() || el.textContent?.trim() || "";
    // on the price itself, or on the row / section around it
    const name = mark(el, "data-item", "data-name") ?? guessName(el);
    const category = mark(el, "data-section", "data-category") ?? guessSection(el);
    el.textContent = add(category, name, mark(el, "data-size") ?? "", price);
  }

  if (!marked.length) {
    // every amount in the text, in reading order
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && !/^(style|title)$/i.test(p.tagName) && HAS_PRICE.test(n.nodeValue ?? "")) nodes.push(n as Text);
    }
    for (const node of nodes) {
      const text = node.nodeValue ?? "";
      const row = rowOf(node.parentElement!);
      const name = guessName(node.parentElement!);
      const category = guessSection(node.parentElement!);
      const inRow = pricesIn(spaced(row)) || 1;
      node.nodeValue = text.replace(PRICE, (m) => {
        const before = prices.filter((p) => p.name === tidy(name, 80) && p.category === tidy(category, 60)).length;
        return add(category, name, inRow > 1 || before ? sizeGuess(row, before, inRow) : "", m);
      });
    }
  }

  const pictures = [...doc.querySelectorAll("img")].map((img) => img.getAttribute("src") ?? "").filter((s) => s && !/^data:|\{\{\s*asset:/.test(s));
  const styles = [...doc.head.querySelectorAll("style, link")].map((n) => n.outerHTML).join("\n");
  const html = `${styles}\n${doc.body.innerHTML}`.trim();
  return { html, prices, guessed: !marked.length, pictures: [...new Set(pictures)], removed: [...new Set(removed)] };
}

/** Pictures a design names, pointed at uploads: name (as written in src) → upload id. */
export function pointPictures(html: string, ids: Record<string, string>): string {
  return html.replace(/(<img\b[^>]*\bsrc\s*=\s*["'])([^"']+)(["'])/gi, (all, a, src, b) => (ids[src] ? `${a}{{asset:${ids[src]}}}${b}` : all));
}

const tidy = (s: string, max: number) => s.replace(/\{\{[^}]*\}\}/g, "").replace(PRICE, "").replace(/[.…·•|:\-–—_]{2,}/g, " ").replace(/\s+/g, " ").trim().replace(/^[\s\-–—:·•|]+|[\s\-–—:·•|]+$/g, "").slice(0, max);

/** a mark on the element or the nearest one around it */
function mark(el: Element, ...names: string[]): string | null {
  for (const n of names) {
    const v = el.closest(`[${n}]`)?.getAttribute(n);
    if (v != null) return v;
  }
  return null;
}
/** an element's text with a space between its pieces ("<b>Cheese</b><span>11.99</span>" → "Cheese 11.99") */
function spaced(el: Element): string {
  const out: string[] = [];
  const w = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? "");
  return out.join(" ").replace(/\s+/g, " ").trim();
}
/** how many prices some text has, counting ones already turned into slots */
const pricesIn = (t: string) => (t.match(PRICE)?.length ?? 0) + (t.match(/\{\{\s*price:/g)?.length ?? 0);
/** the words of some text with its prices taken out */
const words = (t: string) => t.replace(PRICE, " ").replace(/\s+/g, " ").trim();
/** the smallest element around a price that also holds words: the item's row */
function rowOf(el: Element): Element {
  let cur: Element = el;
  for (let i = 0; i < 5 && cur.parentElement && cur.parentElement !== cur.ownerDocument.body; i++) {
    if ((words(spaced(cur)).match(/\p{L}/gu)?.length ?? 0) >= 2) return cur;
    cur = cur.parentElement;
  }
  return cur;
}
const guessName = (el: Element) => {
  const row = rowOf(el);
  const first = row.querySelector("[class*=name], [class*=item], [class*=title], b, strong, h4, h5, h6, dt, th");
  return tidy(words(first && !HAS_PRICE.test(first.textContent ?? "") ? spaced(first) : spaced(row)), 80);
};
/** the nearest heading before an element, in reading order */
function guessSection(el: Element): string {
  const all = [...el.ownerDocument.body.querySelectorAll("*")];
  const at = all.indexOf(el);
  for (let i = at; i >= 0; i--) {
    const h = all[i];
    if (h.contains(el) && h !== el && !HEADING.test(h.tagName)) continue;
    if (HEADING.test(h.tagName) || (HEADING_CLASS.test(h.getAttribute("class") ?? "") && (h.textContent ?? "").trim().length < 40 && !HAS_PRICE.test(h.textContent ?? ""))) {
      const t = tidy(h.textContent ?? "", 60);
      if (t) return t;
    }
  }
  return "Menu";
}
/**
 * a size for the n-th price in a row: the column headings above it (a table's <th>, or a row of labels with no
 * prices, as many as the row has prices), else "Size n"
 */
function sizeGuess(row: Element, n: number, inRow: number): string {
  const table = row.closest("table");
  const heads = table ? [...table.querySelectorAll("thead th, tr:first-child th")].map((t) => tidy(t.textContent ?? "", 30)).filter(Boolean) : [];
  if (heads.length) return heads[Math.min(heads.length - 1, n + (heads.length > 1 ? 1 : 0))] ?? `Size ${n + 1}`;
  // up past other items' rows and their notes, as far as a heading
  let sib = row.previousElementSibling;
  for (let i = 0; sib && i < 15 && !HEADING.test(sib.tagName); i++, sib = sib.previousElementSibling) {
    if (pricesIn(spaced(sib))) continue;
    const labels = [...sib.children].map((c) => tidy(spaced(c), 30)).filter(Boolean);
    if (labels.length === inRow && labels[n]) return labels[n];
  }
  return `Size ${n + 1}`;
}
