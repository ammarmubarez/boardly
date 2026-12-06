import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { ALERT_MINUTES } from "@/lib/alerts";

/** PATCH { on, minutes } — the franchise's offline alerts: on or off, and how long a TV is offline before they go out. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can change this");
  await assertOrgAccess(u, id);
  const b = await body(req);
  if (typeof b.on !== "boolean") throw new HttpError(400, "on must be true or false");
  if (!ALERT_MINUTES.includes(b.minutes)) throw new HttpError(400, `Choose ${ALERT_MINUTES.join(", ")} minutes`);
  const was = await q1<{ on: boolean; minutes: number }>("select offline_alerts as on, offline_alert_minutes as minutes from organizations where id = $1", [id]);
  if (!was) throw new HttpError(404, "Not found");
  const now = await q1<{ name: string; on: boolean; minutes: number }>(
    "update organizations set offline_alerts = $2, offline_alert_minutes = $3 where id = $1 returning name, offline_alerts as on, offline_alert_minutes as minutes",
    [id, b.on, b.minutes]);
  if (now && (was.on !== now.on || was.minutes !== now.minutes)) {
    await logActivity(u, { orgId: id, action: "franchise.alerts", targetId: id, targetName: now.name,
      summary: now.on ? `set offline alerts to go out after ${now.minutes} minutes` : "turned off offline alerts",
      before: was, after: { on: now.on, minutes: now.minutes } });
  }
  return json({ on: now!.on, minutes: now!.minutes });
});
