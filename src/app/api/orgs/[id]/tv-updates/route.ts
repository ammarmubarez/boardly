import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { hoursText, validMinutes } from "@/lib/tv-updates";

/**
 * PATCH { auto, from, to } — the franchise's automatic TV app updates: on or off, and the quiet hours they happen in
 * (minutes after midnight, in each store's own time zone). Franchise owners and platform admins.
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can change this");
  await assertOrgAccess(u, id);
  const b = await body(req);
  if (typeof b.auto !== "boolean") throw new HttpError(400, "auto must be true or false");
  if (!validMinutes(b.from) || !validMinutes(b.to)) throw new HttpError(400, "Choose a start and an end time");
  if (b.from === b.to) throw new HttpError(400, "The start and end times can't be the same");
  const was = await q1<{ auto: boolean; from: number; to: number }>(
    `select tv_auto_update as auto, tv_update_from as "from", tv_update_to as "to" from organizations where id = $1`, [id]);
  if (!was) throw new HttpError(404, "Not found");
  const now = await q1<{ name: string; auto: boolean; from: number; to: number }>(
    `update organizations set tv_auto_update = $2, tv_update_from = $3, tv_update_to = $4 where id = $1
     returning name, tv_auto_update as auto, tv_update_from as "from", tv_update_to as "to"`, [id, b.auto, b.from, b.to]);
  if (now && (was.auto !== now.auto || was.from !== now.from || was.to !== now.to)) {
    await logActivity(u, { orgId: id, action: "franchise.updates", targetId: id, targetName: now.name,
      summary: now.auto ? `set TV app updates to happen between ${hoursText(now.from, now.to)}` : "turned off automatic TV app updates",
      before: was, after: { auto: now.auto, from: now.from, to: now.to } });
  }
  return json(now);
});
