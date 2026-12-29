"use client";
import { useEffect, useState } from "react";
import type { AlignTo, Box, Guide } from "@/lib/snap";

/** Kept on this device: whether things snap to the grid, how wide it is, and whether they line up with each other. */
export interface SnapSettings { grid: boolean; step: number; guides: boolean }
// each divides 1920 and 1080 and their halves, so the middle of the slide is always on a line
export const STEPS = [{ n: 20, label: "Small" }, { n: 30, label: "Medium" }, { n: 60, label: "Large" }];
const KEY = "boardly.snap";
export function useSnapSettings() {
  const [snap, set] = useState<SnapSettings>({ grid: false, step: 30, guides: true });
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (s) set({ grid: s.grid === true, step: STEPS.some((x) => x.n === s.step) ? s.step : 30, guides: s.guides !== false });
    } catch { /* the usual ones */ }
  }, []);
  return [snap, (p: Partial<SnapSettings>) => set((s) => {
    const next = { ...s, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* only for now, then */ }
    return next;
  })] as const;
}

const Svg = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** Under the slide: the grid, the guides, and picking several things. */
export function StageTools({ snap, onSnap, several, onSeveral }: { snap: SnapSettings; onSnap: (p: Partial<SnapSettings>) => void; several: boolean; onSeveral: (on: boolean) => void }) {
  return (
    <div className="stage-tools" data-tb role="toolbar" aria-label="Lining things up" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className={snap.grid ? "on" : ""} aria-pressed={snap.grid} onClick={() => onSnap({ grid: !snap.grid })} title="Show a grid, and move things along it">
        <Svg d="M4 4h16v16H4zM4 9.33h16M4 14.67h16M9.33 4v16M14.67 4v16" /> Snap to grid
      </button>
      {snap.grid && (
        <select value={snap.step} onChange={(e) => onSnap({ step: +e.target.value })} aria-label="Grid size">
          {STEPS.map((s) => <option key={s.n} value={s.n}>{s.label}</option>)}
        </select>
      )}
      <button type="button" className={snap.guides ? "on" : ""} aria-pressed={snap.guides} onClick={() => onSnap({ guides: !snap.guides })} title="Line things up with each other and the slide while you drag. Hold Ctrl or ⌘ to move freely.">
        <Svg d="M12 3v18M5 7h14v3H5zM8 14h8v3H8z" /> Align guides
      </button>
      <button type="button" className={several ? "on" : ""} aria-pressed={several} onClick={() => onSeveral(!several)} title="Pick several things, to line them up or move them together (or drag around them, or Shift-click)">
        <Svg d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8.5 12l2.5 2.5 4.5-5" /> Select several
      </button>
    </div>
  );
}

/** The grid and the lines while dragging, drawn at the screen's own size so they stay thin and sharp. */
export function SnapLines({ cv, scale, step, guides, marquee }: { cv: { w: number; h: number }; scale: number; step: number; guides: Guide[]; marquee: Box | null }) {
  const W = cv.w * scale, H = cv.h * scale;
  const px = (n: number, max: number) => Math.min(max - 0.5, Math.max(0.5, Math.round(n * scale) + 0.5));
  const count = (n: number) => (step ? Array.from({ length: Math.ceil(n / step) - 1 }, (_, i) => (i + 1) * step) : []);
  const path = (xs: number[], ys: number[]) => xs.map((x) => `M${px(x, W)} 0V${H}`).join("") + ys.map((y) => `M0 ${px(y, H)}H${W}`).join("");
  if (!step && !guides.length && !marquee) return null;
  return (
    <svg className="snap-lines" width={W} height={H} aria-hidden>
      {step > 0 && <path className="g-line" d={path(count(cv.w), count(cv.h))} />}
      {step > 0 && <path className="g-mid" d={path([cv.w / 2], [cv.h / 2])} />}
      {guides.map((g, i) => {
        const at = px(g.at, g.axis === "x" !== !!g.gap ? W : H), a = g.from * scale, b = g.to * scale;
        // an equal space: a short bar with ends, along the way it's measured
        if (g.gap) return <path key={i} className="g-gap" d={g.axis === "x" ? `M${a} ${at}H${b}M${a} ${at - 5}v10M${b} ${at - 5}v10` : `M${at} ${a}V${b}M${at - 5} ${a}h10M${at - 5} ${b}h10`} />;
        return <path key={i} className="g-guide" d={g.axis === "x" ? `M${at} ${a}V${b}` : `M${a} ${at}H${b}`} />;
      })}
      {marquee && <rect className="g-pick" x={marquee.x * scale} y={marquee.y * scale} width={marquee.w * scale} height={marquee.h * scale} />}
    </svg>
  );
}

const ALIGN: { how: AlignTo; label: string; d: string }[] = [
  { how: "left", label: "left", d: "M4 3v18M8 6h12v4H8zM8 14h7v4H8z" },
  { how: "center", label: "center", d: "M12 3v3M12 10v4M12 18v3M5 6h14v4H5zM8 14h8v4H8z" },
  { how: "right", label: "right", d: "M20 3v18M4 6h12v4H4zM9 14h7v4H9z" },
  { how: "top", label: "top", d: "M3 4h18M6 8h4v12H6zM14 8h4v7h-4z" },
  { how: "middle", label: "middle", d: "M3 12h3M10 12h4M18 12h3M6 5h4v14H6zM14 8h4v8h-4z" },
  { how: "bottom", label: "bottom", d: "M3 20h18M6 4h4v12H6zM14 9h4v7h-4z" },
];
const SPREAD: typeof ALIGN = [
  { how: "across", label: "Space evenly across", d: "M4 4v16M20 4v16M10 8h4v8h-4z" },
  { how: "down", label: "Space evenly down", d: "M4 4h16M4 20h16M8 10h8v4H8z" },
];
/** One thing lines up with the slide; several, with each other. */
export function AlignButtons({ count, onAlign }: { count: number; onAlign: (how: AlignTo) => void }) {
  return (
    <>
      {ALIGN.map((a) => { const say = `Align ${a.label}${count > 1 ? "" : " on the slide"}`; return <button key={a.how} type="button" className="ic" onClick={() => onAlign(a.how)} title={say} aria-label={say}><Svg d={a.d} /></button>; })}
      {count > 1 && SPREAD.map((a) => <button key={a.how} type="button" className="ic" disabled={count < 3} onClick={() => onAlign(a.how)} title={count < 3 ? `${a.label} (pick three or more)` : a.label} aria-label={a.label}><Svg d={a.d} /></button>)}
    </>
  );
}

/** The arrow keys, for an iPad without a keyboard. */
export function Nudge({ onNudge }: { onNudge: (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => void }) {
  return (
    <>
      {([["left", -1, 0, "M19 12H5M11 6l-6 6 6 6"], ["right", 1, 0, "M5 12h14M13 6l6 6-6 6"], ["up", 0, -1, "M12 19V5M6 11l6-6 6 6"], ["down", 0, 1, "M12 5v14M6 13l6 6 6-6"]] as const).map(([way, x, y, d]) => (
        <button key={way} type="button" className="ic" onClick={() => onNudge(x, y)} aria-label={`Move ${way} a little`} title={`Move ${way} a little`}><Svg d={d} /></button>
      ))}
    </>
  );
}
