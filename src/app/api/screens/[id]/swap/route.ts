import { route, json, body } from "@/lib/api";
import { logActivity, screenSnapshot } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * "This TV should be Screen 2": the TV on this screen and whatever is on `with` (another TV, or nothing)
 * trade places. Screens keep their TVs' connections; it's the screen's identity (name + menu) that moves,
 * so no TV has to pair again. The TVs switch menus on their next poll.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const id = (await params).id;
  const other = (await body(req)).with;
  if (typeof other !== "string" || !UUID.test(other) || other === id) throw new HttpError(400, "Pick another screen");
  const a = await q1<any>("select id, location_id from screens where id = $1", [id]);
  const b = await q1<any>("select id, location_id from screens where id = $1", [other]);
  if (!a || !b) throw new HttpError(404, "Screen not found");
  if (a.location_id !== b.location_id) throw new HttpError(400, "Both screens must be in the same store");
  const loc = await getLocationFor(u, a.location_id); // tenant scope
  const before = { a: await screenSnapshot(a.id), b: await screenSnapshot(b.id) };
  await q(
    `update screens s set name = o.name, menu_id = o.menu_id
       from screens o
      where s.id in ($1, $2) and o.id in ($1, $2) and o.id <> s.id`,
    [a.id, b.id],
  );
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.swap", targetId: a.id, targetName: `${before.a!.name} and ${before.b!.name}`,
    summary: `swapped the TVs of “${before.a!.name}” and “${before.b!.name}”`, before, after: { a: await screenSnapshot(a.id), b: await screenSnapshot(b.id) },
    details: [{ label: before.a!.name, from: before.a!.menu_name || "Store default menu", to: before.b!.menu_name || "Store default menu" }] });
  return json({ ok: true });
});
