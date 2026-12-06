import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { assertPosAccess } from "@/lib/pos";
import { authorizeUrl, oauthReady } from "@/lib/square";
import { sign } from "@/lib/secrets";

/**
 * GET /api/pos/square/connect?org=<id>&store=<id> — off to Square to sign in and allow Boardly to read items and
 * prices; back on that store's Point of sale tab.
 */
export const GET = route(async (req) => {
  const u = await apiUser();
  const org = new URL(req.url).searchParams.get("org") || u.org_id || "";
  await assertPosAccess(u, org);
  if (!oauthReady()) throw new HttpError(400, "Square isn't set up on this server yet");
  const store = new URL(req.url).searchParams.get("store") ?? "";
  if (store && !/^[0-9a-f-]{36}$/.test(store)) throw new HttpError(400, "Unknown store");
  const payload = `${org}.${store}.${u.id}.${Date.now() + 15 * 60_000}`;
  return NextResponse.redirect(authorizeUrl(`${payload}.${sign(payload)}`));
});
