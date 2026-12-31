import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./crypto";
import { noSslSupport, pgOptions } from "./pg-options";

/**
 * Tiny Postgres wrapper.
 *  - DATABASE_URL set  -> node-postgres pool (production / staging)
 *  - otherwise         -> PGlite, a real Postgres running in-process, persisted in ./.data/pg
 * Both speak the same SQL, so there is no dialect drift between dev and prod.
 */
export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  /** runs several statements (the schema) */
  exec(sql: string): Promise<void>;
  /** statements on one connection, all kept or none (others see the result only once it's kept) */
  tx<T>(fn: (query: Db["query"]) => Promise<T>): Promise<T>;
}

const g = globalThis as unknown as { __boardlyDb?: Promise<Db>; __boardlySchemaAt?: number };
const SCHEMA = () => path.join(process.cwd(), "db", "schema.sql");

async function create(): Promise<Db> {
  let db: Db;
  g.__boardlySchemaAt = schemaTime();
  const schema = fs.readFileSync(SCHEMA(), "utf8");

  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    // a hosted database's connection pooler (e.g. Supabase's) allows only a few connections per app
    const max = Math.max(1, Number(process.env.PG_POOL_MAX) || 5);
    const opts = pgOptions(process.env.DATABASE_URL);
    let pool = new Pool({ ...opts, max });
    try {
      await pool.query(schema);
    } catch (e) {
      if (!opts.ssl || !noSslSupport(e)) throw e;
      await pool.end().catch(() => {});
      pool = new Pool({ ...opts, ssl: false, max });
      await pool.query(schema);
    }
    // a dropped connection (the host restarted, a network blip) mustn't crash the server; the pool reconnects
    pool.on("error", (e) => console.warn("[boardly] database connection dropped:", e.message));
    db = {
      query: async (sql, params) => { asked(sql, params); return (await pool.query(sql, params as any[])).rows; },
      exec: async (sql) => { await pool.query(sql); },
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const r = await fn(async (sql, params) => { asked(sql, params); return (await c.query(sql, params as any[])).rows; });
          await c.query("commit");
          return r;
        } catch (e) {
          await c.query("rollback").catch(() => {});
          throw e;
        } finally { c.release(); }
      },
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pg");
    fs.mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.exec(schema);
    db = {
      query: async (sql, params) => (await pg.query(sql, params as any[])).rows as any[],
      exec: async (sql) => { await pg.exec(sql); },
      tx: (fn) => pg.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any[])),
    };
  }

  await bootstrapAdmin(db);
  return db;
}

/** First run: create the platform admin so you can log in. */
async function bootstrapAdmin(db: Db) {
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from users");
  if (n > 0) return;
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL || (process.env.NODE_ENV !== "production" ? "admin@boardly.local" : "");
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || (process.env.NODE_ENV !== "production" ? "admin1234" : "");
  if (!email || !password) {
    console.warn("[boardly] No users exist. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD to create the first admin.");
    return;
  }
  await db.query(
    "insert into users (email, name, password_hash, role) values ($1, 'Platform Admin', $2, 'platform_admin')",
    [email.toLowerCase(), hashPassword(password)],
  );
  console.log(`[boardly] Created platform admin ${email}`);
}

const schemaTime = () => { try { return fs.statSync(SCHEMA()).mtimeMs; } catch { return 0; } };

export function getDb(): Promise<Db> {
  if (!g.__boardlyDb) g.__boardlyDb = create().catch((e) => { g.__boardlyDb = undefined; throw e; });
  else if (process.env.NODE_ENV !== "production" && schemaTime() !== g.__boardlySchemaAt) {
    // dev: schema.sql changed (e.g. after a git pull) while the server kept running — apply it again (it's idempotent)
    g.__boardlySchemaAt = schemaTime();
    const prev = g.__boardlyDb;
    g.__boardlyDb = prev.then(async (db) => { if (typeof db.exec === "function") await db.exec(fs.readFileSync(SCHEMA(), "utf8")); return db; });
  }
  return g.__boardlyDb;
}

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return counted(await (await getDb()).query<T>(sql, params));
}

/** Several statements kept together or not at all (src/lib/storage.ts uses it to rewrite a file in one go). */
export async function tx<T>(fn: (query: Db["query"]) => Promise<T>): Promise<T> {
  return (await getDb()).tx((query) => fn(async (sql, params) => counted(await query(sql, params))));
}

/**
 * Data out: about how many bytes Boardly reads from the database, counted per day in db_reads. A hosted database
 * bills for what leaves it (Supabase's free plan includes 5 GB a month), and nearly all of it is these reads.
 * It is an estimate from the rows themselves (a few bytes per row and field for the wire format on top).
 */
const reads = globalThis as unknown as { __boardlyReads?: { bytes: number; timer?: ReturnType<typeof setInterval> } };
function counted<T>(rows: T[]): T[] {
  if (!rows.length) return rows;
  let n = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as any;
    n += 7;
    if (row && typeof row === "object") for (const k in row) n += 4 + sizeOf(row[k]);
  }
  const r = (reads.__boardlyReads ??= { bytes: 0 });
  r.bytes += n;
  if (!r.timer) { r.timer = setInterval(() => { flushReads().catch(() => {}); }, 60_000); r.timer.unref?.(); }
  return rows;
}
function sizeOf(v: unknown, depth = 0): number {
  if (v == null) return 0;
  const t = typeof v;
  if (t === "string") return (v as string).length + 2;
  if (t === "number" || t === "boolean" || t === "bigint") return 8;
  if (v instanceof Date) return 24;
  if (v instanceof Uint8Array) return v.byteLength;
  if (t !== "object" || depth > 12) return 16;
  let n = 2;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) n += 1 + sizeOf(v[i], depth + 1);
    return n;
  }
  const o = v as Record<string, unknown>;
  for (const k in o) n += k.length + 4 + sizeOf(o[k], depth + 1);
  return n;
}
/** Adds what was read since the last time to today's count (every minute, and before the count is shown). */
export async function flushReads() {
  const r = reads.__boardlyReads;
  if (!r || r.bytes < 1) return;
  const n = Math.round(r.bytes);
  r.bytes -= n;
  try {
    await (await getDb()).query(
      "insert into db_reads (day, bytes) values ((now() at time zone 'utc')::date, $1) on conflict (day) do update set bytes = db_reads.bytes + excluded.bytes", [n]);
  } catch (e) { r.bytes += n; throw e; }
}

/**
 * Data sent out: about how many bytes Boardly's web server sends (pages, check-ins, pictures and videos; and to a
 * hosted database, its questions and the uploads it stores), counted per day in db_reads.web_bytes and ask_bytes. Render bills a workspace for outbound bandwidth (Hobby includes 5 GB a month, Pro 25 GB)
 * and suspends a free service that goes over. Counted by every response's body as it leaves (after compression),
 * plus about 300 bytes of headers each; TLS adds a little more that only Render sees.
 */
interface Sent {
  bytes: number;
  /** sent to the database: its questions and what they store (see asked) */
  ask: number;
  /** answers since the last look (server-stats.ts): how many, the time until each started, and server errors */
  requests: number; wait: number; errors: number;
  timer?: ReturnType<typeof setInterval>;
}
const sent = globalThis as unknown as { __boardlySent?: Sent; __boardlyAsk?: number };
/** Takes the answers counted since the last call. */
export function takeRequests() {
  const c = sent.__boardlySent;
  if (!c) return { requests: 0, wait: 0, errors: 0 };
  const r = { requests: c.requests, wait: c.wait, errors: c.errors };
  c.requests = c.wait = c.errors = 0;
  return r;
}
/** A question to a hosted database leaves the server too, so Render counts it: the text, what goes with it, and about 150 bytes around them. */
function asked(sql: string, params?: unknown[]) {
  let n = 150 + sql.length;
  for (const p of params ?? []) n += 4 + sizeOf(p);
  sent.__boardlyAsk = (sent.__boardlyAsk ?? 0) + n;
}
export async function countSent() {
  if (sent.__boardlySent) return;
  const c: Sent = (sent.__boardlySent = { bytes: 0, ask: 0, requests: 0, wait: 0, errors: 0 });
  const { Server, ServerResponse } = await import("node:http");
  // when each request came in
  const S = Server.prototype as any, emit = S.emit;
  S.emit = function (this: any, name: string, ...args: any[]) {
    if (name === "request" && args[1]) args[1].__boardlyAt = performance.now();
    return emit.call(this, name, ...args);
  };
  const started = (res: any) => {
    if (res.__boardlyHead) return;
    res.__boardlyHead = true;
    c.bytes += 300; c.requests++;
    if (res.__boardlyAt) c.wait += performance.now() - res.__boardlyAt;
    if (res.statusCode >= 500) c.errors++;
  };
  const P = ServerResponse.prototype as any;
  const size = (chunk: unknown, enc: unknown) => chunk == null || typeof chunk === "function" ? 0
    : typeof chunk === "string" ? Buffer.byteLength(chunk, typeof enc === "string" ? (enc as BufferEncoding) : "utf8")
    : (chunk as Uint8Array).byteLength ?? 0;
  const write = P.write, end = P.end;
  P.write = function (this: any, chunk: unknown, enc: unknown, cb: unknown) {
    started(this);
    c.bytes += size(chunk, enc);
    return write.call(this, chunk, enc, cb);
  };
  P.end = function (this: any, chunk: unknown, enc: unknown, cb: unknown) {
    started(this);
    c.bytes += size(chunk, enc);
    return end.call(this, chunk, enc, cb);
  };
  c.timer = setInterval(() => { flushSent().catch(() => {}); }, 60_000);
  c.timer.unref?.();
}
/** Adds what was sent since the last time to today's count (every minute, and before the count is shown). */
export async function flushSent() {
  const c = sent.__boardlySent;
  if (!c) return;
  c.ask += sent.__boardlyAsk ?? 0; sent.__boardlyAsk = 0;
  if (c.bytes + c.ask < 1) return;
  const n = Math.round(c.bytes), ask = Math.round(c.ask);
  c.bytes -= n; c.ask -= ask;
  try {
    await (await getDb()).query(
      `insert into db_reads (day, web_bytes, ask_bytes) values ((now() at time zone 'utc')::date, $1, $2)
       on conflict (day) do update set web_bytes = db_reads.web_bytes + excluded.web_bytes, ask_bytes = db_reads.ask_bytes + excluded.ask_bytes`, [n, ask]);
  } catch (e) { c.bytes += n; c.ask += ask; throw e; }
}
/** Data sent out included each month, in GB: Render's Hobby workspace includes 5 GB (Pro: 25). */
export const WEB_OUT_LIMIT_GB = Number(process.env.RENDER_DATA_OUT_GB) || 5;

/** The database plan's size limit, in MB: Supabase's free plan holds 500 MB (Pro: 8192). */
export const DB_LIMIT_MB = Number(process.env.DB_LIMIT_MB || process.env.BOARDLY_DB_LIMIT_MB) || 500;
/** Data out included each month, in GB: Supabase's free plan includes 5 GB (Pro: 250). */
export const DB_EGRESS_LIMIT_GB = Number(process.env.DB_EGRESS_LIMIT_GB) || 5;

export async function q1<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, params))[0] ?? null;
}
