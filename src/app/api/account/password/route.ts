import { route, json, body, str } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, endSessions, HttpError } from "@/lib/auth";
import { hashPasswordAsync, verifyPasswordAsync } from "@/lib/crypto";
import { MIN_PASSWORD } from "@/lib/passwords";

/** Choose your own password. Other devices signed in to this login are signed out. */
export const POST = route(async (req) => {
  const u = await apiUser({ allowTemporaryPassword: true });
  const b = await body(req);
  const current = str(b.current, "current password", 200);
  const next = str(b.next, "new password", 200);
  const row = await q1<{ password_hash: string }>("select password_hash from users where id = $1", [u.id]);
  if (!row || !(await verifyPasswordAsync(current, row.password_hash))) throw new HttpError(400, "Your current password isn't right.");
  if (next.length < MIN_PASSWORD) throw new HttpError(400, `Choose at least ${MIN_PASSWORD} characters.`);
  if (next === current) throw new HttpError(400, "Choose a password different from the current one.");
  await q("update users set password_hash = $2, must_change_password = false where id = $1", [u.id, await hashPasswordAsync(next)]);
  await endSessions(u.id, true);
  return json({ ok: true });
});
