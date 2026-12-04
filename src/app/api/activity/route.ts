import { route, json } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { listActivity } from "@/lib/activity";

/** GET /api/activity?org=&store=&user=&kind=&before=<iso> — history the signed-in person may see, newest first. */
export const GET = route(async (req) => {
  const u = await apiUser();
  const sp = new URL(req.url).searchParams;
  const opt = (k: string) => sp.get(k) || undefined;
  return json(await listActivity(u, { orgId: opt("org"), storeId: opt("store"), userId: opt("user"), kind: opt("kind"), before: opt("before") }));
});
