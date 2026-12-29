import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { q } from "@/lib/db";
import { applyNow, boardPrices, connectionFor, linkCounts, linksFor } from "@/lib/pos";

/** GET — how many board prices follow the point of sale: { counts: { total, linked, suggested, off } }. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  return json({ counts: await linkCounts(c) });
});

/** POST { confirm: "suggested", keys? } — link the prices that have a suggested match to it, at once (all, or these). Returns what changed. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  if (b.confirm !== "suggested") throw new HttpError(400, "Nothing to confirm");
  const links = await linksFor(c, await boardPrices(c.org_id), c.catalog);
  const some = Array.isArray(b.keys) ? new Set(b.keys) : null;
  const keys = [...links.entries()].filter(([k, l]) => l.how === "suggested" && l.variation && (!some || some.has(k)));
  for (const [key, l] of keys) {
    await q(`insert into pos_links (connection_id, key, variation_id) values ($1, $2, $3)
             on conflict (connection_id, key) do update set variation_id = excluded.variation_id, auto = false, seen_on = false`, [c.id, key, l.variation]);
  }
  return json({ ok: true, confirmed: keys.length, changed: await applyNow(c.id, u.id) });
});

/**
 * PUT { key, variation } — the point-of-sale item a price on the boards follows: a variation id, null for "don't sync",
 * or "auto" to match by name again. The boards take the item's price at once; returns what changed.
 */
export const PUT = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const b = await body(req);
  if (typeof b.key !== "string" || !(await boardPrices(c.org_id)).some((e) => e.key === b.key)) throw new HttpError(400, "Unknown item");
  if (b.variation === "auto") {
    await q("delete from pos_links where connection_id = $1 and key = $2", [c.id, b.key]);
    return json({ ok: true, changed: (await applyNow(c.id, u.id)).filter((x) => x.key === b.key) });
  }
  if (b.variation !== null && (typeof b.variation !== "string" || !c.catalog.some((i) => i.variations.some((v) => v.id === b.variation)))) {
    throw new HttpError(400, "That isn't one of this account's items");
  }
  await q(`insert into pos_links (connection_id, key, variation_id) values ($1, $2, $3)
           on conflict (connection_id, key) do update set variation_id = excluded.variation_id, auto = false, seen_on = false`, [c.id, b.key, b.variation]);
  return json({ ok: true, changed: (await applyNow(c.id, u.id)).filter((x) => x.key === b.key) });
});
