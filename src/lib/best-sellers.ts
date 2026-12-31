import { q, q1 } from "./db";
import { decrypt } from "./secrets";
import { REGIONS, type CloverRegion } from "./clover";
import type { Design, El } from "./design";
import { priceKey } from "./prices";
import type { SqItem } from "./square";

/**
 * Clover Auto "Best Seller" Tagging (1 Best Seller per category per store).
 * Reads recent Clover orders (when the merchant's token has Orders Read permission), counts
 * units sold per item over the last 30 days, picks the #1 top seller in each category, and
 * saves them to `pos_best_sellers`. TVs automatically render a `★ BEST SELLER` badge on those
 * rows without modifying shared franchise menus. Stores can also pin/override a category's
 * best seller manually.
 */
export interface BestSellerRow {
  location_id: string;
  category: string;
  item_key: string;
  item_name: string;
  sold_count: number;
  manual: boolean;
  updated_at: string;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export async function getBestSellers(locationId: string): Promise<BestSellerRow[]> {
  return q<BestSellerRow>(
    "select location_id, category, item_key, item_name, sold_count, manual, updated_at from pos_best_sellers where location_id = $1 order by category",
    [locationId],
  );
}

/** Pick 1 best seller per category from Clover orders in the last `days` days. */
export async function fetchCloverBestSellers(
  region: CloverRegion,
  merchantId: string,
  token: string,
  catalog: SqItem[],
  days = 30,
): Promise<{ winners: { category: string; itemKey: string; itemName: string; soldCount: number }[]; ordersScanned: number; permissionMissing?: boolean }> {
  const baseUrl = (process.env.CLOVER_BASE_URL || REGIONS[region].base).replace(/\/$/, "");
  const since = Date.now() - days * 86_400_000;

  // Map Clover item/variation id and lowercase name -> { category, name }
  const byId = new Map<string, { category: string; name: string }>();
  const byName = new Map<string, { category: string; name: string }>();
  for (const item of catalog) {
    const info = { category: item.category || "Menu", name: item.name };
    byId.set(item.id, info);
    byName.set(norm(item.name), info);
    for (const v of item.variations) byId.set(v.id, info);
  }

  const counts = new Map<string, { category: string; name: string; count: number }>();
  let ordersScanned = 0;
  const MAX_PAGES = 10;
  const PAGE = 100;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${baseUrl}/v3/merchants/${encodeURIComponent(merchantId)}/orders?expand=lineItems&filter=createdTime>=${since}&limit=${PAGE}&offset=${page * PAGE}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch {
      throw new Error("Couldn't reach Clover to read recent orders.");
    }
    if (res.status === 403 || res.status === 401) {
      return { winners: [], ordersScanned: 0, permissionMissing: true };
    }
    if (!res.ok) throw new Error(`Clover orders returned ${res.status}`);
    const data: any = await res.json().catch(() => ({}));
    const elements: any[] = data?.elements ?? [];
    ordersScanned += elements.length;
    for (const order of elements) {
      const lines: any[] = order?.lineItems?.elements ?? [];
      for (const li of lines) {
        if (li.refunded || li.isRevenue === false) continue;
        const rawName = String(li.name || "").trim();
        const itemId = li.item?.id ? String(li.item.id) : "";
        const matched = (itemId && byId.get(itemId)) || (rawName && byName.get(norm(rawName)));
        if (!matched) continue;
        const qty = typeof li.unitQty === "number" && li.unitQty > 0 ? Math.max(1, Math.round(li.unitQty / 1000)) : 1;
        const k = `${norm(matched.category)}|${norm(matched.name)}`;
        const cur = counts.get(k);
        if (cur) cur.count += qty;
        else counts.set(k, { category: matched.category, name: matched.name, count: qty });
      }
    }
    if (elements.length < PAGE) break;
  }

  // Pick the #1 top-selling item in each category
  const bestByCat = new Map<string, { category: string; itemKey: string; itemName: string; soldCount: number }>();
  for (const entry of counts.values()) {
    const ck = norm(entry.category);
    const cur = bestByCat.get(ck);
    if (!cur || entry.count > cur.soldCount) {
      bestByCat.set(ck, {
        category: entry.category,
        itemKey: priceKey(entry.category, entry.name),
        itemName: entry.name,
        soldCount: entry.count,
      });
    }
  }

  return { winners: [...bestByCat.values()].sort((a, b) => b.soldCount - a.soldCount), ordersScanned };
}

/** Sync Clover best sellers for a POS connection and persist 1 winner per category for its store(s). */
export async function syncCloverBestSellers(connectionId: string, days = 30) {
  const conn = await q1<{ id: string; provider: string; environment: string; merchant_id: string; access_enc: string; catalog: SqItem[] }>(
    "select id, provider, environment, merchant_id, access_enc, catalog from pos_connections where id = $1",
    [connectionId],
  );
  if (!conn) throw new Error("POS connection not found");
  if (conn.provider !== "clover") throw new Error("Automatic best-seller detection currently supports Clover connections.");
  const token = decrypt(conn.access_enc);
  if (!token) throw new Error("Couldn't decrypt Clover token.");
  const stores = await q<{ id: string }>("select id from locations where pos_connection_id = $1", [conn.id]);
  if (!stores.length) return { winners: [], ordersScanned: 0, permissionMissing: false };

  const res = await fetchCloverBestSellers(conn.environment as CloverRegion, conn.merchant_id, token, conn.catalog ?? [], days);
  if (res.permissionMissing) return res;

  for (const s of stores) {
    // Preserve manually pinned categories; update auto-detected ones
    for (const w of res.winners) {
      await q(
        `insert into pos_best_sellers (location_id, category, item_key, item_name, sold_count, manual, updated_at)
         values ($1, $2, $3, $4, $5, false, now())
         on conflict (location_id, category) do update
           set item_key = excluded.item_key, item_name = excluded.item_name, sold_count = excluded.sold_count, updated_at = now()
         where pos_best_sellers.manual = false`,
        [s.id, w.category, w.itemKey, w.itemName, w.soldCount],
      );
    }
  }
  return res;
}

/** Apply a store's `pos_best_sellers` badges onto a menu design copy for TV display. */
export function applyBestSellers(design: Design, bestSellers: Pick<BestSellerRow, "category" | "item_key" | "item_name">[]): Design {
  if (!bestSellers.length) return design;
  const byCatName = new Set(bestSellers.map((b) => `${norm(b.category)}|${norm(b.item_name)}`));
  const byNameOnly = new Set(bestSellers.map((b) => norm(b.item_name)));

  const copy: Design = JSON.parse(JSON.stringify(design));
  for (const slide of copy.slides) {
    let lastTitle = "";
    for (const el of slide.elements as El[]) {
      if (el.type === "table") {
        const cat = el.title?.trim() || lastTitle;
        if (el.title?.trim()) lastTitle = el.title.trim();
        for (const r of el.rows) {
          if (byCatName.has(`${norm(cat)}|${norm(r.name)}`) || byNameOnly.has(norm(r.name))) {
            const existing = r.badges ?? [];
            if (!existing.includes("best_seller")) r.badges = ["best_seller", ...existing];
          }
        }
      } else if (el.type === "menu") {
        const cat = el.title?.trim() || lastTitle;
        if (el.title?.trim()) lastTitle = el.title.trim();
        for (const it of el.items) {
          if (byCatName.has(`${norm(cat)}|${norm(it.name)}`) || byNameOnly.has(norm(it.name))) {
            const existing = it.badges ?? [];
            if (!existing.includes("best_seller")) it.badges = ["best_seller", ...existing];
          }
        }
      }
    }
  }
  return copy;
}
