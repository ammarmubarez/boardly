import { canvasOf, tableHeight, type El, type MenuEl, type ScreenFormat, type TableEl } from "./design";

/**
 * Smart Auto-Reflow (#12) for price tables and price lists.
 * Given an overflowing or cramped TableEl / MenuEl:
 *  1. First tries compacting font/title sizes gently down to a readable 10-foot floor (22px).
 *  2. If it still exceeds the canvas height, splits the rows into 2 balanced side-by-side columns
 *     grouped under the same section `group` so they stay linked in the editor.
 */
const EDGE = 48;

export function reflowElement(el: TableEl | MenuEl, screen?: ScreenFormat): El[] {
  const cv = canvasOf({ screen });
  const maxH = cv.h - EDGE - Math.max(EDGE, el.y);

  if (el.type === "table") {
    let next: TableEl = { ...el };
    let h = tableHeight(next);
    // Step 1: gently tighten font size down to readable 22px floor
    while (h > maxH && next.itemSize > 22) {
      next = { ...next, itemSize: Math.max(22, next.itemSize - 2), titleSize: Math.max(26, next.titleSize - 2) };
      h = tableHeight(next);
    }
    if (h <= maxH || next.rows.length < 4) {
      return [{ ...next, h: Math.min(cv.h - EDGE * 2, Math.round(h)), y: Math.max(EDGE, Math.min(next.y, cv.h - EDGE - h)) }];
    }
    // Step 2: split into 2 balanced side-by-side tables
    const mid = Math.ceil(next.rows.length / 2);
    const gap = 36;
    const colW = Math.min(next.w, Math.floor((cv.w - EDGE * 2 - gap) / 2));
    const group = next.group || `grp_${next.id}`;
    const left: TableEl = { ...next, group, w: colW, rows: next.rows.slice(0, mid) };
    const right: TableEl = {
      ...next,
      id: `${next.id}_b`,
      group,
      title: "",
      x: Math.min(cv.w - EDGE - colW, next.x + colW + gap),
      w: colW,
      rows: next.rows.slice(mid),
    };
    left.h = Math.round(tableHeight(left));
    right.h = Math.round(tableHeight(right));
    return [left, right];
  }

  // MenuEl
  const estHeight = (m: MenuEl) => m.titleSize * 1.6 + m.items.length * (m.itemSize * 1.75 + 10);
  let next: MenuEl = { ...el };
  let h = estHeight(next);
  while (h > maxH && next.itemSize > 22) {
    next = { ...next, itemSize: Math.max(22, next.itemSize - 2), titleSize: Math.max(26, next.titleSize - 2) };
    h = estHeight(next);
  }
  if (h <= maxH || next.items.length < 4) {
    return [{ ...next, h: Math.round(Math.min(cv.h - EDGE * 2, h)), y: Math.max(EDGE, Math.min(next.y, cv.h - EDGE - h)) }];
  }
  const mid = Math.ceil(next.items.length / 2);
  const gap = 36;
  const colW = Math.min(next.w, Math.floor((cv.w - EDGE * 2 - gap) / 2));
  const group = next.group || `grp_${next.id}`;
  const left: MenuEl = { ...next, group, w: colW, items: next.items.slice(0, mid) };
  const right: MenuEl = {
    ...next,
    id: `${next.id}_b`,
    group,
    title: "",
    x: Math.min(cv.w - EDGE - colW, next.x + colW + gap),
    w: colW,
    items: next.items.slice(mid),
  };
  left.h = Math.round(estHeight(left));
  right.h = Math.round(estHeight(right));
  return [left, right];
}
