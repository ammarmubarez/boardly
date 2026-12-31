import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { q, q1 } from "./db";
import { randomToken, sha256 } from "./crypto";
import { APPEARANCE_COOKIE, appearanceCookie, cleanAppearance, type Appearance } from "./theme";

export type Role = "platform_admin" | "org_owner" | "location_manager";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  org_id: string | null;
  location_id: string | null;
  /** given a temporary password by someone else: must choose their own before using the dashboard */
  must_change_password: boolean;
  theme: Theme;
  avatar_color: string;
  /** display settings: accent colour, density, page width, text size */
  appearance: Appearance;
  /** a store manager allowed to manage the whole franchise's files (Team → Edit → Can manage files) */
  manage_files?: boolean;
}

/** Who looks after a franchise's files (its Files tab, deleting any of them): Boardly's team, owners, and store managers given it. */
export const managesFiles = (u: Pick<User, "role" | "manage_files">) => u.role !== "location_manager" || !!u.manage_files;

export type Theme = "system" | "light" | "dark";
export const THEMES: Theme[] = ["system", "light", "dark"];
/** Remembers the look in this browser so pages are drawn in it from the first frame (read by an inline script). */
export const THEME_COOKIE = "boardly_theme";

export async function setThemeCookie(theme: Theme) {
  (await cookies()).set(THEME_COOKIE, theme, { sameSite: "lax", path: "/", maxAge: 365 * 86400 });
}
export async function setAppearanceCookie(a: Appearance) {
  (await cookies()).set(APPEARANCE_COOKIE, appearanceCookie(a), { sameSite: "lax", path: "/", maxAge: 365 * 86400 });
}

const COOKIE = "boardly_session";
const SESSION_DAYS = 14;

export async function createSession(userId: string) {
  const token = randomToken();
  await q("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + ($3 || ' days')::interval)", [
    sha256(token),
    userId,
    String(SESSION_DAYS),
  ]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await q("delete from sessions where token_hash = $1", [sha256(token)]);
  jar.delete(COOKIE);
}

export async function getUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const u = await q1<User>(
    `select u.id, u.email, u.name, u.role, u.org_id, u.location_id, u.must_change_password, u.theme, u.avatar_color, u.appearance, u.manage_files
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  if (u) u.appearance = cleanAppearance(u.appearance);
  return u;
}

/**
 * For pages: redirect to /login when signed out, and to /password while a temporary password is in use. `next`: the
 * page to come back to after that (src/lib/after-login.ts says which may be).
 */
export async function requireUser(opts: { allowTemporaryPassword?: boolean; next?: string } = {}): Promise<User> {
  const u = await getUser();
  const back = opts.next ? `?next=${encodeURIComponent(opts.next)}` : "";
  if (!u) redirect(`/login${back}`);
  if (u.must_change_password && !opts.allowTemporaryPassword) redirect(`/password${back}`);
  return u;
}

/**
 * Who may manage whose login. Platform admins: every franchise owner and store manager. Franchise owners: the other
 * owners and every store manager of their own franchise. Nobody manages their own login here (that's /password).
 */
export function canManageLogin(actor: User, target: { id: string; role: Role; org_id: string | null }) {
  if (target.id === actor.id || target.role === "platform_admin") return false;
  if (actor.role === "platform_admin") return true;
  return actor.role === "org_owner" && target.org_id === actor.org_id;
}

/** Sign everyone out of this login except, optionally, the session making the request. */
export async function endSessions(userId: string, keepCurrent = false) {
  const token = keepCurrent ? (await cookies()).get(COOKIE)?.value : undefined;
  if (token) await q("delete from sessions where user_id = $1 and token_hash <> $2", [userId, sha256(token)]);
  else await q("delete from sessions where user_id = $1", [userId]);
}

/** For API routes: throw an HttpError that the route wrapper converts to JSON. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function apiUser(opts: { allowTemporaryPassword?: boolean } = {}): Promise<User> {
  const u = await getUser();
  if (!u) throw new HttpError(401, "Not signed in");
  if (u.must_change_password && !opts.allowTemporaryPassword) {
    throw new HttpError(403, "Choose a new password before continuing");
  }
  return u;
}

export function canManageOrgs(u: User) {
  return u.role === "platform_admin";
}

/**
 * Row-level scoping. Every query that touches tenant data goes through these so that
 *  - platform_admin sees everything
 *  - org_owner (franchise owner) sees every location/screen/menu in their organization
 *  - location_manager sees only their own store
 */
export async function assertOrgAccess(u: User, orgId: string) {
  if (u.role === "platform_admin") return;
  if (u.org_id !== orgId) throw new HttpError(404, "Not found");
}

export async function getLocationFor(u: User, locationId: string) {
  const loc = await q1<any>("select * from locations where id = $1", [locationId]);
  if (!loc) throw new HttpError(404, "Location not found");
  if (u.role === "org_owner" && loc.org_id !== u.org_id) throw new HttpError(404, "Location not found");
  if (u.role === "location_manager" && loc.id !== u.location_id) throw new HttpError(404, "Location not found");
  return loc;
}

export async function getMenuFor(u: User, menuId: string) {
  const m = await q1<any>("select * from menus where id = $1", [menuId]);
  if (!m) throw new HttpError(404, "Menu not found");
  if (u.role === "platform_admin") return m;
  if (m.org_id !== u.org_id) throw new HttpError(404, "Menu not found");
  if (u.role === "location_manager" && m.location_id !== u.location_id) throw new HttpError(404, "Menu not found");
  return m;
}

/** SQL fragment + params that restrict a `locations` alias to what the user may see. */
export function locationScope(u: User, alias = "l", startIndex = 1): { where: string; params: unknown[] } {
  if (u.role === "platform_admin") return { where: "true", params: [] };
  if (u.role === "org_owner") return { where: `${alias}.org_id = $${startIndex}`, params: [u.org_id] };
  return { where: `${alias}.id = $${startIndex}`, params: [u.location_id] };
}
