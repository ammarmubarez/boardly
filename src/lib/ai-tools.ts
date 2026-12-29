import {
  CANVAS_H, CANVAS_W, EFFECTS, FONTS, ELEMENT_TYPES, tableHeight, uid, videoEdits,
  type Design, type Dress, type El, type PriceSlot, type Slide, type TableColumn, type TableRow,
} from "./design";
import { applyPrices, extractPrices } from "./prices";
import { cleanBreaks, fitDesign } from "./fit";
import { LOOKS, applyLookToSlide, type Look } from "./looks";
import type { MenuRegister, RegisterDish } from "./menu-register";
import { keepIds, plain } from "./row-ids";
import { addSection, buildSection, restyleSection } from "./section";
import { SECTION_LOOKS } from "./section-looks";

/**
 * The design assistant's tools. They act on an in-memory copy of the menu that the editor sent; the result goes
 * back to the editor as one undoable change, and nothing is saved until the person presses Save.
 * Every input is checked here: tool inputs are streamed and arrive unvalidated.
 */
export class ToolError extends Error {}

const num = (v: unknown, d: number, min = -10_000, max = 10_000) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const s = (v: unknown, d: string, max = 2_000) => (typeof v === "string" ? v.slice(0, max) : d);
const color = (v: unknown, d: string) => (typeof v === "string" && v.length <= 60 ? v : d);
/** A shine the model wrote: sweep = seconds one pass takes, pause = seconds between passes. */
const shineFrom = (r: Record<string, any>) => {
  const sweep = num(r.sweep, 3, 0.5, 30), pause = num(r.pause, 4, 0, 120);
  return { color: color(r.color, "#ffffff"), sweep, pause, seconds: sweep + pause };
};
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** What a section can wear besides its fonts and colours, and what it keeps from Boardly itself. */
const dressFrom = (raw: Record<string, any>): Dress => {
  const p = isObj(raw.panel) && typeof raw.panel.fill === "string" ? raw.panel : null;
  return {
    ...(raw.titleFont ? { titleFont: s(raw.titleFont, "", 200) } : {}), ...(raw.rowLine ? { rowLine: color(raw.rowLine, "") } : {}),
    ...(p ? { panel: { fill: color(p.fill, "#222222"), pad: num(p.pad, 24, 0, 200), ...(p.radius ? { radius: num(p.radius, 0, 0, 400) } : {}),
      ...(p.border ? { border: color(p.border, "#ffffff"), borderWidth: num(p.borderWidth, 4, 0, 40) } : {}), ...(p.dashed ? { dashed: true } : {}) } } : {}),
    ...(raw.dress ? { dress: s(raw.dress, "", 40) } : {}), ...(raw.group ? { group: s(raw.group, "", 40) } : {}), ...(raw.takes ? { takes: s(raw.takes, "", 200) } : {}),
  };
};

/** Fill in defaults and coerce an element the model wrote into one every renderer can draw. */
export function normalizeElement(raw: Record<string, any>, assetIds: Set<string>): El {
  const type = raw.type;
  if (!ELEMENT_TYPES.includes(type)) throw new ToolError(`type must be one of ${ELEMENT_TYPES.join(", ")}`);
  const box = {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 40) : uid(),
    x: Math.round(num(raw.x, 100)), y: Math.round(num(raw.y, 100)),
    w: Math.round(num(raw.w, 600, 24, CANVAS_W * 4)), h: Math.round(num(raw.h, 200, 24, CANVAS_W * 2)),
    ...(raw.locked === true ? { locked: true } : {}),
  };
  const font = s(raw.fontFamily, FONTS[0].value, 200);
  switch (type as El["type"]) {
    case "text":
      return { ...box, type, text: cleanBreaks(s(raw.text, "")), fontSize: num(raw.fontSize, 48, 8, 600), fontFamily: font,
        fontWeight: ([400, 700, 900] as const).find((w) => w === raw.fontWeight) ?? (num(raw.fontWeight, 700) >= 800 ? 900 : num(raw.fontWeight, 700) >= 600 ? 700 : 400),
        color: color(raw.color, "#ffffff"), align: (["left", "center", "right"] as const).find((a) => a === raw.align) ?? "left",
        ...(isObj(raw.shine) ? { shine: shineFrom(raw.shine) } : {}) };
    case "shape":
      return { ...box, type, fill: color(raw.fill, "#333333"), radius: num(raw.radius, 0, 0, 2000), opacity: num(raw.opacity, 1, 0, 1) };
    case "image":
    case "video": {
      if (!assetIds.has(raw.assetId)) throw new ToolError(`assetId must be one of the uploaded files listed in <uploads> (got ${JSON.stringify(raw.assetId)})`);
      const fit = raw.fit === "cover" ? "cover" : "contain";
      return type === "image"
        ? { ...box, type, assetId: raw.assetId, fit, radius: num(raw.radius, 0, 0, 2000), ...(raw.blend === "screen" || raw.blend === "multiply" ? { blend: raw.blend as "screen" | "multiply" } : {}),
            ...(typeof raw.opacity === "number" && raw.opacity < 1 ? { opacity: num(raw.opacity, 1, 0.02, 1) } : {}),
            ...(isObj(raw.shine) ? { shine: shineFrom(raw.shine) } : {}) }
        : { ...box, type, assetId: raw.assetId, fit, ...videoEdits(raw) };
    }
    case "menu":
      return { ...box, ...dressFrom(raw), type, title: s(raw.title, "", 200), fontFamily: font,
        items: (Array.isArray(raw.items) ? raw.items : []).slice(0, 80).map((it: any) => ({
          name: s(it?.name, "", 200), price: s(it?.price, "", 24), ...(it?.description ? { description: s(it.description, "", 400) } : {}) })),
        titleSize: num(raw.titleSize, 56, 8, 300), itemSize: num(raw.itemSize, 38, 8, 200),
        titleColor: color(raw.titleColor, "#ffd166"), color: color(raw.color, "#ffffff"), priceColor: color(raw.priceColor, "#ffd166") };
    case "table": {
      const columns: TableColumn[] = (Array.isArray(raw.columns) ? raw.columns : []).slice(0, 8).map((c: any) => ({
        label: s(c?.label, "", 40), ...(c?.group ? { group: s(c.group, "", 40) } : {}), ...(typeof c?.dx === "number" ? { dx: num(c.dx, 0, -200, 200) } : {}) }));
      const rows: TableRow[] = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, 80).map((r: any) => ({
        name: s(r?.name, "", 200), ...(r?.note ? { note: cleanBreaks(s(r.note, "", 400)) } : {}),
        prices: columns.map((_, i) => s(Array.isArray(r?.prices) ? r.prices[i] : "", "", 24)) }));
      const t = { title: s(raw.title, "", 200), columns, rows, titleSize: num(raw.titleSize, 32, 8, 300), itemSize: num(raw.itemSize, 26, 8, 200),
        ...(typeof raw.gap === "number" ? { gap: num(raw.gap, 0, 0, 400) } : {}),
        ...(typeof raw.rowHeight === "number" ? { rowHeight: num(raw.rowHeight, 30, 8, 400) } : {}),
        ...(typeof raw.noteSize === "number" ? { noteSize: num(raw.noteSize, 14, 6, 200) } : {}) };
      return { ...box, ...dressFrom(raw), type, ...t, h: tableHeight(t), fontFamily: font, colWidth: num(raw.colWidth, 90, 20, 600), uppercase: !!raw.uppercase,
        titleColor: color(raw.titleColor, "#ffd166"), titleGlow: color(raw.titleGlow, ""), ...(raw.titleBg ? { titleBg: color(raw.titleBg, "") } : {}),
        ...(raw.titleLetters === "outline" || raw.titleLetters === "engraved" ? { titleLetters: raw.titleLetters } : {}),
        headerColor: color(raw.headerColor, "#c0c5ce"), color: color(raw.color, "#ffffff"), priceColor: color(raw.priceColor, "#ffffff") };
    }
    case "html": {
      const html = s(raw.html, "", 200_000);
      if (/<script|\son\w+\s*=|javascript:/i.test(html)) throw new ToolError("html boards cannot contain scripts or event handlers; use CSS animations instead");
      const prices: PriceSlot[] = (Array.isArray(raw.prices) ? raw.prices : []).slice(0, 400).map((p: any, i: number) => ({
        id: typeof p?.id === "string" && /^[\w-]{1,40}$/.test(p.id) ? p.id : `p${i + 1}`,
        category: s(p?.category, "", 120), name: s(p?.name, "", 200), ...(p?.size ? { size: s(p.size, "", 40) } : {}), price: s(p?.price, "", 24) }));
      return { ...box, type, html, prices };
    }
  }
  throw new ToolError("unknown element type");
}

/** A short warning list for an html board: slots never shown, or placeholders without a slot. */
function htmlWarnings(el: El): string[] {
  if (el.type !== "html") return [];
  const used = new Set([...el.html.matchAll(/\{\{\s*price:([\w-]+)\s*\}\}/g)].map((m) => m[1]));
  const ids = new Set(el.prices.map((p) => p.id));
  return [
    ...[...ids].filter((id) => !used.has(id)).map((id) => `price slot ${id} is never shown ({{price:${id}}} missing)`),
    ...[...used].filter((id) => !ids.has(id)).map((id) => `{{price:${id}}} has no matching entry in prices`),
  ];
}

export interface ToolContext {
  design: Design;
  assetIds: Set<string>;
  changed: boolean;
  /** the store's Clover or Square items, when it has one connected */
  register?: MenuRegister | null;
  /** whether the full-screen picture on a slide (by its id) is light or dark, as the editor sees it */
  tones?: Record<string, "light" | "dark">;
}

function slideAt(ctx: ToolContext, i: unknown): Slide {
  if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= ctx.design.slides.length)
    throw new ToolError(`slide must be a slide number from 0 to ${ctx.design.slides.length - 1}`);
  return ctx.design.slides[i];
}
function elAt(slide: Slide, id: unknown) {
  const idx = slide.elements.findIndex((e) => e.id === id);
  if (idx < 0) throw new ToolError(`no element with id ${JSON.stringify(id)} on that slide`);
  return idx;
}

/** Runs one tool call against the in-memory design and returns the text the model sees. */
export function runTool(ctx: ToolContext, name: string, input: unknown): string {
  if (!isObj(input)) throw new ToolError("input must be an object");
  const d = ctx.design;
  switch (name) {
    case "get_slide":
      return JSON.stringify(plain({ ...d, slides: [slideAt(ctx, input.slide)] }).slides[0]);
    case "update_element": {
      const slide = slideAt(ctx, input.slide);
      const idx = elAt(slide, input.id);
      if (!isObj(input.changes)) throw new ToolError("changes must be an object of fields to set");
      const { id: _drop, ...changes } = input.changes;
      const was = slide.elements[idx];
      if (was.locked && ["x", "y", "w", "h"].some((k) => k in changes)) throw new ToolError("the owner locked this element in place; leave its position alone");
      const next = keepIds(was, normalizeElement({ ...was, ...changes, id: was.id, locked: was.locked }, ctx.assetIds));
      slide.elements[idx] = next;
      ctx.changed = true;
      return ["updated", ...htmlWarnings(next)].join("; ");
    }
    case "add_element": {
      const slide = slideAt(ctx, input.slide);
      if (!isObj(input.element)) throw new ToolError("element must be an object");
      if (slide.elements.length >= 200) throw new ToolError("this slide already has 200 elements");
      const el = normalizeElement({ ...input.element, id: undefined }, ctx.assetIds);
      slide.elements.push(el); // later elements draw on top
      ctx.changed = true;
      return [`added ${el.type} with id ${el.id}`, ...htmlWarnings(el)].join("; ");
    }
    case "delete_element": {
      const slide = slideAt(ctx, input.slide);
      const at = elAt(slide, input.id);
      if (slide.elements[at].locked) throw new ToolError("the owner locked this element; it can't be deleted");
      slide.elements.splice(at, 1);
      ctx.changed = true;
      return "deleted";
    }
    case "reorder_element": {
      const slide = slideAt(ctx, input.slide);
      const [el] = slide.elements.splice(elAt(slide, input.id), 1);
      if (input.to === "back") slide.elements.unshift(el); else slide.elements.push(el);
      ctx.changed = true;
      return `moved to the ${input.to === "back" ? "back" : "front"}`;
    }
    case "set_slide": {
      const slide = slideAt(ctx, input.slide);
      if (typeof input.background === "string") slide.background = color(input.background, slide.background);
      if (typeof input.duration === "number") slide.duration = num(input.duration, slide.duration, 1, 600);
      if (input.sparkles === false || input.sparkles?.off === true) delete slide.effect;
      else if (isObj(input.sparkles)) slide.effect = { type: (EFFECTS as readonly string[]).includes(input.sparkles.type) ? input.sparkles.type : "sparkles",
        color: color(input.sparkles.color, slide.effect?.color ?? "#ffffff"),
        highlight: color(input.sparkles.highlight, "#ffffff"), strength: num(input.sparkles.strength, 0.6, 0.1, 1) };
      ctx.changed = true;
      return "slide updated";
    }
    case "restyle_board": {
      // a whole theme in one call: background, backdrop and every title, header, item, price and divider colour
      const base = typeof input.look === "string" ? LOOKS.find((l) => l.id === input.look) : undefined;
      if (typeof input.look === "string" && !base) throw new ToolError(`unknown look; use one of ${LOOKS.map((l) => l.id).join(", ")}`);
      if (!base && typeof input.background !== "string") throw new ToolError("give a look, or at least a background and colours");
      const text = color(input.text, base?.text ?? "#f4f1e6");
      const title = color(input.title, base?.title ?? text);
      let effect = base?.effect;
      if (input.sparkles === false || input.sparkles?.off === true) effect = undefined;
      else if (isObj(input.sparkles)) effect = { type: (EFFECTS as readonly string[]).includes(input.sparkles.type) ? input.sparkles.type : "sparkles",
        color: color(input.sparkles.color, effect?.color ?? title), highlight: color(input.sparkles.highlight, effect?.highlight ?? "#ffffff"),
        strength: num(input.sparkles.strength, effect?.strength ?? 0.6, 0.1, 1) };
      const look: Look = {
        id: "custom", name: "", note: "",
        background: color(input.background, base?.background ?? "#111111"),
        ...(effect ? { effect } : {}),
        title, text,
        titleBg: color(input.titleBadge, base?.titleBg ?? ""),
        header: color(input.header, base?.header ?? text),
        price: color(input.price, base?.price ?? title),
        rule: color(input.rule, base?.rule ?? color(input.header, base?.header ?? text)),
        shine: color(input.shine, base?.shine ?? title),
        ...(typeof input.panel === "string" ? { panel: color(input.panel, "") } : base?.panel ? { panel: base.panel } : {}),
      };
      const only = Array.isArray(input.slides) ? new Set(input.slides.filter((n: unknown) => typeof n === "number")) : null;
      if (only) for (const n of only) slideAt(ctx, n);
      ctx.design = { ...d, slides: d.slides.map((sl, i) => (!only || only.has(i) ? applyLookToSlide(sl, look) : sl)) };
      ctx.changed = true;
      return `restyled ${only ? `slide(s) ${[...only].join(", ")}` : "every slide"}; tables, price lists, text and divider lines now use the theme's colours. Html boards keep their own colours: restyle those with update_element if there are any.`;
    }
    case "style_titles": {
      // every category title (table and price-list headings) in one call: font, capitals, letters, size, colour, badge
      let font: string | undefined;
      if (typeof input.font === "string") {
        const f = FONTS.find((x) => x.label.toLowerCase() === input.font.toLowerCase() || x.value === input.font);
        if (!f) throw new ToolError(`font must be one of ${FONTS.map((x) => x.label).join(", ")}`);
        font = f.value;
      }
      const only = Array.isArray(input.slides) ? new Set(input.slides.filter((n: unknown) => typeof n === "number")) : null;
      if (only) for (const n of only) slideAt(ctx, n);
      let n = 0;
      const slides = d.slides.map((sl, i) => (only && !only.has(i) ? sl : { ...sl, elements: sl.elements.map((e): El => {
        if (e.type !== "table" && e.type !== "menu") return e;
        n++;
        const both = { ...e, ...(font ? { titleFont: font } : {}), ...(typeof input.titleSize === "number" ? { titleSize: num(input.titleSize, e.titleSize, 16, 200) } : {}),
          ...(typeof input.color === "string" ? { titleColor: color(input.color, e.titleColor) } : {}) };
        if (both.type !== "table") return both;
        const letters = input.letters === "outline" || input.letters === "engraved" ? input.letters : input.letters === "plain" ? undefined : both.titleLetters;
        const { titleLetters: _l, ...rest } = both;
        return { ...rest, ...(letters ? { titleLetters: letters } : {}), ...(typeof input.uppercase === "boolean" ? { uppercase: input.uppercase } : {}),
          ...(typeof input.badge === "string" ? { titleBg: color(input.badge, "") } : {}), ...(typeof input.glow === "string" ? { titleGlow: color(input.glow, "") } : {}) };
      }) }));
      if (!n) throw new ToolError("there are no tables or price lists on those slides; style text elements with update_element");
      ctx.design = { ...d, slides };
      ctx.changed = true;
      return `restyled ${n} category title(s); the items keep their own font`;
    }
    case "add_slide": {
      if (d.slides.length >= 50) throw new ToolError("a menu can have at most 50 slides");
      d.slides.push({ id: uid(), background: color(input.background, "#111111"), duration: num(input.duration, 12, 1, 600), elements: [] });
      ctx.changed = true;
      return `added slide ${d.slides.length - 1}`;
    }
    case "delete_slide": {
      slideAt(ctx, input.slide);
      if (d.slides.length < 2) throw new ToolError("a menu needs at least one slide");
      d.slides.splice(input.slide as number, 1);
      ctx.changed = true;
      return `deleted; the menu now has ${d.slides.length} slide(s)`;
    }
    case "fit_to_slide": {
      const only = input.slide === undefined || input.slide === null ? undefined : (slideAt(ctx, input.slide), input.slide as number);
      const res = fitDesign(d, only);
      if (res.design !== d) { ctx.design = res.design; ctx.changed = true; }
      return res.changes.length ? `fitted: ${res.changes.join("; ")}` : "everything already fits";
    }
    case "set_prices": {
      if (!Array.isArray(input.changes) || !input.changes.length) throw new ToolError("changes must be a non-empty list of {key, price}");
      const map: Record<string, string> = {};
      for (const c of input.changes) {
        if (!isObj(c) || typeof c.key !== "string" || typeof c.price !== "string") throw new ToolError("each change needs key and price strings");
        map[c.key] = c.price.trim().slice(0, 24);
      }
      const res = applyPrices(d, map);
      ctx.design = res.design;
      if (res.changed) ctx.changed = true;
      return `${res.changed} price(s) changed` + (res.missing.length ? `; unknown keys (see <prices>): ${res.missing.join(", ")}` : "");
    }
    case "list_register_items": {
      const list = inCategory(ctx, input.category);
      return list.map((x) => `${x.name}: ${x.cells.map((c) => `${[c.temp, c.size].filter(Boolean).join(" ")} ${c.cents ? (c.cents / 100).toFixed(2) : "-"}`.trim()).join(", ")}${onMenu(ctx, x) ? " (on this menu already)" : ""}${x.out ? " (sold out now)" : ""}`).join("\n");
    }
    case "add_register_section": {
      const all = inCategory(ctx, input.category), category = all[0].category.trim();
      slideAt(ctx, input.slide);
      const style = styleOf(input.design), key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      let dishes: RegisterDish[];
      if (Array.isArray(input.items) && input.items.length) {
        const missing: string[] = [];
        dishes = input.items.flatMap((n: unknown) => { const hit = typeof n === "string" ? all.find((x) => key(x.name) === key(n)) : undefined; if (!hit) missing.push(String(n)); return hit ? [hit] : []; });
        if (missing.length) throw new ToolError(`not in ${category || "that category"}: ${missing.join(", ")}. Its items: ${all.map((x) => x.name).join(", ")}`);
        dishes = [...new Set(dishes)];
      } else {
        dishes = input.include_existing === true ? all : all.filter((x) => !onMenu(ctx, x));
        if (!dishes.length) throw new ToolError(`every item of ${category} is on this menu already; set include_existing to show them a second time, or restyle the section they're in`);
      }
      const els = buildSection(d, input.slide as number, dishes, { title: s(input.title, category, 200), style, tone: ctx.tones?.[slideAt(ctx, input.slide).id], takes: input.takes_new === false || !category ? undefined : category });
      const res = addSection(d, input.slide as number, els, typeof input.x === "number" && typeof input.y === "number" ? { x: num(input.x, 0), y: num(input.y, 0), ...(typeof input.w === "number" ? { w: num(input.w, 600, 100) } : {}) } : undefined);
      ctx.design = res.design;
      ctx.changed = true;
      const old = new Set(d.slides.flatMap((x) => x.elements.map((e) => e.id))), made = ctx.design.slides[res.slide].elements.filter((e) => !old.has(e.id) && (e.type === "table" || e.type === "menu"));
      const left = input.items ? 0 : all.length - dishes.length;
      return `added ${dishes.length} item(s) with their live prices${left ? ` (${left} more of ${category} were on this menu already and weren't repeated)` : ""}${res.how === "slide" ? `; slide ${input.slide} had no room, so it's on a new slide ${res.slide} (slides after it moved up by one)` : res.how === "smaller" ? "; a little smaller to fit" : ""}. Now on slide ${res.slide}: ${JSON.stringify(made.map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, w: e.w, h: e.h })))}`;
    }
    case "restyle_section": {
      const slide = slideAt(ctx, input.slide), el = slide.elements[elAt(slide, input.id)];
      if (el.type !== "table" && el.type !== "menu") throw new ToolError("only a table or a menu element is a section");
      const style = styleOf(input.design);
      slide.elements = slide.elements.map((e) => ((e.type === "table" || e.type === "menu") && (e.id === el.id || (el.group && e.group === el.group)) ? restyleSection(d, input.slide as number, e, style, ctx.tones?.[slide.id]) : e));
      ctx.changed = true;
      return `restyled; it's now ${JSON.stringify(slide.elements.filter((e) => e.id === el.id).map(({ x, y, w, h }) => ({ x, y, w, h }))[0])}`;
    }
  }
  throw new ToolError(`unknown tool ${name}`);
}

const styleOf = (v: unknown) => {
  if (v === undefined || v === "match") return "match";
  if (!SECTION_LOOKS.some((l) => l.id === v)) throw new ToolError(`design must be "match" or one of ${SECTION_LOOKS.map((l) => l.id).join(", ")}`);
  return v as string;
};
/** on the menu when the request was made, or added since */
const onMenu = (ctx: ToolContext, d: RegisterDish) =>
  d.on || ctx.design.slides.some((sl) => sl.elements.some((e) => (e.type === "table" ? e.rows : e.type === "menu" ? e.items : []).some((r) => r.pos?.some((id) => d.cells.some((c) => c.id === id)))));
const NO_CATEGORY = "Not in a category";
/** The register's categories, in its order, with the items of each. */
export function registerCategories(r: MenuRegister): { name: string; dishes: RegisterDish[] }[] {
  const m = new Map<string, RegisterDish[]>();
  for (const d of r.dishes) { const c = d.category.trim() || NO_CATEGORY; m.set(c, [...(m.get(c) ?? []), d]); }
  return [...m].map(([name, dishes]) => ({ name, dishes }));
}
function inCategory(ctx: ToolContext, want: unknown): RegisterDish[] {
  if (!ctx.register) throw new ToolError("this store has no Clover or Square connected, so there are no register items to use");
  const cats = registerCategories(ctx.register), hit = cats.find((c) => typeof want === "string" && c.name.toLowerCase() === want.trim().toLowerCase());
  if (!hit) throw new ToolError(`category must be one of: ${cats.map((c) => c.name).join(", ")}`);
  return hit.dishes;
}

/** Human-readable progress line for the editor while a tool runs. */
export function describeTool(name: string, input: any): string {
  const n = typeof input?.slide === "number" ? ` on slide ${input.slide + 1}` : "";
  switch (name) {
    case "get_slide": return `Looking at slide ${num(input?.slide, 0) + 1}`;
    case "update_element": return `Editing an element${n}`;
    case "add_element": return `Adding ${input?.element?.type === "html" ? "a custom board" : input?.element?.type === "table" ? "a price table" : `a ${input?.element?.type ?? "element"}`}${n}`;
    case "delete_element": return `Removing an element${n}`;
    case "reorder_element": return `Reordering layers${n}`;
    case "set_slide": return `Changing slide ${num(input?.slide, 0) + 1}`;
    case "restyle_board": return typeof input?.look === "string" ? `Putting on the ${LOOKS.find((l) => l.id === input.look)?.name ?? "new"} look` : "Restyling the whole board";
    case "style_titles": return "Restyling the category titles";
    case "add_slide": return "Adding a slide";
    case "delete_slide": return "Removing a slide";
    case "fit_to_slide": return typeof input?.slide === "number" ? `Fitting slide ${input.slide + 1} to the screen` : "Fitting every slide to the screen";
    case "list_register_items": return `Reading ${typeof input?.category === "string" ? input.category : "the items"} from the register`;
    case "add_register_section": return `Adding ${typeof input?.category === "string" ? input.category : "a section"} with its live prices`;
    case "restyle_section": return `Restyling a section${n}`;
    case "set_prices": return `Updating ${Array.isArray(input?.changes) ? input.changes.length : ""} price(s)`;
  }
  return "Working";
}

/** The price list the model can refer to by key. */
export const priceList = (d: Design) => extractPrices(d).map((e) => `${e.key} = ${e.price}`).join("\n");
