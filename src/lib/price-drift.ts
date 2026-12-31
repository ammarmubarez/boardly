import { q } from "./db";
import { extractPrices } from "./prices";
import type { Design } from "./design";

/**
 * POS Margin & Price-Drift Alerts (#25).
 * Flags any store whose price for an item diverges >15% from the franchise median across stores,
 * helping owners catch stale overrides, cash-discount miscalculations, or fat-fingered prices.
 */
export interface PriceDriftAlert {
  key: string;
  label: string;
  storeId: string;
  storeName: string;
  storePrice: string;
  storeCents: number;
  medianCents: number;
  driftPct: number;
  direction: "high" | "low";
}

function parseCents(s: string): number | null {
  const m = /(\d+(?:[.,]\d{1,2})?)/.exec(s);
  if (!m) return null;
  const n = parseFloat(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export async function detectPriceDrift(orgId: string, thresholdPct = 15): Promise<PriceDriftAlert[]> {
  const [stores, menus, overrides] = await Promise.all([
    q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [orgId]),
    q<{ id: string; location_id: string | null; design: Design }>("select id, location_id, design from menus where org_id = $1", [orgId]),
    q<{ location_id: string; menu_id: string; key: string; price: string }>(
      `select o.location_id, o.menu_id, o.key, o.price
         from price_overrides o join locations l on l.id = o.location_id
        where l.org_id = $1`,
      [orgId],
    ),
  ]);
  if (stores.length < 2) return [];
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const ovMap = new Map<string, string>();
  for (const o of overrides) ovMap.set(`${o.location_id}|${o.menu_id}|${o.key}`, o.price);

  // Collect per-item prices across stores
  const byKey = new Map<string, { label: string; entries: { storeId: string; price: string; cents: number }[] }>();
  for (const m of menus) {
    const entries = extractPrices(m.design);
    const targetStores = m.location_id ? [m.location_id] : stores.map((s) => s.id);
    for (const e of entries) {
      const label = [e.category, e.name, e.size].filter(Boolean).join(" · ");
      let bucket = byKey.get(e.key);
      if (!bucket) { bucket = { label, entries: [] }; byKey.set(e.key, bucket); }
      for (const sid of targetStores) {
        const p = ovMap.get(`${sid}|${m.id}|${e.key}`) ?? e.price;
        const cents = parseCents(p);
        if (cents != null && !bucket.entries.some((x) => x.storeId === sid)) {
          bucket.entries.push({ storeId: sid, price: p, cents });
        }
      }
    }
  }

  const alerts: PriceDriftAlert[] = [];
  for (const [key, { label, entries }] of byKey) {
    if (entries.length < 2) continue;
    const med = median(entries.map((x) => x.cents));
    if (med <= 0) continue;
    for (const x of entries) {
      const pct = ((x.cents - med) / med) * 100;
      if (Math.abs(pct) >= thresholdPct) {
        alerts.push({
          key,
          label,
          storeId: x.storeId,
          storeName: storeName.get(x.storeId) ?? "",
          storePrice: x.price,
          storeCents: x.cents,
          medianCents: med,
          driftPct: Math.round(pct),
          direction: pct > 0 ? "high" : "low",
        });
      }
    }
  }
  return alerts.sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct));
}
