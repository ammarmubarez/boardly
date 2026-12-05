import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { createSession, HttpError, setAppearanceCookie, setThemeCookie, THEMES, type Theme } from "@/lib/auth";
import { cleanAppearance } from "@/lib/theme";
import { verifyPassword } from "@/lib/crypto";

// naive in-memory throttle; move to Redis/DB if you run more than one instance
const attempts = new Map<string, { n: number; reset: number }>();

export const POST = route(async (req) => {
  const b = await body(req);
  const email = str(b.email, "email").toLowerCase();
  const password = str(b.password, "password", 200);

  const now = Date.now();
  const a = attempts.get(email);
  if (a && a.reset > now && a.n >= 8) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");

  const user = await q1<any>("select id, password_hash from users where email = $1", [email]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    attempts.set(email, { n: (a && a.reset > now ? a.n : 0) + 1, reset: now + 10 * 60_000 });
    throw new HttpError(401, "Wrong email or password");
  }
  attempts.delete(email);
  await q("update users set last_login_at = now() where id = $1", [user.id]);
  await createSession(user.id);
  // the look chosen in Profile & settings follows the person to this browser
  const look = await q1<{ theme: Theme; appearance: unknown }>("select theme, appearance from users where id = $1", [user.id]);
  if (look?.theme && THEMES.includes(look.theme)) await setThemeCookie(look.theme);
  if (look) await setAppearanceCookie(cleanAppearance(look.appearance));
  return json({ ok: true });
});
