import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

/**
 * "Boardly Helper.exe" for a computer at a store (built by helper/build.mjs during the build). Streamed from disk
 * so the server doesn't hold it in memory. (Not pre-compressed: Next drops a route's content-encoding header.)
 */
export const dynamic = "force-dynamic";

const EXE = () => path.join(process.cwd(), "helper", "dist", "Boardly Helper.exe");

export async function GET() {
  const exe = EXE();
  let size: number;
  try { size = fs.statSync(exe).size; } catch {
    return new Response("Boardly Helper isn't available on this server yet. Try again after the next update.", { status: 404 });
  }
  return new Response(Readable.toWeb(fs.createReadStream(exe)) as ReadableStream, {
    headers: {
      "content-type": "application/vnd.microsoft.portable-executable",
      "content-disposition": 'attachment; filename="Boardly Helper.exe"',
      "content-length": String(size),
      "cache-control": "no-cache",
    },
  });
}
