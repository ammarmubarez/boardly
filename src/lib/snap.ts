/**
 * Lining things up on a slide: the grid, the lines that show while something is dragged, and the align buttons.
 * All in the canvas's own pixels, and free of React, so scripts/e2e.mjs can check it.
 */
export interface Box { x: number; y: number; w: number; h: number }
type Axis = "x" | "y";
/** A line drawn while dragging. axis "x": upright, at x = `at`, from y = `from` to `to`. `gap`: an equal space, measured along the axis. */
export interface Guide { axis: Axis; at: number; from: number; to: number; gap?: boolean }
export interface SnapOptions {
  /** the grid's step; 0: no grid */
  grid: number;
  /** line up with the slide and the other things on it */
  guides: boolean;
  /** how near counts */
  within: number;
  /** the width of one TV, on a menu spread over several */
  tvW?: number;
}

const size = { x: "w", y: "h" } as const, other = { x: "y", y: "x" } as const;
const end = (b: Box, a: Axis) => b[a] + b[size[a]];

export function boundsOf(list: Box[]): Box {
  const x = Math.min(...list.map((b) => b.x)), y = Math.min(...list.map((b) => b.y));
  return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y };
}

interface Line { at: number; from: number; to: number }
/** Everything an edge or a middle can line up with along one axis. */
function linesOf(a: Axis, others: Box[], cv: { w: number; h: number }, tvW?: number): Line[] {
  const o = other[a], across = cv[size[o]], full = cv[size[a]], one = a === "x" && tvW ? tvW : full;
  const lines: Line[] = [{ at: full / 2, from: 0, to: across }];
  for (let s = 0; s < full; s += one) for (const at of [s, s + one / 2, s + one]) lines.push({ at, from: 0, to: across });
  for (const b of others) for (const at of [b[a], b[a] + b[size[a]] / 2, end(b, a)]) lines.push({ at, from: b[o], to: end(b, o) });
  return lines;
}

/** The lines the box now sits on, one per place, long enough to reach what it lines up with. */
function shown(a: Axis, box: Box, refs: number[], lines: Line[]): Guide[] {
  const o = other[a], found = new Map<number, Guide>();
  for (const l of lines) {
    if (!refs.some((r) => Math.abs(r - l.at) < 0.75)) continue;
    const at = Math.round(l.at), g = found.get(at) ?? { axis: a, at, from: box[o], to: end(box, o) };
    found.set(at, { ...g, from: Math.min(g.from, l.from), to: Math.max(g.to, l.to) });
  }
  return [...found.values()];
}

/** Places along one axis that leave equal spaces between the box and its neighbours in the same row or column. */
function evenSpots(a: Axis, box: Box, others: Box[]): { at: number; gaps: [number, number][] }[] {
  const o = other[a], len = box[size[a]];
  const row = others.filter((b) => b[o] < end(box, o) && end(b, o) > box[o]).sort((p, q) => p[a] - q[a]);
  const spots: { at: number; gaps: [number, number][] }[] = [];
  for (let i = 0; i + 1 < row.length; i++) {
    const p = row[i], q = row[i + 1], from = end(p, a), space = q[a] - from;
    if (space <= 0) continue;
    if (space > len) { const g = (space - len) / 2; spots.push({ at: from + g, gaps: [[from, from + g], [q[a] - g, q[a]]] }); }
    const after = end(q, a) + space, before = p[a] - space - len;
    // only where nothing is in the way
    if (!row[i + 2] || row[i + 2][a] >= after + len) spots.push({ at: after, gaps: [[from, q[a]], [end(q, a), after]] });
    if (!row[i - 1] || end(row[i - 1], a) <= before) spots.push({ at: before, gaps: [[before + len, p[a]], [from, q[a]]] });
  }
  return spots;
}

/** With the grid on, things go to the grid unless they're all but lined up with something else. */
const reach = (o: SnapOptions) => (o.grid ? Math.min(o.within, o.grid / 4) : o.within);

/** Where a dragged box lands, and the lines to show. */
export function snapMove(box: Box, others: Box[], cv: { w: number; h: number }, opt: SnapOptions): { x: number; y: number; guides: Guide[] } {
  const next = { ...box }, spotted: Guide[] = [], lines = { x: linesOf("x", others, cv, opt.tvW), y: linesOf("y", others, cv) };
  const even: Partial<Record<Axis, [number, number][]>> = {};
  for (const a of ["x", "y"] as const) {
    const len = box[size[a]];
    let best = opt.guides ? reach(opt) : 0, to: number | null = null;
    if (opt.guides) {
      for (const l of lines[a]) for (const r of [0, len / 2, len]) {
        const d = Math.abs(l.at - r - box[a]);
        if (d < best) { best = d; to = l.at - r; }
      }
      for (const s of evenSpots(a, box, others)) {
        const d = Math.abs(s.at - box[a]);
        if (d < best) { best = d; to = s.at; even[a] = s.gaps; }
      }
    }
    next[a] = Math.round(to ?? (opt.grid ? Math.round(box[a] / opt.grid) * opt.grid : box[a]));
  }
  if (opt.guides) for (const a of ["x", "y"] as const) {
    spotted.push(...shown(a, next, [next[a], next[a] + next[size[a]] / 2, end(next, a)], lines[a]));
    const o = other[a], mid = next[o] + next[size[o]] / 2;
    for (const [from, to] of even[a] ?? []) spotted.push({ axis: a, at: mid, from, to, gap: true });
  }
  return { x: next.x, y: next.y, guides: spotted };
}

/** The same for one edge being dragged (making something bigger or smaller). */
export function snapEdge(a: Axis, at: number, box: Box, others: Box[], cv: { w: number; h: number }, opt: SnapOptions): { at: number; guides: Guide[]; hit: boolean } {
  const lines = opt.guides ? linesOf(a, others, cv, opt.tvW) : [];
  let best = opt.guides ? reach(opt) : 0, to: number | null = null;
  for (const l of lines) { const d = Math.abs(l.at - at); if (d < best) { best = d; to = l.at; } }
  if (to !== null) return { at: Math.round(to), guides: shown(a, box, [to], lines), hit: true };
  return opt.grid ? { at: Math.round(at / opt.grid) * opt.grid, guides: [], hit: true } : { at, guides: [], hit: false };
}

export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom" | "across" | "down";

/** How far each box moves to line up: one with the slide, several with each other. "across" and "down" leave equal spaces. */
export function alignBoxes(boxes: Box[], how: AlignTo, cv: { w: number; h: number }): { dx: number; dy: number }[] {
  const a: Axis = how === "left" || how === "center" || how === "right" || how === "across" ? "x" : "y", s = size[a];
  const move = (by: number[]) => by.map((n) => (a === "x" ? { dx: Math.round(n), dy: 0 } : { dx: 0, dy: Math.round(n) }));
  const all = boxes.length > 1 ? boundsOf(boxes) : { x: 0, y: 0, w: cv.w, h: cv.h };
  if (how === "across" || how === "down") {
    if (boxes.length < 3) return move(boxes.map(() => 0));
    const order = boxes.map((_, i) => i).sort((p, q) => boxes[p][a] + boxes[p][s] / 2 - boxes[q][a] - boxes[q][s] / 2);
    const space = (all[s] - boxes.reduce((n, b) => n + b[s], 0)) / (boxes.length - 1), by = boxes.map(() => 0);
    let at = all[a];
    for (const i of order) { by[i] = at - boxes[i][a]; at += boxes[i][s] + space; }
    return move(by);
  }
  const part = how === "left" || how === "top" ? 0 : how === "center" || how === "middle" ? 0.5 : 1;
  return move(boxes.map((b) => all[a] + (all[s] - b[s]) * part - b[a]));
}

/** One step of an arrow: a pixel, or to the grid's next line. */
export const stepTo = (at: number, dir: -1 | 1, grid: number, big = false) =>
  grid ? (dir > 0 ? Math.floor(at / grid + 1e-6) + 1 : Math.ceil(at / grid - 1e-6) - 1) * grid : at + dir * (big ? 10 : 1);
