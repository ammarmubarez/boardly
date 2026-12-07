import { DB_EGRESS_LIMIT_GB, DB_LIMIT_MB, flushReads, q, q1 } from "./db";
import { serverAi } from "./ai-config";
import { creditFor } from "./ai-credits";
import { ONLINE_SECONDS } from "./queries";
import { latestTvApp } from "./tv-app";
import { PLAYER_VERSION } from "./player-version";

/**
 * Everything the Boardly operator needs on one page (platform admins only): how every store's TVs are doing, outages,
 * which TVs need the new app, what each store's AI assistant uses and costs, and the platform itself.
 */
export async function analytics() {
  // TVs in the TV simulator (/admin/simulator) aren't real: they're left out of every count here
  const real = (a = "s") => `coalesce(${a}.device_info->>'ua', '') not like '%BoardlySim%'`;
  const online = `s.token_hash is not null and ${real()} and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds'`;
  const totals = (await q1<any>(
    `select (select count(*) from organizations)::int as franchises,
            (select count(*) from locations)::int as stores,
            (select count(*) from screens s where s.token_hash is not null and ${real()})::int as tvs,
            (select count(*) from screens s where ${online})::int as online,
            (select count(*) from screens where token_hash is null)::int as unpaired,
            (select count(*) from menus)::int as menus,
            (select count(*) from users)::int as logins,
            (select count(*) from activity where created_at > now() - interval '7 days')::int as changes7`))!;

  const offline = await q<{ id: string; name: string; store: string; store_id: string; franchise: string; last_seen_at: string | null }>(
    `select s.id, s.name, l.name as store, l.id as store_id, o.name as franchise, s.last_seen_at
       from screens s join locations l on l.id = s.location_id join organizations o on o.id = l.org_id
      where s.token_hash is not null and ${real()} and not (${online})
      order by s.last_seen_at desc nulls last`);

  const stores = await q<any>(
    `select l.id, l.name, o.id as org_id, o.name as franchise,
            count(s.id) filter (where s.token_hash is not null and ${real()})::int as tvs,
            count(s.id) filter (where ${online})::int as online,
            min(nullif(s.app_code, 0)) filter (where s.token_hash is not null and ${real()}) as min_app,
            (array_agg(s.app_version order by s.app_code) filter (where s.token_hash is not null and ${real()} and s.app_code > 0))[1] as min_app_name,
            coalesce(bool_or(s.token_hash is not null and ${real()} and s.app_code = 0), false) as old_app,
            (select count(*) from screen_outages x where x.location_id = l.id and x.kind = 'no_connection' and x.started_at > now() - interval '7 days')::int as outages7,
            (select coalesce(sum(extract(epoch from (x.ended_at - x.started_at))), 0)::int from screen_outages x
              where x.location_id = l.id and x.kind = 'no_connection' and x.started_at > now() - interval '7 days') as outage_secs7,
            (select max(a.created_at) from activity a where a.location_id = l.id) as last_change,
            (select count(*) from activity a where a.location_id = l.id and a.created_at > now() - interval '7 days')::int as changes7,
            (l.default_menu_id is not null) as has_menu
       from locations l join organizations o on o.id = l.org_id left join screens s on s.location_id = l.id
      group by l.id, o.id order by o.name, l.name`);

  const outages = await q<any>(
    `select x.kind, x.started_at, x.ended_at, s.name as screen, l.name as store, o.name as franchise
       from screen_outages x join screens s on s.id = x.screen_id join locations l on l.id = x.location_id join organizations o on o.id = l.org_id
      where x.started_at > now() - interval '30 days' order by x.started_at desc limit 60`);

  // AI this calendar month, by store and model, with the cost from the prices typed in below
  const ai = await q<any>(
    `select u.org_id, o.name as franchise, u.location_id, coalesce(nullif(u.store_name, ''), 'Franchise-wide') as store, u.provider, u.model,
            sum(u.calls)::int as calls, sum(u.input_tokens)::bigint as input, sum(u.output_tokens)::bigint as output,
            p.input_per_m, p.output_per_m
       from ai_usage u join organizations o on o.id = u.org_id left join ai_prices p on p.model = u.model
      where u.created_at >= date_trunc('month', now())
      group by u.org_id, o.name, u.location_id, u.store_name, u.provider, u.model, p.input_per_m, p.output_per_m
      order by o.name, store, u.model`);
  const aiRows = ai.map((r) => ({
    ...r, input: Number(r.input), output: Number(r.output),
    cost: r.input_per_m == null ? null : (Number(r.input) * Number(r.input_per_m) + Number(r.output) * Number(r.output_per_m)) / 1e6,
  }));
  const models = await q<{ model: string; provider: string; input_per_m: string | null; output_per_m: string | null }>(
    `select m.model, m.provider, p.input_per_m, p.output_per_m
       from (select distinct model, provider from ai_usage union select distinct model, provider from ai_settings union select distinct model, provider from store_ai_settings) m
       left join ai_prices p on p.model = m.model order by m.provider, m.model`);

  const apps = await q<{ app_version: string; tvs: number }>(
    `select app_version, count(*)::int as tvs from screens s where token_hash is not null and ${real()} group by app_version order by app_version desc`);

  // the platform: database size against the hosting plan, uploads, versions
  const dbBytes = Number((await q1<{ n: string }>("select pg_database_size(current_database())::bigint as n").catch(() => null))?.n ?? 0);
  const uploads = (await q1<{ files: number; bytes: string }>("select count(*)::int as files, coalesce(sum(size), 0)::bigint as bytes from assets"))!;
  const dbLimitMb = DB_LIMIT_MB;
  // data out this month (UTC, since the 1st) and the last 7 days, read from db_reads (see db.ts)
  await flushReads().catch(() => {});
  const egress = (await q1<{ month: string; week: string; days: number; first: string | null }>(
    `select coalesce(sum(bytes) filter (where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::bigint as month,
            coalesce(sum(bytes) filter (where day > (now() at time zone 'utc')::date - 7), 0)::bigint as week,
            count(*) filter (where day > (now() at time zone 'utc')::date - 7)::int as days,
            min(day)::text as first
       from db_reads`).catch(() => null));
  const dataOut = {
    month: Number(egress?.month ?? 0), limitGb: DB_EGRESS_LIMIT_GB,
    // a day's average over the last week (today counts as part of a day), and where that ends the month
    perDay: egress && egress.days ? Number(egress.week) / Math.max(1, Math.min(7, egress.days)) : 0,
    since: egress?.first ?? null,
  };

  // Boardly AI (AI credits): what's included this month for stores (and franchise pools) without their own key,
  // against what they used on Boardly's key
  let credits = null as null | { included: number; used: number; usedUp: { name: string; franchise: string }[]; stores: number };
  if (serverAi()) {
    const noKey = await q<{ id: string; org_id: string; name: string; franchise: string }>(
      `select l.id, l.org_id, l.name, o.name as franchise from locations l join organizations o on o.id = l.org_id
        where not exists (select 1 from store_ai_settings k where k.location_id = l.id) order by o.name, l.name`);
    const pools = await q<{ id: string; name: string }>(
      "select o.id, o.name from organizations o where not exists (select 1 from ai_settings k where k.org_id = o.id)");
    const cs = await Promise.all([
      ...noKey.map(async (l) => ({ c: await creditFor(l.org_id, l.id), name: l.name, franchise: l.franchise })),
      ...pools.map(async (o) => ({ c: await creditFor(o.id, null), name: "Franchise-wide", franchise: o.name })),
    ]);
    credits = {
      included: cs.reduce((t, x) => t + x.c.allowance, 0), used: cs.reduce((t, x) => t + x.c.used, 0),
      usedUp: cs.filter((x) => x.c.allowance > 0 && x.c.left <= 0).map((x) => ({ name: x.name, franchise: x.franchise })), stores: noKey.length,
    };
  }

  return {
    credits,
    totals, offline, outages, models,
    stores: stores.map((s) => ({ ...s, last_change: s.last_change && new Date(s.last_change).toISOString() })),
    ai: aiRows,
    apps, latestApp: latestTvApp(),
    platform: {
      dataOut,
      dbBytes, dbLimitMb, uploads: { files: uploads.files, bytes: Number(uploads.bytes) },
      commit: (process.env.RENDER_GIT_COMMIT || "").slice(0, 7), player: PLAYER_VERSION,
      hosted: !!process.env.RENDER, database: process.env.DATABASE_URL ? "Postgres" : "Built-in (this computer)",
    },
  };
}
export type Analytics = Awaited<ReturnType<typeof analytics>>;
