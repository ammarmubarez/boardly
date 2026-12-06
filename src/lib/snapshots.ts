import { q, q1 } from "./db";
import { getLocationFor, HttpError, type User } from "./auth";
import { applyPrices } from "./prices";
import type { Design } from "./design";

/** A screen the signed-in person may act on, with a TV connected to it. */
export async function dashboardScreen(u: User, id: string) {
  const s = await q1<{ id: string; name: string; location_id: string; token_hash: string | null; app_code: number }>(
    "select id, name, location_id, token_hash, app_code from screens where id = $1", [id]);
  if (!s) throw new HttpError(404, "Screen not found");
  await getLocationFor(u, s.location_id);
  if (!s.token_hash) throw new HttpError(409, "No TV is connected to this screen yet");
  return s;
}

/** The first app that can take a real picture of its screen and restart itself fully. */
export const CAPTURE_APP = 7;

/** A menu's design as one store's TVs show it (that store's own prices on a franchise-wide menu). */
export async function designAsShown(menuId: string, locationId: string): Promise<{ name: string; design: Design } | null> {
  const m = await q1<{ name: string; design: Design }>("select name, design from menus where id = $1", [menuId]);
  if (!m) return null;
  const overrides = await q<{ key: string; price: string }>("select key, price from price_overrides where location_id = $1 and menu_id = $2", [locationId, menuId]);
  return { name: m.name, design: overrides.length ? applyPrices(m.design, Object.fromEntries(overrides.map((o) => [o.key, o.price]))).design : m.design };
}
