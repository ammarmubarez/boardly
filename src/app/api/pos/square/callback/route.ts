import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { siteUrl } from "@/lib/alerts";
import { assertPosAccess, saveConnection, sync } from "@/lib/pos";
import { exchangeCode, squareEnv, SquareError } from "@/lib/square";
import { sign } from "@/lib/secrets";
import { safeEqual } from "@/lib/crypto";

/** GET /api/pos/square/callback — Square sends the person back here after they allow (or decline) Boardly. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const base = siteUrl() || new URL(req.url).origin;
  const [org, userId, until, sig] = (sp.get("state") ?? "").split(".");
  const back = (q: string) => NextResponse.redirect(`${base}/admin/orgs/${org || ""}/pos?${q}`);
  const u = await getUser();
  if (!org || !sig || !safeEqual(sig, sign(`${org}.${userId}.${until}`)) || Number(until) < Date.now() || !u || u.id !== userId) {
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
    await sync(c.id, u.id);
    return back("square=connected");
  } catch (e) {
    if (!(e instanceof SquareError)) console.error("[square]", e);
    return back("square=failed");
  }
}
