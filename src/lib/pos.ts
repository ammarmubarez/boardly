import { q, q1 } from "./db";
import { sha256 } from "./crypto";
import { decrypt, encrypt } from "./secrets";
import { applyPrices, cashCents, extractPrices, type PriceEntry } from "./prices";
export { cashCents, MAX_CARD_FEE } from "./prices";
import { syncEvery } from "./prices";
import type { Design } from "./design";
import * as sq from "./square";
import * as clover from "./clover";

/**
 * Prices from the point of sale. A franchise connects its Square account (or a store's Clover account); each store is linked to a Square location,
 * and each price on the boards ("category|item|size") follows one Square item variation — matched by name unless
 * someone picked another one (or "don't sync") in `pos_links`. A sync reads Square's catalog and writes the
 * prices that differ: a store's own price on a franchise-wide menu (`price_overrides`), or the price in a store's own
 * menu. TVs pick both up at their next check-in.
 */

export type Provider = "square" | "clover";
export const PROVIDER_NAME: Record<Provider, string> = { square: "Square", clover: "Clover" };
/** "Square" or "Clover", for the dashboard's words. */
export const providerName = (c: { provider?: string }) => PROVIDER_NAME[(c.provider as Provider) ?? "square"] ?? "Square";

export interface Connection {
  /** Square: "production" or "sandbox"; Clover: its region ("na", "eu", "la") or "sandbox" */
  id: string; org_id: string; provider: Provider; environment: string; merchant_id: string; merchant_name: string;
  access_enc: string; refresh_enc: string | null; expires_at: string | null;
  catalog: sq.SqItem[]; pos_locations: sq.SqLocation[]; last_sync_at: string | null; last_sync_error: string | null;
  /** the card surcharge (percent) its prices include, taken off for the boards; 0: none (Postgres numeric, so a string) */
  card_fee: string | number;
  /** how often it's checked, in minutes; null: the provider's default (syncEvery in src/lib/prices.ts) */
  sync_minutes: number | null;
}
export interface PriceChange { store: string; menu: string; item: string; from: string; to: string; key?: string }


/** Letters and digits only, without accents: "Café Latte (12 oz)" → "cafelatte12oz". */
export const compact = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Square's price written the way the board writes it: "$4.50" → "$4.75", "4.5" → "4.8" only when it ends in 0,
 * "7" → "7" or "7.25". A board price without a number becomes a plain "4.75".
 */
export function priceLike(board: string, cents: number): string {
  const value = cents / 100;
  const m = /^(\D*?)(\d+(?:[.,]\d+)?)(.*)$/.exec(board.trim());
  if (!m) return value.toFixed(2);
  const [, pre, n, post] = m;
  const comma = n.includes(",");
  const dec = (n.split(/[.,]/)[1] ?? "").length;
  const places = dec === 0 ? (cents % 100 === 0 ? 0 : 2) : dec === 1 && cents % 10 === 0 ? 1 : 2;
  const num = value.toFixed(places);
  return `${pre}${comma ? num.replace(".", ",") : num}${post}`;
}

/** The Square variation a board price matches by name, if exactly one does. */
export function autoMatch(e: Pick<PriceEntry, "category" | "name" | "size">, items: sq.SqItem[]): string | null {
  const name = compact(e.name);
  if (!name) return null;
  let found = items.filter((i) => compact(i.name) === name);
  if (found.length > 1) {
    const sameCategory = found.filter((i) => compact(i.category) === compact(e.category));
    if (sameCategory.length) found = sameCategory;
  }
  if (found.length !== 1) {
    // "Latte 12 oz" on the board (one row per size) and "Latte" with a "12 oz" variation at the register
    const whole = compact(e.name + e.size);
    const hits = items.flatMap((i) => i.variations.filter((v) => compact(i.name + v.name) === whole).map((v) => v.id));
    return hits.length === 1 ? hits[0] : null;
  }
  const vs = found[0].variations;
  const size = compact(e.size);
  if (!size) {
    if (vs.length === 1) return vs[0].id;
    const regular = vs.filter((v) => ["", "regular"].includes(compact(v.name)));
    return regular.length === 1 ? regular[0].id : null;
  }
  const exact = vs.filter((v) => compact(v.name) === size);
  if (exact.length === 1) return exact[0].id;
  // "Hot 12 oz" on the board (a column group and label) and "12 oz" in Square, or the other way round
  const near = vs.filter((v) => { const n = compact(v.name); return n.length >= 2 && (size.endsWith(n) || size.startsWith(n) || n.endsWith(size) || n.startsWith(size)); });
  return near.length === 1 ? near[0].id : null;
}

/** Words of a name, for likeness: lower case, no accents, common shorthand spelled out, plurals as singular. */
const SHORT: Record<string, string> = { sm: "small", sml: "small", med: "medium", md: "medium", lg: "large", lrg: "large", reg: "regular", xl: "extralarge",
  w: "with", "&": "and", n: "and", choc: "chocolate", bfast: "breakfast", sandwhich: "sandwich", sammy: "sandwich", pc: "piece", pcs: "piece", ozs: "oz", pie: "pizza", za: "pizza" };
const STOP = new Set(["the", "a", "an", "and", "with", "of", "our", "house", "fresh", "classic"]);
export function words(s: string): string[] {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/(\d+)\s*(oz|in|inch|"|”|pc|pcs|lb)\b/g, "$1 $2").replace(/["”]/g, " in ").replace(/(\d)(oz|in|pc)\b/g, "$1 $2")
    .split(/[^a-z0-9&]+/).map((w) => SHORT[w] ?? w).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .filter((w) => w && !STOP.has(w));
}
/** How alike two lists of words are, 0–1 (shared words, a near spelling counting most of one). */
function alike(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let hit = 0;
  for (const w of a) {
    let best = -1, score = 0;
    b.forEach((x, i) => {
      if (used.has(i)) return;
      const s = x === w ? 1 : w.length >= 4 && x.length >= 4 && (x.startsWith(w.slice(0, 4)) || w.startsWith(x.slice(0, 4))) && Math.abs(x.length - w.length) <= 3 ? 0.8 : 0;
      if (s > score) { score = s; best = i; }
    });
    if (best >= 0) { used.add(best); hit += score; }
  }
  return (2 * hit) / (a.length + b.length);
}

/**
 * The register item a board price probably is when no name matches exactly ("Iced Latte" ↔ "Latte - Iced",
 * "Pepperoni Pizza Lg" ↔ "Pepperoni Pizza · Large"): only a clear best, never linked until someone confirms it.
 */
export function suggestMatch(e: Pick<PriceEntry, "category" | "name" | "size">, items: sq.SqItem[]): string | null {
  const want = words(`${e.name} ${e.size}`);
  if (!want.length) return null;
  const cat = words(e.category).join(" ");
  const scored = items.flatMap((i) => i.variations.map((v) => {
    const s = alike(want, words(`${i.name} ${i.variations.length > 1 || !/^(regular)?$/i.test(v.name.trim()) ? v.name : ""}`));
    return { id: v.id, s: s + (cat && words(i.category).join(" ") === cat ? 0.05 : 0) };
  })).sort((x, y) => y.s - x.s);
  const [best, next] = scored;
  if (best && best.s >= 0.74 && (!next || best.s - next.s >= 0.08)) return best.id;
  // "Fountain" ↔ "Fountain Soda": every word on the board is in exactly one register item
  const has = items.flatMap((i) => i.variations.filter((v) => {
    const w = new Set(words(`${i.name} ${v.name}`));
    return want.every((x) => w.has(x));
  }).map((v) => v.id));
  return has.length === 1 ? has[0] : null;
}

/** The Square location a store probably is ("Steinway" ↔ "Mokafé – Steinway St"), if exactly one fits. */
export function guessLocation(storeName: string, locs: sq.SqLocation[]): string | null {
  const s = compact(storeName);
  if (!s) return null;
  const exact = locs.filter((l) => compact(l.name) === s);
  if (exact.length === 1) return exact[0].id;
  const near = locs.filter((l) => { const n = compact(l.name); return n.includes(s) || (n.length >= 4 && s.includes(n)); });
  return near.length === 1 ? near[0].id : null;
}

// ------------------------------------------------------------------ connections

export const getConnection = (id: string) => q1<Connection>("select * from pos_connections where id = $1", [id]);
/** The account without its stored catalog (most of the row), for a sync, which reads the catalog afresh anyway. */
const getConnectionForSync = (id: string) => q1<Connection>(
  "select c.*, '[]'::jsonb as catalog from (select id, org_id, provider, environment, merchant_id, merchant_name, access_enc, refresh_enc, expires_at, pos_locations, last_sync_at, last_sync_error, created_at, card_fee, sync_minutes from pos_connections where id = $1) c",
  [id]);

/**
 * The franchise's menus with their designs. A sync runs every few minutes, so the designs are kept here and only
 * a menu whose version changed is read again: reading every design every time was most of the database's data out.
 */
const designs = new Map<string, { version: number; design: Design }>();
export async function orgMenus(orgId: string): Promise<{ id: string; name: string; location_id: string | null; version: number; design: Design }[]> {
  const rows = await q<{ id: string; name: string; location_id: string | null; version: number }>(
    "select id, name, location_id, version from menus where org_id = $1 order by location_id nulls first, name", [orgId]);
  const stale = rows.filter((r) => designs.get(r.id)?.version !== r.version).map((r) => r.id);
  if (stale.length) {
    for (const d of await q<{ id: string; version: number; design: Design }>("select id, version, design from menus where id = any($1::uuid[])", [stale])) {
      designs.set(d.id, { version: d.version, design: d.design });
    }
  }
  return rows.flatMap((r) => { const d = designs.get(r.id); return d ? [{ ...r, version: d.version, design: d.design }] : []; });
}
/** what the account's catalog was at its last sync, so an unchanged one isn't written again */
const lastCatalog = new Map<string, string>();
export const connectionsOf = (orgId: string) => q<Connection>("select * from pos_connections where org_id = $1 order by created_at", [orgId]);

/**
 * Save a Square account for the franchise (a new sign-in for the same account replaces its tokens), read its
 * locations and catalog, and link stores to the Square locations they match by name.
 */
/**
 * Save a Clover account (one Clover merchant is one store) and link it to the store it's for: the one picked, or the
 * one whose name matches. Its catalog is read by the first sync.
 */
export async function saveCloverConnection(orgId: string, region: clover.CloverRegion, merchantId: string, token: string, storeId: string | null): Promise<Connection> {
  const me = await clover.merchant(region, merchantId, token);
  const c = (await q1<Connection>(
    `insert into pos_connections (org_id, provider, environment, merchant_id, merchant_name, access_enc, refresh_enc, expires_at, pos_locations)
     values ($1, 'clover', $2, $3, $4, $5, null, null, $6)
     on conflict (org_id, merchant_id) do update set provider = 'clover', environment = excluded.environment, merchant_name = excluded.merchant_name,
       access_enc = excluded.access_enc, pos_locations = excluded.pos_locations, last_sync_error = null
     returning *`,
    [orgId, region, me.id, me.name, encrypt(token), JSON.stringify([me])]))!;
  const store = storeId ?? (await (async () => {
    const free = await q<{ id: string; name: string }>("select id, name from locations where org_id = $1 and pos_connection_id is null", [orgId]);
    if (free.length === 1) return free[0].id;
    const hit = guessLocation(me.name, free.map((f) => ({ id: f.id, name: f.name, address: "" })));
    return hit;
  })());
  if (store) await q("update locations set pos_connection_id = $2, pos_location_id = $3 where id = $1 and org_id = $4", [store, c.id, me.id, orgId]);
  return (await getConnection(c.id))!;
}

export async function saveConnection(orgId: string, env: sq.SquareEnv, t: { access: string; refresh: string | null; expiresAt: string | null }): Promise<Connection> {
  const me = await sq.merchant(env, t.access);
  if (!me.id) throw new sq.SquareError(400, "Square didn't say which business this is");
  const c = (await q1<Connection>(
    `insert into pos_connections (org_id, environment, merchant_id, merchant_name, access_enc, refresh_enc, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (org_id, merchant_id) do update set environment = excluded.environment, merchant_name = excluded.merchant_name,
       access_enc = excluded.access_enc, refresh_enc = excluded.refresh_enc, expires_at = excluded.expires_at, last_sync_error = null
     returning *`,
    [orgId, env, me.id, me.name, encrypt(t.access), t.refresh ? encrypt(t.refresh) : null, t.expiresAt]))!;
  const locs = await sq.locations(env, t.access);
  await q("update pos_connections set pos_locations = $2 where id = $1", [c.id, JSON.stringify(locs)]);
  const stores = await q<{ id: string; name: string }>("select id, name from locations where org_id = $1 and pos_connection_id is null", [orgId]);
  for (const s of stores) {
    const loc = guessLocation(s.name, locs);
    if (loc) await q("update locations set pos_connection_id = $2, pos_location_id = $3 where id = $1", [s.id, c.id, loc]);
  }
  return (await getConnection(c.id))!;
}

/**
 * After connecting a Square account from a store's page: link that store to its Square location (the only one, or
 * the one matching its name) unless it's already linked.
 */
export async function linkStore(c: Connection, storeId: string) {
  const s = await q1<{ id: string; name: string; pos_connection_id: string | null }>("select id, name, pos_connection_id from locations where id = $1 and org_id = $2", [storeId, c.org_id]);
  if (!s) return;
  const loc = c.pos_locations.length === 1 ? c.pos_locations[0].id : guessLocation(s.name, c.pos_locations);
  if (loc) await q("update locations set pos_connection_id = $2, pos_location_id = $3 where id = $1", [s.id, c.id, loc]);
}

/**
 * A store stops following this account. The account itself goes (with its access) once no store follows it.
 * Prices stay as they are.
 */
export async function disconnectStore(c: Connection, storeId: string) {
  await q("update locations set pos_connection_id = null, pos_location_id = null where id = $1 and pos_connection_id = $2", [storeId, c.id]);
  const left = await q1<{ n: number }>("select count(*)::int as n from locations where pos_connection_id = $1", [c.id]);
  if (!left?.n) await disconnect(c);
}

/** The access token, renewed first when it runs out within a week (sign-in tokens last 30 days). */
async function accessToken(c: Connection): Promise<string> {
  const access = decrypt(c.access_enc);
  if (!access) throw new sq.SquareError(401, `Boardly can't read its ${providerName(c)} access any more (the server's APP_SECRET changed). Connect ${providerName(c)} again.`);
  if (c.provider === "clover") return access;
  const refresh = c.refresh_enc ? decrypt(c.refresh_enc) : null;
  if (refresh && c.expires_at && new Date(c.expires_at).getTime() < Date.now() + 7 * 86_400_000 && sq.oauthReady()) {
    const t = await sq.refreshTokens(c.environment as sq.SquareEnv, refresh);
    await q("update pos_connections set access_enc = $2, refresh_enc = $3, expires_at = $4 where id = $1",
      [c.id, encrypt(t.access), encrypt(t.refresh ?? refresh), t.expiresAt]);
    return t.access;
  }
  return access;
}

/** Show cash prices (the card surcharge taken off) or the point of sale's own; the boards change at once. */
export async function setCardFee(c: Connection, fee: number, byUser: string | null): Promise<PriceChange[]> {
  await q("update pos_connections set card_fee = $2 where id = $1", [c.id, fee]);
  return applyNow(c.id, byUser);
}

export async function disconnect(c: Connection) {
  const access = decrypt(c.access_enc);
  if (access && c.refresh_enc && c.provider !== "clover") await sq.revoke(c.environment as sq.SquareEnv, access);
  await q("delete from pos_connections where id = $1", [c.id]);
}

// ------------------------------------------------------------------ sync

const running = new Map<string, Promise<SyncResult>>();
export interface SyncResult { changed: PriceChange[]; error: string | null }

/** Bring the boards' prices in line with the point of sale for every store linked to this account. One at a time per account. */
export function sync(connectionId: string, byUser: string | null = null): Promise<SyncResult> {
  const now = running.get(connectionId);
  if (now) return now;
  const p = doSync(connectionId, byUser).finally(() => running.delete(connectionId));
  running.set(connectionId, p);
  return p;
}

async function doSync(connectionId: string, byUser: string | null): Promise<SyncResult> {
  const c = await getConnectionForSync(connectionId);
  if (!c) return { changed: [], error: "Not connected" };
  try {
    const token = await accessToken(c);
    const [items, locs] = c.provider === "clover"
      ? await (async () => {
        const region = clover.isRegion(c.environment) ? c.environment : "na";
        return Promise.all([clover.catalog(region, c.merchant_id, token), clover.merchant(region, c.merchant_id, token).then((m) => [m])]);
      })()
      : await Promise.all([sq.catalog(c.environment as sq.SquareEnv, token), sq.locations(c.environment as sq.SquareEnv, token)]);
    const stored = sha256(JSON.stringify([items, locs]));
    if (lastCatalog.get(c.id) !== stored) {
      await q("update pos_connections set catalog = $2, pos_locations = $3 where id = $1", [c.id, JSON.stringify(items), JSON.stringify(locs)]);
      lastCatalog.set(c.id, stored);
    }
    const changed = await applySquarePrices(c, items);
    await q("update pos_connections set last_sync_at = now(), last_sync_error = null where id = $1", [c.id]);
    if (changed.length) {
      await q("insert into pos_syncs (connection_id, by_user, changed, details) values ($1, $2, $3, $4)",
        [c.id, byUser, changed.length, JSON.stringify(changed.slice(0, 300))]);
    }
    return { changed, error: null };
  } catch (e: any) {
    const error = e instanceof sq.SquareError ? e.message : `Something went wrong while reading ${providerName(c)}`;
    if (!(e instanceof sq.SquareError)) console.error("[pos]", e);
    // the same error over and over is written down once
    if (c.last_sync_error !== error) await q("insert into pos_syncs (connection_id, by_user, error) values ($1, $2, $3)", [c.id, byUser, error]);
    await q("update pos_connections set last_sync_at = now(), last_sync_error = $2 where id = $1", [c.id, error]);
    return { changed: [], error };
  }
}

/**
 * Apply the account's prices from the items Boardly already read (no call to the point of sale), right after
 * someone links a price to an item, so the boards show it at once instead of at the next sync.
 */
export async function applyNow(connectionId: string, byUser: string | null): Promise<PriceChange[]> {
  await running.get(connectionId)?.catch(() => null);
  const c = await getConnection(connectionId);
  if (!c || !c.catalog.length) return [];
  const changed = await applySquarePrices(c, c.catalog);
  if (changed.length) {
    await q("insert into pos_syncs (connection_id, by_user, changed, details) values ($1, $2, $3, $4)",
      [c.id, byUser, changed.length, JSON.stringify(changed.slice(0, 300))]);
  }
  return changed;
}

/** Every price on the franchise's boards, once each (for the dashboard's list of items to link). */
export async function boardPrices(orgId: string): Promise<PriceEntry[]> {
  const menus = await orgMenus(orgId);
  const seen = new Map<string, PriceEntry>();
  for (const m of menus) for (const e of extractPrices(m.design)) if (!seen.has(e.key)) seen.set(e.key, e);
  return [...seen.values()];
}

export type LinkHow = "picked" | "off" | "auto" | "suggested" | "none";
/**
 * The variation each board price follows: the one picked, the one matched by name, or none. A "suggested" one (a
 * likely match by similar words) is only shown to confirm: prices don't follow it until someone does.
 */
export async function linksFor(c: Pick<Connection, "id">, entries: PriceEntry[], items: sq.SqItem[]): Promise<Map<string, { variation: string | null; how: LinkHow }>> {
  const picked = new Map((await q<{ key: string; variation_id: string | null }>("select key, variation_id from pos_links where connection_id = $1", [c.id])).map((r) => [r.key, r.variation_id]));
  return new Map(entries.map((e) => [e.key, picked.has(e.key)
    ? { variation: picked.get(e.key) ?? null, how: picked.get(e.key) ? "picked" as const : "off" as const }
    : (() => {
      const v = autoMatch(e, items);
      if (v) return { variation: v, how: "auto" as const };
      const s = suggestMatch(e, items);
      return { variation: s, how: s ? "suggested" as const : "none" as const };
    })()]));
}
/** a link prices follow (picked, or matched by name), not a suggestion */
export const follows = (l: { variation: string | null; how: LinkHow } | undefined) => (l?.how === "picked" || l?.how === "auto") && l.variation ? l.variation : null;

/** How many board prices follow the point of sale, how many have a suggestion to confirm, of how many. */
export async function linkCounts(c: Connection) {
  const entries = await boardPrices(c.org_id);
  const links = await linksFor(c, entries, c.catalog);
  let linked = 0, suggested = 0, off = 0;
  for (const l of links.values()) { if (follows(l)) linked++; else if (l.how === "suggested") suggested++; else if (l.how === "off") off++; }
  return { total: entries.length, linked, suggested, off };
}

async function applySquarePrices(c: Connection, items: sq.SqItem[]): Promise<PriceChange[]> {
  const stores = await q<{ id: string; name: string; pos_location_id: string }>(
    "select id, name, pos_location_id from locations where org_id = $1 and pos_connection_id = $2 and pos_location_id is not null", [c.org_id, c.id]);
  if (!stores.length) return [];
  const byId = new Map(items.flatMap((i) => i.variations.map((v) => [v.id, { item: i, v }] as const)));
  const menus = await orgMenus(c.org_id);
  const links = await linksFor(c, await boardPrices(c.org_id), items);
  const label = (e: PriceEntry) => [e.name, e.size].filter(Boolean).join(" · ");
  const changed: PriceChange[] = [];

  for (const store of stores) {
    const squarePrice = (e: PriceEntry): string | null => {
      const vid = follows(links.get(e.key));
      const hit = vid ? byId.get(vid) : undefined;
      const cents = hit ? sq.priceAt(hit.item, hit.v, store.pos_location_id) : null;
      return cents == null ? null : priceLike(e.price, cashCents(cents, c.card_fee));
    };
    for (const m of menus.filter((m) => !m.location_id || m.location_id === store.id)) {
      const entries = extractPrices(m.design);
      if (m.location_id) {
        // the store's own menu: its prices are in the design
        const want: Record<string, string> = {};
        for (const e of entries) {
          const p = squarePrice(e);
          if (p !== null && p !== e.price) { want[e.key] = p; changed.push({ store: store.name, menu: m.name, item: label(e), from: e.price, to: p, key: e.key }); }
        }
        if (Object.keys(want).length) {
          const { design } = applyPrices(m.design, want);
          await q("update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3", [m.id, JSON.stringify(design), m.version]);
        }
        continue;
      }
      // a franchise-wide menu: the store's own price, kept only where it differs from the menu's
      const own = new Map((await q<{ key: string; price: string }>("select key, price from price_overrides where location_id = $1 and menu_id = $2", [store.id, m.id])).map((r) => [r.key, r.price]));
      for (const e of entries) {
        const p = squarePrice(e);
        if (p === null) continue;
        const shown = own.get(e.key) ?? e.price;
        if (p === shown) continue;
        if (p === e.price) await q("delete from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [store.id, m.id, e.key]);
        else {
          await q(`insert into price_overrides (location_id, menu_id, key, price) values ($1, $2, $3, $4)
                   on conflict (location_id, menu_id, key) do update set price = excluded.price, updated_at = now()`, [store.id, m.id, e.key, p]);
        }
        changed.push({ store: store.name, menu: m.name, item: label(e), from: shown, to: p, key: e.key });
      }
    }
  }
  return changed;
}

/** Every Square and Clover account, one after another. */
export async function syncAll() {
  const all = await q<{ id: string }>("select id from pos_connections order by last_sync_at nulls first");
  for (const c of all) await sync(c.id);
}

/**
 * The accounts whose turn it is (the server looks every minute): each is checked every sync_minutes, by default
 * Clover every 2 minutes and Square every 10 (Square also says at once when its catalog changes; Clover can't, for a
 * store connected with an API token). A Clover check is two requests, far within Clover's limits.
 */
export async function syncDue() {
  const due = await q<{ id: string }>(
    `select id from pos_connections
      where last_sync_at is null
         or last_sync_at < now() - make_interval(mins => coalesce(sync_minutes, case when provider = 'square' then 10 else 2 end)) + interval '20 seconds'
      order by last_sync_at nulls first`);
  for (const c of due) await sync(c.id);
}

/** How often Boardly checks this account (minutes, one of SYNC_CHOICES). */
export async function setSyncMinutes(c: Connection, minutes: number) {
  await q("update pos_connections set sync_minutes = $2 where id = $1", [c.id, minutes]);
}

/** The prices at a store that follow its point of sale: changed there, not in Boardly. */
export interface PosPrices { merchant: string; provider: string; /** minutes between syncs */ every: number; keys: string[] }

/** The followed prices of each store of a franchise that's linked to a point of sale (or of one store). */
export async function posPrices(orgId: string, storeId?: string): Promise<Record<string, PosPrices>> {
  const stores = await q<{ id: string; pos_connection_id: string; pos_location_id: string }>(
    `select id, pos_connection_id, pos_location_id from locations where org_id = $1 and pos_connection_id is not null and pos_location_id is not null ${storeId ? "and id = $2" : ""}`,
    storeId ? [orgId, storeId] : [orgId]);
  if (!stores.length) return {};
  const entries = await boardPrices(orgId);
  const out: Record<string, PosPrices> = {};
  await Promise.all([...new Set(stores.map((s) => s.pos_connection_id))].map(async (id) => {
    const c = await getConnection(id);
    if (!c) return;
    const byId = new Map(c.catalog.flatMap((i) => i.variations.map((v) => [v.id, { item: i, v }] as const)));
    const links = await linksFor(c, entries, c.catalog);
    for (const s of stores.filter((x) => x.pos_connection_id === id)) {
      const keys: string[] = [];
      for (const [key, l] of links) {
        // only prices that follow an item (picked, or matched by name), not a suggestion nobody confirmed
        const vid = follows(l);
        const hit = vid ? byId.get(vid) : undefined;
        if (hit && sq.priceAt(hit.item, hit.v, s.pos_location_id) != null) keys.push(key);
      }
      out[s.id] = { merchant: c.merchant_name || providerName(c), provider: providerName(c), every: syncEvery(c), keys };
    }
  }));
  return out;
}

// ------------------------------------------------------------------ who may

/** The franchise's owner or a platform admin; store managers don't manage the point of sale. */
export async function assertPosAccess(u: import("./auth").User, orgId: string) {
  const { assertOrgAccess, HttpError } = await import("./auth");
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can change this");
  await assertOrgAccess(u, orgId);
}

/** A connection the person may manage (404 otherwise). */
export async function connectionFor(u: import("./auth").User, id: string): Promise<Connection> {
  const { HttpError } = await import("./auth");
  // not an id at all: the database would refuse it (a server error), so it is simply not found
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(404, "Not found");
  const c = await getConnection(id);
  if (!c) throw new HttpError(404, "Not found");
  await assertPosAccess(u, c.org_id).catch(() => { throw new HttpError(404, "Not found"); });
  return c;
}
