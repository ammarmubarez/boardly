import { q } from "./db";
import { openMinutesBetween, type OpenHours } from "./store-hours";

/**
 * Proof-of-Play & Uptime SLA Scorecard (#7).
 * Computes each store's 30-day TV uptime percentage during its opening hours
 * from `screens` and `screen_outages`.
 */
export interface StoreUptime {
  locationId: string;
  storeName: string;
  orgId: string;
  screens: number;
  onlineNow: number;
  outages: number;
  downtimeMinutes: number;
  openMinutes: number;
  uptimePct: number;
  grade: "A+" | "A" | "B" | "C" | "D";
}

function gradeOf(pct: number): StoreUptime["grade"] {
  if (pct >= 99.5) return "A+";
  if (pct >= 98) return "A";
  if (pct >= 95) return "B";
  if (pct >= 90) return "C";
  return "D";
}

export async function uptimeScorecard(orgId?: string, days = 30): Promise<StoreUptime[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const now = new Date();
  const where = orgId ? "where l.org_id = $1" : "";
  const params = orgId ? [orgId] : [];

  const [locs, outages] = await Promise.all([
    q<{ id: string; org_id: string; name: string; timezone: string; open_hours: OpenHours | null; screens: number; online_now: number }>(
      `select l.id, l.org_id, l.name, l.timezone, l.open_hours,
              (select count(*)::int from screens s where s.location_id = l.id and s.token_hash is not null
                 and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%') as screens,
              (select count(*)::int from screens s where s.location_id = l.id and s.token_hash is not null
                 and s.last_seen_at > now() - interval '2 minutes'
                 and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%') as online_now
         from locations l ${where} order by l.name`,
      params,
    ),
    q<{ location_id: string; started_at: string; ended_at: string }>(
      `select o.location_id, o.started_at, o.ended_at
         from screen_outages o
         join locations l on l.id = o.location_id
        where o.ended_at >= $1 ${orgId ? "and l.org_id = $2" : ""}`,
      orgId ? [since.toISOString(), orgId] : [since.toISOString()],
    ),
  ]);

  const byLoc = new Map<string, { started_at: string; ended_at: string }[]>();
  for (const o of outages) {
    let arr = byLoc.get(o.location_id);
    if (!arr) { arr = []; byLoc.set(o.location_id, arr); }
    arr.push(o);
  }

  return locs.map((l) => {
    const storeOutages = byLoc.get(l.id) ?? [];
    const totalOpenOneScreen = Math.max(1, openMinutesBetween(since, now, l.timezone, l.open_hours));
    const totalOpen = totalOpenOneScreen * Math.max(1, l.screens);
    let down = 0;
    for (const o of storeOutages) {
      const a = new Date(Math.max(since.getTime(), new Date(o.started_at).getTime()));
      const b = new Date(Math.min(now.getTime(), new Date(o.ended_at).getTime()));
      if (b > a) down += openMinutesBetween(a, b, l.timezone, l.open_hours);
    }
    const pct = l.screens === 0 ? 100 : Math.max(0, Math.min(100, Number((((totalOpen - down) / totalOpen) * 100).toFixed(2))));
    return {
      locationId: l.id,
      storeName: l.name,
      orgId: l.org_id,
      screens: l.screens,
      onlineNow: l.online_now,
      outages: storeOutages.length,
      downtimeMinutes: Math.round(down),
      openMinutes: Math.round(totalOpen),
      uptimePct: pct,
      grade: gradeOf(pct),
    };
  }).sort((a, b) => a.uptimePct - b.uptimePct);
}
