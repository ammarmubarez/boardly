import { q, q1 } from "@/lib/db";
import { route, json } from "@/lib/api";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { PART, assetSize, partsIn, readAsset, savePart, streamAsset } from "@/lib/storage";
import { deleteFile } from "@/lib/files";

const ID = /^[0-9a-f-]{36}$/;
const metaCache = new Map<string, { mime: string; size: number }>();

/**
 * Serves uploaded media. Public by design (ids are random UUIDs) so TVs can fetch them without
 * credentials. Supports HTTP Range, which Android TV's video player requires for MP4 seeking. A range is answered
 * with at most the rest of one stored piece (4 MB): players ask for "bytes=0-" and then carry on from where the answer
 * ended, so the server never reads a whole video into memory, and the next ask starts on a piece, which the server
 * keeps in memory for the next TV (src/lib/storage.ts). A request for the whole file is streamed a piece at a time.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID.test(id)) return new Response("Not found", { status: 404 });
  let meta = metaCache.get(id);
  if (!meta) {
    const asset = await q1<{ mime: string; ready: boolean; size: number }>("select mime, ready, size from assets where id = $1", [id]);
    if (!asset?.ready) return new Response("Not found", { status: 404 });
    const size = asset.size > 0 ? asset.size : await assetSize(id);
    if (size == null) return new Response("Not found", { status: 404 });
    meta = { mime: asset.mime, size };
    if (metaCache.size >= 2000) {
      const oldest = metaCache.keys().next().value;
      if (oldest) metaCache.delete(oldest);
    }
    metaCache.set(id, meta);
  }
  const { mime, size } = meta;

  const headers: Record<string, string> = {
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (range) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : size - 1;
    if (!range[1] && range[2]) {
      start = Math.max(0, size - parseInt(range[2], 10));
      end = size - 1;
    }
    // an open range ("bytes=X-", what players send) ends with its piece; a small closed one is answered as asked
    const pieceEnd = (Math.floor(start / PART) + 1) * PART - 1;
    end = Math.min(end, size - 1, range[2] && end - start < PART ? start + PART - 1 : pieceEnd);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const part = await readAsset(id, start, end);
    if (!part) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${start + part.length - 1}/${size}`, "Content-Length": String(part.length) },
    });
  }

  return new Response(streamAsset(id), { headers: { ...headers, "Content-Length": String(size) } });
}

/** One piece of an upload started with POST /api/assets (JSON): ?n=0, 1, … in any order; the last one makes it ready. */
export const PUT = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await apiUser();
  const { id } = await params;
  if (!ID.test(id)) throw new HttpError(404, "Not found");
  const a = await q1<{ org_id: string; size: number; ready: boolean }>("select org_id, size, ready from assets where id = $1", [id]);
  if (!a) throw new HttpError(404, "Not found");
  await assertOrgAccess(u, a.org_id);
  if (a.ready) throw new HttpError(409, "This file is already uploaded");
  const parts = Math.max(1, Math.ceil(a.size / PART));
  const n = Number(new URL(req.url).searchParams.get("n"));
  if (!Number.isInteger(n) || n < 0 || n >= parts) throw new HttpError(400, "n is out of range");
  const want = n === parts - 1 ? a.size - n * PART : PART;
  if (Number(req.headers.get("content-length") || want) !== want) throw new HttpError(400, `Piece ${n} should be ${want} bytes`);
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length !== want) throw new HttpError(400, `Piece ${n} should be ${want} bytes`);
  await savePart(id, n, data);
  const got = await partsIn(id);
  const done = got.count === parts && got.bytes === a.size;
  if (done) await q("update assets set ready = true where id = $1", [id]);
  return json({ done, received: got.bytes });
});

/** Delete a file; it comes off the menus that show it too (src/lib/files.ts), or with ?unused=1 only if none does. Owners and Boardly's team. */
export const DELETE = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await apiUser();
  const { id } = await params;
  if (!ID.test(id)) throw new HttpError(404, "Not found");
  const res = await deleteFile(u, id, new URL(req.url).searchParams.get("unused") === "1");
  metaCache.delete(id);
  return json(res);
});
