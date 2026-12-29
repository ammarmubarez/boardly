import { assertCredit } from "@/lib/ai-credits";
import { route, body, json } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { priceList, type PriceList } from "@/lib/price-list";
import { runPriceAgent, type PriceChange } from "@/lib/ai";
import { aiFor, recordUsage } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { noAi } from "@/lib/ai-access";

export const maxDuration = 120;

/** The prices as compact text for the model: stores by id, then "key = price [Store: its own price]" by section. */
function bookText(book: PriceList): string {
  const lines = [`Brand: ${book.org.name}`, book.store ? "Store:" : "Stores:", ...book.stores.map((s) => `  ${s.id}  ${s.name}`)];
  const name = new Map(book.stores.map((s) => [s.id, s.name]));
  let section: string | null = null;
  for (const it of book.items) {
    if (it.category !== section) lines.push("", section = it.category);
    const own = Object.entries(it.own).map(([id, p]) => `${name.get(id)}: ${p}`);
    lines.push(`  ${it.key} = ${it.price}${own.length ? `  [${own.join("; ")}]` : ""}${!book.store && !it.shared ? `  (only at ${it.only.map((id) => name.get(id)).join(", ")})` : ""}`);
  }
  return lines.join("\n");
}

/**
 * POST /api/ai/prices — { orgId, storeId?, instruction } -> { summary, changes } for a Prices page to show as unsaved
 * edits. With storeId, only that store's prices change; without, what every store charges, or a store the
 * instruction names. Anything else, or an unknown item, is dropped here.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const book = await priceList(u, String(b.orgId ?? ""), typeof b.storeId === "string" && b.storeId ? b.storeId : null);
  if (!book) throw new HttpError(404, "Not found");
  // a store's Prices tab uses only that store's key, so its usage is billed to it
  const cfg = await aiFor(book.org.id, book.store?.id);
  if (!cfg) throw new HttpError(503, noAi(book.store?.name));
  await assertCredit(cfg, book.org.id, book.store?.id ?? null, book.store?.name);
  const instruction = typeof b.instruction === "string" ? b.instruction.trim().slice(0, 2000) : "";
  if (!instruction) throw new HttpError(400, "Say what to change");

  let result: { summary: string; changes: PriceChange[] };
  try {
    const scope = book.store
      ? `(You are on ${book.store.name}'s prices page: change only this store's prices, storeId "${book.store.id}".)`
      : `(You are on the page with every store's prices.)`;
    result = await runPriceAgent(cfg, { book: bookText(book), instruction: `${instruction}\n\n${scope}` });
  } catch (e) {
    console.error("[ai/prices]", e);
    throw new HttpError(502, aiErrorMessage(e, cfg));
  } finally {
    await recordUsage(cfg, { orgId: book.org.id, storeId: book.store?.id, userId: u.id, feature: "prices" });
  }
  const items = new Map(book.items.map((it) => [it.key, it]));
  const stores = new Set(book.stores.map((s) => s.id));
  const changes = (result.changes ?? []).filter((c) => {
    const it = items.get(c.key);
    if (!it || typeof c.price !== "string") return false;
    if (book.store) return c.storeId === book.store.id;
    return c.storeId ? stores.has(c.storeId) && (it.shared || it.only.includes(c.storeId)) : !!c.price.trim();
  });
  return json({ summary: result.summary, changes });
});
