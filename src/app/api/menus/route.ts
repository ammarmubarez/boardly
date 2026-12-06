import { route, json, body, str } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, assertOrgAccess, getLocationFor, HttpError } from "@/lib/auth";
import { listMenus } from "@/lib/queries";
import { FORMATS, TEMPLATES, type Design } from "@/lib/design";

/** Menus the signed-in user can open (without their designs). */
export const GET = route(async () => {
  const u = await apiUser();
  return json((await listMenus(u)).map(({ design: _d, ...m }) => m));
});

/**
 * Create a menu from a template.
 *  - location_manager: always a menu for their own store
 *  - org_owner:        franchise-wide (no locationId) or for one of their stores
 *  - platform_admin:   same, for any org (orgId required)  -> "we maintain their menu for them"
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const name = str(b.name, "name");
  const tpl = TEMPLATES[b.template as string] ?? TEMPLATES.blank;

  let orgId: string;
  let locationId: string | null = null;

  if (u.role === "location_manager") {
    orgId = u.org_id!;
    locationId = u.location_id;
  } else {
    orgId = u.role === "org_owner" ? u.org_id! : str(b.orgId, "orgId");
    await assertOrgAccess(u, orgId);
    if (b.locationId) {
      const loc = await getLocationFor(u, b.locationId);
      if (loc.org_id !== orgId) throw new HttpError(400, "Location is not in that organization");
      locationId = loc.id;
    }
  }

  const m = (
    await q<any>("insert into menus (org_id, location_id, name, design) values ($1,$2,$3,$4) returning id, name", [
      orgId, locationId, name, JSON.stringify(withFormat(tpl.design(), b.format)),
    ])
  )[0];
  await logActivity(u, { orgId, locationId, action: "menu.create", targetId: m.id, targetName: name,
    summary: `created the menu “${name}”`, before: { id: m.id }, after: { id: m.id, name, location_id: locationId } });
  return json(m, 201);
});

/** The screen shape picked for a new menu ("portrait", "landscape-3", …); one landscape TV when not given. */
function withFormat(d: Design, key: unknown): Design {
  if (key === undefined || key === "landscape") return d;
  const f = FORMATS.find((x) => x.key === key);
  if (!f) throw new HttpError(400, "Unknown screen shape");
  return { ...d, screen: f.screen };
}
