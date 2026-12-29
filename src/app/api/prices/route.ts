import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { priceList, savePrices, type PriceEdit } from "@/lib/price-list";

/** GET /api/prices?org=<id>[&store=<id>] — every item's price, for the franchise or as one store charges it (see priceList). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const org = sp.get("org") || u.org_id;
  const list = org && (await priceList(u, org, sp.get("store")));
  if (!list) throw new HttpError(404, "Not found");
  return json(list);
});

const PRICE_MAX = 24;

/**
 * PUT /api/prices — { org, changes: [{ key, store, price, was? }], everywhere?: "same" | "all" }
 * store null sets what every store charges (a store that charges something else keeps its price); a store id sets
 * that store's price, and price null puts it back to what every store charges. `was`: the price this replaces, as
 * the page showed it; the save is refused (409) if it's no longer that. `everywhere` charges a store's new prices at every
 * store: "same" keeps the stores that charge something else as they are, "all" changes them too.
 */
export const PUT = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const org = typeof b.org === "string" && b.org ? b.org : u.org_id;
  if (!org) throw new HttpError(400, "org is required");
  if (!Array.isArray(b.changes) || !b.changes.length || b.changes.length > 5000) throw new HttpError(400, "changes is required");
  const edits = b.changes.map((c: any): PriceEdit => {
    if (!c || typeof c.key !== "string") throw new HttpError(400, "Each change needs a key");
    const raw = c.price ?? "";
    if (typeof raw !== "string" || raw.length > PRICE_MAX) throw new HttpError(400, "Prices are short text like 4.50 or $4.50");
    return { key: c.key, store: typeof c.store === "string" && c.store ? c.store : null, price: raw.trim() || null, was: typeof c.was === "string" ? c.was : undefined };
  });
  await savePrices(u, org, edits, b.everywhere === "same" || b.everywhere === "all" ? b.everywhere : undefined);
  return json({ ok: true });
});
