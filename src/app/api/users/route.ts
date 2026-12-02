import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, getLocationFor, HttpError } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

/**
 * Create logins.
 *  - platform_admin: can create org_owner / location_manager anywhere
 *  - org_owner:      can create location_manager for stores in their own franchise
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Not allowed");
  const b = await body(req);
  const role = b.role as string;
  if (role !== "org_owner" && role !== "location_manager") throw new HttpError(400, "role must be org_owner or location_manager");
  if (role === "org_owner" && u.role !== "platform_admin") throw new HttpError(403, "Only platform admins can create franchise owners");

  const email = str(b.email, "email").toLowerCase();
  const password = str(b.password, "password", 200);
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  if (await q1("select 1 from users where email = $1", [email])) throw new HttpError(409, "That email already has an account");

  let orgId: string;
  let locationId: string | null = null;
  if (role === "location_manager") {
    const loc = await getLocationFor(u, str(b.locationId, "locationId"));
    orgId = loc.org_id;
    locationId = loc.id;
  } else {
    orgId = str(b.orgId, "orgId");
    await assertOrgAccess(u, orgId);
  }

  const user = (
    await q<any>(
      "insert into users (email, name, password_hash, role, org_id, location_id) values ($1,$2,$3,$4,$5,$6) returning id, email, role",
      [email, str(b.name, "name", 200, false), hashPassword(password), role, orgId, locationId],
    )
  )[0];
  return json(user, 201);
});
