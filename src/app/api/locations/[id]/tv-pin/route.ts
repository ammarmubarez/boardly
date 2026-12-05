import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

/**
 * PUT /api/locations/:id/tv-pin — how the Editor on this store's TVs is opened:
 *  { pin: "4821" }  with this PIN (4–6 digits), { open: true } with no PIN at all (anyone with the remote),
 *  { pin: "" }      turned off.
 * Anyone who manages the store can choose. The PIN itself is never stored or shown.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const open = b.open === true;
  const pin = open ? "" : typeof b.pin === "string" ? b.pin.trim() : "";
  if (pin && !/^\d{4,6}$/.test(pin)) throw new HttpError(400, "The PIN is 4 to 6 digits.");
  if (pin && /^(\d)\1+$/.test(pin)) throw new HttpError(400, "Pick a PIN that isn't one digit repeated.");
  await q("update locations set tv_pin_hash = $2, tv_editor_open = $3 where id = $1", [loc.id, pin ? hashPassword(pin) : null, open]);
  // lock any TV that was open with the old PIN (with no PIN, they're all open anyway)
  await q("update screens set editor_until = null where location_id = $1", [loc.id]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.code", targetId: loc.id, targetName: loc.name,
    summary: open ? `removed the TV editor PIN at ${loc.name}: anyone with the remote can edit`
      : pin ? `set a new TV editor PIN for ${loc.name}` : `turned off the TV editor at ${loc.name}` });
  return json({ ok: true, set: !!pin, open });
});
