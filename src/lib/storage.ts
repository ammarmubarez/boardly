import fs from "node:fs";
import path from "node:path";
import { q, q1 } from "./db";

/**
 * Uploaded files (photos, videos, logos) are stored in the database (asset_blobs), so a hosted Boardly needs
 * nothing but its database. Files from older installs, kept in ./storage, are moved in on first read.
 */
const LEGACY_DIR = process.env.STORAGE_DIR || path.join(process.cwd(), "storage");
const ID = /^[0-9a-f-]{36}$/;

function legacyPath(id: string) {
  if (!ID.test(id)) throw new Error("bad asset id");
  return path.join(LEGACY_DIR, id);
}

const buf = (v: unknown): Buffer => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array));

export async function saveAsset(id: string, data: Buffer) {
  if (!ID.test(id)) throw new Error("bad asset id");
  await q("insert into asset_blobs (asset_id, data) values ($1, $2) on conflict (asset_id) do update set data = excluded.data", [id, data]);
}

export async function deleteAsset(id: string) {
  await q("delete from asset_blobs where asset_id = $1", [id]);
  await fs.promises.rm(legacyPath(id), { force: true }).catch(() => {});
}

/** The file's size in bytes, or null if there is no such file. */
export async function assetSize(id: string): Promise<number | null> {
  if (!ID.test(id)) return null;
  const row = await q1<{ n: number }>("select octet_length(data)::int as n from asset_blobs where asset_id = $1", [id]);
  if (row) return row.n;
  // an upload from before files moved into the database
  try {
    const data = await fs.promises.readFile(legacyPath(id));
    await saveAsset(id, data);
    return data.length;
  } catch {
    return null;
  }
}

/** The whole file, or bytes start..end (inclusive) of it. */
export async function readAsset(id: string, start?: number, end?: number): Promise<Buffer | null> {
  if (start != null && end != null) {
    const row = await q1<{ d: unknown }>("select substring(data from $2 for $3) as d from asset_blobs where asset_id = $1", [id, start + 1, end - start + 1]);
    return row ? buf(row.d) : null;
  }
  const row = await q1<{ d: unknown }>("select data as d from asset_blobs where asset_id = $1", [id]);
  return row ? buf(row.d) : null;
}
