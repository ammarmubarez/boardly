import type { Design, El, RowMark } from "./design";

/**
 * Each line of a price table or list, and each size column, has an id of its own. With it a price is known to be the
 * same one after someone retypes its name, the section's title or the size above it, or moves the section to another
 * slide. Menus made before that have none: they get one from their place, the same each time, until they're next saved.
 */
function named<T extends { id?: string }>(list: T[], letter: string): T[] {
  if (list.every((x) => x.id) && new Set(list.map((x) => x.id)).size === list.length) return list;
  const used = new Set<string>(), taken = new Set(list.map((x) => x.id));
  return list.map((x, i) => {
    let id = x.id;
    if (!id || used.has(id)) { id = `${letter}${i}`; for (let n = 1; used.has(id) || (taken.has(id) && x.id !== id); n++) id = `${letter}${i}-${n}`; }
    used.add(id);
    return x.id === id ? x : { ...x, id };
  });
}
export function withIds(design: Design): Design {
  return { ...design, slides: design.slides.map((s) => ({ ...s, elements: s.elements.map((e): El =>
    e.type === "table" ? { ...e, columns: named(e.columns, "c"), rows: named(e.rows, "r") } : e.type === "menu" ? { ...e, items: named(e.items, "r") } : e) })) };
}

const mapLines = (design: Design, line: <T extends RowMark>(r: T) => T, column: <T extends { id?: string }>(c: T) => T = (c) => c): Design => ({ ...design, slides: design.slides.map((s) => ({ ...s, elements: s.elements.map((e): El =>
  e.type === "table" ? { ...e, columns: e.columns.map(column), rows: e.rows.map(line) } : e.type === "menu" ? { ...e, items: e.items.map(line) } : e) })) });
/** Without the register items prices were picked from: they're written down as links when a menu is saved. */
export const withoutPicks = (design: Design): Design => mapLines(design, (r) => { if (!r.pos) return r; const { pos: _p, ...rest } = r; return rest as typeof r; });
/** What a menu looks like and says, without the marks above: for comparing two versions of it. */
export const plain = (design: Design): Design => mapLines(design, (r) => { const { pos: _p, id: _i, ...rest } = r; return rest as typeof r; }, (c) => { const { id: _i, ...rest } = c; return rest as typeof c; });

/**
 * An element the AI assistant wrote again, with its lines' and columns' ids put back: it never sees them. A line with
 * the same name is the same one; a line where one stood, at the same prices, was renamed, and so was the only one left over.
 */
export function keepIds(before: El, after: El): El {
  const col = (c: { label: string; group?: string }) => `${c.group ?? ""}|${c.label}`.toLowerCase();
  const pairs = <T>(old: T[], now: T[], name: (x: T) => string, same: (a: T, b: T) => boolean): (T | undefined)[] => {
    const left = new Set(old.map((_, i) => i));
    const found = now.map((x) => { const i = [...left].find((n) => name(old[n]) === name(x)); if (i === undefined) return undefined; left.delete(i); return old[i]; });
    if (now.length === old.length && left.size === 1) return found.map((f) => f ?? old[[...left][0]]);
    return found.map((f, i) => { if (f || !left.has(i) || !same(old[i], now[i])) return f; left.delete(i); return old[i]; });
  };
  const line = (r: { name: string }) => r.name.trim().toLowerCase();
  if (before.type === "table" && after.type === "table") {
    const cols = pairs(before.columns, after.columns, col, () => before.columns.length === after.columns.length);
    const from = cols.map((c) => (c ? before.columns.indexOf(c) : -1));
    const rows = pairs(before.rows, after.rows, line, (a, b) => b.prices.some(Boolean) && b.prices.every((p, i) => p === (a.prices[from[i]] ?? "")));
    return { ...after, columns: after.columns.map((c, i) => (cols[i]?.id ? { ...c, id: cols[i]!.id } : c)),
      rows: after.rows.map((r, i) => ({ ...r, ...(rows[i]?.id ? { id: rows[i]!.id } : null), ...(rows[i]?.pos ? { pos: from.map((n) => rows[i]!.pos![n] ?? "") } : null) })) };
  }
  if (before.type === "menu" && after.type === "menu") {
    const items = pairs(before.items, after.items, line, (a, b) => !!b.price && a.price === b.price);
    return { ...after, items: after.items.map((r, i) => ({ ...r, ...(items[i]?.id ? { id: items[i]!.id } : null), ...(items[i]?.pos ? { pos: items[i]!.pos } : null) })) };
  }
  return after;
}
