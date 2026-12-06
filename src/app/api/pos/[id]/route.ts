import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { connectionFor, disconnect, disconnectStore, setCardFee, MAX_CARD_FEE } from "@/lib/pos";

/**
 * DELETE — disconnect the Square or Clover account; with ?store=<id>, only that store (the account goes too once no
 * store follows it). Prices stay as they are; they just stop following it.
 */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const store = new URL(req.url).searchParams.get("store");
  if (store) await disconnectStore(c, store); else await disconnect(c);
  return json({ ok: true });
});

/**
 * PATCH { cardFee } — the card surcharge (percent, 0 to 10) that the account's prices include. Boardly takes it off so
 * the boards show cash prices (0: the point of sale's prices as they are). The boards change at once.
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const c = await connectionFor(u, (await params).id);
  const fee = (await body(req)).cardFee;
  if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || fee > MAX_CARD_FEE || Math.abs(Math.round(fee * 100) - fee * 100) > 1e-6) {
    throw new HttpError(400, `The card surcharge is a percent from 0 to ${MAX_CARD_FEE}, like 4 or 3.5`);
  }
  const changed = await setCardFee(c, fee, u.id);
  return json({ ok: true, cardFee: fee, changed: changed.length });
});
