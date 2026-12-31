import { route, json, body, str } from "@/lib/api";
import { q1, tx } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { assertMenuAssignable } from "@/lib/locations";
import { logTv } from "@/lib/diagnostics";
import { logActivity } from "@/lib/activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Connect a TV from the dashboard: type the 6-character code the TV is showing and choose its screen
 * (an existing one, or "new" with a name and menu). If that screen already had a TV, the new TV
 * replaces it and the old one goes back to the code screen.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const b = await body(req);
  const code = str(b.code, "code", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const reqRow = await q1<any>("select code, token_hash, device_info from pairing_requests where code = $1 and expires_at > now()", [code]);
  if (!reqRow) throw new HttpError(404, "No TV is showing that code. Check it, or wait for the TV to show a new one.");

  const requestedScreenId = typeof b.screenId === "string" ? b.screenId : "";
  const menuId = requestedScreenId === "new" ? (b.menuId || null) : null;
  if (menuId) await assertMenuAssignable(menuId, loc);
  if (requestedScreenId !== "new" && !UUID.test(requestedScreenId)) throw new HttpError(400, "Choose a screen");

  const screen = await tx(async (query) => {
    // claim the request atomically inside the transaction so a 409 rolls back everything
    const taken = (await query("delete from pairing_requests where code = $1 returning code", [reqRow.code]))[0];
    if (!taken) throw new HttpError(409, "That TV was just connected by someone else.");

    let screenId = requestedScreenId;
    if (screenId === "new") {
      const { n } = (await query<{ n: number }>("select count(*)::int as n from screens where location_id = $1", [loc.id]))[0]!;
      screenId = (await query<any>(
        "insert into screens (location_id, name, menu_id, device_info) values ($1, $2, $3, '{}'::jsonb) returning id",
        [loc.id, str(b.name, "name", 100, false) || `Screen ${n + 1}`, menuId],
      ))[0].id;
    } else if (!(await query("select 1 from screens where id = $1 and location_id = $2", [screenId, loc.id]))[0]) {
      throw new HttpError(400, "Choose a screen");
    }

    return (await query<any>(
      `update screens set token_hash = $2, device_info = $3, last_seen_at = now(), identify_until = null, serial = null, mac = null, hw_source = null, vitals = null, vitals_at = null
        where id = $1 returning id, name`,
      [screenId, reqRow.token_hash, JSON.stringify(reqRow.device_info ?? {})],
    ))[0];
  });
  await logTv(screen.id, "connected", "from the dashboard, with the code on the TV");
  await logActivity(u, { orgId: loc.org_id, locationId: loc.id, action: "screen.connect", targetId: screen.id, targetName: screen.name,
    summary: `connected a TV to the screen “${screen.name}”` });
  return json(screen, 201);
});
