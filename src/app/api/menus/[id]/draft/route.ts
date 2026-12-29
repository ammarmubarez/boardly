import { route, json, body, str } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { validateDesign, type Design } from "@/lib/design";
import { dropDraft, saveDraft } from "@/lib/drafts";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/menus/{id}/draft { name, design, rev, version, base? } — keep unfinished work without it going live (src/lib/drafts.ts).
 * `rev`: the draft it was changed from, 0 when there was none; 409 when someone else saved one since. `version`: the
 * live menu it started from, and `base` that menu's design, needed only when the live menu has changed meanwhile.
 */
export const PUT = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  const b = await body(req);
  if (!validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const version = Number(b.version), rev = Number(b.rev) || 0;
  if (!Number.isInteger(version) || version < 1 || version > m.version) throw new HttpError(400, "version is required");
  const base = version === m.version ? (m.design as Design) : b.base;
  if (!validateDesign(base)) throw new HttpError(400, "base is required");
  const saved = await saveDraft(u, m.id, { name: str(b.name, "name"), design: b.design, base, version, rev });
  if (!saved) {
    const other = await q1<{ by_name: string }>("select by_name from menu_drafts where menu_id = $1", [m.id]);
    throw new HttpError(409, `${other?.by_name || "Someone else"} saved a draft of this menu while you were working. Reload to see it.`);
  }
  return json({ rev: saved.rev, at: new Date(saved.saved_at).toISOString(), by: u.name || u.email });
});

/** Discard the draft: the menu stays as it is on the TVs. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const m = await getMenuFor(u, (await params).id);
  await dropDraft(m.id);
  return json({ ok: true });
});
