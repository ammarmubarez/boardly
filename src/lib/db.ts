import fs from "node:fs";
import path from "node:path";
import { hashPassword } from "./crypto";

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
}

const g = globalThis as unknown as { __boardlyDb?: Promise<Db>; __boardlySchemaAt?: number };
const SCHEMA = () => path.join(process.cwd(), "db", "schema.sql");

async function create(): Promise<Db> {
  let db: Db;
  g.__boardlySchemaAt = schemaTime();
  const schema = fs.readFileSync(SCHEMA(), "utf8");

  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(schema);
    db = { query: async (sql, params) => (await pool.query(sql, params as any[])).rows, exec: async (sql) => { await pool.query(sql); } };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pg");
    fs.mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.exec(schema);
    db = { query: async (sql, params) => (await pg.query(sql, params as any[])).rows as any[], exec: async (sql) => { await pg.exec(sql); } };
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
  return (await getDb()).query<T>(sql, params);
}

export async function q1<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(sql, params))[0] ?? null;
}
