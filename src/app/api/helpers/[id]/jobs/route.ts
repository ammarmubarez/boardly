import { route, json, body, str } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { randomToken, sha256 } from "@/lib/crypto";
import { assertMenuAssignable } from "@/lib/locations";
import { expireJobs, getHelperFor, isOnline, parseLanAddress, publicJob } from "@/lib/helpers";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Ask a helper to do something for a store:
 *  - { kind: "scan" }: list the TVs on its network
 *  - { kind: "install", address, screenId | "new", name?, menuId? }: install the TV app on that TV and connect it
 *    to the screen. The TV gets a fresh device token through the helper; the screen takes it just before the app opens.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const h = await getHelperFor(u, (await params).id);
  const b = await body(req);
  const loc = await getLocationFor(u, str(b.locationId, "locationId", 40));
  if (loc.org_id !== h.org_id) throw new HttpError(404, "Helper not found");
  if (!isOnline(h)) throw new HttpError(409, `${h.name} isn't running. Open Boardly Helper on that computer.`);
  await expireJobs();

  if (b.kind === "scan") {
    const job = await q1<any>(
      "insert into helper_jobs (helper_id, location_id, kind, created_by) values ($1, $2, 'scan', $3) returning *", [h.id, loc.id, u.id]);
    return json(publicJob(job), 201);
  }
  if (b.kind !== "install") throw new HttpError(400, "Unknown job");

  const address = parseLanAddress(b.address);
  if (!address) throw new HttpError(400, "That isn't a TV address on a local network (like 192.168.1.30).");
  let screen: Record<string, unknown>;
  if (b.screenId === "new") {
    const menuId = typeof b.menuId === "string" && b.menuId ? b.menuId : null;
    if (menuId) await assertMenuAssignable(menuId, loc);
    screen = { id: "new", name: str(b.name, "name", 100, false), menuId };
  } else {
    if (typeof b.screenId !== "string" || !UUID.test(b.screenId) || !(await q1("select 1 from screens where id = $1 and location_id = $2", [b.screenId, loc.id]))) {
      throw new HttpError(400, "Choose a screen");
    }
    screen = { id: b.screenId };
  }
  const token = randomToken(32);
  const job = await q1<any>(
    `insert into helper_jobs (helper_id, location_id, kind, payload, token_hash, created_by)
     values ($1, $2, 'install', $3, $4, $5) returning *`,
    [h.id, loc.id, JSON.stringify({ address, screen, token }), sha256(token), u.id],
  );
  return json(publicJob(job), 201);
});
