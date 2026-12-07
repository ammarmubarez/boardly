import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";

/**
 * Make the physical TV show a small banner with its name for 5 seconds, so you can tell which one is which.
 * The request stays open long enough for the TV's next poll to see it; the TV shows each request once.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const s = await q1<any>("select id, location_id, token_hash from screens where id = $1", [(await params).id]);
  if (!s) throw new HttpError(404, "Screen not found");
  await getLocationFor(u, s.location_id);
  if (!s.token_hash) throw new HttpError(409, "No TV is paired to this screen yet");
  await q("update screens set identify_until = now() + interval '45 seconds' where id = $1", [s.id]);
  return json({ ok: true });
});
