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
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      exec: async (sql) => { await pool.query(sql); },
      tx: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const r = await fn(async (sql, params) => (await c.query(sql, params as any[])).rows);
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
  if (!g.__boardlyDb) g.__boardlyDb = create();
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
  for (const row of rows as any[]) {
    n += 7;
    if (row && typeof row === "object") for (const k in row) n += 4 + sizeOf(row[k]);
  }
  const r = (reads.__boardlyReads ??= { bytes: 0 });
  r.bytes += n;
  if (!r.timer) { r.timer = setInterval(() => { flushReads().catch(() => {}); }, 60_000); r.timer.unref?.(); }
  return rows;
}
function sizeOf(v: unknown): number {
  if (v == null) return 0;
  if (typeof v === "string") return v.length;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint" || v instanceof Date) return 8;
  if (v instanceof Uint8Array) return v.byteLength;
  try { return JSON.stringify(v).length; } catch { return 0; }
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

/** The database plan's size limit, in MB: Supabase's free plan holds 500 MB (Pro: 8192). */
export const DB_LIMIT_MB = Number(process.env.DB_LIMIT_MB || process.env.BOARDLY_DB_LIMIT_MB) || 500;
/** Data out included each month, in GB: Supabase's free plan includes 5 GB (Pro: 250). */
export const DB_EGRESS_LIMIT_GB = Number(process.env.DB_EGRESS_LIMIT_GB) || 5;

export async function q1<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, params))[0] ?? null;
}
