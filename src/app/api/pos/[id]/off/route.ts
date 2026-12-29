import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { connectionFor, setOff } from "@/lib/pos";

/** PUT { store, keys, hidden } — prices whose item the register doesn't sell now: off this store's TVs, or shown all the same. */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  if (typeof b.store !== "string" || !/^[0-9a-f-]{36}$/i.test(b.store)) throw new HttpError(400, "Choose a store");
  if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 1000 || b.keys.some((k: unknown) => typeof k !== "string") || typeof b.hidden !== "boolean") throw new HttpError(400, "Choose the items");
  await setOff(c, b.store, b.keys, b.hidden);
  return json({ ok: true });
});
