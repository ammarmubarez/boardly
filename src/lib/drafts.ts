import { q, q1 } from "./db";
import { applyPrices, extractPrices } from "./prices";
import { withoutFile, type Design } from "./design";
import { plain } from "./row-ids";
import type { User } from "./auth";

/**
 * A menu's draft: work saved without going live. TVs, prices, copies and History only ever read the menu itself; the
 * draft is kept beside it (one per menu, for everyone who may edit it) until it's published or discarded.
 */
export interface Draft {
  name: string; design: Design;
  /** goes up with each save, so two people don't write over each other */
  rev: number;
  at: string; by: string;
  /** prices that changed on the live menu since, brought into the draft */
  prices: number;
  /** the live menu changed in another way since: publishing the draft replaces that */
  behind: boolean;
}
interface Row { name: string; design: Design; base: Design; base_version: number; rev: number; saved_at: string; by_name: string }

const pricesOf = (d: Design) => new Map(extractPrices(d).map((e) => [e.key, e.price]));
/** what publishing would replace: everything but the joined video and each TV's starting slide */
const looks = ({ movie: _m, starts: _s, ...d }: Design) => JSON.stringify(plain(d));

/** The draft of a menu as the editor opens it, brought up to date with what changed live meanwhile. */
export async function draftOf(menu: { id: string; version: number; design: Design }): Promise<Draft | null> {
  const r = await q1<Row>("select name, design, base, base_version, rev, saved_at, by_name from menu_drafts where menu_id = $1", [menu.id]);
  if (!r) return null;
  let design = r.design, prices = 0, behind = false;
  if (r.base_version !== menu.version) {
    const was = pricesOf(r.base), now = pricesOf(menu.design), mine = pricesOf(r.design);
    const live = Object.fromEntries([...now].filter(([k, p]) => was.has(k) && was.get(k) !== p));
    // a price the draft itself changes is the draft's
    const carry = Object.fromEntries(Object.entries(live).filter(([k, p]) => mine.has(k) && mine.get(k) === was.get(k) && mine.get(k) !== p));
    prices = Object.keys(carry).length;
    if (prices) design = applyPrices(design, carry).design;
    behind = looks(applyPrices(r.base, live).design) !== looks(applyPrices(menu.design, {}).design);
    // another store's TVs may have been given their starting slide
    if (menu.design.starts) design = { ...design, starts: { ...menu.design.starts, ...design.starts } };
  }
  return { name: r.name, design, rev: r.rev, at: new Date(r.saved_at).toISOString(), by: r.by_name, prices, behind };
}

/** Saves the draft; null when someone else saved one since `rev` (0: there was none), which is then left alone. */
export async function saveDraft(u: User, menuId: string, d: { name: string; design: Design; base: Design; version: number; rev: number }) {
  return q1<{ rev: number; saved_at: string }>(
    `insert into menu_drafts as d (menu_id, name, design, base, base_version, user_id, by_name) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (menu_id) do update set name = $2, design = $3, base = $4, base_version = $5, user_id = $6, by_name = $7, rev = d.rev + 1, saved_at = now()
       where d.rev = $8
     returning rev, saved_at`,
    [menuId, d.name, JSON.stringify(d.design), JSON.stringify(d.base), d.version, u.id, u.name || u.email, d.rev]);
}

/** Published (that very draft) or discarded. */
export const dropDraft = (menuId: string, rev?: number) =>
  q("delete from menu_drafts where menu_id = $1 and ($2::int is null or rev = $2)", [menuId, rev ?? null]);

/** A deleted file comes off the drafts too. */
export async function dropFileFromDrafts(orgId: string, fileId: string) {
  for (const r of await q<{ menu_id: string; design: Design; base: Design }>(
    `select d.menu_id, d.design, d.base from menu_drafts d join menus m on m.id = d.menu_id
      where m.org_id = $1 and (position($2 in d.design::text) > 0 or position($2 in d.base::text) > 0)`, [orgId, fileId])) {
    await q("update menu_drafts set design = $2, base = $3 where menu_id = $1", [r.menu_id, JSON.stringify(withoutFile(r.design, fileId)), JSON.stringify(withoutFile(r.base, fileId))]);
  }
}
