import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { helperFromRequest, parseLanAddress } from "@/lib/helpers";

/**
 * The helper reports on a job it's running:
 *  - { step: "Installed the Boardly app" }   progress the dashboard shows
 *  - { ready: true }   (install) the app is on the TV and about to open: connect the screen to the TV's token now,
 *                      so the TV starts already connected
 *  - { done: {...} } or { error: "..." }      finished
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const h = await helperFromRequest(req);
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "Not found");
  const j = await q1<any>("select * from helper_jobs where id = $1 and helper_id = $2", [id, h.id]);
  if (!j) throw new HttpError(404, "Not found");
  if (j.status !== "running") throw new HttpError(409, "This job is over.");
  const b = await body(req);

  if (typeof b.step === "string") {
    await q("update helper_jobs set steps = steps || $2::jsonb, updated_at = now() where id = $1", [id, JSON.stringify([str(b.step, "step", 200)])]);
  }

  if (b.ready === true) {
    if (j.kind !== "install" || !j.token_hash) throw new HttpError(400, "Nothing to connect");
    const s = j.payload?.screen ?? {};
    const info = JSON.stringify({ via: "helper", model: typeof b.model === "string" ? b.model.slice(0, 100) : undefined });
    let screen: { id: string; name: string } | null;
    if (s.id === "new") {
      const { n } = (await q1<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [j.location_id]))!;
      screen = await q1<any>(
        "insert into screens (location_id, name, menu_id, token_hash, device_info) values ($1, $2, $3, $4, $5) returning id, name",
        [j.location_id, s.name || `Screen ${n + 1}`, s.menuId ?? null, j.token_hash, info]);
    } else {
      // replaces any TV on that screen; the old one goes back to its code screen
      screen = await q1<any>(
        `update screens set token_hash = $2, device_info = $3, last_seen_at = null, identify_until = null
          where id = $1 and location_id = $4 returning id, name`,
        [s.id, j.token_hash, info, j.location_id]);
    }
    if (!screen) throw new HttpError(409, "That screen was removed. Choose another one.");
    await q("update helper_jobs set token_hash = null, result = $2, updated_at = now() where id = $1",
      [id, JSON.stringify({ screenId: screen.id, screenName: screen.name })]);
    return json({ ok: true, screenId: screen.id, screenName: screen.name });
  }

  if (b.done !== undefined || typeof b.error === "string") {
    const failed = typeof b.error === "string";
    // a scan's list of TVs, or the install's result; keep what "ready" recorded
    const result = failed ? j.result : j.kind === "scan" ? { tvs: cleanTvs(b.done?.tvs) } : { ...(j.result ?? {}), ...(b.done ?? {}) };
    await q(
      "update helper_jobs set status = $2, result = $3, error = $4, updated_at = now() where id = $1",
      [id, failed ? "failed" : "done", JSON.stringify(result ?? null), failed ? b.error.slice(0, 500) : null]);
  }
  return json({ ok: true });
});

const STATES = ["ready", "allow", "off"];
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

/** What a scan found, kept to the fields the dashboard shows. */
function cleanTvs(list: unknown) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 100).flatMap((t: any) => {
    const address = parseLanAddress(t?.address);
    if (!address) return [];
    return [{
      address, model: text(t.model, 80), name: text(t.name, 80), maker: text(t.maker, 40),
      state: STATES.includes(t.state) ? t.state : "ready", hasApp: t.hasApp === true,
    }];
  });
}
