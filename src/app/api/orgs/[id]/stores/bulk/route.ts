import { route, json, body } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { addStores, readStores } from "@/lib/add-stores";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";

/**
 * POST { stores: [{ name, address?, city?, state?, zip?, phone?, timezone?, tvs? }], like? | menuId? } — add several
 * stores to a franchise in one go, all or none. Answers with each one's store code.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only the franchise owner can add stores");
  const { id: orgId } = await params;
  await assertOrgAccess(u, orgId);
  const b = await body(req);
  const stores = readStores(b.stores);
  if (!stores.length) throw new HttpError(400, "Add at least one store");
  const made = await addStores(orgId, stores, { like: b.like ? String(b.like) : undefined, menuId: b.menuId ? String(b.menuId) : null });
  const n = made.stores.length, names = made.stores.slice(0, 5).map((s) => s.name).join(", ");
  await logActivity(u, { orgId, action: "store.bulk_add", targetName: n === 1 ? made.stores[0].name : `${n} stores`,
    summary: `added ${n === 1 ? "the store" : `${n} stores:`} ${names}${n > 5 ? ` and ${n - 5} more` : ""}${made.like ? `, set up like ${made.like}` : ""}` });
  return json({ stores: made.stores }, 201);
});
