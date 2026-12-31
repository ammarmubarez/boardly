import fs from "node:fs";
import path from "node:path";
import { q, q1, tx, type Db } from "./db";
import { PART } from "./media";
import { fastStartLayout, planFastStart } from "./faststart";

/**
 * Uploaded files (photos, videos, logos) are stored in the database, so a hosted Boardly needs nothing but its
 * database. Each file is kept in pieces of PART bytes (asset_parts): the dashboard sends a big video a piece at a
 * time, and serving it reads a piece at a time, so the server never holds a whole video in memory (a hosted
 * Boardly has 512 MB in all). Files from before that are in asset_blobs (one row each) or, older still, in
 * ./storage; both move into pieces the first time they're read.
 */
export { PART };
const LEGACY_DIR = process.env.STORAGE_DIR || path.join(process.cwd(), "storage");
const ID = /^[0-9a-f-]{36}$/;

function legacyPath(id: string) {
  if (!ID.test(id)) throw new Error("bad asset id");
  return path.join(LEGACY_DIR, id);
}

const buf = (v: unknown): Buffer => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array));

/** A whole file at once (small ones: pictures the AI makes, older uploads). */
export async function saveAsset(id: string, data: Buffer) {
  if (!ID.test(id)) throw new Error("bad asset id");
  await tx(async (query) => {
    await query("delete from asset_parts where asset_id = $1", [id]);
    for (let n = 0; n * PART < data.length || n === 0; n++) {
      await query(
        "insert into asset_parts (asset_id, n, data) values ($1, $2, $3) on conflict (asset_id, n) do update set data = excluded.data",
        [id, n, data.subarray(n * PART, (n + 1) * PART)],
      );
    }
  });
}

/** Piece n of a file (bytes n*PART ... n*PART + PART - 1). */
export async function savePart(id: string, n: number, data: Buffer) {
  if (!ID.test(id)) throw new Error("bad asset id");
  await q("insert into asset_parts (asset_id, n, data) values ($1, $2, $3) on conflict (asset_id, n) do update set data = excluded.data", [id, n, data]);
}

/** How many pieces of a file have arrived, and their bytes. */
export async function partsIn(id: string): Promise<{ count: number; bytes: number }> {
  const r = await q1<{ c: number; b: string | number | null }>("select count(*)::int as c, sum(octet_length(data)) as b from asset_parts where asset_id = $1", [id]);
  return { count: r?.c ?? 0, bytes: Number(r?.b ?? 0) };
}

export async function deleteAsset(id: string) {
  await q("delete from asset_parts where asset_id = $1", [id]);
  await q("delete from asset_blobs where asset_id = $1", [id]);
  await fs.promises.rm(legacyPath(id), { force: true }).catch(() => {});
}

/** The file's size in bytes, or null if there is no such file (or it is still being uploaded). */
export async function assetSize(id: string): Promise<number | null> {
  if (!ID.test(id)) return null;
  const moving = migrating.get(id);
  if (moving) return moving;
  const parts = await partsIn(id);
  if (parts.count) return parts.bytes;
  const p = moveIntoPieces(id).finally(() => migrating.delete(id));
  migrating.set(id, p);
  return p;
}

// a file being moved into pieces: everyone asking for it waits for the move (one server, so a Map is enough)
const migrating = new Map<string, Promise<number | null>>();

/** A file kept before files were kept in pieces (asset_blobs, or ./storage): move it into pieces. */
async function moveIntoPieces(id: string): Promise<number | null> {
  let data: Buffer | null = null;
  const row = await q1<{ d: unknown }>("select data as d from asset_blobs where asset_id = $1", [id]);
  if (row) data = buf(row.d);
  else data = await fs.promises.readFile(legacyPath(id)).catch(() => null);
  if (!data) return null;
  const full = data;
  await tx(async (query) => {
    for (let n = 0; n * PART < full.length || n === 0; n++) {
      await query(
        "insert into asset_parts (asset_id, n, data) values ($1, $2, $3) on conflict (asset_id, n) do update set data = excluded.data",
        [id, n, full.subarray(n * PART, (n + 1) * PART)],
      );
    }
    await query("delete from asset_blobs where asset_id = $1", [id]);
  });
  return full.length;
}

/**
 * Whole pieces kept in memory, newest use last. Files never change at the same id, and every TV in a store asks for
 * the same video, so a piece read once is answered from here: the database is far slower than memory (a 4 MB piece
 * takes 1-2 seconds to come from a hosted database). ASSET_CACHE_MB sets the room (default 48 MB; 0 turns it off).
 */
const CACHE_BYTES = Math.max(0, Number(process.env.ASSET_CACHE_MB ?? 48)) * 1048576;
const pieces = new Map<string, Buffer>();
let cached = 0;
function remember(key: string, b: Buffer) {
  if (!CACHE_BYTES || b.length > CACHE_BYTES / 4) return;
  const old = pieces.get(key);
  if (old) { cached -= old.length; pieces.delete(key); }
  pieces.set(key, b);
  cached += b.length;
  for (const [k, v] of pieces) {
    if (cached <= CACHE_BYTES) break;
    pieces.delete(k);
    cached -= v.length;
  }
}
function recall(key: string): Buffer | undefined {
  const b = pieces.get(key);
  if (b) { pieces.delete(key); pieces.set(key, b); } // now the newest
  return b;
}
function forget(id: string) {
  for (const [k, v] of pieces) if (k.startsWith(id + ":")) { pieces.delete(k); cached -= v.length; }
}

/** Piece n whole (from memory if it was read lately). */
async function piece(id: string, n: number, query: Db["query"] = q): Promise<Buffer | null> {
  const key = `${id}:${n}`;
  const hit = recall(key);
  if (hit) return hit;
  const row = (await query<{ d: unknown }>("select data as d from asset_parts where asset_id = $1 and n = $2", [id, n]))[0];
  if (!row) return null;
  const b = buf(row.d);
  if (query === q) remember(key, b);
  return b;
}

/**
 * Bytes start..end (inclusive) of a file; keep the range small (a piece or two). null if there is no such file.
 * A whole piece (what a TV's player asks for: GET /api/assets/{id} answers a piece at a time) is kept in memory;
 * a small part of one (a few bytes of a header) is read on its own, which is quicker than the whole piece.
 */
export async function readAsset(id: string, start: number, end: number, query: Db["query"] = q): Promise<Buffer | null> {
  if (!ID.test(id) || end < start) return null;
  const out: Buffer[] = [];
  for (let n = Math.floor(start / PART); n <= Math.floor(end / PART); n++) {
    const from = Math.max(start - n * PART, 0); // 0-based within the piece
    const to = Math.min(end - n * PART, PART - 1);
    const key = `${id}:${n}`;
    let part: Buffer | null | undefined = query === q ? recall(key) : undefined;
    if (part) part = part.subarray(from, to + 1);
    else if (from === 0 && to + 1 >= PART / 8 && query === q) part = (await piece(id, n))?.subarray(0, to + 1) ?? null;
    else {
      const row = (await query<{ d: unknown }>("select substring(data from $2 for $3) as d from asset_parts where asset_id = $1 and n = $4", [id, from + 1, to - from + 1, n]))[0];
      part = row ? buf(row.d) : null;
    }
    if (!part) return out.length ? Buffer.concat(out) : null;
    out.push(part);
    if (part.length < to - from + 1) break; // the file's last piece
  }
  return Buffer.concat(out);
}

/**
 * A video whose index (moov) is at the end can't start until a TV has fetched nearly all of it; put the index first
 * (src/lib/faststart.ts). The file is rewritten in one transaction, so anyone reading it meanwhile still gets the
 * old, complete file. Pieces are written from the last to the first: each new piece only needs old bytes from its
 * own place or earlier, which haven't been rewritten yet. true if the file changed.
 */
export async function fastStartAsset(id: string): Promise<boolean> {
  const size = await assetSize(id);
  if (!size) return false;
  const plan = await planFastStart(size, async (s, e) => (await readAsset(id, s, e - 1)) ?? new Uint8Array());
  if (!plan) return false;
  const layout = fastStartLayout(size, plan);
  await tx(async (query) => {
    const got = (await query<{ c: number; b: string | number | null }>("select count(*)::int as c, sum(octet_length(data)) as b from asset_parts where asset_id = $1", [id]))[0];
    if (Number(got?.b ?? 0) !== size) throw new Error("the file changed");
    for (let n = Math.ceil(size / PART) - 1; n >= 0; n--) {
      const from = n * PART, to = Math.min(size, from + PART);
      const out = Buffer.alloc(to - from);
      let at = 0; // where this piece of the layout starts in the new file
      for (const seg of layout) {
        const len = "bytes" in seg ? seg.bytes.length : seg.to - seg.from;
        const a = Math.max(from, at), b = Math.min(to, at + len);
        if (a < b) {
          if ("bytes" in seg) out.set(seg.bytes.subarray(a - at, b - at), a - from);
          else {
            const old = await readAsset(id, seg.from + (a - at), seg.from + (b - at) - 1, query);
            if (!old || old.length !== b - a) throw new Error("couldn't read the file");
            old.copy(out, a - from);
          }
        }
        at += len;
      }
      await query("update asset_parts set data = $3 where asset_id = $1 and n = $2", [id, n, out]);
    }
  });
  forget(id);
  return true;
}

/** Videos uploaded before the dashboard put their index first: fix each once (a quick look at the others). */
export async function fastStartVideos() {
  const rows = await q<{ id: string }>("select id from assets where ready and mime like 'video/%' order by created_at desc");
  let fixed = 0;
  for (const r of rows) {
    try { if (await fastStartAsset(r.id)) fixed++; }
    catch (e) { console.warn("[storage] couldn't move a video's index to the front:", r.id, (e as Error).message); }
  }
  if (fixed) console.log(`[storage] ${fixed} video(s) now start playing straight away (index moved to the front)`);
}

/** The whole file, a piece at a time (for a TV saving it whole). */
export function streamAsset(id: string): ReadableStream<Uint8Array> {
  let n = 0;
  return new ReadableStream({
    async pull(c) {
      let b: Buffer | null;
      try { b = await piece(id, n++); }
      catch (e) { return c.error(e); }
      if (!b) return c.close();
      c.enqueue(new Uint8Array(b));
    },
  });
}
