import { q, q1 } from "./db";
import type { User } from "./auth";
import type { Design } from "./design";
import { boardPrices, follows, getConnection, itemLabel, linksFor, providerName, type Connection } from "./pos";
import { cashCents, extractPrices } from "./prices";
import { dishesOf, type Dish } from "./register";
import { priceAt, saleAt } from "./square";

/** What the menu editor and its assistant know of a store's register: its items by category, at the prices the boards show. */
export interface RegisterDish extends Dish { /** it's on this menu already */ on: boolean; /** sold out right now */ out: boolean }
export interface MenuRegister {
  provider: string;
  store: { id: string; name: string };
  /** the stores with a register this menu could show the items of */
  stores: { id: string; name: string }[];
  dishes: RegisterDish[];
  /** this menu's prices that follow the register, by their key, and the item each follows */
  follows: Record<string, { id: string; name: string }>;
}
interface MenuRow { id: string; org_id: string; location_id: string | null; design: Design }

/** The stores a menu can take items from: its own, or for a shared one every store of the franchise (a manager's only theirs). */
export const registerStores = (u: Pick<User, "role" | "location_id">, m: Omit<MenuRow, "design">) => {
  const only = u.role === "location_manager" ? u.location_id : m.location_id;
  return q<{ id: string; name: string; provider: Connection["provider"] }>(
    `select l.id, l.name, c.provider from locations l join pos_connections c on c.id = l.pos_connection_id
      where l.org_id = $1 and l.pos_location_id is not null and ($2::uuid is null or l.id = $2) order by l.name`, [m.org_id, only]);
};

/** `want`: the store to read; the first one with a register when it isn't one of them. Null when no store has one. */
export async function menuRegister(u: Pick<User, "role" | "location_id">, m: MenuRow, want?: string | null): Promise<MenuRegister | null> {
  const stores = await registerStores(u, m), at = stores.find((s) => s.id === want) ?? stores[0];
  if (!at) return null;
  const loc = await q1<{ pos_connection_id: string; pos_location_id: string }>("select pos_connection_id, pos_location_id from locations where id = $1", [at.id]);
  const c = loc && (await getConnection(loc.pos_connection_id));
  if (!c) return null;
  const items = new Map(c.catalog.filter((i) => !i.hidden).flatMap((i) => i.variations.map((v) => [v.id, { i, v }] as const)));
  const links = await linksFor(c, await boardPrices(m.org_id), c.catalog, false);
  const mine = extractPrices(m.design).flatMap((e) => { const id = follows(links.get(e.key)); return id ? [{ key: e.key, id }] : []; });
  const on = new Set(mine.map((x) => x.id));
  return {
    follows: Object.fromEntries(mine.flatMap(({ key, id }) => { const h = items.get(id); return h ? [[key, { id, name: itemLabel(h.i, h.v) }]] : []; })),
    provider: providerName(c), store: { id: at.id, name: at.name }, stores: stores.map(({ id, name }) => ({ id, name })),
    dishes: dishesOf(c.catalog).flatMap((d) => {
      const cells = d.cells.flatMap((k) => {
        const h = items.get(k.id);
        if (!h || saleAt(h.i, h.v, loc.pos_location_id) === "gone") return [];
        const p = priceAt(h.i, h.v, loc.pos_location_id);
        return p ? [{ ...k, cents: cashCents(p, c.card_fee) }] : [];
      });
      return cells.length ? [{ ...d, cells, on: cells.some((k) => on.has(k.id)), out: cells.every((k) => { const h = items.get(k.id)!; return saleAt(h.i, h.v, loc.pos_location_id) === "out"; }) }] : [];
    }),
  };
}
