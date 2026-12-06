import { route, json } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser } from "@/lib/auth";
import { dashboardScreen } from "@/lib/snapshots";

/**
 * "Restart the TV" in the screen's ··· menu: at its next check-in (within 10 seconds) the TV starts Boardly afresh
 * (app 0.7+ rebuilds the whole app screen; older apps reload the menu page). Fixes most frozen or odd screens without
 * a visit to the store. The TV is back on its menu a few seconds later.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const s = await dashboardScreen(await apiUser(), (await params).id);
  await q("update screens set restart_requested_at = now() where id = $1", [s.id]);
  return json({ ok: true });
});
