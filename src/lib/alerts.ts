import { logTv } from "./diagnostics";
import { q, q1 } from "./db";
import { emailReady, sendEmail, simpleHtml } from "./email";
import { hoursOf, openNow } from "./store-hours";

/**
 * Offline alerts. Every minute (src/instrumentation.ts) Boardly looks for TVs that stopped checking in while their
 * store is open. Once one has been offline for the franchise's offline_alert_minutes (counting only the time the store
 * was open, so TVs switched on a few minutes after opening don't count), the franchise's owners and that store's
 * managers get one email per store, and the dashboard shows it. When the TV checks in again, a second email says it's
 * back. One alert per outage: a TV that stays off overnight isn't alerted again in the morning.
 */

/** The dashboard's address for links in emails: BOARDLY_PUBLIC_URL, or the address Render gives the service. */
export const siteUrl = () => (process.env.BOARDLY_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/+$/, "");
export const ALERT_MINUTES = [5, 10, 15, 30, 60];

const time = (d: Date | string, tz: string) =>
  new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: safeZone(tz) });

/** Who hears about a store's TVs: its franchise's owners and its managers, unless they turned the emails off. */
export async function alertRecipients(orgId: string, locationId: string): Promise<string[]> {
  const rows = await q<{ email: string }>(
    `select email from users where alert_emails
        and ((role = 'org_owner' and org_id = $1) or (role = 'location_manager' and location_id = $2))`, [orgId, locationId]);
  return rows.map((r) => r.email);
}

interface Candidate {
  id: string; name: string; last_seen_at: string; location_id: string; store: string; timezone: string; open_hours: unknown;
  org_id: string; franchise: string; minutes: number;
}

/** Find TVs that have now been offline long enough while their store is open; alert each once. Returns them. */
export async function checkOfflineAlerts(now = new Date()) {
  const rows = await q<Candidate>(
    `select s.id, s.name, s.last_seen_at, s.location_id, l.name as store, l.timezone, l.open_hours,
            o.id as org_id, o.name as franchise, o.offline_alert_minutes as minutes
       from screens s join locations l on l.id = s.location_id join organizations o on o.id = l.org_id
      where o.offline_alerts and s.token_hash is not null and s.offline_alert_at is null and s.last_seen_at is not null
        and s.last_seen_at < $1::timestamptz - make_interval(mins => o.offline_alert_minutes::int)
        and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%'`, [now.toISOString()]);
  const due: Candidate[] = [];
  for (const r of rows) {
    const { open, openFor } = openNow(hoursOf(r.open_hours), safeZone(r.timezone), now);
    if (!open) continue;
    const offFor = Math.floor((now.getTime() - new Date(r.last_seen_at).getTime()) / 60_000);
    if (Math.min(offFor, openFor) < r.minutes) continue;
    // claim it, so two servers (or two runs) never alert the same outage twice
    // (and only if it still hasn't checked in since)
    const won = await q1("update screens set offline_alert_at = $3 where id = $1 and offline_alert_at is null and last_seen_at <= $2 returning id",
      [r.id, new Date(now.getTime() - r.minutes * 60_000).toISOString(), now.toISOString()]);
    if (won) due.push(r);
  }
  // one email per store
  const byStore = new Map<string, Candidate[]>();
  for (const r of due) byStore.set(r.location_id, [...(byStore.get(r.location_id) ?? []), r]);
  for (const [locationId, tvs] of byStore) {
    const first = tvs[0];
    const to = await alertRecipients(first.org_id, locationId);
    const names = tvs.map((t) => `${t.name} (offline since ${time(t.last_seen_at, first.timezone)})`);
    const one = tvs.length === 1;
    const subject = one ? `${first.store}: “${first.name}” is offline` : `${first.store}: ${tvs.length} TVs are offline`;
    const url = siteUrl() ? `${siteUrl()}/admin/locations/${locationId}` : "";
    const lines = [
      `${one ? "This TV has" : "These TVs have"} stopped checking in with Boardly while ${first.store} is open:`,
      ...names,
      "It may have been switched off or unplugged, or the store's internet may be down. A TV that has lost the internet keeps showing its last menu; one that's switched off shows nothing.",
      "We'll email again when it's back.",
    ];
    const sent = to.length ? await sendEmail(to, subject, `${lines.join("\n\n")}${url ? `\n\nOpen the store in Boardly: ${url}` : ""}`,
      simpleHtml(subject, lines, url ? { text: "Open the store in Boardly", url } : undefined)).catch(() => 0) : 0;
    for (const t of tvs) {
      await q("insert into offline_alerts (screen_id, location_id, offline_since, alerted_at, emailed) values ($1, $2, $3, $4, $5)",
        [t.id, locationId, t.last_seen_at, now.toISOString(), sent]);
      await logTv(t.id, "alert", sent ? `Emailed ${sent} ${sent === 1 ? "person" : "people"}` : "Shown on the dashboard (no emails sent)");
    }
  }
  return due.map((d) => ({ id: d.id, name: d.name, store: d.store }));
}

/**
 * A TV checked in again. If its outage was alerted, close the alert and email that it's back (not awaited by the
 * TV's check-in).
 */
export async function screenBack(screenId: string) {
  const r = await q1<{ name: string; location_id: string; store: string; timezone: string; org_id: string; offline_since: string | null; emailed: number | null }>(
    `with cleared as (update screens set offline_alert_at = null where id = $1 and offline_alert_at is not null returning id, name, location_id)
     select c.name, c.location_id, l.name as store, l.timezone, l.org_id, a.offline_since, a.emailed
       from cleared c join locations l on l.id = c.location_id
       left join lateral (select offline_since, emailed from offline_alerts where screen_id = c.id and back_at is null order by alerted_at desc limit 1) a on true`,
    [screenId]);
  if (!r) return;
  await q("update offline_alerts set back_at = now() where screen_id = $1 and back_at is null", [screenId]);
  if (!r.emailed) return; // nobody was told it went off, so nobody needs telling it's back
  const subject = `${r.store}: “${r.name}” is back online`;
  const lines = [`“${r.name}” at ${r.store} is checking in with Boardly again${r.offline_since ? ` (it was offline from ${time(r.offline_since, r.timezone)})` : ""}.`];
  const to = await alertRecipients(r.org_id, r.location_id);
  if (to.length) await sendEmail(to, subject, lines.join("\n\n"), simpleHtml(subject, lines)).catch(() => 0);
}

/** TVs offline right now that have been alerted, for the dashboard's banner. */
export async function openAlerts(scope: { orgId?: string; locationId?: string; locationIds?: string[] }) {
  const where = scope.locationId ? "l.id = $1" : scope.orgId ? "l.org_id = $1" : scope.locationIds ? "l.id = any($1::uuid[])" : "true";
  const arg = scope.locationId ?? scope.orgId ?? scope.locationIds;
  return q<{ id: string; name: string; location_id: string; store: string; timezone: string; last_seen_at: string }>(
    `select s.id, s.name, s.location_id, l.name as store, l.timezone, s.last_seen_at
       from screens s join locations l on l.id = s.location_id
      where s.offline_alert_at is not null and s.token_hash is not null and ${where}
      order by l.name, s.name`, arg === undefined ? [] : [arg]);
}

/** The franchise's alert settings, and whether emails can go out at all. */
export async function alertSettings(orgId: string) {
  const o = await q1<{ on: boolean; minutes: number }>("select offline_alerts as on, offline_alert_minutes as minutes from organizations where id = $1", [orgId]);
  return { on: o?.on ?? true, minutes: o?.minutes ?? 10, email: emailReady() };
}

export function safeZone(tz: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return "America/New_York"; }
}
