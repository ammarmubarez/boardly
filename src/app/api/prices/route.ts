import { route, json, body } from "@/lib/api";
import { logActivity, priceLabels } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, getMenuFor, HttpError } from "@/lib/auth";
import { applyPrices, extractPrices } from "@/lib/prices";
import { priceBook } from "@/lib/queries";

/** GET /api/prices?org=<id>[&store=<id>] — one store's prices, or the franchise's prices (see priceBook). */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const org = sp.get("org") || u.org_id;
  const book = org && (await priceBook(u, org, sp.get("store")));
  if (!book) throw new HttpError(404, "Not found");
  return json(book);
});

const PRICE_MAX = 24;
const cleanPrice = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || v.length > PRICE_MAX) throw new HttpError(400, "Prices are short text like 4.50 or $4.50");
  return v.trim() || null;
};

/**
 * PUT /api/prices — save price changes for one menu.
 *   { menuId, version, base?: { key: price }, stores?: { storeId: { key: price | null } } }
 * `base` changes the menu itself (every store that has no price of its own). `stores` sets or clears (null)
 * a store's own price; a store price equal to the menu's price is simply cleared.
 */
export const PUT = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  if (typeof b.menuId !== "string") throw new HttpError(400, "menuId is required");
  const menu = await q1<any>("select * from menus where id = $1", [b.menuId]);
  if (!menu || (u.role !== "platform_admin" && menu.org_id !== u.org_id)) throw new HttpError(404, "Menu not found");

  let design = menu.design;
  let version = menu.version;
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.base ?? {})) {
    const p = cleanPrice(v);
    if (p !== null) base[k] = p;
  }
  if (Object.keys(base).length) {
    await getMenuFor(u, menu.id); // store managers can't change franchise prices
    if (b.version !== menu.version) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
    const res = applyPrices(design, base);
    if (res.missing.length) throw new HttpError(400, `Unknown item: ${res.missing[0]}`);
    design = res.design;
  }

  const stores = Object.entries((b.stores ?? {}) as Record<string, Record<string, unknown>>);
  if (stores.length && menu.location_id) throw new HttpError(400, "This menu belongs to one store — change its prices directly");
  const current = new Map(extractPrices(design).map((e) => [e.key, e.price]));
  for (const [storeId, changes] of stores) {
    const loc = await getLocationFor(u, storeId);
    if (loc.org_id !== menu.org_id) throw new HttpError(404, "Location not found");
    for (const k of Object.keys(changes)) if (!current.has(k)) throw new HttpError(400, `Unknown item: ${k}`);
  }

  // history: the prices (and menu) as they were, to show what changed and to undo it
  const storeNames: Record<string, string> = {};
  const beforeOv: Record<string, Record<string, string | null>> = {};
  const afterOv: Record<string, Record<string, string | null>> = {};
  for (const [storeId, changes] of stores) {
    storeNames[storeId] = (await q1<{ name: string }>("select name from locations where id = $1", [storeId]))?.name ?? "";
    beforeOv[storeId] = {}; afterOv[storeId] = {};
    for (const [key, v] of Object.entries(changes)) {
      beforeOv[storeId][key] = (await q1<{ price: string }>("select price from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [storeId, menu.id, key]))?.price ?? null;
      const p = cleanPrice(v);
      afterOv[storeId][key] = p === null || p === current.get(key) ? null : p;
    }
  }
  const baseChanged = Object.keys(base).length > 0;

  // the menu save is guarded by its version; store prices are independent rows
  {
    if (Object.keys(base).length) {
      const r = await q<any>(
        "update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning version",
        [menu.id, JSON.stringify(design), menu.version]);
      if (!r[0]) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
      version = r[0].version;
    }
    for (const [storeId, changes] of stores) {
      for (const [key, v] of Object.entries(changes)) {
        const p = cleanPrice(v);
        if (p === null || p === current.get(key)) {
          await q("delete from price_overrides where location_id = $1 and menu_id = $2 and key = $3", [storeId, menu.id, key]);
        } else {
          await q(
            `insert into price_overrides (location_id, menu_id, key, price) values ($1, $2, $3, $4)
             on conflict (location_id, menu_id, key) do update set price = excluded.price, updated_at = now()`,
            [storeId, menu.id, key, p]);
        }
      }
    }
  }
  const common = { menuId: menu.id, franchiseMenu: !menu.location_id, labels: priceLabels(design), storeNames };
  await logActivity(u, {
    orgId: menu.org_id, locationId: menu.location_id ?? (stores.length === 1 ? stores[0][0] : null),
    action: "prices.edit", targetId: menu.id, targetName: menu.name, summary: `changed prices on “${menu.name}”`,
    before: { ...common, ...(baseChanged ? { design: menu.design } : {}), overrides: beforeOv },
    after: { ...common, ...(baseChanged ? { design } : {}), overrides: afterOv },
  });
  return json({ ok: true, version });
});
