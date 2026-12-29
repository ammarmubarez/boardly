import { route, json, body, str } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, getLocationFor, getMenuFor, HttpError } from "@/lib/auth";
import { dropCoveredVideos, validateDesign } from "@/lib/design";
import { dropDraft } from "@/lib/drafts";
import { copyMenu } from "@/lib/menu-copy";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/menus/{id}/copy { storeId, swap?, name?, design?, version?, draft? } — a store's own copy of a menu (src/lib/menu-copy.ts).
 * `swap` puts it on the store's TVs in place of the original; `name` and `design` are the editor's unsaved ones,
 * changed from `version` (409 when it's no longer that). A store
 * `draft`: the draft (its rev) this publishes at that store. A store
 * manager can copy a menu every store shares, or their own, into their store.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  const b = await body(req);
  const store = await getLocationFor(u, str(b.storeId, "storeId"));
  const shared = u.role === "location_manager" ? await q1<any>("select * from menus where id = $1 and org_id = $2 and location_id is null", [id, u.org_id]) : null;
  const m = shared ?? (await getMenuFor(u, id));
  if (m.org_id !== store.org_id) throw new HttpError(400, "That menu can't be copied to this store");
  if (b.version !== undefined && b.version !== m.version) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
  if (b.design !== undefined && !validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const copy = await copyMenu(u, m, store, { swap: b.swap === true, name: str(b.name, "name", 200, false), design: b.design && dropCoveredVideos(b.design) });
  if (!shared && Number.isInteger(b.draft)) await dropDraft(m.id, b.draft);
  return json(copy, 201);
});
