import { route, json } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";

/**
 * Unpair the TV but keep the screen (its name and menu). The old device is signed out on its next
 * poll and returns to the code screen; a replacement TV can then claim this screen.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const s = await q1<any>("select id, location_id, name from screens where id = $1", [(await params).id]);
  if (!s) throw new HttpError(404, "Screen not found");
  const loc = await getLocationFor(u, s.location_id);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.disconnect", targetId: s.id, targetName: s.name,
    summary: `disconnected the TV from “${s.name}”` });
  await q("update screens set token_hash = null, device_info = '{}'::jsonb, last_seen_at = null, identify_until = null, serial = null, mac = null, hw_source = null, vitals = null, vitals_at = null where id = $1", [s.id]);
  return json({ ok: true });
});
