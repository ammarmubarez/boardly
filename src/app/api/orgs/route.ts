import { route, json, body, str } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { q, q1 } from "@/lib/db";
import { apiUser, canManageOrgs, HttpError } from "@/lib/auth";
import { hashPassword, slugify } from "@/lib/crypto";
import { uniqueCode } from "@/lib/locations";
import { TEMPLATES } from "@/lib/design";
import { MIN_PASSWORD } from "@/lib/passwords";

/** List franchises (platform admin only). */
export const GET = route(async () => {
  const u = await apiUser();
  if (!canManageOrgs(u)) throw new HttpError(403, "Only platform admins can list organizations");
  return json(await q<any>("select id, name, slug from organizations order by name"));
});

/**
 * Create a brand / franchise organization in one step. Platform admin only. Optional:
 *   ownerEmail, ownerName, ownerPassword  -> the owner's login (they choose their own password on first sign-in)
 *   stores: [{ name, city?, state? }]     -> its first stores, each with its own store code
 *   template                             -> a franchise-wide menu from a template, shown on those stores' TVs
 * Everything is checked before anything is created.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (!canManageOrgs(u)) throw new HttpError(403, "Only platform admins can create organizations");
  const b = await body(req);
  const name = str(b.name, "name");

  let owner: { email: string; name: string; password: string } | null = null;
  if (b.ownerEmail) {
    const email = str(b.ownerEmail, "ownerEmail").toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "That doesn't look like an email address.");
    const password = str(b.ownerPassword, "ownerPassword", 200);
    if (password.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    if (await q1("select 1 from users where email = $1", [email])) throw new HttpError(409, "That email already has an account");
    owner = { email, name: str(b.ownerName, "ownerName", 200, false), password };
  }
  const stores = (Array.isArray(b.stores) ? b.stores : [])
    .filter((x: any) => x && typeof x.name === "string" && x.name.trim())
    .map((x: any) => ({ name: str(x.name, "store name"), city: str(x.city, "city", 100, false), state: str(x.state, "state", 50, false) }));
  if (stores.length > 50) throw new HttpError(400, "Add at most 50 stores at a time");
  const tpl = b.template ? TEMPLATES[String(b.template)] : undefined;
  if (b.template && !tpl) throw new HttpError(400, "Unknown template");

  let slug = slugify(name);
  if (await q1("select 1 from organizations where slug = $1", [slug])) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const org = (await q<any>("insert into organizations (name, slug) values ($1, $2) returning *", [name, slug]))[0];

  if (owner) {
    await q("insert into users (email, name, password_hash, role, org_id, must_change_password) values ($1, $2, $3, 'org_owner', $4, true)", [
      owner.email, owner.name, hashPassword(owner.password), org.id,
    ]);
  }
  const menuId = tpl ? (await q<{ id: string }>(
    "insert into menus (org_id, location_id, name, design) values ($1, null, $2, $3) returning id",
    [org.id, `${name} menu`, JSON.stringify(tpl.design())],
  ))[0].id : null;
  const created: { id: string; name: string; enroll_code: string }[] = [];
  for (const st of stores) {
    created.push((await q<any>(
      `insert into locations (org_id, name, city, state, enroll_code, default_menu_id) values ($1,$2,$3,$4,$5,$6) returning id, name, enroll_code`,
      [org.id, st.name, st.city, st.state, await uniqueCode(), menuId],
    ))[0]);
  }
  await logActivity(u, { orgId: org.id, action: "franchise.create", targetId: org.id, targetName: name,
    summary: `created the franchise ${name}${created.length ? ` with ${created.length} store${created.length === 1 ? "" : "s"}` : ""}` });
  return json({ ...org, stores: created, menuId }, 201);
});
