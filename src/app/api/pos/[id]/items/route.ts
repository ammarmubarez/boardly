import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { addItems, leaveOff, offerFor, previewItems, type AddLine } from "@/lib/add-items";
import { connectionFor, countTodo, renamedOk } from "@/lib/pos";

type Ctx = { params: Promise<{ id: string }> };
const MOST = 40;
const uuid = (v: unknown) => { if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new HttpError(400, "Choose a store"); return v; };
const lines = (v: unknown): AddLine[] => {
  if (!Array.isArray(v) || !v.length || v.length > MOST) throw new HttpError(400, `Choose 1 to ${MOST} items`);
  return v.map((l) => {
    if (typeof l?.id !== "string" || typeof l.section !== "string" || typeof l.name !== "string" || l.name.length > 120) throw new HttpError(400, "Each item needs a section and a name");
    return { id: l.id, section: l.section, name: l.name };
  });
};

/**
 * Items the register has and a store's menus don't.
 * POST { store, offer: [ids] } — the store's sections, and the one each item seems to belong in.
 * POST { store, preview: [{ id, section, name }] } — the menus as they would look, and what happens to each item.
 * POST { store, add: [{ id, section, name }], only } — adds them. only: a copy for this store when others show the menu.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  const store = uuid(b.store);
  if (Array.isArray(b.offer)) return json(await offerFor(c, store, b.offer.filter((x: unknown) => typeof x === "string").slice(0, MOST)));
  if (b.preview) return json(await previewItems(c, store, lines(b.preview)));
  return json({ ok: true, ...await addItems(u, c, store, lines(b.add), b.only === true) });
});

/**
 * PATCH { ids, leftOff } — these don't belong on the menus (a gift card, a delivery fee), or do after all.
 * PATCH { ids, renamed: "ok" } — the register's new name for them is fine.
 */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 500 || b.ids.some((x: unknown) => typeof x !== "string") || (b.renamed !== "ok" && typeof b.leftOff !== "boolean")) throw new HttpError(400, "Choose the items");
  if (b.renamed === "ok") await renamedOk(c, b.ids); else await leaveOff(c, b.ids, b.leftOff);
  await countTodo(c, c.catalog, true);
  return json({ ok: true });
});
