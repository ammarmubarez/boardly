import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { siteUrl } from "@/lib/alerts";
import { assertPosAccess, linkStore, saveConnection, sync } from "@/lib/pos";
import { exchangeCode, squareEnv, SquareError } from "@/lib/square";
import { sign } from "@/lib/secrets";
import { safeEqual } from "@/lib/crypto";

/** GET /api/pos/square/callback — Square sends the person back here after they allow (or decline) Boardly. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const base = siteUrl() || new URL(req.url).origin;
  const [org, store, userId, until, sig] = (sp.get("state") ?? "").split(".");
  // back to the store's Point of sale tab (the franchise page when it was started without a store)
  const back = (q: string) => NextResponse.redirect(store ? `${base}/admin/locations/${store}/pos?${q}` : `${base}/admin/orgs/${org || ""}?${q}`);
  const u = await getUser();
  if (!org || !sig || !safeEqual(sig, sign(`${org}.${store}.${userId}.${until}`)) || Number(until) < Date.now() || !u || u.id !== userId) {
    return NextResponse.redirect(`${base}/admin?square=expired`);
  }
  try {
    await assertPosAccess(u, org);
  } catch {
    return NextResponse.redirect(`${base}/admin`);
  }
  const code = sp.get("code");
  if (!code) return back(`square=${sp.get("error") === "access_denied" ? "declined" : "failed"}`);
  try {
    const c = await saveConnection(org, squareEnv(), await exchangeCode(code));
    if (store) await linkStore(c, store);
    await sync(c.id, u.id);
    return back("square=connected");
  } catch (e) {
    if (!(e instanceof SquareError)) console.error("[square]", e);
    return back("square=failed");
  }
}
