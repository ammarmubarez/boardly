import { q, q1 } from "./db";
import { locationScope, type User } from "./auth";
import type { Design, ScreenFormat, Slide } from "./design";
import { extractPrices, type PriceEntry } from "./prices";

/** a TV in the TV simulator isn't counted with the real ones (README: TV simulator) */
const REAL_TV = "coalesce(s.device_info->>'ua', '') not like '%BoardlySim%'";
export const ONLINE_SECONDS = 100; // TVs check in every 30s, so 100s allows two missed check-ins

export interface LocationRow {
  id: string; org_id: string; org_name: string; name: string; address: string; city: string; state: string;
  zip: string; phone: string; timezone: string; enroll_code: string; default_menu_id: string | null; menu_name: string | null; screens: number; online: number; waiting: number;
}

/** Stores the user may see, with screen counts. Optionally narrowed to one franchise. */
export async function listLocations(u: User, orgId?: string): Promise<LocationRow[]> {
  const scope = locationScope(u, "l", 1);
  const params = [...scope.params];
  let where = scope.where;
  if (orgId) { params.push(orgId); where += ` and l.org_id = $${params.length}`; }
  return q<LocationRow>(
    `select l.id, l.org_id, o.name as org_name, l.name, l.address, l.city, l.state, l.zip, l.phone, l.timezone, l.enroll_code,
            l.default_menu_id, m.name as menu_name,
            (count(s.id) filter (where s.token_hash is not null and ${REAL_TV}))::int as screens,
            (count(s.id) filter (where s.token_hash is not null and ${REAL_TV} and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds'))::int as online,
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

export interface ScreenTreeRow {
  id: string; location_id: string; name: string; menu_id: string | null; menu_name: string | null; claimed: boolean; online: boolean; last_seen_at: string | null;
  /** for the TV's ··· menu (src/components/forms.tsx ScreenActions) */
  device_info: Record<string, unknown>; app_version: string; rotation: number; span_part: number | null; menu_screen: ScreenFormat | null;
  serial: string | null; mac: string | null; hw_source: string | null;
}

/** Every screen in the stores the user may see (optionally one franchise's), for the Stores tree. */
export async function listScreensTree(u: User, orgId?: string): Promise<ScreenTreeRow[]> {
  const scope = locationScope(u, "l", 1);
  const params = [...scope.params];
  if (orgId) params.push(orgId);
  const rows = await q<ScreenTreeRow>(
    `select s.id, s.location_id, s.name, s.menu_id, m.name as menu_name, (s.token_hash is not null) as claimed,
            (s.token_hash is not null and s.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds') as online, s.last_seen_at,
            s.device_info, s.app_version, s.rotation, s.span_part, coalesce(m.design, dm.design)->'screen' as menu_screen, s.serial, s.mac, s.hw_source
       from screens s join locations l on l.id = s.location_id left join menus m on m.id = s.menu_id left join menus dm on dm.id = l.default_menu_id
      where ${scope.where}${orgId ? ` and l.org_id = $${params.length}` : ""}
      order by s.name`,
    params,
  );
  return rows.map((r) => ({ ...r, last_seen_at: r.last_seen_at && new Date(r.last_seen_at).toISOString() }));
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
  return q<{ id: string; name: string; location_id: string | null; slide: Slide | null; screen: ScreenFormat | null }>(
    "select id, name, location_id, design->'slides'->0 as slide, design->'screen' as screen from menus where org_id = $1 and (location_id is null or location_id = $2) order by name",
    [loc.org_id, loc.id],
  );
}

/** slide: the menu's first slide, for its picture in the tree (null on an empty menu) */
export interface TreeMenu { id: string; name: string; org_id: string; location_id: string | null; slide?: Slide | null; screen?: ScreenFormat | null }

/** Every menu of the franchises the user may see (optionally one), so the Stores tree can offer the right ones per store. */
export async function treeMenus(u: User, orgId?: string): Promise<TreeMenu[]> {
  const id = u.role === "platform_admin" ? orgId : u.org_id;
  const rows = await q<TreeMenu & { rev: string }>(
    `select id, name, org_id, location_id, ${REV} as rev from menus ${u.role === "location_manager" ? "where org_id = $1 and (location_id is null or location_id = $2)" : id ? "where org_id = $1" : ""} order by name`,
    u.role === "location_manager" ? [u.org_id, u.location_id] : id ? [id] : []);
  return withPictures(rows);
}

/**
 * Menu pictures (each menu's first slide) are kept in memory by version: Home and the store pages re-read themselves
 * every few seconds, and the slides are nearly all of what they'd read from the database.
 */
const REV = "version || '/' || extract(epoch from updated_at)";
const pictures = new Map<string, { rev: string; slide: Slide | null; screen: ScreenFormat | null }>();
async function withPictures<T extends { id: string; rev: string }>(rows: T[]) {
  const missing = rows.filter((r) => pictures.get(r.id)?.rev !== r.rev).map((r) => r.id);
  if (missing.length) {
    if (pictures.size > 2000) pictures.clear();
    for (const m of await q<{ id: string; rev: string; slide: Slide | null; screen: ScreenFormat | null }>(
      `select id, ${REV} as rev, design->'slides'->0 as slide, design->'screen' as screen from menus where id = any($1::uuid[])`, [pictures.size ? missing : rows.map((r) => r.id)])) pictures.set(m.id, m);
  }
  return rows.map(({ rev: _r, ...r }) => ({ ...r, slide: pictures.get(r.id)?.slide ?? null, screen: pictures.get(r.id)?.screen ?? null }));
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

// ---------------------------------------------------------------- prices across stores

export interface PriceBook {
  org: { id: string; name: string };
  /** set when this is one store's prices; null for the franchise's prices (every store at once) */
  store: { id: string; name: string } | null;
  /** the stores whose own prices are included: just `store`, or every store of the franchise */
  stores: { id: string; name: string }[];
  menus: PriceBookMenu[];
}
export interface PriceBookMenu {
  id: string;
  name: string;
  version: number;
  /** null = franchise-wide (every store can show it; stores can have their own prices) */
  storeId: string | null;
  storeName: string | null;
  /** the signed-in user may change the menu's own prices (franchise price, or the price of a store-only menu) */
  canEditBase: boolean;
  /** one store's prices: the menu is on one of that store's TVs (or is its default menu) */
  onTv: boolean;
  entries: PriceEntry[];
  /** storeId -> key -> that store's own price */
  overrides: Record<string, Record<string, string>>;
}

/**
 * Prices for one store (`storeId`): that store's own menus plus the franchise-wide menus, with that store's own
 * prices. Or, without `storeId`, the franchise's prices: franchise-wide menus with every store's own prices
 * (for owners and platform admins). Null when the user may not see it.
 */
export async function priceBook(u: User, orgId: string, storeId?: string | null): Promise<PriceBook | null> {
  if (u.role !== "platform_admin" && u.org_id !== orgId) return null;
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [orgId]);
  if (!org) return null;
  let store: { id: string; name: string; default_menu_id: string | null } | null = null;
  if (storeId) {
    if (u.role === "location_manager" && u.location_id !== storeId) return null;
    store = await q1("select id, name, default_menu_id from locations where id = $1 and org_id = $2", [storeId, orgId]);
    if (!store) return null;
  } else if (u.role === "location_manager") {
    return null; // a store manager sees their own store's prices only
  }
  const stores = store ? [{ id: store.id, name: store.name }]
    : await q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [orgId]);
  const menus = await q<any>(
    `select m.id, m.name, m.version, m.design, m.location_id, l.name as store_name
       from menus m left join locations l on l.id = m.location_id
      where m.org_id = $1 and ${store ? "(m.location_id is null or m.location_id = $2)" : "m.location_id is null"}
      order by m.location_id nulls last, m.name`, store ? [orgId, store.id] : [orgId]);
  const ov = await q<{ location_id: string; menu_id: string; key: string; price: string }>(
    `select o.location_id, o.menu_id, o.key, o.price from price_overrides o join menus m on m.id = o.menu_id
      where m.org_id = $1 ${store ? "and o.location_id = $2" : ""}`, store ? [orgId, store.id] : [orgId]);
  const onTv = new Set<string>();
  if (store) {
    if (store.default_menu_id) onTv.add(store.default_menu_id);
    for (const r of await q<{ menu_id: string }>("select menu_id from screens where location_id = $1 and menu_id is not null", [store.id])) onTv.add(r.menu_id);
  }
  const list = menus.map((m): PriceBookMenu => {
    const overrides: Record<string, Record<string, string>> = {};
    for (const o of ov) if (o.menu_id === m.id) (overrides[o.location_id] ??= {})[o.key] = o.price;
    return {
      id: m.id, name: m.name, version: m.version, storeId: m.location_id, storeName: m.store_name,
      canEditBase: u.role !== "location_manager" || m.location_id === u.location_id,
      onTv: !!store && (onTv.has(m.id) || m.location_id === store.id),
      entries: extractPrices(m.design), overrides,
    };
  });
  // one store: what's on its TVs first
  if (store) list.sort((a, b) => Number(b.onTv) - Number(a.onTv));
  return { org, store: store && { id: store.id, name: store.name }, stores, menus: list };
}

export interface MenuCard {
  id: string; name: string; org_id: string; location_id: string | null; location_name: string | null; updated_at: string;
  slide: Slide | null; screen: ScreenFormat | null; slides: number; is_default: boolean;
  /** the TVs showing it: their own pick, or their store's default */
  on: { id: string; name: string; store: string }[];
}
/** A franchise's menus as cards, or what one store can show (its own menus and the franchise's), with the TVs each is on. */
export async function menuCards(orgId: string, storeId?: string): Promise<MenuCard[]> {
  const params = storeId ? [orgId, storeId] : [orgId];
  const [menus, on] = await Promise.all([
    q<Omit<MenuCard, "on" | "slide" | "screen"> & { rev: string }>(
      `select m.id, m.name, m.org_id, m.location_id, l.name as location_name, m.updated_at, m.version || '/' || extract(epoch from m.updated_at) as rev,
              coalesce(jsonb_array_length(m.design->'slides'), 0)::int as slides,
              exists (select 1 from locations d where d.default_menu_id = m.id ${storeId ? "and d.id = $2" : ""}) as is_default
         from menus m left join locations l on l.id = m.location_id
        where m.org_id = $1 ${storeId ? "and (m.location_id is null or m.location_id = $2)" : ""}
        order by lower(m.name)`, params).then(withPictures),
    q<{ menu: string; id: string; name: string; store: string }>(
      `select coalesce(s.menu_id, l.default_menu_id) as menu, s.id, s.name, l.name as store
         from screens s join locations l on l.id = s.location_id
        where l.org_id = $1 ${storeId ? "and l.id = $2" : ""} and coalesce(s.menu_id, l.default_menu_id) is not null
        order by l.name, s.name`, params),
  ]);
  return menus.map((m) => ({ ...m, updated_at: new Date(m.updated_at).toISOString(), on: on.filter((o) => o.menu === m.id).map(({ id, name, store }) => ({ id, name, store })) }));
}
