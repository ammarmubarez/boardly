import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { pairingCode } from "@/lib/crypto";
import { LINK_TTL_MIN, publicHelper, type HelperRow } from "@/lib/helpers";

type Ctx = { params: Promise<{ id: string }> };

/** The franchise's Boardly Helpers (computers that can set up TVs), as seen from one of its stores. */
export const GET = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  await q("delete from helpers where token_hash is null and link_expires_at < now()");
  const rows = await q<HelperRow>(
    "select * from helpers where org_id = $1 and token_hash is not null order by last_seen_at desc nulls last, created_at", [loc.org_id]);
  return json({ helpers: rows.map(publicHelper) });
});

/** Start linking a new helper: a short code to type into the Boardly Helper program on the store's computer. */
export const POST = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const loc = await getLocationFor(u, (await params).id);
  const { n } = (await q1<{ n: number }>("select count(*)::int as n from helpers where org_id = $1", [loc.org_id]))!;
  if (n >= 50) throw new HttpError(409, "This franchise has 50 helpers. Remove some first.");
  for (let i = 0; i < 5; i++) {
    const row = await q1<HelperRow>(
      `insert into helpers (org_id, link_code, link_expires_at, created_by)
       values ($1, $2, now() + interval '${LINK_TTL_MIN} minutes', $3) on conflict do nothing returning *`,
      [loc.org_id, pairingCode(), u.id],
    );
    if (row) return json({ helperId: row.id, code: row.link_code, expiresIn: LINK_TTL_MIN * 60_000 }, 201);
  }
  throw new HttpError(503, "Couldn't make a code. Try again.");
});
