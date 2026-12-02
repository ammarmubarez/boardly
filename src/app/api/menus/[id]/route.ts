import { route, json, body, str } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { validateDesign } from "@/lib/design";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  return json(await getMenuFor(u, (await params).id));
});

/**
 * Save a menu. `version` is optimistic locking: if someone else (say, our team helping a store)
 * saved in the meantime we answer 409 instead of silently overwriting their work.
 */
export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  const b = await body(req);
  if (b.version !== m.version) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
  const name = "name" in b ? str(b.name, "name") : m.name;
  const design = "design" in b ? b.design : m.design;
  if (!validateDesign(design)) throw new HttpError(400, "Invalid design");
  const updated = (
    await q<any>(
      "update menus set name=$2, design=$3, version=version+1, updated_at=now() where id=$1 returning id, name, version",
      [m.id, name, JSON.stringify(design)],
    )
  )[0];
  return json(updated);
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  await q("delete from menus where id = $1", [m.id]); // screens/locations fall back via ON DELETE SET NULL
  return json({ ok: true });
});
