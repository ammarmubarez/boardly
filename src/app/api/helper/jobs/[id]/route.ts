import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { helperFromRequest, parseLanAddress } from "@/lib/helpers";
import { reported } from "@/lib/hardware";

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
    const hw = reported(b.serial, b.mac);
    const hwSource = hw.serial || hw.mac ? "helper" : null;
    let screen: { id: string; name: string } | null;
    if (s.id === "new") {
      const { n } = (await q1<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [j.location_id]))!;
      screen = await q1<any>(
        "insert into screens (location_id, name, menu_id, token_hash, device_info, serial, mac, hw_source) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, name",
        [j.location_id, s.name || `Screen ${n + 1}`, s.menuId ?? null, j.token_hash, info, hw.serial, hw.mac, hwSource]);
    } else {
      // replaces any TV on that screen; the old one goes back to its code screen
      screen = await q1<any>(
        `update screens set token_hash = $2, device_info = $3, last_seen_at = null, identify_until = null,
                serial = $5, mac = $6, hw_source = $7, vitals = null, vitals_at = null
          where id = $1 and location_id = $4 returning id, name`,
        [s.id, j.token_hash, info, j.location_id, hw.serial, hw.mac, hwSource]);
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
    // TVs that already run Boardly: note their serial and MAC on their screens (found by the address they report)
    if (!failed && j.kind === "scan") await matchScanned(h.org_id, result.tvs);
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
      ...reported(t.serial, t.mac),
    }];
  });
}

/**
 * A scan's TVs with the Boardly app on them: each TV app (0.8.1+) reports its address on the store's network, so a
 * found TV whose address matches a screen of this franchise (reported in the last day) is that screen's box.
 */
async function matchScanned(orgId: string, tvs: { address: string; hasApp: boolean; serial: string | null; mac: string | null }[]) {
  for (const t of tvs) {
    if (!t.hasApp || !(t.serial || t.mac)) continue;
    const ip = t.address.replace(/:\d+$/, "");
    await q(
      `update screens s set serial = coalesce($3, s.serial), mac = coalesce($4, s.mac), hw_source = 'helper'
         from locations l
        where l.id = s.location_id and l.org_id = $1 and s.token_hash is not null
          and s.vitals->>'ip' = $2 and s.vitals_at > now() - interval '1 day'`,
      [orgId, ip, t.serial, t.mac]);
  }
}
