import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, canManageOrgs, HttpError } from "@/lib/auth";
import { hashPassword, slugify } from "@/lib/crypto";

/** List franchises (platform admin only). */
export const GET = route(async () => {
  const u = await apiUser();
  if (!canManageOrgs(u)) throw new HttpError(403, "Only platform admins can list organizations");
  return json(await q<any>("select id, name, slug from organizations order by name"));
});

/** Create a brand / franchise organization, optionally with its owner login. Platform admin only. */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (!canManageOrgs(u)) throw new HttpError(403, "Only platform admins can create organizations");
  const b = await body(req);
  const name = str(b.name, "name");

  let slug = slugify(name);
  if (await q1("select 1 from organizations where slug = $1", [slug])) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const org = (await q<any>("insert into organizations (name, slug) values ($1, $2) returning *", [name, slug]))[0];

  if (b.ownerEmail) {
    const email = str(b.ownerEmail, "ownerEmail").toLowerCase();
    const password = str(b.ownerPassword, "ownerPassword", 200);
    if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
    if (await q1("select 1 from users where email = $1", [email])) throw new HttpError(409, "That email already has an account");
    await q("insert into users (email, name, password_hash, role, org_id, must_change_password) values ($1, $2, $3, 'org_owner', $4, true)", [
      email, str(b.ownerName, "ownerName", 200, false), hashPassword(password), org.id,
    ]);
  }
  return json(org, 201);
});
