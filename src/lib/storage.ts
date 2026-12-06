import fs from "node:fs";
import path from "node:path";
import { q, q1 } from "./db";
import { PART } from "./media";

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
  await q("delete from asset_parts where asset_id = $1", [id]);
  for (let n = 0; n * PART < data.length || n === 0; n++) await savePart(id, n, data.subarray(n * PART, (n + 1) * PART));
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
  for (let n = 0; n * PART < data.length || n === 0; n++) await savePart(id, n, data.subarray(n * PART, (n + 1) * PART));
  await q("delete from asset_blobs where asset_id = $1", [id]);
  return data.length;
}

/** Bytes start..end (inclusive) of a file; keep the range small (a piece or two). null if there is no such file. */
export async function readAsset(id: string, start: number, end: number): Promise<Buffer | null> {
  if (!ID.test(id) || end < start) return null;
  const out: Buffer[] = [];
  for (let n = Math.floor(start / PART); n <= Math.floor(end / PART); n++) {
    const from = Math.max(start - n * PART, 0); // 0-based within the piece
    const to = Math.min(end - n * PART, PART - 1);
    const row = await q1<{ d: unknown }>("select substring(data from $2 for $3) as d from asset_parts where asset_id = $1 and n = $4", [id, from + 1, to - from + 1, n]);
    if (!row) return out.length ? Buffer.concat(out) : null;
    out.push(buf(row.d));
  }
  return Buffer.concat(out);
}

/** The whole file, a piece at a time (for a TV saving it whole). */
export function streamAsset(id: string): ReadableStream<Uint8Array> {
  let n = 0;
  return new ReadableStream({
    async pull(c) {
      let row: { d: unknown } | null;
      try { row = await q1<{ d: unknown }>("select data as d from asset_parts where asset_id = $1 and n = $2", [id, n++]); }
      catch (e) { return c.error(e); }
      if (!row) return c.close();
      c.enqueue(new Uint8Array(buf(row.d)));
    },
  });
}
