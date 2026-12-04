import { q1 } from "@/lib/db";
import { assetSize, readAsset } from "@/lib/storage";

/**
 * Serves uploaded media. Public by design (ids are random UUIDs) so TVs can fetch them without
 * credentials. Supports HTTP Range, which Android TV's video player requires for MP4 seeking.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const asset = await q1<{ mime: string }>("select mime from assets where id = $1", [id]);
  if (!asset) return new Response("Not found", { status: 404 });
  const size = await assetSize(id);
  if (size == null) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": asset.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (range) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : size - 1;
    if (!range[1] && range[2]) {
      start = Math.max(0, size - parseInt(range[2], 10));
      end = size - 1;
    }
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const part = await readAsset(id, start, end);
    if (!part) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(part.length) },
    });
  }

  const data = await readAsset(id);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
}
