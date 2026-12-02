import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";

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
  let menuId = s.menu_id;
  if ("menuId" in b) {
    menuId = b.menuId || null;
    if (menuId) await assertMenuAssignable(menuId, loc);
  }
  const name = "name" in b ? str(b.name, "name", 100) : s.name;
  const updated = (await q<any>("update screens set name=$2, menu_id=$3 where id=$1 returning id,name,menu_id", [s.id, name, menuId]))[0];
  return json(updated);
});

/** Removing a screen revokes its token; the TV falls back to the "enter code" screen. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const { s } = await loadScreen((await params).id, u);
  await q("delete from screens where id = $1", [s.id]);
  return json({ ok: true });
});
