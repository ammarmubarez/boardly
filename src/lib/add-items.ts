import { q, q1 } from "./db";
import { HttpError, type User } from "./auth";
import { logActivity } from "./activity";
import { copyMenu } from "./menu-copy";
import { boardPrices, itemFlags, linksFor, offMenus, orgMenus, applyNow, type Connection, type Link, type OffMenu, type PriceChange } from "./pos";
import { CantPlace, clearSection, FAIR, nameIn, place, rankSections, sectionsOf, type Followed, type SectionInfo } from "./placing";
import { cashCents, extractPrices, walk } from "./prices";
import { dishesOf, same, type Cell, type Dish } from "./register";
import { priceAt, saleAt, type SqItem } from "./square";
import type { Design, Slide } from "./design";

/**
 * New items from a store's register, put on its menus: the pages that list and preview them (offerFor, addItems) and
 * the ones Boardly adds by itself when the account says so (addFresh). Where a row goes and how it fits is in placing.ts.
 */
type Menu = Awaited<ReturnType<typeof orgMenus>>[number];
interface Store { id: string; name: string; org_id: string; pos_location_id: string }
interface Spot extends SectionInfo { menu: Menu }

/** The menus a store's TVs show (or are set to), and any other of its menus; which other stores show a shared one. */
async function storeMenus(store: Store) {
  const menus = (await orgMenus(store.org_id)).filter((m) => !m.location_id || m.location_id === store.id);
  const shown = await q<{ location_id: string; menu_id: string; tv: string | null }>(
    `select s.location_id, coalesce(s.menu_id, l.default_menu_id) as menu_id, s.name as tv from screens s join locations l on l.id = s.location_id
      where l.org_id = $1 and coalesce(s.menu_id, l.default_menu_id) is not null
     union all select id, default_menu_id, null from locations where org_id = $1 and default_menu_id is not null`, [store.org_id]);
  return menus.map((m) => {
    const on = shown.filter((x) => x.menu_id === m.id);
    return { m, tvs: on.filter((x) => x.location_id === store.id && x.tv).map((x) => x.tv!), here: on.some((x) => x.location_id === store.id), others: [...new Set(on.map((x) => x.location_id))].filter((id) => id !== store.id) };
  });
}

function followedCells(items: SqItem[], dishes: Dish[], links: Map<string, Link>): Followed {
  const cells = new Map<string, { cell: Cell; category: string }>();
  for (const d of dishes) for (const cell of d.cells) cells.set(cell.id, { cell, category: d.category });
  return new Map([...links].flatMap(([k, l]) => { const f = l.variation && l.how !== "off" ? cells.get(l.variation) : undefined; return f ? [[k, f] as const] : []; }));
}

async function setUp(c: Connection, storeId: string, items: SqItem[]) {
  const store = await q1<Store>("select id, name, org_id, pos_location_id from locations where id = $1 and pos_connection_id = $2", [storeId, c.id]);
  if (!store?.pos_location_id) throw new HttpError(400, "This store doesn't use that account");
  const menus = await storeMenus(store);
  const links = await linksFor(c, await boardPrices(c.org_id), items);
  const keys = new Set(menus.flatMap((x) => extractPrices(x.m.design).map((e) => e.key)));
  const off = offMenus(items, links, keys, store.pos_location_id, await itemFlags(c.id));
  const followed = followedCells(items, dishesOf(items), links);
  const byId = new Map(items.flatMap((item) => item.variations.map((v) => [v.id, { item, v }] as const)));
  const cents = (x: { id: string }) => { const h = byId.get(x.id), p = h ? priceAt(h.item, h.v, store.pos_location_id) : null; return p ? cashCents(p, c.card_fee) : null; };
  // what's on the TVs comes first; a menu nobody shows is only offered when that's all there is
  const live = menus.filter((x) => x.here);
  const spots: Spot[] = (live.length ? live : menus).flatMap((x) => sectionsOf(x.m.design).map((s) => ({ ...s, menu: x.m })));
  const perSpot = new Map(spots.map((s) => [s, keysIn(s).flatMap((k) => followed.get(k) ?? [])]));
  return { store, menus, off, followed, cents, spots, rank: (d: Dish) => rankSections(d, spots, (s) => perSpot.get(s) ?? []) };
}
function keysIn(s: Spot): string[] {
  const out: string[] = [];
  walk({ slides: [{ ...s.menu.design.slides[s.slide] }] } as Design, (e, _set, _row, el) => { if (el?.id === s.el.id) out.push(e.key); });
  return out;
}
const spotId = (s: Spot) => `${s.menu.id}|${s.slide}|${s.el.id}`;

export interface OfferSection { id: string; title: string; menu: string; menuId: string; columns: string; tvs: string[]; shared: boolean; others: number }
export interface OfferItem { id: string; name: string; guess: string | null; names: Record<string, string> }
/** For the "Add to a menu" window: the store's sections, and for each chosen item the one it seems to belong in. */
export async function offerFor(c: Connection, storeId: string, ids: string[]): Promise<{ sections: OfferSection[]; items: OfferItem[] }> {
  const x = await setUp(c, storeId, c.catalog);
  const chosen = ids.flatMap((id) => x.off.find((d) => d.id === id) ?? []);
  return {
    sections: x.spots.map((s) => {
      const m = x.menus.find((y) => y.m.id === s.menu.id)!;
      return { id: spotId(s), title: s.title, menu: s.menu.name, menuId: s.menu.id, tvs: m.tvs, shared: !s.menu.location_id, others: m.others.length,
        columns: s.el.type === "table" ? s.el.columns.map((k) => [k.group, k.label].filter(Boolean).join(" ")).filter(Boolean).join(", ") : "" };
    }),
    items: chosen.map((d) => {
      // the best section that has room for it
      const best = x.rank(d).filter((r) => r.score >= FAIR).find((r) => { try { return place(r.s.menu.design, { slide: r.s.slide, el: r.s.el.id }, d, nameIn(d, r.s), x.cents, x.followed).links.length > 0; } catch { return false; } });
      return { id: d.id, name: d.name, guess: best ? spotId(best.s) : null, names: Object.fromEntries(x.spots.map((s) => [spotId(s), nameIn(d, s)])) };
    }),
  };
}

export interface AddLine { id: string; section: string; name: string }
export interface AddPreview {
  menus: { id: string; name: string; slides: { at: number; slide: Slide }[]; screen: Design["screen"] | null; others: number; shared: boolean }[];
  lines: { id: string; ok: boolean; text: string; warn?: boolean }[];
}
const ROOM = { "": "", closer: "The rows move a little closer together to make room.", smaller: "The section gets a little smaller to make room." };

/** Works out the changed menus: each item placed after the one before it. Items that can't be placed say why. */
function layOut(x: Awaited<ReturnType<typeof setUp>>, lines: AddLine[]) {
  const designs = new Map<string, { menu: Menu; design: Design; slides: Set<number>; links: { key: string; id: string; price: string; name: string }[] }>();
  const notes = lines.map((l): AddPreview["lines"][number] => {
    const d = x.off.find((o) => o.id === l.id), spot = x.spots.find((s) => spotId(s) === l.section);
    if (!d) return { id: l.id, ok: false, text: "It's on the menus already, or gone from the register" };
    if (!spot) return { id: l.id, ok: false, text: "Choose a section" };
    const at = designs.get(spot.menu.id) ?? { menu: spot.menu, design: spot.menu.design, slides: new Set<number>(), links: [] };
    try {
      const p = place(at.design, { slide: spot.slide, el: spot.el.id }, d, l.name.trim() || d.name, x.cents, x.followed);
      if (!p.links.length) return { id: l.id, ok: false, text: "It has no price at this store" };
      at.design = p.design; at.slides.add(p.slide);
      at.links.push(...p.links.map((k) => ({ ...k, name: [l.name.trim() || d.name, k.size].filter(Boolean).join(" · ") })));
      designs.set(spot.menu.id, at);
      const missing = d.cells.filter((k) => k.cents && !p.links.some((y) => y.id === k.id)).map((k) => [k.temp, k.size].filter(Boolean).join(" ")).filter(Boolean);
      return { id: l.id, ok: true, warn: !p.sure || missing.length > 0 || p.room === "smaller",
        text: [p.links.map((k) => (k.size ? `${k.size} ${k.price}` : k.price)).join(" · ") + ".", missing.length ? `No column for ${missing.join(", ")}.` : !p.sure && p.links.length > 1 ? "Check that each price is under the right size." : "", ROOM[p.room]].filter(Boolean).join(" ") };
    } catch (e) {
      if (e instanceof CantPlace) return { id: l.id, ok: false, text: e.message };
      throw e;
    }
  });
  return { designs, notes };
}

export async function previewItems(c: Connection, storeId: string, lines: AddLine[]): Promise<AddPreview> {
  const x = await setUp(c, storeId, c.catalog), { designs, notes } = layOut(x, lines);
  return { lines: notes, menus: [...designs.values()].map((d) => ({ id: d.menu.id, name: d.menu.name, screen: d.design.screen ?? null, shared: !d.menu.location_id,
    others: x.menus.find((m) => m.m.id === d.menu.id)!.others.length, slides: [...d.slides].sort((a, b) => a - b).map((at) => ({ at, slide: d.design.slides[at] })) })) };
}

/** Links the new prices to their items, so they keep following the register. */
async function linkNew(c: Connection, links: { key: string; id: string }[]) {
  await q(`insert into pos_links (connection_id, key, variation_id, seen_on) select $1, x.key, x.id, true from jsonb_to_recordset($2::jsonb) as x(key text, id text)
           on conflict (connection_id, key) do update set variation_id = excluded.variation_id, auto = false, seen_on = true`, [c.id, JSON.stringify([...new Map(links.map((l) => [l.key, { key: l.key, id: l.id }])).values()])]);
}

/**
 * Adds items to a store's menus. `only`: a menu other stores show too is copied for this store first, so theirs stay
 * as they are. Every item must fit where it was put, or nothing is saved.
 */
export async function addItems(u: User, c: Connection, storeId: string, lines: AddLine[], only: boolean): Promise<{ added: number; menus: string[] }> {
  const x = await setUp(c, storeId, c.catalog), { designs, notes } = layOut(x, lines);
  const bad = notes.find((n) => !n.ok);
  if (bad) throw new HttpError(400, bad.text);
  const names: string[] = [], changes: PriceChange[] = [];
  for (const d of designs.values()) {
    const what = `added ${[...new Set(d.links.map((l) => l.name.split(" · ")[0]))].slice(0, 3).map((n) => `“${n}”`).join(", ")}${lines.length > 3 ? " and more" : ""}`;
    if (only && !d.menu.location_id && x.menus.find((m) => m.m.id === d.menu.id)!.others.length) {
      names.push((await copyMenu(u, { ...d.menu, org_id: c.org_id }, x.store, { swap: true, design: d.design })).name);
    } else {
      const saved = await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning id", [d.menu.id, JSON.stringify(d.design), d.menu.version]);
      if (!saved.length) throw new HttpError(409, `“${d.menu.name}” was just changed by someone else. Try again.`);
      await logActivity(u, { orgId: c.org_id, locationId: d.menu.location_id, action: "menu.additems", targetId: d.menu.id, targetName: d.menu.name,
        summary: `${what} to the menu “${d.menu.name}” from the point of sale`, before: { name: d.menu.name, design: d.menu.design }, after: { name: d.menu.name, design: d.design } });
      names.push(d.menu.name);
    }
    await linkNew(c, d.links);
    changes.push(...d.links.map((l) => ({ store: x.store.name, menu: d.menu.name, item: l.name, from: "", to: l.price, key: l.key, what: "added" as const })));
  }
  // if Boardly adds new items by itself, one that is undone or taken off later stays off
  if (c.when_new === "add") await notNew(c, lines.flatMap((l) => x.off.find((o) => o.id === l.id) ?? []));
  await applyNow(c.id, u.id, changes);
  return { added: lines.length, menus: names };
}

/**
 * Puts the register's new items on the menus by itself. First in the sections that take their category's new items
 * (`takes`, switched on for a section in the menu editor); then, when the account says so ("Add them"), anywhere an
 * item clearly belongs, with a column for each of its sizes and room for the row. Never on a menu that stores with
 * another register show too. The rest wait in the list.
 */
export async function addFresh(c: Connection, items: SqItem[]): Promise<PriceChange[]> {
  const takers = (m: Menu, category: string) => sectionsOf(m.design).filter((s) => s.el.takes && same(s.el.takes) === same(category));
  const all = c.when_new === "add";
  if (!all && !(await orgMenus(c.org_id)).some((m) => sectionsOf(m.design).some((s) => s.el.takes))) return [];
  const flags = await itemFlags(c.id), news = dishesOf(items).filter((d) => d.cells.every((k) => flags.get(k.id)?.fresh && !flags.get(k.id)?.left_off));
  if (!news.length) return [];
  const out: PriceChange[] = [], placed: Dish[] = [];
  const mine = new Set((await q<{ id: string }>("select id from locations where pos_connection_id = $1 and pos_location_id is not null", [c.id])).map((r) => r.id));
  for (const id of mine) {
    const x = await setUp(c, id, items);
    const forSale = new Set(items.filter((i) => !i.hidden).flatMap((i) => i.variations.filter((v) => saleAt(i, v, x.store.pos_location_id) === "on").map((v) => v.id)));
    /** writes it on the menu as it is now (an earlier item may have changed it a moment ago); false when it doesn't fit well */
    const put = async (d: Dish, menuId: string, slide: number, el: string, name: string, smaller: boolean) => {
      const now = (await orgMenus(c.org_id)).find((y) => y.id === menuId);
      if (!now) return false;
      try {
        const p = place(now.design, { slide, el }, d, name, x.cents, x.followed);
        if (!p.sure || (p.room === "smaller" && !smaller) || p.links.length !== d.cells.filter((k) => k.cents).length) return false;
        const saved = await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning id", [now.id, JSON.stringify(p.design), now.version]);
        if (!saved.length) return false;
        await linkNew(c, p.links);
        placed.push(d);
        out.push(...p.links.map((l) => ({ store: x.store.name, menu: now.name, item: [name, l.size].filter(Boolean).join(" · "), from: "", to: l.price, key: l.key, what: "added" as const })));
        return true;
      } catch (e) { if (!(e instanceof CantPlace)) throw e; return false; }
    };
    const free = (m: { others: string[] }) => !m.others.some((o) => !mine.has(o));
    for (const fresh of news) {
      const d = { ...fresh, cells: fresh.cells.filter((k) => forSale.has(k.id)) };
      if (!d.cells.some((k) => k.cents)) continue;
      const ids = new Set(d.cells.map((k) => k.id));
      let took = false;
      for (const m of x.menus.filter(free)) {
        for (const s of takers(m.m, d.category)) if (await put(d, m.m.id, s.slide, s.el.id, nameIn(d, s), true)) { took = true; break; }
      }
      if (took || !all || placed.some((p) => p.cells.some((k) => ids.has(k.id)))) continue;
      const off = x.off.find((o) => o.cells.some((k) => ids.has(k.id))), spot = off && clearSection(x.rank(off));
      if (!spot) continue;
      const m = x.menus.find((y) => y.m.id === spot.menu.id)!;
      if (m.here && free(m)) await put(off, spot.menu.id, spot.slide, spot.el.id, nameIn(off, spot), false);
    }
  }
  await notNew(c, placed);
  return out;
}
/** Put on a menu once: if someone takes it off again, it isn't added back by itself. */
const notNew = (c: Connection, dishes: Dish[]) => dishes.length
  ? q("update pos_items set fresh = false where connection_id = $1 and id = any($2::text[])", [c.id, dishes.flatMap((d) => d.cells.map((k) => k.id))]) : null;

/** "These don't belong on the menus" (a gift card, a delivery fee), and back. */
export async function leaveOff(c: Connection, ids: string[], off: boolean) {
  const cells = dishesOf(c.catalog).filter((d) => ids.includes(d.id) || d.cells.some((x) => ids.includes(x.id))).flatMap((d) => d.cells.map((x) => x.id));
  await q("update pos_items set left_off = $3 where connection_id = $1 and id = any($2::text[])", [c.id, cells, off]);
}
