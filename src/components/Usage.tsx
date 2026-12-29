import { fileSize as small } from "@/lib/media";
import { WARN_PCT, type Meter } from "@/lib/usage";

/** Sizes up to a few hundred MB as MB, bigger ones in GB (5 GB rather than 5120 MB). */
const fileSize = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(n >= 10 * 1073741824 ? 0 : 2).replace(/\.0+$|(\.\d*?)0+$/, "$1")} GB` : small(n));
const pctText = (p: number) => (p < 1 && p > 0 ? "<1%" : `${Math.round(p)}%`);
const monthName = () => new Date().toLocaleString("en-US", { month: "long", timeZone: "UTC" });

/** The banner at the top of the dashboard while something is at 80% or more of what the plan includes. */
export function UsageBanner({ meters }: { meters: Meter[] }) {
  const hot = meters.filter((m) => m.level !== "ok");
  if (hot.length === 0) return null;
  const over = hot.some((m) => m.level === "over");
  return (
    <div className={`usage-banner ${over ? "over" : ""}`} role="alert">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" />
      </svg>
      <div>
        <b>{over ? "Boardly has used up part of its plan" : "Boardly is close to its plan's limit"}</b>
        <ul>
          {hot.map((m) => (
            <li key={m.key}>
              {m.label}: <b>{fileSize(m.used)}</b> of {fileSize(m.limit)} ({pctText(m.pct)}).{" "}
              <span>{advice(m)}</span>
            </li>
          ))}
        </ul>
        <a className="link small" href={`/admin/analytics/${hot[0].key === "render" ? "render" : "supabase"}`}>See usage</a>
      </div>
    </div>
  );
}

function advice(m: Meter) {
  if (m.key === "render") return m.level === "over"
    ? "Render may suspend a free service until the month ends, or bill extra on a paid plan. Upgrade the Render workspace or wait for the 1st."
    : "Fewer and shorter videos, and TVs that keep their files, use less. Upgrading the Render workspace adds more.";
  if (m.key === "supabase") return m.level === "over"
    ? "Supabase may slow or pause the database until the month ends. Upgrade the Supabase plan."
    : "Upgrading the Supabase plan adds more.";
  return m.level === "over"
    ? "New uploads won't fit. Delete unused files under each franchise's Files, or upgrade the Supabase plan."
    : "Delete unused files under each franchise's Files, or upgrade the Supabase plan.";
}

/** One of the plan's limits as a bar: what's used this month, and where the month ends at this pace. */
export function UsageMeter({ m }: { m: Meter }) {
  return (
    <div className={`usage-row ${m.level}`}>
      <div className="usage-top">
        <span className="usage-label">{m.key === "database" ? m.label : `${m.label} in ${monthName()}`}</span>
        <span className="usage-num"><b>{fileSize(m.used)}</b> <span className="muted">of {fileSize(m.limit)}</span></span>
      </div>
      <div className="usage-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, m.pct))}
        aria-label={`${m.label}: ${pctText(m.pct)} used`}>
        <i style={{ width: `${Math.min(100, Math.max(m.used > 0 ? 0.6 : 0, m.pct))}%` }} />
        <span className="usage-tick" style={{ left: `${WARN_PCT}%` }} aria-hidden />
      </div>
      <div className="usage-foot">
        <span className={`usage-state ${m.level}`}>
          {m.level === "ok" ? "" : m.level === "warn" ? "⚠ Over 80% · " : "⚠ Used up · "}{pctText(m.pct)} used
        </span>
        <span className="muted">
          {m.monthEnd != null
            ? `At this pace, about ${fileSize(m.monthEnd)} by the month's end${m.monthEnd > m.limit && m.level === "ok" ? " (more than the plan includes)" : ""}`
            : m.key === "database" ? m.what : "Nothing counted yet this week"}
        </span>
      </div>
    </div>
  );
}
