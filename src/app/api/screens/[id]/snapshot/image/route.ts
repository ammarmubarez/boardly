import { route } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";
import { dashboardScreen } from "@/lib/snapshots";

/** The latest picture a TV took of its screen (JPEG). */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const s = await dashboardScreen(await apiUser(), (await params).id);
  const r = await q1<{ image: Buffer | Uint8Array | null }>("select image from screen_snapshots where screen_id = $1", [s.id]);
  if (!r?.image) throw new HttpError(404, "No picture yet");
  return new Response(Buffer.from(r.image), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store" } });
});
