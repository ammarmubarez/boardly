import { q, q1 } from "./db";
import { logActivity, priceLabels } from "./activity";
import { HttpError, type User } from "./auth";
import { applyPrices, extractPrices, type PriceEntry } from "./prices";
import { orgMenus, posPrices, type PosPrices } from "./pos";

/**
 * Prices as the franchise thinks of them: one row per item, whichever menus it's drawn on. An item has the price
 * every store charges, and the stores that charge something else. Where those prices are kept (in a shared menu's
 * design, as a store's own price on it, or in the design of a menu made for one store) is worked out here, so the
 * same item on a store's own copy of a menu is still the same item.
 */
export interface PriceItem {
  key: string; category: string; name: string; size: string;
  /** what every store charges; for an item only on stores' own menus, what most of them do */
  price: string;
  /** on a menu every store can show */
  shared: boolean;
  /** store id → its price, for the stores that charge something else */
  own: Record<string, string>;
  /** not `shared`: the stores that have it */
  only: string[];
  /** on one of the TVs (of the store, when the list is one store's) */
  onTv: boolean;
}
export interface PriceList {
  org: { id: string; name: string };
  /** set when this is one store's prices */
  store: { id: string; name: string } | null;
  stores: { id: string; name: string }[];
  items: PriceItem[];
  /** the prices that follow a point of sale, per store */
  pos: Record<string, PosPrices>;
}
/** store null = the price every store charges; price null = this store goes back to it */
export interface PriceEdit { key: string; store: string | null; price: string | null; was?: string }

/** "4", "4.0" and "4.00" are the same price */
export const samePrice = (a: string, b: string) => {
  const x = a.trim(), y = b.trim();
  return x === y || (/^\d+(\.\d+)?$/.test(x) && /^\d+(\.\d+)?$/.test(y) && Number(x) === Number(y));
};

type Menu = { id: string; name: string; location_id: string | null; version: number; entries: Map<string, PriceEntry> };

/** Everything needed to say what each store charges for each item. */
async function load(orgId: string) {
  const [all, stores, screens, rows] = await Promise.all([
    orgMenus(orgId),
    q<{ id: string; name: string; default_menu_id: string | null }>("select id, name, default_menu_id from locations where org_id = $1 order by name", [orgId]),
    q<{ location_id: string; menu_id: string | null }>("select s.location_id, s.menu_id from screens s join locations l on l.id = s.location_id where l.org_id = $1", [orgId]),
    q<{ location_id: string; menu_id: string; key: string; price: string }>(
      "select o.location_id, o.menu_id, o.key, o.price from price_overrides o join menus m on m.id = o.menu_id where m.org_id = $1", [orgId]),
  ]);
  const byStore = new Map(stores.map((s) => [s.id, s]));
  /** store → the menus on its TVs */
  const showing = new Map<string, Set<string>>(stores.map((s) => [s.id, new Set()]));
  const uses = new Map<string, number>();
  for (const t of screens) {
    const m = t.menu_id ?? byStore.get(t.location_id)?.default_menu_id;
    if (m) { showing.get(t.location_id)?.add(m); uses.set(m, (uses.get(m) ?? 0) + 1); }
  }
  const menus: Menu[] = all.map((m) => ({ id: m.id, name: m.name, location_id: m.location_id, version: m.version, entries: new Map(extractPrices(m.design).map((e) => [e.key, e])) }));
  // the shared menu on the most TVs says what an item costs, should two of them disagree
  const shared = menus.filter((m) => !m.location_id).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  const ownMenus = new Map<string, Menu[]>();
  for (const m of menus) if (m.location_id) ownMenus.set(m.location_id, [...(ownMenus.get(m.location_id) ?? []), m]);
  const overrides = new Map(rows.map((r) => [`${r.location_id}|${r.menu_id}|${r.key}`, r.price]));

  /** What a store charges: the price on its TVs first, then on its own menus, then on the shared ones. */
  const at = (store: string, key: string): string | null => {
    const on = showing.get(store) ?? new Set();
    const mine = (ownMenus.get(store) ?? []).filter((m) => m.entries.has(key));
    const both = shared.filter((m) => m.entries.has(key));
    const m = mine.find((x) => on.has(x.id)) ?? both.find((x) => on.has(x.id)) ?? mine[0] ?? both.find((x) => overrides.has(`${store}|${x.id}|${key}`)) ?? both[0];
    if (!m) return null;
    return (m.location_id ? undefined : overrides.get(`${store}|${m.id}|${key}`)) ?? m.entries.get(key)!.price;
  };
  /** What every store charges: the shared menu's price, or what most stores that have it charge. */
  const everyone = (key: string): string | null => {
    const s = shared.find((m) => m.entries.has(key));
    if (s) return s.entries.get(key)!.price;
    const count = new Map<string, number>();
    for (const id of ownMenus.keys()) { const p = at(id, key); if (p !== null) count.set(p, (count.get(p) ?? 0) + 1); }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  return { stores, showing, menus, shared, ownMenus, overrides, at, everyone };
}

/**
 * The prices of a franchise, or of one store (`storeId`): then only what that store can show, and only its own
 * prices. Null when the user may not see it (a store manager sees their own store's only).
 */
export async function priceList(u: User, orgId: string, storeId?: string | null): Promise<PriceList | null> {
  if (u.role !== "platform_admin" && u.org_id !== orgId) return null;
  if (u.role === "location_manager" && (!storeId || u.location_id !== storeId)) return null;
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [orgId]);
  if (!org) return null;
  const [d, pos] = await Promise.all([load(orgId), posPrices(orgId, storeId ?? undefined)]);
  const store = storeId ? d.stores.find((s) => s.id === storeId) : null;
  if (storeId && !store) return null;
  const stores = (store ? [store] : d.stores).map(({ id, name }) => ({ id, name }));
  const showing = new Set(stores.flatMap((s) => [...(d.showing.get(s.id) ?? [])]));

  const items = new Map<string, PriceItem>();
  for (const m of [...d.shared, ...stores.flatMap((s) => d.ownMenus.get(s.id) ?? [])]) {
    for (const [key, e] of m.entries) {
      const had = items.get(key);
      if (had) had.onTv ||= showing.has(m.id);
      else items.set(key, { key, category: e.category, name: e.name, size: e.size, price: e.price, shared: !m.location_id, own: {}, only: [], onTv: showing.has(m.id) });
    }
  }
  for (const it of items.values()) {
    // an item that isn't on a shared menu: another store's price for it is none of this store's business
    it.price = (store && !it.shared ? d.at(store.id, it.key) : d.everyone(it.key)) ?? it.price;
    for (const s of stores) {
      if (!it.shared && !(d.ownMenus.get(s.id) ?? []).some((m) => m.entries.has(it.key))) continue;
      if (!it.shared) it.only.push(s.id);
      const p = d.at(s.id, it.key);
      if (p !== null && !samePrice(p, it.price)) it.own[s.id] = p;
    }
  }
  return { org, store: store ? stores[0] : null, stores, items: [...items.values()], pos };
}

/**
 * Saves price changes wherever those prices are kept. A new price for every store reaches each store that charged
 * the old one, on shared menus and on its own menus alike; a store that charges something else, or whose price follows
 * its point of sale, keeps its price. Who may do it is checked here: a store manager changes their own store's only.
 * `everywhere`: the edits are a store's, to charge at every store: "same" leaves the stores that charge something else
 * as they are, "all" changes those too.
 */
export async function savePrices(u: User, orgId: string, edits: PriceEdit[], everywhere?: "same" | "all") {
  if (u.role !== "platform_admin" && u.org_id !== orgId) throw new HttpError(404, "Not found");
  if (u.role === "location_manager" && (everywhere || edits.some((e) => e.store !== u.location_id))) throw new HttpError(404, "Not found");
  const [d, pos] = await Promise.all([load(orgId), everywhere || edits.some((e) => !e.store) ? posPrices(orgId) : {}]);
  const known = new Set(d.stores.map((s) => s.id));
  const follows = new Map(Object.entries(pos as Record<string, PosPrices>).map(([id, p]) => [id, new Set(p.keys)]));

  const base: Record<string, Record<string, string>> = {};
  /** store|key → the price it should end up with; null = what every store charges */
  const want = new Map<string, { store: string; key: string; price: string | null }>();
  const now = new Map<string, string>();
  for (const e of edits.map((x) => ({ ...x })).sort((a, b) => Number(!!a.store) - Number(!!b.store))) { // every store's price first
    const everyone = d.everyone(e.key);
    if (e.store && !known.has(e.store)) throw new HttpError(404, "Store not found");
    const was = e.store ? d.at(e.store, e.key) : everyone;
    if (was === null || everyone === null) throw new HttpError(400, `Unknown item: ${e.key}`);
    if (e.was !== undefined && !samePrice(e.was, was)) throw new HttpError(409, "Someone else just changed one of these prices. Reload to see the latest.");
    if (e.store && !everywhere) { want.set(`${e.store}|${e.key}`, { store: e.store, key: e.key, price: e.price }); continue; }
    if (everywhere) e.price ??= everyone; // emptied: back to what every store charges
    if (e.price === null) throw new HttpError(400, "Type a price");
    now.set(e.key, e.price);
    for (const m of d.shared) if (m.entries.has(e.key)) (base[m.id] ??= {})[e.key] = e.price;
    for (const s of d.stores) {
      const p = d.at(s.id, e.key);
      if (p === null) continue;
      const keeps = follows.get(s.id)?.has(e.key) || (!samePrice(p, everyone) && everywhere !== "all" && s.id !== e.store);
      want.set(`${s.id}|${e.key}`, { store: s.id, key: e.key, price: keeps ? p : null });
    }
  }

  // each store's price, on every menu it can show
  const stores: Record<string, Record<string, Record<string, string | null>>> = {}; // menu → store → key → own price
  for (const w of want.values()) {
    const everyone = now.get(w.key) ?? d.everyone(w.key)!;
    const price = w.price ?? everyone;
    for (const m of d.ownMenus.get(w.store) ?? []) if (m.entries.has(w.key)) (base[m.id] ??= {})[w.key] = price;
    for (const m of d.shared) {
      const e = m.entries.get(w.key);
      if (!e) continue;
      const own = samePrice(price, base[m.id]?.[w.key] ?? e.price) ? null : price;
      if ((d.overrides.get(`${w.store}|${m.id}|${w.key}`) ?? null) !== own) ((stores[m.id] ??= {})[w.store] ??= {})[w.key] = own;
    }
  }
  const names = Object.fromEntries(d.stores.map((s) => [s.id, s.name]));
  for (const m of d.menus) {
    const changed = Object.fromEntries(Object.entries(base[m.id] ?? {}).filter(([k, p]) => p !== m.entries.get(k)!.price));
    if (Object.keys(changed).length || stores[m.id]) await saveMenu(u, m.id, m.version, changed, stores[m.id] ?? {}, names);
  }
}

/** One menu's prices: its own (`base`, in its design) and stores' own prices on it (null = none), with a line in the history. */
async function saveMenu(u: User, id: string, version: number, base: Record<string, string>, stores: Record<string, Record<string, string | null>>, names: Record<string, string>) {
  const menu = (await q1<any>("select * from menus where id = $1", [id]))!;
  const baseChanged = Object.keys(base).length > 0;
  let design = menu.design;
  if (baseChanged) {
    design = applyPrices(menu.design, base).design;
    // guarded by the menu's version; stores' own prices are independent rows
    const r = menu.version === version ? await q<any>(
      "update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning version", [id, JSON.stringify(design), version]) : [];
    if (!r[0]) throw new HttpError(409, `“${menu.name}” was changed by someone else. Reload to see the latest.`);
  }
  const beforeOv: Record<string, Record<string, string | null>> = {};
  for (const [store, prices] of Object.entries(stores)) {
    const had = new Map((await q<{ key: string; price: string }>("select key, price from price_overrides where location_id = $1 and menu_id = $2", [store, id])).map((r) => [r.key, r.price]));
    beforeOv[store] = {};
    for (const [key, price] of Object.entries(prices)) {
      beforeOv[store][key] = had.get(key) ?? null;
      if (price === null) await q("delete from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [store, id, key]);
      else await q(`insert into price_overrides (location_id, menu_id, key, price) values ($1, $2, $3, $4)
                    on conflict (location_id, menu_id, key) do update set price = excluded.price, updated_at = now()`, [store, id, key, price]);
    }
  }
  const ids = Object.keys(stores);
  const common = { menuId: id, franchiseMenu: !menu.location_id, labels: priceLabels(design), storeNames: Object.fromEntries(ids.map((s) => [s, names[s] ?? ""])) };
  await logActivity(u, {
    orgId: menu.org_id, locationId: menu.location_id ?? (!baseChanged && ids.length === 1 ? ids[0] : null),
    action: "prices.edit", targetId: id, targetName: menu.name, summary: `changed prices on “${menu.name}”`,
    before: { ...common, ...(baseChanged ? { design: menu.design } : {}), overrides: beforeOv },
    after: { ...common, ...(baseChanged ? { design } : {}), overrides: stores },
  });
}
