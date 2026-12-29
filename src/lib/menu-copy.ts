import { q, q1 } from "./db";
import { logActivity, screenSnapshot, storeSnapshot } from "./activity";
import { applyPrices, extractPrices } from "./prices";
import { settle } from "./menu-save";
import type { User } from "./auth";
import type { Design } from "./design";

type Source = { id: string; name: string; org_id: string; location_id: string | null; design: Design };

/** A menu's name at a store: "Drinks – Airport", without the name of the store it's copied from, and not one already there. */
export async function copyName(m: { name: string; org_id: string; location_id: string | null }, store: { id: string; name: string }) {
  const from = m.location_id ? (await q1<{ name: string }>("select name from locations where id = $1", [m.location_id]))?.name : null;
  const base = from && m.name.endsWith(` – ${from}`) ? m.name.slice(0, -from.length - 3) : m.name;
  let name = `${base} – ${store.name}`.slice(0, 100);
  for (let i = 2; await q1("select 1 from menus where org_id = $1 and location_id = $2 and name = $3", [m.org_id, store.id, name]); i++) {
    name = `${base} – ${store.name} ${i}`.slice(0, 100);
  }
  return name;
}

/**
 * Gives a store its own copy of a menu, which is changed without changing any other store's. On a shared menu, what
 * the store charges for itself is written into the copy. `swap`: everything at the store that shows the original
 * (its TVs, its default menu) shows the copy instead. `design`: the editor's version of it, when it has unsaved changes.
 * The caller has checked who may do it.
 */
export async function copyMenu(u: User, m: Source, store: { id: string; name: string }, o: { swap?: boolean; name?: string; design?: Design } = {}) {
  const own = m.location_id ? [] : await q<{ key: string; price: string }>("select key, price from price_overrides where location_id = $1 and menu_id = $2", [store.id, m.id]);
  const s = o.design ? settle(m.org_id, m.design, o.design) : null;
  let design = s?.design ?? m.design;
  if (own.length) {
    // a price just changed in the editor is what was meant for this store, over the one it had
    const prices = (d: Design) => new Map(extractPrices(d).map((e) => [e.key, e.price])), was = prices(m.design), now = prices(design);
    design = applyPrices(design, Object.fromEntries(own.filter((r) => was.get(r.key) === now.get(s?.moved.get(r.key) ?? r.key)).map((r) => [s?.moved.get(r.key) ?? r.key, r.price]))).design;
  }
  const name = await copyName({ ...m, name: o.name || m.name }, store);
  const copy = (await q1<{ id: string; version: number }>(
    "insert into menus (org_id, location_id, name, design) values ($1,$2,$3,$4) returning id, version", [m.org_id, store.id, name, JSON.stringify(design)]))!;
  const kept = (await s?.keep(copy.id)) ?? [];
  await logActivity(u, { orgId: m.org_id, locationId: store.id, action: "menu.create", targetId: copy.id, targetName: name,
    summary: `made “${name}”, a copy of “${m.name}” for ${store.name}`, before: { id: copy.id }, after: { id: copy.id, name, location_id: store.id } });
  if (o.swap) {
    for (const s of await q<{ id: string; name: string }>("select id, name from screens where location_id = $1 and menu_id = $2", [store.id, m.id])) {
      const before = await screenSnapshot(s.id);
      await q("update screens set menu_id = $2 where id = $1", [s.id, copy.id]);
      await logActivity(u, { orgId: m.org_id, locationId: store.id, action: "screen.edit", targetId: s.id, targetName: s.name,
        summary: `switched “${s.name}” to the menu “${name}”`, before, after: await screenSnapshot(s.id) });
    }
    if (await q1("select 1 from locations where id = $1 and default_menu_id = $2", [store.id, m.id])) {
      const before = await storeSnapshot(store.id);
      await q("update locations set default_menu_id = $2 where id = $1", [store.id, copy.id]);
      await logActivity(u, { orgId: m.org_id, locationId: store.id, action: "store.edit", targetId: store.id, targetName: store.name,
        summary: `made “${name}” the default menu of ${store.name}`, before, after: await storeSnapshot(store.id) });
    }
  }
  return { id: copy.id, name, version: copy.version, kept };
}
