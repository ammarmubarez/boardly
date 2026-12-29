import { q } from "./db";
import { fit, fold } from "./match";
import { extractPrices } from "./prices";
import type { Design } from "./design";
import type { User } from "./auth";

/** Search from anywhere (the first line of the sidebar): every store, TV, menu and menu item the person may open. */
export interface Hit {
  kind: "franchise" | "store" | "tv" | "menu" | "item";
  id: string; title: string; sub: string;
  href: string;
  /** an item more than one store sells: which store's price list to open */
  stores?: { id: string; name: string }[];
}
export interface HitGroup { kind: Hit["kind"]; total: number; hits: Hit[] }

/** the items on each menu, kept by version: reading every design for each letter typed would be slow */
const items = new Map<string, { version: number; list: { name: string; category: string }[] }>();
async function itemsOf(menus: { id: string; version: number }[]) {
  const stale = menus.filter((m) => items.get(m.id)?.version !== m.version).map((m) => m.id);
  if (stale.length) {
    if (items.size > 5000) items.clear();
    for (const m of await q<{ id: string; version: number; design: Design }>("select id, version, design from menus where id = any($1::uuid[])", [stale])) {
      const seen = new Map<string, { name: string; category: string }>();
      for (const e of extractPrices(m.design)) { const k = `${fold(e.category)}|${fold(e.name)}`; if (e.name.trim() && !seen.has(k)) seen.set(k, { name: e.name.trim(), category: e.category.trim() }); }
      items.set(m.id, { version: m.version, list: [...seen.values()] });
    }
  }
}

const SHOW = { franchise: 4, store: 6, tv: 5, menu: 5, item: 8 };

export async function search(u: User, typed: string): Promise<HitGroup[]> {
  if (!fold(typed)) return [];
  const admin = u.role === "platform_admin", manager = u.role === "location_manager";
  // whose: everything, one franchise's, or one store's
  const scope = admin ? "true" : manager ? "l.id = $1" : "l.org_id = $1", who = admin ? [] : [manager ? u.location_id : u.org_id];
  const [orgs, stores, tvs, menus] = await Promise.all([
    q<{ id: string; name: string }>(admin ? "select id, name from organizations order by name" : "select id, name from organizations where id = $1", admin ? [] : [u.org_id]),
    q<{ id: string; org_id: string; name: string; address: string; city: string; state: string; zip: string; phone: string; code: string }>(
      `select l.id, l.org_id, l.name, l.address, l.city, l.state, l.zip, l.phone, l.enroll_code as code from locations l where ${scope} order by l.name`, who),
    q<{ id: string; name: string; location_id: string; serial: string | null; mac: string | null }>(
      `select s.id, s.name, s.location_id, s.serial, s.mac from screens s join locations l on l.id = s.location_id where ${scope} order by l.name, s.name`, who),
    q<{ id: string; org_id: string; name: string; location_id: string | null; version: number }>(
      `select id, org_id, name, location_id, version from menus ${admin ? "" : manager ? "where org_id = $1 and (location_id is null or location_id = $2)" : "where org_id = $1"} order by name`,
      admin ? [] : manager ? [u.org_id, u.location_id] : [u.org_id]),
  ]);
  await itemsOf(menus);
  const org = new Map(orgs.map((o) => [o.id, o.name])), store = new Map(stores.map((s) => [s.id, s]));
  const brand = (id: string) => (admin ? org.get(id) ?? "" : "");
  const say = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

  const found: { hit: Hit; f: number }[] = [];
  const add = (hit: Hit, ...text: (string | null | undefined)[]) => {
    // its own name counts for more than where it is
    const f = Math.max(fit(typed, hit.title) * 2, fit(typed, [hit.title, ...text].filter(Boolean).join(" ")) * 2 - 1);
    if (f > 0) found.push({ hit, f });
  };
  if (admin) for (const o of orgs) add({ kind: "franchise", id: o.id, title: o.name, sub: `${stores.filter((s) => s.org_id === o.id).length} stores`, href: `/admin/locations?franchise=${o.id}` });
  if (!manager) for (const s of stores) {
    add({ kind: "store", id: s.id, title: s.name, sub: say([s.address, s.city, s.state].filter(Boolean).join(", "), brand(s.org_id)), href: `/admin/locations/${s.id}` },
      s.address, s.city, s.state, s.zip, s.phone, s.code, `${s.code.slice(0, 4)} ${s.code.slice(4)}`, brand(s.org_id));
  }
  for (const t of tvs) {
    const s = store.get(t.location_id)!;
    add({ kind: "tv", id: t.id, title: t.name, sub: manager ? "TV" : say(s.name, brand(s.org_id)), href: `/admin/locations/${s.id}?tv=${t.id}` }, s.name, t.serial, t.mac);
  }
  for (const m of menus) {
    // a shared menu isn't a store manager's to open; they make their store's copy on their Menus page
    const href = manager && !m.location_id ? `/admin/locations/${u.location_id}/menus` : `/editor/${m.id}`;
    const at = m.location_id ? store.get(m.location_id)?.name : "Shared by the stores";
    add({ kind: "menu", id: m.id, title: m.name, sub: say(manager && m.location_id ? "Menu" : at, brand(m.org_id)), href }, at);
  }
  // one line per item, however many menus and stores have it
  const things = new Map<string, { title: string; category: string; org: string; stores: Set<string> }>();
  for (const m of menus) for (const i of items.get(m.id)?.list ?? []) {
    const k = `${m.org_id}|${fold(i.category)}|${fold(i.name)}`;
    const t = things.get(k) ?? { title: i.name, category: i.category, org: m.org_id, stores: new Set<string>() };
    if (m.location_id) t.stores.add(m.location_id); else for (const s of stores) if (s.org_id === m.org_id) t.stores.add(s.id);
    things.set(k, t);
  }
  for (const [id, t] of things) {
    const at = stores.filter((s) => t.stores.has(s.id)).map(({ id, name }) => ({ id, name }));
    if (!at.length) continue;
    add({ kind: "item", id, title: t.title, sub: say(t.category, manager ? "" : at.length === 1 ? at[0].name : `${at.length} stores`, brand(t.org)),
      href: `/admin/locations/${at[0].id}/prices?q=${encodeURIComponent(t.title)}`, stores: at.length > 1 ? at : undefined }, t.category);
  }

  // what fits as typed hides what only fits with a typo, except that a store's name may have the typo itself
  const exact = found.some((x) => x.f > 2);
  const kept = found.filter((x) => x.f > 2 || !exact || ((x.hit.kind === "store" || x.hit.kind === "franchise") && x.f === 2));
  const groups = (["franchise", "store", "tv", "menu", "item"] as const).map((kind) => {
    const all = kept.filter((x) => x.hit.kind === kind).sort((a, b) => b.f - a.f);
    return { kind, total: all.length, best: all[0]?.f ?? 0, hits: all.slice(0, SHOW[kind]).map((x) => x.hit) };
  }).filter((g) => g.total);
  // the kind that fits best comes first ("latte": items; "tv 2": TVs)
  return groups.sort((a, b) => b.best - a.best).map(({ best: _b, ...g }) => g);
}
