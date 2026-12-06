import { route, json } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { connectionFor, disconnect } from "@/lib/pos";

/** DELETE — disconnect the Square or Clover account. Prices stay as they are; they just stop following it. */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  await disconnect(c);
  return json({ ok: true });
});
