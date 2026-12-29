import { DB_EGRESS_LIMIT_GB, DB_LIMIT_MB, WEB_OUT_LIMIT_GB, flushReads, flushSent, q, q1 } from "./db";
import { syncRender } from "./render-api";

/**
 * What running Boardly uses this month against what the hosting plans include: Render's data out (what the server
 * sends), Supabase's data out (what Boardly reads from the database) and the database's room. The dashboard shows
 * them on the home page, with a warning from 80%. Months start on the 1st (UTC), as both Render and Supabase count.
 */
export type Level = "ok" | "warn" | "over";
export interface Meter {
  key: "render" | "supabase" | "database";
  label: string;
  what: string;
  used: number;        // bytes
  limit: number;       // bytes
  pct: number;         // 0–100+
  level: Level;
  /** where this month ends at the last week's pace (data out only), or null */
  monthEnd: number | null;
  since: string | null;
  setting: string;
}

export const WARN_PCT = 80;
const GB = 1073741824, MB = 1048576;
const level = (pct: number): Level => (pct >= 100 ? "over" : pct >= WARN_PCT ? "warn" : "ok");

/** A day's data out of Render: Render's own count when it's known (RENDER_API_KEY), else what Boardly counted. */
const OUT = "coalesce(render_web + render_other, web_bytes + ask_bytes)";

export interface UsageDay {
  day: string;
  /** out of Render to TVs and browsers, and to the database and other services */
  web: number; other: number;
  /** out of the database */
  db: number;
  /** the database's size that day; null before Boardly kept it */
  size: number | null;
}
/** The last 30 days, oldest first, with no gaps; days before the first one counted are left out. */
export async function usageDays(): Promise<UsageDay[]> {
  const rows = await q<any>(
    `select day::text as day, coalesce(render_web, web_bytes)::bigint as web, coalesce(render_other, ask_bytes)::bigint as other, bytes::bigint as db, db_size::bigint as size
       from db_reads where day > (now() at time zone 'utc')::date - 30 order by day`);
  if (!rows.length) return [];
  const by = new Map(rows.map((r) => [r.day, r]));
  const days: UsageDay[] = [];
  for (let t = Date.parse(rows[0].day); t <= Date.now(); t += 86400_000) {
    const day = new Date(t).toISOString().slice(0, 10), r = by.get(day);
    days.push({ day, web: Number(r?.web ?? 0), other: Number(r?.other ?? 0), db: Number(r?.db ?? 0), size: r?.size == null ? null : Number(r.size) });
  }
  return days;
}

export async function usage(): Promise<Meter[]> {
  await Promise.all([flushReads().catch(() => {}), flushSent().catch(() => {}), syncRender().catch(() => {})]);
  const r = await q1<{ web: string; webWeek: string; webDays: number; webFirst: string | null; db: string; dbWeek: string; dbDays: number; dbFirst: string | null }>(
    `select coalesce(sum(out) filter (where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::bigint as web,
            coalesce(sum(out) filter (where day > (now() at time zone 'utc')::date - 7), 0)::bigint as "webWeek",
            count(*) filter (where out > 0 and day > (now() at time zone 'utc')::date - 7)::int as "webDays",
            min(day) filter (where out > 0)::text as "webFirst",
            coalesce(sum(bytes) filter (where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::bigint as db,
            coalesce(sum(bytes) filter (where day > (now() at time zone 'utc')::date - 7), 0)::bigint as "dbWeek",
            count(*) filter (where bytes > 0 and day > (now() at time zone 'utc')::date - 7)::int as "dbDays",
            min(day) filter (where bytes > 0)::text as "dbFirst"
       from (select day, bytes, ${OUT} as out from db_reads) d`).catch(() => null);
  const size = Number((await q1<{ n: string }>("select pg_database_size(current_database())::bigint as n").catch(() => null))?.n ?? 0);

  // the rest of the month at the last week's daily average (today counts as part of a day)
  const now = new Date();
  const monthDays = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const left = monthDays - now.getUTCDate() + 1 - (now.getUTCHours() * 60 + now.getUTCMinutes()) / 1440;
  const end = (month: number, week: number, days: number) => (days ? month + (week / Math.max(1, Math.min(7, days))) * left : null);

  const meter = (m: Omit<Meter, "pct" | "level">): Meter => {
    const pct = m.limit ? (m.used / m.limit) * 100 : 0;
    return { ...m, pct, level: level(pct) };
  };
  const web = Number(r?.web ?? 0), db = Number(r?.db ?? 0);
  return [
    meter({
      key: "render", label: "Render data out", what: "What Boardly's server sends: pages, TV check-ins, pictures and videos",
      used: web, limit: WEB_OUT_LIMIT_GB * GB, monthEnd: end(web, Number(r?.webWeek ?? 0), r?.webDays ?? 0), since: r?.webFirst ?? null,
      setting: "RENDER_DATA_OUT_GB",
    }),
    meter({
      key: "supabase", label: "Supabase data out", what: "What Boardly reads from its database",
      used: db, limit: DB_EGRESS_LIMIT_GB * GB, monthEnd: end(db, Number(r?.dbWeek ?? 0), r?.dbDays ?? 0), since: r?.dbFirst ?? null,
      setting: "DB_EGRESS_LIMIT_GB",
    }),
    meter({
      key: "database", label: "Database space", what: "Menus, stores, TVs and every uploaded picture and video",
      used: size, limit: DB_LIMIT_MB * MB, monthEnd: null, since: null, setting: "DB_LIMIT_MB",
    }),
  ];
}
