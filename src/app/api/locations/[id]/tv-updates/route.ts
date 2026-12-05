import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { hoursText, validMinutes } from "@/lib/tv-updates";

/**
 * PATCH { from, to } — this store's own quiet hours for TV app updates (it closes at a different time from the
 * rest of the franchise), or { from: null } to follow the franchise's hours again.
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const own = b.from !== null;
  if (own && (!validMinutes(b.from) || !validMinutes(b.to))) throw new HttpError(400, "Choose a start and an end time");
  if (own && b.from === b.to) throw new HttpError(400, "The start and end times can't be the same");
  const from = own ? (b.from as number) : null, to = own ? (b.to as number) : null;
  if (loc.tv_update_from === from && loc.tv_update_to === to) return json({ ok: true });
  await q("update locations set tv_update_from = $2, tv_update_to = $3 where id = $1", [loc.id, from, to]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "franchise.updates", targetId: loc.id, targetName: loc.name,
    summary: own ? `set ${loc.name}'s TV app updates to happen between ${hoursText(from!, to!)}` : `set ${loc.name}'s TV app updates to follow the franchise's hours`,
    before: { from: loc.tv_update_from, to: loc.tv_update_to }, after: { from, to } });
  return json({ ok: true });
});
