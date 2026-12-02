import { route, json, body, str } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, assertOrgAccess, HttpError } from "@/lib/auth";
import { uniqueCode } from "@/lib/locations";

/** Add a store to a franchise. Platform admins can add to any org; franchise owners to their own. */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Not allowed");
  const b = await body(req);
  const orgId = u.role === "org_owner" ? u.org_id! : str(b.orgId, "orgId");
  await assertOrgAccess(u, orgId);

  const loc = (
    await q<any>(
      `insert into locations (org_id, name, address, city, state, timezone, enroll_code)
       values ($1,$2,$3,$4,$5,$6,$7) returning *`,
      [
        orgId,
        str(b.name, "name"),
        str(b.address, "address", 300, false),
        str(b.city, "city", 100, false),
        str(b.state, "state", 50, false),
        str(b.timezone, "timezone", 64, false) || "America/New_York",
        await uniqueCode(),
      ],
    )
  )[0];
  return json(loc, 201);
});
