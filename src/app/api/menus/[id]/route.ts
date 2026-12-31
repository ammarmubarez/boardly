import { route, json, body, str } from "@/lib/api";
import { logActivity, menuDeleteSnapshot } from "@/lib/activity";
import { q } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { dropDraft } from "@/lib/drafts";
import { dropCoveredVideos, validateDesign } from "@/lib/design";
import { settle } from "@/lib/menu-save";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  return json(await getMenuFor(u, (await params).id));
});

/**
 * Save a menu. `version` is optimistic locking: if someone else (say, our team helping a store)
 * saved in the meantime we answer 409 instead of silently overwriting their work. `draft`: the draft (its rev) this
 * publishes, which is then done with.
 */
export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  const b = await body(req);
  if (b.version !== m.version) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
  const name = "name" in b ? str(b.name, "name") : m.name;
  const raw = "design" in b ? b.design : m.design;
  if (!validateDesign(raw)) throw new HttpError(400, "Invalid design");
  // videos stacked under a full-screen one can't be seen, and TVs can't decode them all at once
  const s = settle(m.org_id, m.design, dropCoveredVideos(raw)), design = s.design;
  const updated = (
    await q<any>(
      "update menus set name=$2, design=$3, version=version+1, updated_at=now() where id=$1 and version=$4 returning id, name, version",
      [m.id, name, JSON.stringify(design), b.version],
    )
  )[0];
  if (!updated) throw new HttpError(409, "This menu was changed by someone else. Reload to see the latest.");
  const kept = await s.keep(m.id);
  if (Number.isInteger(b.draft)) await dropDraft(m.id, b.draft);
  await logActivity(u, { orgId: m.org_id, locationId: m.location_id, action: "menu.edit", targetId: m.id, targetName: name,
    summary: `edited the menu “${name}”`, before: { name: m.name, design: m.design }, after: { name, design } });
  return json({ ...updated, kept });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  const snap = await menuDeleteSnapshot(m.id);
  await q("delete from menus where id = $1", [m.id]); // screens/locations fall back via ON DELETE SET NULL
  await logActivity(u, { orgId: m.org_id, locationId: m.location_id, action: "menu.delete", targetId: m.id, targetName: m.name,
    summary: `deleted the menu “${m.name}”`, before: snap, after: null });
  return json({ ok: true });
});
