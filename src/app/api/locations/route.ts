import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { uniqueCode } from "@/lib/locations";
import { TEMPLATES } from "@/lib/design";

/**
 * Add a store to a franchise. Platform admins can add to any org; franchise owners to their own.
 * Optional `menu` sets the store up in the same step:
 *   { menuId }                 -> show an existing franchise-wide menu on every screen of the store
 *   { template, name }         -> create a new menu just for this store and make it the default
 *   { copyFrom, name }         -> copy another menu of the franchise (e.g. another location's) as this store's own
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Not allowed");
  const b = await body(req);
  const orgId = u.role === "org_owner" ? u.org_id! : str(b.orgId, "orgId");
  await assertOrgAccess(u, orgId);

  // validate the menu choice before creating anything
  const menu = b.menu && typeof b.menu === "object" ? (b.menu as Record<string, unknown>) : null;
  if (menu?.menuId) {
    const m = await q1<{ org_id: string; location_id: string | null }>("select org_id, location_id from menus where id = $1", [String(menu.menuId)]);
    if (!m || m.org_id !== orgId || m.location_id) throw new HttpError(400, "That menu can't be used for this store");
  }
  let copy: { name: string; design: unknown } | null = null;
  if (menu?.copyFrom) {
    copy = await q1<{ name: string; design: unknown; org_id: string }>("select name, design, org_id from menus where id = $1", [String(menu.copyFrom)])
      .then((m) => (m && m.org_id === orgId ? m : null));
    if (!copy) throw new HttpError(400, "That menu can't be copied to this store");
  }
  const tpl = menu?.template ? TEMPLATES[String(menu.template)] : undefined;
  if (menu?.template && !tpl) throw new HttpError(400, "Unknown template");

  const name = str(b.name, "name");
  const loc = (
    await q<any>(
      `insert into locations (org_id, name, address, city, state, zip, phone, timezone, enroll_code)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [
        orgId, name,
        str(b.address, "address", 300, false),
        str(b.city, "city", 100, false),
        str(b.state, "state", 50, false),
        str(b.zip, "zip", 20, false),
        str(b.phone, "phone", 40, false),
        str(b.timezone, "timezone", 64, false) || "America/New_York",
        await uniqueCode(),
      ],
    )
  )[0];

  let defaultMenuId: string | null = null;
  if (menu?.menuId) defaultMenuId = String(menu.menuId);
  if (tpl || copy) {
    const menuName = str(menu!.name, "menu name", 200, false) || (copy ? copy.name : `${name} menu`);
    const design = copy ? copy.design : tpl!.design();
    defaultMenuId = (await q<{ id: string }>(
      "insert into menus (org_id, location_id, name, design) values ($1,$2,$3,$4) returning id",
      [orgId, loc.id, menuName, JSON.stringify(design)],
    ))[0].id;
  }
  if (defaultMenuId) {
    await q("update locations set default_menu_id = $2 where id = $1", [loc.id, defaultMenuId]);
    loc.default_menu_id = defaultMenuId;
  }
  return json(loc, 201);
});
