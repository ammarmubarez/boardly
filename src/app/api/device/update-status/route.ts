import { route, json, body } from "@/lib/api";
import { q } from "@/lib/db";
import { deviceScreen } from "@/lib/device";

/**
 * POST /api/device/update-status { state, message } — how a quiet (overnight) app update went on this TV, when it
 * didn't work: "error" (tried again later the same night), "needs-ok" (Android asked for an OK, so it isn't tried
 * again until someone presses "Update the TV app") or "permission" (installing isn't allowed for Boardly yet).
 * A good update needs no report: the app restarts and its next check-in carries the new version.
 */
const STATES = new Set(["error", "needs-ok", "permission"]);

export const POST = route(async (req) => {
  const s = await deviceScreen(req);
  const b = await body(req);
  const state = typeof b.state === "string" && STATES.has(b.state) ? b.state : "error";
  const message = typeof b.message === "string" ? b.message.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  await q("update screens set auto_update_note = $2 where id = $1", [s.id, `${state}: ${message || "no reason given"}`]);
  return json({ ok: true });
});
