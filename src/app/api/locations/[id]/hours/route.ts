import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { hoursSummary, hoursOf, parseHours } from "@/lib/store-hours";

/**
 * PUT { hours } — a store's opening hours, for offline alerts: 7 entries, Sunday first, each null (closed) or
 * [from, to] in minutes after midnight (to before from runs past midnight; from = to is all day). Its managers can set
 * them too; they know when the store opens.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const hours = parseHours(b.hours);
  if (!hours) throw new HttpError(400, "Give the hours for each day of the week, or mark the day closed");
  const was = hoursOf(loc.open_hours);
  if (JSON.stringify(was) === JSON.stringify(hours) && loc.open_hours) return json({ hours });
  await q("update locations set open_hours = $2::jsonb where id = $1", [loc.id, JSON.stringify(hours)]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.hours", targetId: loc.id, targetName: loc.name,
    summary: `set ${loc.name}'s opening hours to ${hoursSummary(hours)}`, before: { hours: was }, after: { hours } });
  return json({ hours });
});
