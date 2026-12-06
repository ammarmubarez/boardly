import { route, json } from "@/lib/api";
import { apiUser } from "@/lib/auth";
import { connectionFor, disconnect, disconnectStore } from "@/lib/pos";

/**
 * DELETE — disconnect the Square or Clover account; with ?store=<id>, only that store (the account goes too once no
 * store follows it). Prices stay as they are; they just stop following it.
 */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const store = new URL(req.url).searchParams.get("store");
  if (store) await disconnectStore(c, store); else await disconnect(c);
  return json({ ok: true });
});
