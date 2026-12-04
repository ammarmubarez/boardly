import { route, json, body, str } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, HttpError } from "@/lib/auth";
import { canRemoveHelper, getHelperFor, publicHelper } from "@/lib/helpers";

type Ctx = { params: Promise<{ id: string }> };

/** Whether a helper being linked has linked yet, and whether it's running. */
export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  return json(publicHelper(await getHelperFor(u, (await params).id)));
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const h = await getHelperFor(u, (await params).id);
  const b = await body(req);
  const name = str(b.name, "name", 60);
  await q("update helpers set name = $2 where id = $1", [h.id, name]);
  return json({ ok: true });
});

/** Unlink a helper: its token stops working and its jobs go with it. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const h = await getHelperFor(u, (await params).id);
  if (!canRemoveHelper(u, h)) throw new HttpError(403, "Only the franchise owner can remove this helper.");
  await q("delete from helpers where id = $1", [h.id]);
  return json({ ok: true });
});
