import { route, json, body, str } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { assertPosAccess, saveConnection, sync } from "@/lib/pos";
import { SquareError } from "@/lib/square";

/**
 * POST { accessToken, sandbox? } — connect a Square account with an access token from the seller's own Square
 * developer app, instead of signing in (for a franchise whose server has no Square app, and for testing).
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const { id } = await params;
  await assertPosAccess(u, id);
  const b = await body(req);
  const token = str(b.accessToken, "Access token", 400);
  try {
    const c = await saveConnection(id, b.sandbox === true ? "sandbox" : "production", { access: token, refresh: null, expiresAt: null });
    const r = await sync(c.id, u.id);
    return json({ id: c.id, merchant: c.merchant_name, changed: r.changed.length, error: r.error });
  } catch (e) {
    if (e instanceof SquareError) throw new HttpError(400, e.status === 401 ? "Square didn't accept that access token" : e.message);
    throw e;
  }
});
