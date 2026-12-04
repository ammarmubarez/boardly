import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

/**
 * PUT /api/locations/:id/tv-pin { pin } — the PIN that opens the Editor on this store's TVs (4–6 digits);
 * "" turns the Editor off. Anyone who manages the store can set it. The PIN itself is never stored or shown.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const pin = typeof b.pin === "string" ? b.pin.trim() : "";
  if (pin && !/^\d{4,6}$/.test(pin)) throw new HttpError(400, "The PIN is 4 to 6 digits.");
  if (pin && /^(\d)\1+$/.test(pin)) throw new HttpError(400, "Pick a PIN that isn't one digit repeated.");
  await q("update locations set tv_pin_hash = $2 where id = $1", [loc.id, pin ? hashPassword(pin) : null]);
  // lock any TV that was open with the old PIN
  await q("update screens set editor_until = null where location_id = $1", [loc.id]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.code", targetId: loc.id, targetName: loc.name,
    summary: pin ? `set a new TV editor PIN for ${loc.name}` : `turned off the TV editor at ${loc.name}` });
  return json({ ok: true, set: !!pin });
});
