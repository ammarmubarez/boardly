import { route, json, body, str } from "@/lib/api";
import { logActivity, storeSnapshot } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";
import { validTimeZone } from "@/lib/stores";

const zone = (tz: string) => { if (!validTimeZone(tz)) throw new HttpError(400, "That isn't a time zone, e.g. America/New_York"); return tz; };

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const before = await storeSnapshot(loc.id);

  let defaultMenuId = loc.default_menu_id;
  if ("defaultMenuId" in b) {
    defaultMenuId = b.defaultMenuId || null;
    if (defaultMenuId) await assertMenuAssignable(defaultMenuId, loc);
  }
  const updated = (
    await q<any>(
      `update locations set name=$2, address=$3, city=$4, state=$5, timezone=$6, default_menu_id=$7, zip=$8, phone=$9 where id=$1 returning *`,
      [
        loc.id,
        "name" in b ? str(b.name, "name") : loc.name,
        "address" in b ? str(b.address, "address", 300, false) : loc.address,
        "city" in b ? str(b.city, "city", 100, false) : loc.city,
        "state" in b ? str(b.state, "state", 50, false) : loc.state,
        "timezone" in b ? zone(str(b.timezone, "timezone", 64)) : loc.timezone,
        defaultMenuId,
        "zip" in b ? str(b.zip, "zip", 20, false) : loc.zip,
        "phone" in b ? str(b.phone, "phone", 40, false) : loc.phone,
      ],
    )
  )[0];
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.edit", targetId: loc.id, targetName: updated.name,
    summary: `edited the details of ${updated.name}`, before, after: await storeSnapshot(loc.id) });
  return json(updated);
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Not allowed");
  const loc = await getLocationFor(u, (await params).id);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "store.delete", targetId: loc.id, targetName: loc.name,
    summary: `deleted the store ${loc.name} and its screens` });
  await q("delete from locations where id = $1", [loc.id]);
  return json({ ok: true });
});
