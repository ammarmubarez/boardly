import { DB_EGRESS_LIMIT_GB, DB_LIMIT_MB, WEB_OUT_LIMIT_GB, flushReads, flushSent, q1 } from "./db";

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

export async function usage(): Promise<Meter[]> {
  await Promise.all([flushReads().catch(() => {}), flushSent().catch(() => {})]);
  const r = await q1<{ web: string; webWeek: string; webDays: number; webFirst: string | null; db: string; dbWeek: string; dbDays: number; dbFirst: string | null }>(
    `select coalesce(sum(web_bytes) filter (where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::bigint as web,
            coalesce(sum(web_bytes) filter (where day > (now() at time zone 'utc')::date - 7), 0)::bigint as "webWeek",
            count(*) filter (where web_bytes > 0 and day > (now() at time zone 'utc')::date - 7)::int as "webDays",
            min(day) filter (where web_bytes > 0)::text as "webFirst",
            coalesce(sum(bytes) filter (where day >= date_trunc('month', now() at time zone 'utc')::date), 0)::bigint as db,
            coalesce(sum(bytes) filter (where day > (now() at time zone 'utc')::date - 7), 0)::bigint as "dbWeek",
            count(*) filter (where bytes > 0 and day > (now() at time zone 'utc')::date - 7)::int as "dbDays",
            min(day) filter (where bytes > 0)::text as "dbFirst"
       from db_reads`).catch(() => null);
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
