import { route, json, body, str } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { uniqueCode } from "@/lib/locations";
import { copyStore } from "@/lib/copy-store";
import { TEMPLATES } from "@/lib/design";
import { validTimeZone } from "@/lib/stores";

const zone = (tz: string) => { if (!validTimeZone(tz)) throw new HttpError(400, "That isn't a time zone, e.g. America/New_York"); return tz; };

/** GET /api/locations[?orgId=] — the stores the signed-in user can see, each with its screens (for scripts). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const orgId = new URL(req.url).searchParams.get("orgId");
  const where = u.role === "platform_admin" ? (orgId ? "l.org_id = $1" : "true")
    : u.role === "org_owner" ? "l.org_id = $1" : "l.id = $1";
  const param = u.role === "platform_admin" ? (orgId ? [orgId] : []) : u.role === "org_owner" ? [u.org_id] : [u.location_id];
  const stores = await q<{ id: string; org_id: string; name: string; default_menu_id: string | null; enroll_code: string }>(
    `select l.id, l.org_id, l.name, l.default_menu_id, l.enroll_code from locations l where ${where} order by l.created_at, l.name`, param);
  const screens = stores.length ? await q<{ id: string; location_id: string; name: string; menu_id: string | null }>(
    "select id, location_id, name, menu_id from screens where location_id = any($1::uuid[]) order by created_at, name", [stores.map((x) => x.id)]) : [];
  return json(stores.map((x) => ({ ...x, screens: screens.filter((sc) => sc.location_id === x.id).map(({ location_id: _l, ...sc }) => sc) })));
});

/**
 * Add a store to a franchise. Platform admins can add to any org; franchise owners to their own.
 * Optional `menu` sets the store up in the same step:
 *   { menuId }                 -> show an existing franchise-wide menu on every screen of the store
 *   { template, name }         -> create a new menu just for this store and make it the default
 *   { copyFrom, name }         -> copy another menu of the franchise (e.g. another location's) as this store's own
 * Or `like`, another store of the franchise: the new one starts with its menus, prices, hours and list of TVs.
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
  if (b.like) {
    const from = await q1<{ id: string; org_id: string; name: string; timezone: string }>("select id, org_id, name, timezone from locations where id = $1 and org_id = $2", [String(b.like), orgId]);
    if (!from) throw new HttpError(400, "That store can't be copied");
    const made = await copyStore(from, {
      name, address: str(b.address, "address", 300, false), city: str(b.city, "city", 100, false), state: str(b.state, "state", 50, false),
      zip: str(b.zip, "zip", 20, false), phone: str(b.phone, "phone", 40, false), timezone: zone(str(b.timezone, "timezone", 64, false) || from.timezone),
    }, await uniqueCode());
    await logActivity(u, { orgId, locationId: made.loc.id, action: "store.create", targetId: made.loc.id, targetName: name, summary: `added the store ${name}, set up like ${from.name}` });
    const { tv_pin_hash: _h, ...rest } = made.loc;
    return json({ ...rest, copied: { menus: made.menus, prices: made.prices, tvs: made.tvs } }, 201);
  }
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
        zone(str(b.timezone, "timezone", 64, false) || "America/New_York"),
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
  // no menu chosen: the store shows the franchise's own logo if it uses it, like its other stores (or else Boardly's)
  if (!defaultMenuId) defaultMenuId = (await q<{ m: string | null }>("select case when own_logo then logo_menu_id end as m from organizations where id = $1", [orgId]))[0]?.m ?? null;
  if (defaultMenuId) {
    await q("update locations set default_menu_id = $2 where id = $1", [loc.id, defaultMenuId]);
    loc.default_menu_id = defaultMenuId;
  }
  await logActivity(u, { orgId, locationId: loc.id, action: "store.create", targetId: loc.id, targetName: name, summary: `added the store ${name}` });
  return json(loc, 201);
});
