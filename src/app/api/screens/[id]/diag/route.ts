import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { explain, tvLog } from "@/lib/diagnostics";
import { ONLINE_SECONDS } from "@/lib/queries";

/** GET ?days=7 — a TV's diagnostic log, its latest readings and the likely reason for its latest outage. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const s = await q1<{ id: string; name: string; location_id: string; app_version: string | null; device_info: any; serial: string | null; mac: string | null }>(
    "select id, name, location_id, app_version, device_info, serial, mac from screens where id = $1", [(await params).id]);
  if (!s) throw new HttpError(404, "Screen not found");
  const loc = await getLocationFor(u, s.location_id);
  const days = Math.min(30, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 7));
  const log = await tvLog(s.id, days);
  const online = !!log.lastSeen && Date.now() - new Date(log.lastSeen).getTime() < ONLINE_SECONDS * 1000;
  // the store's other TVs: online ones mean the store's internet works; all going at once means it doesn't
  const others = await q<{ online: boolean; together: boolean }>(
    `select last_seen_at > now() - interval '${ONLINE_SECONDS} seconds' as online,
            abs(extract(epoch from (last_seen_at - $2::timestamptz))) < 300 as together
       from screens where location_id = $1 and id <> $3 and token_hash is not null and last_seen_at is not null
        and coalesce(device_info->>'ua', '') not like '%BoardlySim%'`, [s.location_id, log.lastSeen ?? new Date().toISOString(), s.id]);
  const store = { others: others.length, othersOnline: others.filter((o) => o.online).length, wentTogether: others.filter((o) => !o.online && o.together).length };
  return json({ name: s.name, timezone: loc.timezone, appVersion: s.app_version, model: s.device_info?.model ?? null, serial: s.serial ?? null, mac: s.mac ?? null, online,
    ...log, why: explain(log.events, log.lastSeen, online, store) });
});
