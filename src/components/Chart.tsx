"use client";
import { useEffect, useRef, useState } from "react";

type Unit = "bytes" | "percent" | "ms" | "count";
export interface ChartPoint {
  /** a day (2026-12-28) or a moment (ISO) */
  at: string;
  /** one number per series; null: not measured then */
  values: (number | null)[];
}

const trim = (n: number, d: number) => n.toFixed(d).replace(/\.0+$|(\.\d*?)0+$/, "$1");
function show(n: number, u: Unit) {
  if (u === "percent") return `${n > 0 && n < 1 ? trim(n, 1) : Math.round(n)}%`;
  if (u === "ms") return n >= 1000 ? `${trim(n / 1000, 1)} s` : `${Math.round(n)} ms`;
  if (u === "count") return Math.round(n).toLocaleString("en-US");
  if (n >= 1073741824) return `${trim(n / 1073741824, 2)} GB`;
  if (n >= 1048576) return `${trim(n / 1048576, n >= 10485760 ? 0 : 1)} MB`;
  return n >= 1024 ? `${Math.round(n / 1024)} KB` : `${Math.round(n)} B`;
}
/** The top of the scale: a round number at or over the largest value, that also halves to a round one. */
function top(max: number, u: Unit) {
  if (max <= 0) return u === "bytes" ? 1048576 : u === "percent" ? 100 : 10;
  const base = u === "bytes" ? 1024 ** Math.floor(Math.log(max) / Math.log(1024)) : 1;
  const n = max / base, p = 10 ** Math.floor(Math.log10(n));
  return ([1, 2, 4, 6, 8, 10].find((k) => k * p >= n) ?? 10) * p * base;
}
const isDay = (at: string) => at.length === 10;
const when = (at: string, long = false) => isDay(at)
  ? new Date(at).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(long ? { weekday: "short" } : {}) })
  : new Date(at).toLocaleString("en-US", long ? { weekday: "short", hour: "numeric" } : { weekday: "short", hour: "numeric" });

/**
 * One chart: columns for amounts per day (stacked when there are two series), a line for a level over time. Point at
 * it, or use the arrow keys, for the numbers; "Show as a table" has them all.
 */
export function Chart({ title, sub, value, kind, unit, points, series, max }: {
  title: string; sub?: string;
  /** the number this chart is about, said in words above it */
  value?: string;
  kind: "columns" | "line"; unit: Unit; points: ChartPoint[]; series: string[];
  /** the top of the scale, when there's a limit to compare with */
  max?: number;
}) {
  const [on, setOn] = useState<number | null>(null);
  // hours are shown in the viewer's own time, which only the browser knows
  const [here, setHere] = useState(false);
  useEffect(() => setHere(true), []);
  const plot = useRef<HTMLDivElement>(null);
  const n = points.length;
  const sum = (p: ChartPoint) => p.values.reduce<number>((t, v) => t + (v ?? 0), 0);
  const peak = Math.max(0, ...points.map((p) => (kind === "columns" ? sum(p) : Math.max(...p.values.map((v) => v ?? 0)))));
  const high = Math.max(max ?? 0, max && peak <= max ? 0 : top(peak, unit));
  const x = (i: number) => (n < 2 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - (v / high) * 100;
  // the line, broken where nothing was measured
  const runs: number[][] = [];
  if (kind === "line") points.forEach((p, i) => { if (p.values[0] == null) return; const last = runs[runs.length - 1]; if (last && last[last.length - 1] === i - 1) last.push(i); else runs.push([i]); });
  const path = (r: number[]) => r.map((i, k) => `${k ? "L" : "M"}${x(i)} ${y(points[i].values[0]!)}`).join("");
  const pick = (clientX: number) => {
    const r = plot.current?.getBoundingClientRect();
    if (!r || !n) return;
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setOn(kind === "columns" ? Math.min(n - 1, Math.floor(f * n)) : Math.round(f * (n - 1)));
  };
  const p = on != null ? points[on] : null;
  const left = on == null ? 0 : kind === "columns" ? ((on + 0.5) / n) * 100 : x(on);
  const ticks = n < 2 ? [0] : [0, Math.floor((n - 1) / 2), n - 1];
  return (
    <figure className="chart">
      <figcaption>
        <b>{title}</b>{value && <span className="chart-value">{value}</span>}
        {sub && <small>{sub}</small>}
        {series.length > 1 && <span className="chart-legend">{series.map((s, i) => <span key={s}><i className={`s${i + 1}`} />{s}</span>)}</span>}
      </figcaption>
      {n === 0 || peak === 0 ? <p className="muted chart-none">Nothing measured yet. This fills in by itself.</p> : (<>
        <div className="chart-box">
          <div className="chart-y" aria-hidden><span>{show(high, unit)}</span><span>{show(high / 2, unit)}</span><span>0</span></div>
          <div className="chart-plot" ref={plot} tabIndex={0} role="group" aria-label={`${title}. ${value ?? ""} Use the left and right arrow keys to read it.`}
            onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOn(null); }}
            onBlur={() => setOn(null)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (d) { e.preventDefault(); setOn((v) => (v == null ? n - 1 : Math.min(n - 1, Math.max(0, v + d)))); } else if (e.key === "Escape") setOn(null);
            }}>
            <i className="grid" style={{ top: 0 }} /><i className="grid" style={{ top: "50%" }} /><i className="grid base" style={{ top: "100%" }} />
            {kind === "columns" ? (
              <div className="cols">{points.map((q, i) => (
                <div key={q.at} className={on === i ? "on" : undefined}>
                  <span style={{ height: `${(sum(q) / high) * 100}%` }}>
                    {q.values.map((v, k) => (v ? <i key={k} className={`s${k + 1}`} style={{ flexGrow: v }} /> : null)).reverse()}
                  </span>
                </div>))}</div>
            ) : (<>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                {runs.map((r) => r.length > 1 && <path key={`a${r[0]}`} className="wash" d={`${path(r)}L${x(r[r.length - 1])} 100L${x(r[0])} 100Z`} />)}
                {runs.map((r) => <path key={r[0]} className="line" d={r.length > 1 ? path(r) : `${path(r)}l0 0`} />)}
              </svg>
              {n === 1 && !p && points[0].values[0] != null && <i className="dot" style={{ left: "50%", top: `${y(points[0].values[0])}%` }} />}
              {p && p.values[0] != null && <><i className="cross" style={{ left: `${left}%` }} /><i className="dot" style={{ left: `${left}%`, top: `${y(p.values[0])}%` }} /></>}
            </>)}
            {p && (
              <div className={`chart-tip${left > 50 ? " before" : ""}`} style={{ left: `${left}%` }} role="status">
                <small>{when(p.at, true)}</small>
                {series.map((s, i) => <span key={s}>{series.length > 1 && <i className={`s${i + 1}`} />}<b>{p.values[i] == null ? "Not measured" : show(p.values[i]!, unit)}</b> {series.length > 1 && s}</span>)}
              </div>
            )}
          </div>
        </div>
        <div className={`chart-x${n < 2 ? " one" : ""}`} aria-hidden>{ticks.map((i, k) => <span key={k}>{here || isDay(points[i].at) ? when(points[i].at) : ""}</span>)}</div>
        <details className="chart-table"><summary>Show as a table</summary>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{isDay(points[0].at) ? "Day" : "Hour"}</th>{series.map((s) => <th key={s} className="num">{s}</th>)}</tr></thead>
            <tbody>{[...points].reverse().map((q) => <tr key={q.at}><td>{here || isDay(q.at) ? when(q.at, true) : ""}</td>{q.values.map((v, i) => <td key={i} className="num">{v == null ? "—" : show(v, unit)}</td>)}</tr>)}</tbody>
          </table></div>
        </details>
      </>)}
    </figure>
  );
}
