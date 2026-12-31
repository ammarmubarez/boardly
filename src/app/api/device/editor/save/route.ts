import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { dropCoveredVideos, validateDesign } from "@/lib/design";
import { logActivity, screenSnapshot } from "@/lib/activity";
import { copyName } from "@/lib/menu-copy";
import { settle } from "@/lib/menu-save";
import { editorScreen, shownMenu, tvUser } from "@/lib/tv-editor";

/**
 * POST /api/device/editor/save { menuId, version, design, what? } — "Save" in the TV's Editor.
 * - The store's own menu is saved (every TV at the store showing it changes).
 * - A franchise-wide menu is never changed from a TV: the store gets its own copy with the changes, and this TV
 *   switches to it, so other stores are untouched.
 * Both are recorded in History as the TV's change and can be undone there.
 */
export const POST = route(async (req) => {
  const s = await editorScreen(req);
  const b = await body(req);
  const m = await shownMenu(s);
  if (!m || m.id !== b.menuId) throw new HttpError(409, "This TV is showing a different menu now. Open the Editor again.");
  if (!validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const kept = settle(m.org_id, m.design, dropCoveredVideos(b.design)); // stacked videos hidden under a full-screen one
  b.design = kept.design;
  const what = typeof b.what === "string" && b.what ? ` (${b.what.slice(0, 80)})` : "";
  const tv = tvUser(s);

  if (m.location_id) {
    if (b.version !== m.version) throw new HttpError(409, "Someone changed this menu on the website meanwhile. Open the Editor again to start from the latest.");
    const updated = await q1<{ version: number }>("update menus set design = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning version",
      [m.id, JSON.stringify(b.design), b.version]);
    if (!updated) throw new HttpError(409, "Someone changed this menu on the website meanwhile. Open the Editor again to start from the latest.");
    await kept.keep(m.id);
    await logActivity(tv, { orgId: m.org_id, locationId: m.location_id, action: "menu.edit", targetId: m.id, targetName: m.name,
      summary: `edited the menu “${m.name}” from the TV${what}`, before: { name: m.name, design: m.design }, after: { name: m.name, design: b.design } });
    return json({ ok: true, menuId: m.id, version: updated.version, copied: false, name: m.name });
  }

  // a franchise-wide menu: a copy for this store
  const store = (await q1<{ name: string }>("select name from locations where id = $1", [s.location_id]))!.name;
  const name = await copyName(m, { id: s.location_id, name: store });
  const copy = (await q1<{ id: string; version: number }>(
    "insert into menus (org_id, location_id, name, design) values ($1,$2,$3,$4) returning id, version",
    [m.org_id, s.location_id, name, JSON.stringify(b.design)]))!;
  await kept.keep(copy.id);
  await logActivity(tv, { orgId: m.org_id, locationId: s.location_id, action: "menu.create", targetId: copy.id, targetName: name,
    summary: `made “${name}”, a copy of “${m.name}” for this store, from the TV${what}`, before: { id: copy.id }, after: { id: copy.id, name, location_id: s.location_id } });
  const before = await screenSnapshot(s.id);
  await q("update screens set menu_id = $2 where id = $1", [s.id, copy.id]);
  await logActivity(tv, { orgId: m.org_id, locationId: s.location_id, action: "screen.edit", targetId: s.id, targetName: s.name,
    summary: `switched to the menu “${name}” from the TV`, before, after: await screenSnapshot(s.id) });
  return json({ ok: true, menuId: copy.id, version: copy.version, copied: true, name });
});
