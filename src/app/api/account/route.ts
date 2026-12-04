import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, HttpError, setThemeCookie, THEMES, type Theme } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { AVATAR_COLORS } from "@/lib/avatars";

/**
 * PATCH /api/account — your own profile: { name?, avatarColor?, theme?, email? + currentPassword }.
 * Changing the sign-in email needs the current password.
 */
export const PATCH = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const next = { name: u.name, email: u.email, theme: u.theme, avatar_color: u.avatar_color };
  if ("name" in b) next.name = str(b.name, "name", 100, false).trim();
  if ("avatarColor" in b) {
    const c = String(b.avatarColor ?? "");
    if (c && !AVATAR_COLORS[c]) throw new HttpError(400, "Unknown colour");
    next.avatar_color = c;
  }
  if ("theme" in b) {
    if (!THEMES.includes(b.theme as Theme)) throw new HttpError(400, "Choose light, dark or match my device");
    next.theme = b.theme as Theme;
  }
  if ("email" in b) {
    const email = str(b.email, "email", 200).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "That doesn't look like an email address.");
    if (email !== u.email) {
      const row = await q1<{ password_hash: string }>("select password_hash from users where id = $1", [u.id]);
      if (!row || !verifyPassword(str(b.currentPassword, "current password", 200), row.password_hash)) throw new HttpError(400, "Your current password isn't right.");
      if (await q1("select 1 from users where email = $1 and id <> $2", [email, u.id])) throw new HttpError(409, "That email already has an account");
      next.email = email;
    }
  }
  const saved = await q1<{ name: string; email: string; theme: Theme; avatar_color: string }>(
    "update users set name = $2, email = $3, theme = $4, avatar_color = $5 where id = $1 returning name, email, theme, avatar_color",
    [u.id, next.name, next.email, next.theme, next.avatar_color]);
  if ("theme" in b) await setThemeCookie(next.theme);
  return json(saved);
});
