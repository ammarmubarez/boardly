import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, canManageLogin, endSessions, getLocationFor, HttpError, type Role } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { MIN_PASSWORD } from "@/lib/passwords";

type Ctx = { params: Promise<{ id: string }> };

async function target(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "Login not found");
  const t = await q1<{ id: string; role: Role; org_id: string | null; email: string }>("select id, role, org_id, email from users where id = $1", [id]);
  if (!t) throw new HttpError(404, "Login not found");
  return t;
}

/**
 * Change someone's login: { name }, their access ({ role: "org_owner" } for the whole franchise, or
 * { role: "location_manager", locationId } for one store), or { password } to give them a new temporary one.
 */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  const t = await target((await params).id);
  if (!canManageLogin(u, t)) throw new HttpError(404, "Login not found");
  const b = await body(req);

  if (b.name !== undefined) await q("update users set name = $2 where id = $1", [t.id, str(b.name, "name", 200, false)]);

  if (b.role !== undefined) {
    if (b.role === "org_owner") {
      await q("update users set role = 'org_owner', location_id = null where id = $1", [t.id]);
    } else if (b.role === "location_manager") {
      const loc = await getLocationFor(u, str(b.locationId, "locationId"));
      if (loc.org_id !== t.org_id) throw new HttpError(400, "Pick a store of the same franchise.");
      await q("update users set role = 'location_manager', location_id = $2 where id = $1", [t.id, loc.id]);
    } else throw new HttpError(400, "role must be org_owner or location_manager");
    await endSessions(t.id); // they sign in again and see what they now have access to
  }

  if (b.password !== undefined) {
    const pw = str(b.password, "password", 200);
    if (pw.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    await q("update users set password_hash = $2, must_change_password = true where id = $1", [t.id, hashPassword(pw)]);
    await endSessions(t.id);
  }
  return json({ ok: true });
});

/** Remove a login. They're signed out everywhere at once. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const u = await apiUser();
  const t = await target((await params).id);
  if (!canManageLogin(u, t)) throw new HttpError(404, "Login not found");
  await q("delete from users where id = $1", [t.id]);
  return json({ ok: true });
});
