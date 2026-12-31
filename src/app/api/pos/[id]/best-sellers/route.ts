import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, getLocationFor, HttpError } from "@/lib/auth";
import { getBestSellers, syncCloverBestSellers } from "@/lib/best-sellers";
import { priceKey } from "@/lib/prices";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/pos/[id]/best-sellers?locationId=... — Current Best Seller per category for a store.
 * POST /api/pos/[id]/best-sellers — Sync from Clover orders ({ action: "sync", days?: 30 })
 *   or manually pin/remove ({ action: "pin" | "clear", locationId, category, itemName }).
 */
export const GET = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  const conn = await q1<{ id: string; org_id: string; provider: string }>("select id, org_id, provider from pos_connections where id = $1", [id]);
  if (!conn) throw new HttpError(404, "POS connection not found");
  await assertOrgAccess(u, conn.org_id);
  const locId = new URL(req.url).searchParams.get("locationId");
  if (locId) {
    await getLocationFor(u, locId);
    return json({ provider: conn.provider, bestSellers: await getBestSellers(locId) });
  }
  const stores = await q<{ id: string }>("select id from locations where pos_connection_id = $1", [conn.id]);
  const all = await Promise.all(stores.map((s) => getBestSellers(s.id)));
  return json({ provider: conn.provider, bestSellers: all.flat() });
});

export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  const conn = await q1<{ id: string; org_id: string; provider: string }>("select id, org_id, provider from pos_connections where id = $1", [id]);
  if (!conn) throw new HttpError(404, "POS connection not found");
  await assertOrgAccess(u, conn.org_id);
  const b = await body(req);

  if (b.action === "pin") {
    const loc = await getLocationFor(u, str(b.locationId, "locationId"));
    const category = str(b.category, "category", 80);
    const itemName = str(b.itemName, "itemName", 120);
    await q(
      `insert into pos_best_sellers (location_id, category, item_key, item_name, sold_count, manual, updated_at)
       values ($1, $2, $3, $4, 0, true, now())
       on conflict (location_id, category) do update
         set item_key = excluded.item_key, item_name = excluded.item_name, manual = true, updated_at = now()`,
      [loc.id, category, priceKey(category, itemName), itemName],
    );
    return json({ ok: true, bestSellers: await getBestSellers(loc.id) });
  }

  if (b.action === "clear") {
    const loc = await getLocationFor(u, str(b.locationId, "locationId"));
    const category = str(b.category, "category", 80);
    await q("delete from pos_best_sellers where location_id = $1 and category = $2", [loc.id, category]);
    return json({ ok: true, bestSellers: await getBestSellers(loc.id) });
  }

  // Default: sync from Clover orders (1 best seller per category)
  const days = Math.min(90, Math.max(7, Number(b.days) || 30));
  const res = await syncCloverBestSellers(conn.id, days);
  const stores = await q<{ id: string }>("select id from locations where pos_connection_id = $1", [conn.id]);
  const all = await Promise.all(stores.map((s) => getBestSellers(s.id)));
  return json({ ok: !res.permissionMissing, ...res, bestSellers: all.flat() });
});
