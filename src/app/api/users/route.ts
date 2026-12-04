import { route, json, body, str } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, getLocationFor, HttpError } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { MIN_PASSWORD } from "@/lib/passwords";

/**
 * Create a login for one person. The password is temporary: they choose their own the first time they sign in.
 *  - platform_admin: franchise owners and store managers anywhere
 *  - org_owner:      other owners and store managers of their own franchise
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (u.role === "location_manager") throw new HttpError(403, "Only franchise owners can add logins.");
  const b = await body(req);
  const role = b.role as string;
  if (role !== "org_owner" && role !== "location_manager") throw new HttpError(400, "role must be org_owner or location_manager");

  const email = str(b.email, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "That doesn't look like an email address.");
  const password = str(b.password, "password", 200);
  if (password.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
  if (await q1("select 1 from users where email = $1", [email])) throw new HttpError(409, "That email already has a login.");

  let orgId: string;
  let locationId: string | null = null;
  if (role === "location_manager") {
    const loc = await getLocationFor(u, str(b.locationId, "locationId"));
    orgId = loc.org_id;
    locationId = loc.id;
  } else {
    orgId = u.role === "org_owner" ? u.org_id! : str(b.orgId, "orgId");
    await assertOrgAccess(u, orgId);
  }

  const user = (
    await q<any>(
      `insert into users (email, name, password_hash, role, org_id, location_id, must_change_password)
       values ($1,$2,$3,$4,$5,$6,true) returning id, email, role`,
      [email, str(b.name, "name", 200, false), hashPassword(password), role, orgId, locationId],
    )
  )[0];
  await logActivity(u, { orgId, locationId, action: "team.add", targetId: user.id, targetName: email,
    summary: `added a login for ${email} (${role === "org_owner" ? "franchise owner" : "store manager"})` });
  return json(user, 201);
});
