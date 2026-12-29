import { q, q1 } from "./db";
import { locationScope, type User } from "./auth";
import { ONLINE_SECONDS } from "./queries";
import { latestTvApp } from "./tv-app";
import { updateStatus, type ScreenUpdateState } from "./tv-updates";

export interface TvRow {
  id: string; name: string; location_id: string; store: string; org_name: string; address: string; timezone: string;
  online: boolean; last_seen_at: string | null; alerted: boolean;
  serial: string | null; mac: string | null; hw_source: string | null; model: string; app: string;
}

/** "onn. 4K Streaming Box" from a TV's user agent. */
const uaModel = (ua: string) => /;\s*([^;()]+?)\s+Build\//.exec(ua)?.[1]?.trim() ?? "";

/** Every connected TV (not simulated) in the stores the user may see (optionally one franchise's), offline ones first. */
export async function listTvs(u: User, orgId?: string): Promise<TvRow[]> {
  const scope = locationScope(u, "l", 1);
  const params = [...scope.params];
  if (orgId) params.push(orgId);
  const rows = await q<any>(
    `select s.id, s.name, s.location_id, l.name as store, o.name as org_name, l.timezone,
            concat_ws(', ', nullif(l.address, ''), nullif(l.city, ''), nullif(trim(concat_ws(' ', nullif(l.state, ''), nullif(l.zip, ''))), '')) as address,
            coalesce(s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds', false) as online, s.last_seen_at,
            s.offline_alert_at is not null as alerted, s.serial, s.mac, s.hw_source,
            coalesce(s.vitals->>'model', s.device_info->>'model', '') as model, coalesce(s.device_info->>'ua', '') as ua,
            coalesce(nullif(s.vitals->>'app', ''), nullif(s.app_version, ''), '') as app
       from screens s
       join locations l on l.id = s.location_id
       join organizations o on o.id = l.org_id
      where s.token_hash is not null and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%' and ${scope.where}${orgId ? ` and l.org_id = $${params.length}` : ""}
      order by 8, s.last_seen_at nulls first, o.name, l.name, s.name`,
    params);
  return rows.map(({ ua, ...r }) => ({ ...r, model: r.model || uaModel(ua),
    last_seen_at: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null }));
}

/** How many of a franchise's TVs can't take the newest Boardly app until someone presses OK on the remote. */
export async function tvsNeedingOk(orgId: string): Promise<number> {
  const latest = latestTvApp()?.versionCode ?? null;
  const on = (await q1<{ auto: boolean }>("select tv_auto_update as auto from organizations where id = $1", [orgId]))?.auto ?? true;
  const rows = await q<ScreenUpdateState>(
    `select s.app_code, s.app_version, s.app_silent, s.auto_update_at, s.auto_update_code, s.auto_update_note, s.vitals->>'android' as android
       from screens s join locations l on l.id = s.location_id
      where l.org_id = $1 and s.token_hash is not null and coalesce(s.device_info->>'ua', '') not like '%BoardlySim%'`, [orgId]);
  return rows.filter((r) => updateStatus(r, latest, on).kind === "needs-ok").length;
}
