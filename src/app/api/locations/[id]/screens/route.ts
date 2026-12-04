import { route, json, body, str } from "@/lib/api";
import { logActivity, screenSnapshot } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";

/**
 * Define a screen for a store before any TV is paired ("TV 1 – Drinks"). On site, whoever sets up the
 * TV types the store code and picks this screen, and it starts showing its menu immediately.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const menuId = b.menuId || null;
  if (menuId) await assertMenuAssignable(menuId, loc);
  const screen = (
    await q<any>(
      "insert into screens (location_id, name, menu_id, device_info) values ($1, $2, $3, '{}'::jsonb) returning id, name, menu_id",
      [loc.id, str(b.name, "name", 100), menuId],
    )
  )[0];
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.add", targetId: screen.id, targetName: screen.name,
    summary: `added the screen “${screen.name}”`, before: { id: screen.id }, after: await screenSnapshot(screen.id) });
  return json(screen, 201);
});
