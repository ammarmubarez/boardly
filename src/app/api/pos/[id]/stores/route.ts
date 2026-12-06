import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { connectionFor, sync } from "@/lib/pos";

/** PUT { storeId, locationId } — which Square location's (or Clover merchant's) prices a store shows (null: none). */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  const store = typeof b.storeId === "string" ? await q1<{ id: string; pos_connection_id: string | null }>(
    "select id, pos_connection_id from locations where id = $1 and org_id = $2", [b.storeId, c.org_id]) : null;
  if (!store) throw new HttpError(404, "Store not found");
  if (b.locationId === null) {
    if (store.pos_connection_id === c.id) await q("update locations set pos_connection_id = null, pos_location_id = null where id = $1", [store.id]);
    return json({ ok: true });
  }
  if (typeof b.locationId !== "string" || !c.pos_locations.some((l) => l.id === b.locationId)) throw new HttpError(400, "Choose one of this account's locations");
  await q("update locations set pos_connection_id = $2, pos_location_id = $3 where id = $1", [store.id, c.id, b.locationId]);
  const r = await sync(c.id, u.id);
  return json({ ok: true, changed: r.changed.length, error: r.error });
});
