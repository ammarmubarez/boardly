import { logTv } from "@/lib/diagnostics";
import { route, json } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { latestTvApp } from "@/lib/tv-app";

/**
 * "Update the TV app" in the screen's menu on the website: the TV sees it on its next check-in (within 10 seconds),
 * downloads the newest app and opens Android's Install screen, where someone at the store presses OK once.
 * Only TV app 0.4 and newer can do this; older ones need the new app installed once with Downloader.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const s = await q1<any>("select id, location_id, token_hash, app_code, app_version from screens where id = $1", [(await params).id]);
  if (!s) throw new HttpError(404, "Screen not found");
  await getLocationFor(u, s.location_id);
  if (!s.token_hash) throw new HttpError(409, "No TV is connected to this screen yet.");
  const latest = latestTvApp();
  if (!s.app_code || s.app_code < 4) {
    throw new HttpError(409, `This TV has the older Boardly app (0.3), which can't update itself. Install the new app on it once: open Downloader on the TV and type ${hostOf(req)}/tv. After that, updates work from here.`);
  }
  if (latest && s.app_code >= latest.versionCode) throw new HttpError(409, `This TV already has the newest app (Boardly ${s.app_version}).`);
  await q("update screens set update_requested_at = now(), auto_update_note = null where id = $1", [s.id]);
  await logTv(s.id, "requested", `Update the TV app, by ${u.name || u.email}`);
  return json({ ok: true, latest });
});

function hostOf(req: Request) {
  return req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host;
}
