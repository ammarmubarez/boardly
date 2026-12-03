import { q } from "./db";
import { locationScope, type User } from "./auth";
import type { Design } from "./design";

export const ONLINE_SECONDS = 90; // TVs poll every 30s

export interface LocationRow {
  id: string; org_id: string; org_name: string; name: string; address: string; city: string; state: string;
  enroll_code: string; default_menu_id: string | null; menu_name: string | null; screens: number; online: number; waiting: number;
}

/** Stores the user may see, with screen counts. Optionally narrowed to one franchise. */
export async function listLocations(u: User, orgId?: string): Promise<LocationRow[]> {
  const scope = locationScope(u, "l", 1);
  const params = [...scope.params];
  let where = scope.where;
  if (orgId) { params.push(orgId); where += ` and l.org_id = $${params.length}`; }
  return q<LocationRow>(
    `select l.id, l.org_id, o.name as org_name, l.name, l.address, l.city, l.state, l.enroll_code,
            l.default_menu_id, m.name as menu_name,
            (count(s.id) filter (where s.token_hash is not null))::int as screens,
            (count(s.id) filter (where s.token_hash is not null and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds'))::int as online,
            (count(s.id) filter (where s.token_hash is null))::int as waiting
       from locations l
       join organizations o on o.id = l.org_id
       left join menus m on m.id = l.default_menu_id
       left join screens s on s.location_id = l.id
      where ${where}
      group by l.id, o.name, m.name
      order by o.name, l.name`,
    params,
  );
}

export interface MenuRow {
  id: string; name: string; org_id: string; org_name: string; location_id: string | null; location_name: string | null;
  version: number; updated_at: string; design: Design;
}

/** Menus the user may open in the editor. */
export async function listMenus(u: User): Promise<MenuRow[]> {
  let where = "true";
  const params: unknown[] = [];
  if (u.role === "org_owner") { where = "m.org_id = $1"; params.push(u.org_id); }
  if (u.role === "location_manager") { where = "m.org_id = $1 and m.location_id = $2"; params.push(u.org_id, u.location_id); }
  return q<MenuRow>(
    `select m.id, m.name, m.org_id, o.name as org_name, m.location_id, l.name as location_name, m.version, m.updated_at, m.design
       from menus m join organizations o on o.id = m.org_id left join locations l on l.id = m.location_id
      where ${where} order by o.name, m.name`,
    params,
  );
}

/** Menus that may be assigned at a given store: franchise-wide ones plus that store's own. */
export function assignableMenus(loc: { id: string; org_id: string }) {
  return q<{ id: string; name: string; location_id: string | null }>(
    "select id, name, location_id from menus where org_id = $1 and (location_id is null or location_id = $2) order by name",
    [loc.org_id, loc.id],
  );
}

export const when = (d: string | Date | null) =>
  d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

export interface MenuListRow {
  id: string; name: string; location_id: string | null; location_name: string | null; updated_at: string; design: Design;
  screens: number;
}

/**
 * Menus for a franchise page (all of them) or a store page (franchise-wide + that store's own), with how many
 * screens show each one (directly, or through a store default).
 */
export function menusFor(orgId: string, locationId?: string) {
  const params: unknown[] = [orgId];
  let where = "m.org_id = $1";
  if (locationId) { params.push(locationId); where += " and (m.location_id is null or m.location_id = $2)"; }
  return q<MenuListRow>(
    `select m.id, m.name, m.location_id, l.name as location_name, m.updated_at, m.design,
            (select count(*)::int from screens s join locations sl on sl.id = s.location_id
              where sl.org_id = m.org_id ${locationId ? "and s.location_id = $2" : ""}
                and coalesce(s.menu_id, sl.default_menu_id) = m.id) as screens
       from menus m left join locations l on l.id = m.location_id
      where ${where}
      order by (m.location_id is null), m.name`,
    params,
  );
}

export interface StoreFormOrg { id: string; name: string; menus: { id: string; name: string }[]; storeMenus: { id: string; name: string; store: string }[] }

/** Franchises the user can add stores to, each with its franchise-wide menus (for the "Add store" dialog). */
export async function storeFormOrgs(u: User, orgId?: string): Promise<StoreFormOrg[]> {
  if (u.role === "location_manager") return [];
  const id = u.role === "org_owner" ? u.org_id : orgId;
  const orgs = await q<{ id: string; name: string }>(
    id ? "select id, name from organizations where id = $1" : "select id, name from organizations order by name", id ? [id] : []);
  const menus = await q<{ id: string; name: string; org_id: string; store: string | null }>(
    `select m.id, m.name, m.org_id, l.name as store from menus m left join locations l on l.id = m.location_id
      ${id ? "where m.org_id = $1" : ""} order by l.name nulls first, m.name`, id ? [id] : []);
  return orgs.map((o) => ({
    ...o,
    menus: menus.filter((m) => m.org_id === o.id && !m.store).map(({ id, name }) => ({ id, name })),
    storeMenus: menus.filter((m) => m.org_id === o.id && m.store).map(({ id, name, store }) => ({ id, name, store: store! })),
  }));
}
