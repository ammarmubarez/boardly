import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError, type User } from "@/lib/auth";
import { deviceScreen } from "@/lib/device";
import { assertMenuAssignable } from "@/lib/locations";
import { logActivity, screenSnapshot } from "@/lib/activity";

/**
 * POST /api/device/menu { menuId | null } — the TV chooses what it shows, from its Home screen (null = the store's
 * default). Recorded in History as the TV's change, so the owner sees it and can undo it.
 */
export const POST = route(async (req) => {
  const s = await deviceScreen(req);
  const b = await body(req);
  const menuId = b.menuId === null || b.menuId === "" ? null : typeof b.menuId === "string" ? b.menuId : undefined;
  if (menuId === undefined) throw new HttpError(400, "menuId is required");
  if (menuId) await assertMenuAssignable(menuId, { id: s.location_id, org_id: s.org_id });
  if (menuId === s.menu_id) return json({ ok: true });
  const before = await screenSnapshot(s.id);
  await q("update screens set menu_id = $2 where id = $1", [s.id, menuId]);
  const after = await screenSnapshot(s.id);
  const name = menuId ? after?.menu_name : (await q1<{ name: string }>(
    "select m.name from locations l join menus m on m.id = l.default_menu_id where l.id = $1", [s.location_id]))?.name;
  // the TV itself made this change: no login, so History names the TV
  const tv = { id: null, name: `TV “${s.name}”`, email: "", role: "location_manager", org_id: s.org_id, location_id: s.location_id } as unknown as User;
  await logActivity(tv, {
    orgId: s.org_id, locationId: s.location_id, action: "screen.edit", targetId: s.id, targetName: s.name,
    summary: menuId ? `switched to the menu “${name ?? "?"}” from the TV` : `went back to the store's default menu${name ? ` (“${name}”)` : ""} from the TV`,
    before, after,
  });
  return json({ ok: true });
});
