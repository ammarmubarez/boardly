import { route, json } from "@/lib/api";
import { q1, q } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { asStore } from "@/lib/prices";
import { moveTo } from "@/lib/cloud";
import { PLAYER_VERSION } from "@/lib/player-version";
import { appVersionOf, OUTAGE_MIN_MS, recordGap } from "@/lib/device";
import { logTv, minutesText } from "@/lib/diagnostics";
import { latestTvApp, rushingTvApp } from "@/lib/tv-app";
import { shouldAutoUpdate } from "@/lib/tv-updates";
import { screenBack } from "@/lib/alerts";
import { slideStartMs, staggerStart } from "@/lib/design";
import { applyBestSellers, getBestSellers } from "@/lib/best-sellers";

/**
 * The TV polls this every ~30s. It doubles as the heartbeat (updates last_seen_at).
 * `?etag=` lets the TV skip re-downloading a design it already has.
 * 401 means the screen was removed in the dashboard -> the TV returns to the "enter code" screen.
 */
export const GET = route(async (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) throw new HttpError(401, "Missing device token");

  const row = await q1<any>(
    `select s.id as screen_id, s.name as screen_name, s.last_seen_at, s.app_version, s.offline_alert_at, s.rotation, s.span_part, s.calibration, s.app_code, s.app_silent, s.auto_update_at, s.auto_update_code, s.auto_update_note,
            l.timezone, coalesce(l.tv_update_from, o.tv_update_from) as update_from, coalesce(l.tv_update_to, o.tv_update_to) as update_to, o.tv_auto_update,
            coalesce(s.device_info->>'ua', '') like '%BoardlySim%' as simulated, l.name as location_name, l.id as location_id,
            m.id as menu_id, m.version, m.design->>'playback' as playback, coalesce((m.design->'screen'->>'across')::int, 1) as across,
            (select coalesce(sum((x->>'duration')::numeric), 0) from jsonb_array_elements(m.design->'slides') x) as cycle,
            case when m.design->>'playback' = 'staggered' then
              (select jsonb_agg(jsonb_build_object('id', x->>'id', 'duration', (x->>'duration')::numeric)) from jsonb_array_elements(m.design->'slides') x) end as slide_list,
            case when m.design->>'playback' = 'staggered' then m.design->'starts' end as starts,
            case when s.identify_until > now() then (extract(epoch from s.identify_until) * 1000)::bigint::text end as identify_id,
            case when s.update_requested_at > now() - interval '10 minutes' then (extract(epoch from s.update_requested_at) * 1000)::bigint::text end as update_id,
            case when s.restart_requested_at > now() - interval '2 minutes' then (extract(epoch from s.restart_requested_at) * 1000)::bigint::text end as restart_id,
            case when s.snapshot_requested_at > now() - interval '2 minutes' then (extract(epoch from s.snapshot_requested_at) * 1000)::bigint::text end as snapshot_id
       from screens s
       join locations l on l.id = s.location_id
       join organizations o on o.id = l.org_id
       left join menus m on m.id = coalesce(s.menu_id, l.default_menu_id)
      where s.token_hash = $1`,
    [sha256(token)],
  );
  if (!row) throw new HttpError(401, "Unknown device");

  // a long gap since the last check-in: the TV was offline or switched off (reported on the Analytics page, not the TV)
  const sp = new URL(req.url).searchParams;
  // (not for the TV simulator: closing its page isn't an outage)
  if (!row.simulated) await recordGap({ id: row.screen_id, location_id: row.location_id, last_seen_at: row.last_seen_at }, Number(sp.get("offlineSince")) || null)
    .catch((e) => console.error("[outage]", e));
  // the TV's diagnostic log: the gap in check-ins, and a new app version
  if (!row.simulated && row.last_seen_at && Date.now() - new Date(row.last_seen_at).getTime() >= OUTAGE_MIN_MS) {
    const gap = Date.now() - new Date(row.last_seen_at).getTime();
    const since = Number(sp.get("offlineSince"));
    const unreachable = since && since > new Date(row.last_seen_at).getTime() ? Date.now() - since : 0;
    // the menu page notes when it can't reach Boardly; a gap it didn't note is a time it wasn't running at all
    await logTv(row.screen_id, "offline", `for ${minutesText(gap)}${unreachable >= OUTAGE_MIN_MS
      ? gap - unreachable >= OUTAGE_MIN_MS
        ? ` (the menu wasn't running for ${minutesText(gap - unreachable)}, then the TV was on but couldn't reach Boardly for ${minutesText(unreachable)})`
        : " (the TV was on but couldn't reach Boardly)"
      : " (the menu wasn't running: the TV was off, in standby or unplugged, or the app was closed)"}`,
      new Date(row.last_seen_at));
  }
  const app = appVersionOf(req);
  if (app && row.app_code && app.code !== row.app_code) await logTv(row.screen_id, "app_version", `${row.app_version ?? "?"} → ${app.name}`);
  if (app && (app.code !== row.app_code || app.silent !== row.app_silent)) {
    await q("update screens set last_seen_at = now(), app_code = $2, app_version = $3, app_silent = $4 where id = $1", [row.screen_id, app.code, app.name, app.silent]);
  } else {
    await q("update screens set last_seen_at = now() where id = $1", [row.screen_id]);
  }

  // it was alerted as offline: close the alert and tell people it's back (without making the TV wait)
  if (row.offline_alert_at) screenBack(row.screen_id).catch((e) => console.error("[alerts]", e));

  // the store's quiet hours and a newer TV app: tell this TV to update itself, quietly (see tv-updates.ts)
  const latest = latestTvApp();
  let autoUpdate: number | null = null;
  const due = { on: row.tv_auto_update, latest: latest?.versionCode ?? null, timeZone: row.timezone, from: row.update_from, to: row.update_to, now: new Date(),
    screen: { app_code: app?.code ?? 0, app_silent: !!app?.silent, auto_update_at: row.auto_update_at, auto_update_code: row.auto_update_code, auto_update_note: row.auto_update_note } };
  const quietHours = shouldAutoUpdate(due);
  if (latest && (quietHours || shouldAutoUpdate({ ...due, rush: rushingTvApp() }))) {
    // sent out during the day: one TV of a store at a time, the next only once the one before is back on the new app
    const told = await q(
      `update screens set auto_update_at = now(), auto_update_code = $2, auto_update_note = case when auto_update_code = $2 then auto_update_note end
        where id = $1 and ($3 or not exists (select 1 from screens o where o.location_id = $4 and o.id <> $1 and o.auto_update_code = $2 and o.app_code < $2))
        returning id`,
      [row.screen_id, latest.versionCode, quietHours, row.location_id]);
    if (told.length) autoUpdate = latest.versionCode;
  }

  // this store's own prices for a franchise-wide menu, what its register no longer sells, and its Clover Best Sellers
  const [overrides, bestSellers] = row.menu_id
    ? await Promise.all([
        q<{ key: string; price: string | null }>(
          `select key, price from price_overrides where location_id = $1 and menu_id = $2
            union all select key, null from pos_off where location_id = $1 and hidden order by 1, 2`,
          [row.location_id, row.menu_id],
        ),
        getBestSellers(row.location_id).catch(() => []),
      ])
    : [[], []];
  const priceTag = overrides.length ? ":" + sha256(JSON.stringify(overrides)).slice(0, 12) : "";
  const bestTag = bestSellers.length ? ":b" + sha256(JSON.stringify(bestSellers.map((b) => [b.category, b.item_name]))).slice(0, 8) : "";
  const etag = row.menu_id ? `${row.menu_id}:${row.version}${priceTag}${bestTag}` : "none";
  // "Out of sync": each TV starts with the scene chosen for it in the editor, or the store's TVs on this menu are
  // spread evenly over its scenes (in the order of their names)
  let offset = 0;
  if (row.menu_id && row.playback === "staggered" && Number(row.across) === 1 && Number(row.cycle) > 0 && Array.isArray(row.slide_list)) {
    const peers = await q<{ id: string }>(
      `select s.id from screens s join locations l on l.id = s.location_id
        where s.location_id = $1 and coalesce(s.menu_id, l.default_menu_id) = $2
        order by lower(s.name), s.created_at, s.id`, [row.location_id, row.menu_id]);
    const i = staggerStart(row.slide_list, row.starts ?? undefined, peers.map((p) => p.id), row.screen_id);
    offset = slideStartMs(row.slide_list, i);
  }
  const base = { offset, screenName: row.screen_name, locationName: row.location_name, etag, identifyId: row.identify_id ?? null, updateId: row.update_id && behind(app?.code ?? row.app_code) ? row.update_id : null, autoUpdate, restartId: row.restart_id ?? null, snapshotId: row.snapshot_id ?? null,
    rotation: row.rotation ?? 0, part: row.span_part ?? null, calibration: row.calibration ?? {}, moveTo: moveTo(req),
    // the TV keeps its shines on this clock, and reloads when its player page is older than this server
    now: Date.now(), player: PLAYER_VERSION };
  if (sp.get("etag") === etag) return json({ ...base, unchanged: true });
  // the menu itself is read only when the TV doesn't have this version yet (it is most of what a check-in reads)
  const menu = row.menu_id ? await q1<{ design: any }>("select design from menus where id = $1", [row.menu_id]) : null;
  let design = menu?.design && overrides.length ? asStore(menu.design, overrides) : menu?.design;
  if (design && bestSellers.length) design = applyBestSellers(design, bestSellers);
  return json({ ...base, design: design ?? null });
});

/** Whether a TV with this app version has a newer one to get ("Update the TV app" is only passed on then). */
function behind(code: number) {
  const latest = latestTvApp();
  return !!latest && code > 0 && code < latest.versionCode;
}
