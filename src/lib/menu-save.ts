import { q } from "./db";
import { extractPrices, priceKey, walk, type PriceEntry } from "./prices";
import { connectionsOf, itemLabel, nameMatch } from "./pos";
import { withIds, withoutPicks } from "./row-ids";
import type { Design, RowMark } from "./design";

/**
 * What saving a menu does besides storing it. Prices follow the register by their key (section, item and size), so:
 *  - a price picked from the register is linked to that item,
 *  - one whose words were changed takes its link, each store's own price and "off the menu" along to its new key,
 *  - a section that starts taking a category's new items isn't sent the ones it already had.
 */
export interface Kept { /** the item's new name, and what it's called at the register */ name: string; follows: string }
export interface Settled {
  design: Design;
  /** old key → new key, for prices that only got other words */
  moved: Map<string, string>;
  /** after the menu is stored: writes the links */
  keep: (menuId: string) => Promise<Kept[]>;
}

/** Every price by the ids of where it stands, which stay when words change. */
function places(design: Design): Map<string, PriceEntry> {
  const out = new Map<string, PriceEntry>();
  walk(design, (e, _set, row, el, col) => {
    if (!row || !el) return;
    const id = `${el.id}/${(row as RowMark).id}/${el.type === "table" ? el.columns[col ?? 0]?.id : ""}`;
    if (!out.has(id)) out.set(id, e);
  });
  for (const s of design.slides) for (const el of s.elements) if (el.type === "html") for (const p of el.prices) out.set(`${el.id}/${p.id}`, { key: priceKey(p.category, p.name, p.size), category: p.category, name: p.name, size: p.size ?? "", price: p.price });
  return out;
}

export function settle(orgId: string, before: Design | null, after: Design): Settled {
  const now = withIds(after), picks = new Map<string, string>(), moved = new Map<string, string>(), entries = new Map<string, PriceEntry>(), renamed = new Set<string>();
  walk(now, (e, _set, row, _el, col) => { const id = (row as RowMark | undefined)?.pos?.[col ?? 0]; if (typeof id === "string" && id) picks.set(e.key, id.slice(0, 80)); });
  if (before) {
    const was = places(withIds(before)), is = places(now), oldKeys = new Set(extractPrices(before).map((e) => e.key)), newKeys = new Set(extractPrices(now).map((e) => e.key));
    for (const [id, a] of was) {
      const b = is.get(id);
      if (!b || a.key === b.key || newKeys.has(a.key) || oldKeys.has(b.key) || picks.has(b.key)) continue;
      moved.set(a.key, b.key); entries.set(b.key, b);
      if (a.name !== b.name) renamed.add(b.key);
    }
  }
  const takes = (d: Design) => new Set(d.slides.flatMap((s) => s.elements.flatMap((e) => ((e.type === "table" || e.type === "menu") && e.takes ? [`${e.id}|${e.takes}`] : []))));
  const had = before ? takes(before) : new Set<string>();
  const starts = [...new Set([...takes(now)].filter((t) => !had.has(t)).map((t) => t.slice(t.indexOf("|") + 1)))];
  const rows = (m: Map<string, string>) => JSON.stringify([...m].map(([a, b]) => ({ a, b })));

  return {
    design: withoutPicks(now), moved,
    keep: async (menuId) => {
      if (picks.size) {
        await q(`insert into pos_links (connection_id, key, variation_id, seen_on)
                 select i.connection_id, x.a, i.id, true from jsonb_to_recordset($2::jsonb) as x(a text, b text)
                   join pos_items i on i.id = x.b join pos_connections c on c.id = i.connection_id and c.org_id = $1
                 on conflict (connection_id, key) do update set variation_id = excluded.variation_id, auto = false, seen_on = true`, [orgId, rows(picks)]);
      }
      if (starts.length) {
        await q(`update pos_items set fresh = false where fresh and connection_id in (select id from pos_connections where org_id = $1) and lower(trim(category)) = any($2::text[])`,
          [orgId, starts.map((t) => t.trim().toLowerCase())]);
      }
      const kept: Kept[] = [];
      if (moved.size) {
        await q(`insert into price_overrides (location_id, menu_id, key, price)
                 select o.location_id, o.menu_id, x.b, o.price from jsonb_to_recordset($2::jsonb) as x(a text, b text) join price_overrides o on o.menu_id = $1 and o.key = x.a
                 on conflict (location_id, menu_id, key) do nothing`, [menuId, rows(moved)]);
        const links = await q<{ connection_id: string; key: string; variation_id: string | null }>(
          `select l.connection_id, l.key, l.variation_id from pos_links l join pos_connections c on c.id = l.connection_id where c.org_id = $1 and l.key = any($2::text[])`, [orgId, [...moved.keys()]]);
        if (links.length) {
          const conns = new Map((await connectionsOf(orgId)).map((c) => [c.id, c]));
          const said = new Set<string>();
          for (const l of links) {
            const c = conns.get(l.connection_id), key = moved.get(l.key)!, e = entries.get(key)!;
            if (!c) continue;
            // retyped as something else the register sells: it follows that one by its name
            const other = renamed.has(key) ? nameMatch(e, c.catalog) : null;
            if (other && other !== l.variation_id) continue;
            await q(`insert into pos_links (connection_id, key, variation_id, seen_on) select connection_id, $3, variation_id, seen_on from pos_links where connection_id = $1 and key = $2
                     on conflict (connection_id, key) do nothing`, [c.id, l.key, key]);
            await q(`insert into pos_off (location_id, key, connection_id, reason, since, hidden, decided)
                     select location_id, $3, connection_id, reason, since, hidden, decided from pos_off where connection_id = $1 and key = $2 on conflict do nothing`, [c.id, l.key, key]);
            const item = l.variation_id && c.catalog.find((i) => i.variations.some((v) => v.id === l.variation_id));
            if (item && renamed.has(key) && !said.has(e.name)) { said.add(e.name); kept.push({ name: e.name, follows: item.variations.length > 1 ? item.name : itemLabel(item, item.variations[0]) }); }
          }
        }
      }
      return kept;
    },
  };
}
