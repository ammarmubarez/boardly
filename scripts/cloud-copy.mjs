// Copies everything from the Boardly on this computer (./.data/pg and ./storage) into an online Postgres database,
// so a hosted Boardly starts with your franchises, stores, menus, pictures, prices, logins and paired TVs.
//
//   1. Stop `npm run dev` first (Ctrl+C): the local database can only be open in one place.
//   2. npm run cloud:copy -- "postgresql://user:password@host:5432/railway"
//
// The online database must be empty of franchises (add --replace to wipe it and copy again).
// Sessions aren't copied (everyone signs in again online); TVs stay paired.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

// Boardly's own code is TypeScript; Node 22.18+ runs it directly
let hashPassword, verifyPassword, noSslSupport, pgOptions;
try {
  ({ hashPassword, verifyPassword } = await import("../src/lib/crypto.ts"));
  ({ noSslSupport, pgOptions } = await import("../src/lib/pg-options.ts"));
} catch (e) {
  console.error(`This needs Node.js 22.18 or newer (this computer has ${process.version}). Install the current LTS from nodejs.org, then run it again.`);
  console.error(`(${e.message})`);
  process.exit(1);
}

const args = process.argv.slice(2);
const replace = args.includes("--replace");
const url = args.find((a) => !a.startsWith("--")) || process.env.CLOUD_DATABASE_URL;
if (!url || !/^postgres(ql)?:\/\//.test(url)) {
  console.error('Usage: npm run cloud:copy -- "postgresql://user:password@host:5432/dbname" [--replace]');
  console.error("Copy the connection URL from your Postgres host (Railway: Postgres → Variables → DATABASE_PUBLIC_URL).");
  process.exit(1);
}

const root = process.cwd();
const localDir = process.env.PGLITE_DIR || path.join(root, ".data", "pg");
if (!fs.existsSync(localDir)) { console.error(`No local Boardly database at ${localDir}.`); process.exit(1); }

// the dev server holds the local database open; copying from under it could read half-written data
if (!process.env.PGLITE_DIR) try {
  const r = await fetch("http://localhost:3000/api/device/hello", { signal: AbortSignal.timeout(1500) });
  if (r.ok) { console.error("Boardly is still running on this computer. Stop it (Ctrl+C in its window), then run this again."); process.exit(1); }
} catch {}

const local = new PGlite(localDir);
const opts = pgOptions(url);
let cloud = new pg.Client(opts);
try {
  try {
    await cloud.connect();
  } catch (e) {
    // some hosts' public database addresses don't speak SSL
    if (!opts.ssl || !noSslSupport(e)) throw e;
    cloud = new pg.Client({ ...opts, ssl: false });
    await cloud.connect();
  }
} catch (e) {
  console.error("Couldn't connect to the online database:", e.message);
  if (/ENETUNREACH|EHOSTUNREACH|ENOTFOUND/.test(e.message) && /supabase\.co/.test(url)) {
    console.error('Supabase: use the "Session pooler" connection string (Connect → Session pooler), which works on every network.');
  }
  if (/tenant\/user .* not found/i.test(e.message)) {
    console.error("Supabase: the server name in the address is off (aws-0 vs aws-1). Copy the Session pooler string again from Connect → Session pooler.");
  }
  if (/password authentication failed/i.test(e.message)) console.error("Check the database password in the address (Supabase: Project Settings → Database → Reset database password).");
  process.exit(1);
}
console.log("Connected to the online database.");

await cloud.query(fs.readFileSync(path.join(root, "db", "schema.sql"), "utf8"));
const { rows: [{ n: existing }] } = await cloud.query("select count(*)::int as n from organizations");
if (existing > 0 && !replace) {
  console.error(`The online database already has ${existing} franchise(s). To wipe it and copy again: add --replace`);
  process.exit(1);
}

// tables in an order that respects their links; locations.default_menu_id is filled in after menus exist
const TABLES = ["organizations", "locations", "menus", "screens", "users", "assets", "asset_blobs", "price_overrides", "ai_settings", "store_ai_settings", "ai_usage"];

const value = (v) => {
  if (v == null || v instanceof Date || Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (typeof v === "object") return JSON.stringify(v); // jsonb
  return v;
};

async function copyRows(table, rows) {
  if (rows.length === 0) return 0;
  const cols = Object.keys(rows[0]);
  // batches keep each statement well under Postgres' 65535-parameter limit (and big pictures one at a time)
  const per = table === "asset_blobs" ? 1 : Math.max(1, Math.floor(5000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const batch = rows.slice(i, i + per);
    const params = [];
    const tuples = batch.map((r) => `(${cols.map((c) => { params.push(value(r[c])); return `$${params.length}`; }).join(",")})`);
    await cloud.query(`insert into ${table} (${cols.map((c) => `"${c}"`).join(",")}) values ${tuples.join(",")}`, params);
  }
  return rows.length;
}

try {
  await cloud.query("begin");
  if (replace) {
    await cloud.query("delete from organizations"); // cascades to stores, menus, screens, assets, prices…
    await cloud.query("delete from users");
    await cloud.query("delete from pairing_requests");
  } else {
    // a fresh hosted Boardly may already have created its first admin; your own logins replace it
    await cloud.query("delete from users");
  }

  for (const t of TABLES) {
    let rows;
    if (t === "asset_blobs") {
      // pictures already in the local database, plus older ones still in ./storage
      rows = (await local.query("select asset_id, data from asset_blobs")).rows;
      const have = new Set(rows.map((r) => r.asset_id));
      for (const { id } of (await local.query("select id from assets")).rows) {
        if (have.has(id)) continue;
        const file = path.join(process.env.STORAGE_DIR || path.join(root, "storage"), id);
        if (fs.existsSync(file)) rows.push({ asset_id: id, data: fs.readFileSync(file) });
        else console.warn(`  (picture ${id} is missing on this computer; skipped)`);
      }
    } else {
      rows = (await local.query(`select * from ${t}`)).rows;
      if (t === "locations") rows = rows.map((r) => ({ ...r, default_menu_id: null }));
    }
    const n = await copyRows(t, rows);
    console.log(`  ${t.padEnd(18)} ${n}`);
    if (t === "menus") {
      for (const l of (await local.query("select id, default_menu_id from locations where default_menu_id is not null")).rows) {
        await cloud.query("update locations set default_menu_id = $2 where id = $1", [l.id, l.default_menu_id]);
      }
    }
  }

  // never put the local default password on the internet
  const admins = (await cloud.query("select id, email, password_hash from users where role = 'platform_admin'")).rows;
  const weak = admins.filter((a) => verifyPassword("admin1234", a.password_hash));
  if (weak.length) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    for (const a of weak) {
      let pw = "";
      while (pw.length < 10) {
        pw = (await rl.question(`Choose a new password for ${a.email} on the online Boardly (10+ characters): `)).trim();
        if (pw.length < 10) console.log("  Too short.");
      }
      await cloud.query("update users set password_hash = $2 where id = $1", [a.id, hashPassword(pw)]);
    }
    rl.close();
  }
  await cloud.query("commit");
} catch (e) {
  await cloud.query("rollback").catch(() => {});
  console.error("\nCopy failed, nothing was changed online:", e.message);
  process.exit(1);
} finally {
  await local.close();
}
await cloud.end();

console.log(`
Done. Next:
  - Saved AI keys: either type them in again online (AI assistant), or, on Render, set Environment → APP_SECRET
    to the contents of ${path.join(".data", "app-secret")} so they keep working. Do one or the other: changing
    APP_SECRET later makes keys typed online unreadable.
  - Open your online Boardly and sign in.
  - Move the TVs: put BOARDLY_CLOUD_URL in .env.local here and start Boardly once more (see README, "Run it online").`);
