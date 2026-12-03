import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { AdbError, installOnTv, localToolsEnabled, parseTvAddress } from "@/lib/adb";

export const maxDuration = 300;

/**
 * Install the Boardly app on a TV over the network and open it, pointed at this server.
 * Only on a server running on the owner's own computer, and only for admins and franchise owners.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  if (u.role !== "platform_admin" && u.role !== "org_owner") throw new HttpError(403, "Only franchise owners can install the TV app.");
  if (!localToolsEnabled()) throw new HttpError(404, "Installing from the dashboard only works when Boardly runs on your own computer.");
  const b = await body(req);
  const addr = parseTvAddress(typeof b.address === "string" ? b.address : "");
  if (!addr) throw new HttpError(400, "Type the TV's IP address, like 192.168.1.30 (TV: Settings → Network).");
  const port = Number(new URL(req.url).port || process.env.PORT || 3000);
  try {
    return json(await installOnTv(addr, port));
  } catch (e) {
    if (e instanceof AdbError) return json({ error: e.message, code: e.code }, e.code === "unauthorized" ? 409 : 422);
    throw e;
  }
});
