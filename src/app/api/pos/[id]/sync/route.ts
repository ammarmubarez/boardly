import { route, json } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { connectionFor, sync } from "@/lib/pos";

/** POST — sync now: read the point of sale's prices and change the boards where they differ. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const r = await sync(c.id, u.id);
  return json({ changed: r.changed, error: r.error });
});
