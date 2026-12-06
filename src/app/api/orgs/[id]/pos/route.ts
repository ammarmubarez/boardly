import { route, json, body, str } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { assertPosAccess, linkStore, saveCloverConnection, saveConnection, sync } from "@/lib/pos";
import { SquareError } from "@/lib/square";
import { isRegion, merchantIdFrom } from "@/lib/clover";

/**
 * Connect a point of sale with a token, instead of signing in:
 *  - Square: { accessToken, sandbox?, storeId? } from the seller's own Square developer app (for a franchise whose
 *    server has no Square app, and for testing); with storeId, that store is linked to its Square location;
 *  - Clover: { provider: "clover", merchantId, accessToken, region?, storeId? }: an API token the merchant made in
 *    their Clover dashboard, and the Boardly store that Clover account is (one Clover merchant is one store).
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  await assertPosAccess(u, id);
  const b = await body(req);
  const token = str(b.accessToken, b.provider === "clover" ? "API token" : "Access token", 400);
  try {
    let c;
    if (b.provider === "clover") {
      const merchantId = merchantIdFrom(String(b.merchantId ?? ""));
      if (!merchantId) throw new HttpError(400, "That isn't a Clover merchant ID: it's 13 letters and digits, like 9ABCDEF1GHJK2 (or paste the address of your Clover dashboard).");
      const region = b.region === undefined ? "na" : b.region;
      if (!isRegion(region)) throw new HttpError(400, "Choose where your Clover account is");
      let storeId: string | null = null;
      if (b.storeId) {
        const s = await q1<{ id: string }>("select id from locations where id::text = $1 and org_id = $2", [String(b.storeId), id]);
        if (!s) throw new HttpError(400, "Choose one of this franchise's stores");
        storeId = s.id;
      }
      c = await saveCloverConnection(id, region, merchantId, token, storeId);
    } else {
      c = await saveConnection(id, b.sandbox === true ? "sandbox" : "production", { access: token, refresh: null, expiresAt: null });
      if (typeof b.storeId === "string") await linkStore(c, b.storeId);
    }
    const r = await sync(c.id, u.id);
    return json({ id: c.id, merchant: c.merchant_name, changed: r.changed.length, error: r.error });
  } catch (e) {
    if (e instanceof SquareError) {
      const who = b.provider === "clover" ? "Clover" : "Square";
      throw new HttpError(400, e.status === 401 ? `${who} didn't accept that ${b.provider === "clover" ? "API token" : "access token"}` : e.message);
    }
    throw e;
  }
});
