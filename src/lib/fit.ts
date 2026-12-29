import { CANVAS_H, CANVAS_W, canvasOf, tableHeight, type Design, type El, type Slide, type TableEl } from "./design";

/**
 * "Fit to slide": tidies a board so everything shows on the TV. The renderer already squeezes long names and
 * notes into their space (SlideView); this fixes the data itself, which the editor's Fit button, the TV
 * Editor and the AI assistant's fit_to_slide tool all use:
 *  - a "\n" typed as backslash + n becomes a real line break,
 *  - a table's height follows its content again,
 *  - text, price lists, tables and custom boards are moved (and if needed shrunk) back inside the slide (1920x1080, or the menu's own canvas).
 * Pictures, videos and shapes are left alone: they often bleed off the edge on purpose.
 */

/** Backslash + n → line break; stray carriage returns and spaces before a break go. */
export const cleanBreaks = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\\n/g, "\n").replace(/[ \t]+\n/g, "\n");

const label = (el: El) => {
  switch (el.type) {
    case "table": return el.title ? `“${el.title}”` : el.rows[0]?.name ? `the table with “${el.rows[0].name}”` : "a price table";
    case "menu": return el.title ? `“${el.title}”` : "a price list";
    case "text": return `“${el.text.replace(/\s+/g, " ").trim().slice(0, 28)}${el.text.length > 28 ? "…" : ""}”`;
    default: return el.type === "html" ? "the custom board" : `a ${el.type}`;
  }
};

const half = (n: number) => Math.round(n * 2) / 2;

/** Every size in a table scaled by k (fonts, rows, columns, nudges), so it keeps its look at a smaller size. */
export function scaleTable(t: TableEl, k: number): TableEl {
  const next: TableEl = {
    ...t,
    titleSize: half(t.titleSize * k), itemSize: half(t.itemSize * k), colWidth: Math.round(t.colWidth * k),
    ...(t.rowHeight ? { rowHeight: half(t.rowHeight * k) } : {}),
    ...(t.noteSize ? { noteSize: half(t.noteSize * k) } : {}),
    ...(t.gap !== undefined ? { gap: Math.round(t.gap * k) } : {}),
    columns: t.columns.map((c) => (c.dx ? { ...c, dx: Math.round(c.dx * k) } : c)),
  };
  return { ...next, h: tableHeight(next) };
}

export function fitSlide(slide: Slide, canvas: { w: number; h: number } = { w: CANVAS_W, h: CANVAS_H }): { slide: Slide; changes: string[] } {
  const W = canvas.w, H = canvas.h;
  const changes: string[] = [];
  let breaks = 0;
  const elements = slide.elements.map((orig): El => {
    let el = orig;
    // 1. line breaks typed as "\n"
    if (el.type === "table") {
      const rows = el.rows.map((r) => {
        const name = r.name.includes("\\n") ? r.name.replace(/\\n/g, " ") : r.name;
        const note = r.note !== undefined ? cleanBreaks(r.note) : undefined;
        if (name === r.name && note === r.note) return r;
        breaks++;
        return { ...r, name, ...(note !== undefined ? { note } : {}) };
      });
      if (rows.some((r, i) => r !== (el as TableEl).rows[i])) el = { ...el, rows };
    } else if (el.type === "text" && el.text.includes("\\n")) {
      el = { ...el, text: cleanBreaks(el.text) }; breaks++;
    } else if (el.type === "menu" && el.items.some((it) => it.description?.includes("\\n") || it.name.includes("\\n"))) {
      el = { ...el, items: el.items.map((it) => ({ ...it, name: it.name.replace(/\\n/g, " "), ...(it.description ? { description: cleanBreaks(it.description) } : {}) })) };
      breaks++;
    }
    if (el.type !== "table" && el.type !== "menu" && el.type !== "text" && el.type !== "html") return el;

    // 2. a table's height follows its content
    if (el.type === "table") {
      const h = tableHeight(el);
      if (Math.abs(h - el.h) > 0.5) el = { ...el, h };
    }

    // 3. inside the slide: shrink what is bigger than the slide, then move it in (with the box behind it, if it has one)
    const EDGE = (el.type === "table" || el.type === "menu") && el.panel ? Math.min(el.panel.pad, 120) : 0;
    const before = { x: el.x, y: el.y, w: el.w, h: el.h };
    if (el.type === "table") {
      const room = H - 2 * EDGE;
      if (el.h > room) {
        const start = el;
        // sizes are rounded, so it can take a pass or two to get under the slide's height
        for (let i = 0; i < 6 && el.h > room; i++) el = scaleTable(el, (room / el.h) * (i ? 0.98 : 1));
        if (el !== start) changes.push(`shrank ${label(el)} so all of it fits on the slide`);
      }
      if (el.w > W - 2 * EDGE) el = { ...el, w: W - 2 * EDGE };
    } else {
      if (el.w > W - 2 * EDGE) el = { ...el, w: W - 2 * EDGE };
      if (el.h > H - 2 * EDGE) el = { ...el, h: H - 2 * EDGE };
    }
    const x = Math.min(Math.max(el.x, EDGE), W - EDGE - el.w);
    const y = Math.min(Math.max(el.y, EDGE), H - EDGE - el.h);
    if (x !== el.x || y !== el.y) el = { ...el, x: Math.round(x), y: Math.round(y) };
    if ((el.x !== before.x || el.y !== before.y || el.w !== before.w) && !changes.some((c) => c.includes(label(el))))
      changes.push(`moved ${label(el)} back inside the slide`);
    return el;
  });
  if (breaks) changes.unshift(`fixed line breaks in ${breaks} item${breaks === 1 ? "" : "s"}`);
  const changed = elements.some((e, i) => e !== slide.elements[i]);
  if (changed && !changes.length) changes.push("matched table heights to their content");
  return { slide: changed ? { ...slide, elements } : slide, changes };
}

/** fitSlide on every slide (or just one). Returns the same design object when nothing needed fixing. */
export function fitDesign(d: Design, only?: number): { design: Design; changes: string[] } {
  const changes: string[] = [];
  const slides = d.slides.map((s, i) => {
    if (only !== undefined && i !== only) return s;
    const r = fitSlide(s, canvasOf(d));
    changes.push(...(d.slides.length > 1 && only === undefined ? r.changes.map((c) => `slide ${i + 1}: ${c}`) : r.changes));
    return r.slide;
  });
  return { design: slides.some((s, i) => s !== d.slides[i]) ? { ...d, slides } : d, changes };
}
