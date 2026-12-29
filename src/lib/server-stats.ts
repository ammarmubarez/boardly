import fs from "node:fs";
import { q, q1, takeRequests } from "./db";
import { renderConnected, syncRender } from "./render-api";

/**
 * How Boardly's own server is doing: processor, memory, requests and how long answers take, measured by the server
 * itself and kept one row an hour in server_hours, so Analytics → Render has them without any account key. Also notes
 * every start (a new version or a restart) and the database's size each day.
 */
const g = globalThis as unknown as { __boardlyStats?: { cpu: number; at: number; mem: number } };
const cpuNow = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1e6; };

export function startServerStats() {
  if (g.__boardlyStats || process.env.BOARDLY_NO_JOBS === "1") return;
  g.__boardlyStats = { cpu: cpuNow(), at: Date.now(), mem: 0 };
  const s = g.__boardlyStats;
  setInterval(() => { s.mem = Math.max(s.mem, process.memoryUsage().rss); }, 10_000).unref?.();
  setInterval(() => { saveServerStats().catch(() => {}); }, 60_000).unref?.();
  setTimeout(() => {
    q("insert into server_starts (at, version) values (now() - make_interval(secs => $1), $2)", [Math.round(process.uptime()), process.env.RENDER_GIT_COMMIT || ""]).catch(() => {});
  }, 5_000).unref?.();
  const hourly = async () => {
    await q("insert into db_reads (day, db_size) values ((now() at time zone 'utc')::date, pg_database_size(current_database())) on conflict (day) do update set db_size = excluded.db_size");
    await q("delete from server_hours where hour < now() - interval '40 days'");
    await q("delete from server_starts where at < now() - interval '40 days'");
    if (renderConnected()) await syncRender(true);
  };
  setTimeout(() => { hourly().catch(() => {}); }, 45_000).unref?.();
  setInterval(() => { hourly().catch(() => {}); }, 3600_000).unref?.();
}

/** Adds what was measured since the last time to this hour (every minute, and before it's shown). */
export async function saveServerStats() {
  const s = g.__boardlyStats;
  if (!s) return;
  const now = Date.now(), cpu = cpuNow();
  const secs = (now - s.at) / 1000;
  if (secs < 5) return;
  const used = cpu - s.cpu, mem = Math.max(s.mem, process.memoryUsage().rss), r = takeRequests();
  s.at = now; s.cpu = cpu; s.mem = 0;
  await q(
    `insert into server_hours (hour, secs, cpu_secs, mem_max, requests, wait_ms, errors) values (date_trunc('hour', now()), $1, $2, $3, $4, $5, $6)
     on conflict (hour) do update set secs = server_hours.secs + excluded.secs, cpu_secs = server_hours.cpu_secs + excluded.cpu_secs,
       mem_max = greatest(server_hours.mem_max, excluded.mem_max), requests = server_hours.requests + excluded.requests,
       wait_ms = server_hours.wait_ms + excluded.wait_ms, errors = server_hours.errors + excluded.errors`,
    [secs, used, mem, r.requests, r.wait, r.errors]);
}

const file = (p: string) => { try { return fs.readFileSync(p, "utf8").trim(); } catch { return ""; } };
/** What the server may use: processors (0.5 = half of one) and memory, from its container; null when it isn't limited. */
function limits() {
  const [quota, period] = file("/sys/fs/cgroup/cpu.max").split(" ").map(Number);
  const cpu = quota > 0 && period > 0 ? quota / period : Number(process.env.RENDER_CPU_COUNT) || null;
  const max = Number(file("/sys/fs/cgroup/memory.max")) || Number(file("/sys/fs/cgroup/memory/memory.limit_in_bytes"));
  return { cpu, memory: max > 0 && max < 1e12 ? max : null };
}

export interface ServerHour { hour: string; cpu: number; mem: number; requests: number; wait: number | null; errors: number }
export interface ServerStats {
  up: number;               // seconds since it started
  memory: number;           // bytes held now
  cpuLimit: number | null; memLimit: number | null;
  hours: ServerHour[];      // the last 7 days, oldest first; cpu as a share (%) of what it may use
  starts: { at: string; version: string; kind: "version" | "restart" }[];
}
export async function serverStats(): Promise<ServerStats> {
  await saveServerStats().catch(() => {});
  const { cpu: cpuLimit, memory: memLimit } = limits();
  const rows = await q<any>("select * from server_hours where hour > now() - interval '7 days' order by hour");
  const starts = await q<{ at: string; version: string; before: string | null }>(
    "select at, version, lag(version) over (order by at) as before from server_starts order by at desc limit 12");
  return {
    up: process.uptime(), memory: process.memoryUsage().rss, cpuLimit, memLimit,
    hours: rows.map((r) => ({
      hour: new Date(r.hour).toISOString(), cpu: r.secs ? (r.cpu_secs / r.secs / (cpuLimit ?? 1)) * 100 : 0, mem: Number(r.mem_max),
      requests: r.requests, wait: r.requests ? r.wait_ms / r.requests : null, errors: r.errors,
    })),
    starts: starts.map((s) => ({ at: new Date(s.at).toISOString(), version: s.version.slice(0, 7), kind: s.version && s.version !== s.before ? "version" : "restart" })),
  };
}

export interface DbStats {
  size: number;
  connections: number | null; maxConnections: number | null;
  /** share of reads answered from memory, without the disk (%) */
  fromMemory: number | null;
  /** average time a question takes, in ms (needs pg_stat_statements, which Supabase has on) */
  queryMs: number | null;
  startedAt: string | null; version: string;
  tables: { name: string; bytes: number }[];
}
/** The database's own numbers, asked of Postgres itself. Any it won't give (a small local one) are left out. */
export async function dbStats(): Promise<DbStats> {
  const one = async <T,>(sql: string) => q1<T>(sql).catch(() => null);
  const [size, conn, hit, ms, up, tables] = [
    await one<{ n: string }>("select pg_database_size(current_database())::bigint as n"),
    await one<{ n: number; max: string }>("select count(*)::int as n, current_setting('max_connections') as max from pg_stat_activity where datname = current_database()"),
    await one<{ hit: string; read: string }>("select blks_hit::bigint as hit, blks_read::bigint as read from pg_stat_database where datname = current_database()"),
    await one<{ ms: number }>("select sum(total_exec_time) / nullif(sum(calls), 0) as ms from pg_stat_statements s join pg_roles r on r.oid = s.userid where r.rolname = current_user and s.dbid = (select oid from pg_database where datname = current_database())"),
    await one<{ at: string; v: string }>("select pg_postmaster_start_time() as at, current_setting('server_version') as v"),
    await q<{ name: string; bytes: string }>(
      `select c.relname as name, pg_total_relation_size(c.oid)::bigint as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by 2 desc limit 8`).catch(() => []),
  ] as const;
  const h = Number(hit?.hit ?? 0), r = Number(hit?.read ?? 0);
  return {
    size: Number(size?.n ?? 0), connections: conn?.n ?? null, maxConnections: conn ? Number(conn.max) || null : null,
    fromMemory: h + r > 1000 ? (h / (h + r)) * 100 : null, queryMs: ms?.ms ?? null,
    startedAt: up?.at ? new Date(up.at).toISOString() : null, version: up?.v?.split(" ")[0] ?? "",
    tables: tables.map((t) => ({ name: t.name, bytes: Number(t.bytes) })),
  };
}
