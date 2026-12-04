import { route, json } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, endSessions } from "@/lib/auth";

/** GET: how many other browsers are signed in to your login. DELETE: sign them all out (this one stays). */
export const GET = route(async () => {
  const u = await apiUser();
  const r = await q1<{ n: number }>("select count(*)::int as n from sessions where user_id = $1 and expires_at > now()", [u.id]);
  return json({ others: Math.max(0, (r?.n ?? 1) - 1) });
});

export const DELETE = route(async () => {
  const u = await apiUser();
  await endSessions(u.id, true);
  return json({ ok: true });
});
