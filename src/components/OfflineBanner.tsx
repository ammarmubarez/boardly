import Link from "next/link";
import { openAlerts, safeZone } from "@/lib/alerts";

/**
 * The red banner on the dashboard while a TV that went offline during opening hours is still offline (the same TVs
 * the alert emails were about). Nothing shows when they're all back.
 */
export async function OfflineBanner({ scope, links = true }: { scope: Parameters<typeof openAlerts>[0]; links?: boolean }) {
  const tvs = await openAlerts(scope);
  if (tvs.length === 0) return null;
  const since = (t: (typeof tvs)[number]) => {
    const d = new Date(t.last_seen_at);
    const today = d.toDateString() === new Date().toDateString();
    return d.toLocaleString("en-US", { ...(today ? {} : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit", timeZone: safeZone(t.timezone) });
  };
  const stores = new Set(tvs.map((t) => t.location_id)).size;
  return (
    <div className="offline-banner" role="alert">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" />
      </svg>
      <div>
        <b>{tvs.length === 1 ? "A TV is offline" : `${tvs.length} TVs are offline`}{stores > 1 ? ` at ${stores} stores` : ""}</b>
        <span className="muted"> · it went off while the store was open. Check that it&apos;s switched on and the store&apos;s internet works.</span>
        <ul>
          {tvs.slice(0, 8).map((t) => (
            <li key={t.id}>
              {links ? <Link href={`/admin/locations/${t.location_id}`}>{t.store}</Link> : t.store} · {t.name} <span className="muted">· offline since {since(t)}</span>
            </li>
          ))}
          {tvs.length > 8 && <li className="muted">and {tvs.length - 8} more</li>}
        </ul>
        {links && <Link className="link small" href="/admin/tvs">See every offline TV, with its address and diagnostic log</Link>}
      </div>
    </div>
  );
}
