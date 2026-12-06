import { route, json, body, str } from "@/lib/api";
import { logActivity, screenSnapshot } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";
import { cleanMac, cleanSerial } from "@/lib/hardware";

type Ctx = { params: Promise<{ id: string }> };

async function loadScreen(id: string, u: Awaited<ReturnType<typeof apiUser>>) {
  const s = await q1<any>("select * from screens where id = $1", [id]);
  if (!s) throw new HttpError(404, "Screen not found");
  const loc = await getLocationFor(u, s.location_id); // enforces tenant scope
  return { s, loc };
}

export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { s, loc } = await loadScreen((await params).id, u);
  const b = await body(req);
  const before = await screenSnapshot(s.id);
  let menuId = s.menu_id;
  if ("menuId" in b) {
    menuId = b.menuId || null;
    if (menuId) await assertMenuAssignable(menuId, loc);
  }
  const name = "name" in b ? str(b.name, "name", 100) : s.name;
  // how the TV is mounted (turned on its side for a portrait menu) and which part of a wide menu it shows
  let rotation = s.rotation ?? 0, part = s.span_part ?? null;
  if ("rotation" in b) {
    if (![0, 90, 270].includes(b.rotation)) throw new HttpError(400, "rotation must be 0, 90 or 270");
    rotation = b.rotation;
  }
  if ("part" in b) {
    if (b.part !== null && !(Number.isInteger(b.part) && b.part >= 0 && b.part <= 3)) throw new HttpError(400, "part must be 0–3, or null for the whole menu");
    part = b.part;
  }
  // the box's serial number and MAC address, typed in (from its label, or the router)
  const serial = "serial" in b ? cleanSerial(b.serial) : s.serial ?? null;
  const mac = "mac" in b ? cleanMac(b.mac) : s.mac ?? null;
  const hwSource = "serial" in b || "mac" in b ? (serial || mac ? "typed" : null) : s.hw_source ?? null;
  const updated = (await q<any>(
    "update screens set name=$2, menu_id=$3, rotation=$4, span_part=$5, serial=$6, mac=$7, hw_source=$8 where id=$1 returning id,name,menu_id,rotation,span_part,serial,mac",
    [s.id, name, menuId, rotation, part, serial, mac, hwSource]))[0];
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.edit", targetId: s.id, targetName: name,
    summary: `changed the screen “${name}”`, before, after: await screenSnapshot(s.id) });
  return json(updated);
});

/** Removing a screen revokes its token; the TV falls back to the "enter code" screen. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { s, loc } = await loadScreen((await params).id, u);
  const before = await screenSnapshot(s.id);
  await q("delete from screens where id = $1", [s.id]);
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.delete", targetId: s.id, targetName: s.name,
    summary: `deleted the screen “${s.name}”${s.token_hash ? " (its TV was disconnected)" : ""}`, before, after: null });
  return json({ ok: true });
});
