import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * "This TV should be Screen 2": the TV on this screen and whatever is on `with` (another TV, or nothing)
 * trade places. Screens keep their TVs' connections; it's the screen's identity (name + menu) that moves,
 * so no TV has to pair again. Both TVs flash their new name for a few seconds and switch menus on their
 * next poll (≤30s).
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const id = (await params).id;
  const other = (await body(req)).with;
  if (typeof other !== "string" || !UUID.test(other) || other === id) throw new HttpError(400, "Pick another screen");
  const a = await q1<any>("select id, location_id from screens where id = $1", [id]);
  const b = await q1<any>("select id, location_id from screens where id = $1", [other]);
  if (!a || !b) throw new HttpError(404, "Screen not found");
  if (a.location_id !== b.location_id) throw new HttpError(400, "Both screens must be in the same store");
  await getLocationFor(u, a.location_id); // tenant scope
  await q(
    `update screens s set name = o.name, menu_id = o.menu_id,
            identify_until = case when s.token_hash is null then null else now() + interval '35 seconds' end
       from screens o
      where s.id in ($1, $2) and o.id in ($1, $2) and o.id <> s.id`,
    [a.id, b.id],
  );
  return json({ ok: true });
});
