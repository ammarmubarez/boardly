import crypto from "node:crypto";
import { q } from "@/lib/db";
import { siteUrl } from "@/lib/alerts";
import { sync } from "@/lib/pos";

/**
 * POST /api/pos/square/webhook — Square says a seller's catalog changed (event catalog.version.updated); their
 * prices sync right away instead of within 10 minutes. Signed with SQUARE_WEBHOOK_SIGNATURE_KEY over the
 * notification URL (SQUARE_WEBHOOK_URL, or <site>/api/pos/square/webhook) and the body.
 */
export async function POST(req: Request) {
  const key = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
  if (!key) return new Response("Not set up", { status: 404 });
  const raw = await req.text();
  const url = process.env.SQUARE_WEBHOOK_URL || `${siteUrl() || new URL(req.url).origin}/api/pos/square/webhook`;
  const want = crypto.createHmac("sha256", key).update(url + raw).digest();
  const got = Buffer.from(req.headers.get("x-square-hmacsha256-signature") ?? "", "base64");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return new Response("Bad signature", { status: 403 });
  let event: any = {};
  try { event = JSON.parse(raw); } catch {}
  if (typeof event.merchant_id === "string" && String(event.type ?? "").startsWith("catalog.")) {
    const conns = await q<{ id: string }>("select id from pos_connections where merchant_id = $1", [event.merchant_id]);
    // answered at once; Square doesn't wait for the sync
    for (const c of conns) sync(c.id).catch(() => {});
  }
  return new Response("ok");
}
