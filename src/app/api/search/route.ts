import { route, json } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { search } from "@/lib/search";

/** GET /api/search?q= — stores, TVs, menus and items the signed-in person may open. */
export const GET = route(async (req) => {
  const u = await apiUser();
  return json({ groups: await search(u, (new URL(req.url).searchParams.get("q") ?? "").slice(0, 100)) });
});
