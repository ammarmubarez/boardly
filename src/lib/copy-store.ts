import { tx } from "./db";
import type { Design } from "./design";

export interface StoreDetails { name: string; address: string; city: string; state: string; zip: string; phone: string; timezone: string }

/**
 * Opens a store set up like another of its franchise: the menus made for that store (its own copies here, so changing
 * one changes neither store's other), its own prices on the shared menus, opening hours, app update hours, default menu,
 * and its list of TVs with what each shows and how it's mounted, waiting for a TV to be connected.
 * Never copied: anything that belongs to the other store alone (its store code, connected TVs, PIN, point of sale, AI
 * key, logins). All of it is made, or none. The caller has checked who may do it.
 */
export const copyStore = (from: Source, d: StoreDetails, code: string) => tx((query) => copyStoreIn(query, from, d, code));

interface Source { id: string; org_id: string; name: string }
/** The same, as part of a bigger change (src/lib/add-stores.ts makes several at once). */
export async function copyStoreIn(query: Parameters<Parameters<typeof tx>[0]>[0], from: Source, d: StoreDetails, code: string) {
  const rows = async <T = any>(sql: string, params: unknown[]) => (await query(sql, params)) as T[];
  const [loc] = await rows(
    `insert into locations (org_id, name, address, city, state, zip, phone, timezone, enroll_code, open_hours, tv_update_from, tv_update_to)
     select org_id, $2, $3, $4, $5, $6, $7, $8, $9, open_hours, tv_update_from, tv_update_to from locations where id = $1 returning *`,
    [from.id, d.name, d.address, d.city, d.state, d.zip, d.phone, d.timezone, code]);

  const menus = await rows<{ id: string; name: string; design: Design }>("select id, name, design from menus where location_id = $1 order by created_at, name", [from.id]);
  const made = new Map<string, string>();
  for (const m of menus) {
    const suffix = ` – ${from.name}`;
    const name = m.name.endsWith(suffix) ? `${m.name.slice(0, -suffix.length)} – ${d.name}` : m.name;
    const [c] = await rows<{ id: string }>("insert into menus (org_id, location_id, name, design) values ($1,$2,$3,$4) returning id",
      [from.org_id, loc.id, name.slice(0, 200), JSON.stringify(m.design)]);
    made.set(m.id, c.id);
  }
  const now = (id: string | null) => (id ? made.get(id) ?? id : null);

  const [src] = await rows<{ default_menu_id: string | null }>("select default_menu_id from locations where id = $1", [from.id]);
  loc.default_menu_id = now(src.default_menu_id);
  await query("update locations set default_menu_id = $2 where id = $1", [loc.id, loc.default_menu_id]);
  const prices = await rows("insert into price_overrides (location_id, menu_id, key, price) select $2, menu_id, key, price from price_overrides where location_id = $1 returning key", [from.id, loc.id]);

  const tvs = new Map<string, string>();
  for (const s of await rows("select id, name, menu_id, rotation, span_part from screens where location_id = $1 order by created_at, name", [from.id])) {
    const [n] = await rows<{ id: string }>("insert into screens (location_id, name, menu_id, rotation, span_part) values ($1,$2,$3,$4,$5) returning id",
      [loc.id, s.name, now(s.menu_id), s.rotation, s.span_part]);
    tvs.set(s.id, n.id);
  }
  // "Out of sync" menus say which slide each TV starts with: the new store's TVs start as the ones they're copied from
  for (const m of [...menus, ...await rows<{ id: string; name: string; design: Design }>("select id, name, design from menus where org_id = $1 and location_id is null and design->'starts' is not null", [from.org_id])]) {
    const starts = Object.entries(m.design.starts ?? {}).filter(([tv]) => tvs.has(tv)).map(([tv, slide]) => [tvs.get(tv)!, slide]);
    const own = made.get(m.id);
    if (own ? m.design.starts : starts.length) {
      await query("update menus set design = jsonb_set(design, '{starts}', $2::jsonb), version = version + $3 where id = $1",
        [own ?? m.id, JSON.stringify({ ...(own ? {} : m.design.starts), ...Object.fromEntries(starts) }), own ? 0 : 1]);
    }
  }
  return { loc, menus: menus.length, prices: prices.length, tvs: tvs.size };
}
