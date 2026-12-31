import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { createSession, HttpError, setAppearanceCookie, setThemeCookie, THEMES, type Theme } from "@/lib/auth";
import { cleanAppearance } from "@/lib/theme";
import { verifyPasswordAsync } from "@/lib/crypto";
import { clearRateLimit, clientIp, hitRateLimit, isRateLimited } from "@/lib/rate-limit";

const WINDOW_MS = 10 * 60_000;

export const POST = route(async (req) => {
  const ip = clientIp(req);
  if (isRateLimited("login_ip", ip, 30)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");

  const b = await body(req);
  const email = str(b.email, "email").toLowerCase();
  const password = str(b.password, "password", 200);

  if (isRateLimited("login_email", email, 8)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");

  const user = await q1<any>("select id, password_hash from users where email = $1", [email]);
  if (!user || !(await verifyPasswordAsync(password, user.password_hash))) {
    hitRateLimit("login_email", email, WINDOW_MS);
    hitRateLimit("login_ip", ip, WINDOW_MS);
    throw new HttpError(401, "Wrong email or password");
  }
  clearRateLimit("login_email", email);
  await q("update users set last_login_at = now() where id = $1", [user.id]);
  await createSession(user.id);
  // the look chosen in Profile & settings follows the person to this browser
  const look = await q1<{ theme: Theme; appearance: unknown }>("select theme, appearance from users where id = $1", [user.id]);
  if (look?.theme && THEMES.includes(look.theme)) await setThemeCookie(look.theme);
  if (look) await setAppearanceCookie(cleanAppearance(look.appearance));
  return json({ ok: true });
});
