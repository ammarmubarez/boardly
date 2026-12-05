import { assertCredit } from "@/lib/ai-credits";
import { route, body, json } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { priceBook, type PriceBook } from "@/lib/queries";
import { runPriceAgent, type PriceChange } from "@/lib/ai";
import { aiFor, recordUsage } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { noAi } from "@/lib/ai-access";

export const maxDuration = 120;

/** The price book as compact text for the model: ids, names, and "key = price [Store: own price]". */
function bookText(book: PriceBook): string {
  const lines = [`Brand: ${book.org.name}`, book.store ? "Store:" : "Stores:", ...book.stores.map((s) => `  ${s.id}  ${s.name}`)];
  const storeName = new Map(book.stores.map((s) => [s.id, s.name]));
  for (const m of book.menus) {
    lines.push("", `Menu ${m.id}  "${m.name}"  ${m.storeId ? `(only at ${m.storeName}, store ${m.storeId})` : "(franchise-wide)"}${m.canEditBase ? "" : " (read-only menu price)"}`);
    for (const e of m.entries) {
      const own = Object.entries(m.overrides).flatMap(([sid, o]) => (o[e.key] ? [`${storeName.get(sid) ?? sid}: ${o[e.key]}`] : []));
      lines.push(`  ${e.key} = ${e.price}${own.length ? `  [${own.join("; ")}]` : ""}`);
    }
  }
  return lines.join("\n");
}

/**
 * POST /api/ai/prices — { orgId, storeId?, instruction } -> { summary, changes } for a Prices page to show as unsaved
 * edits. With storeId, only that store's prices change (its own price on franchise menus, the menu price on its own
 * menus); without, only franchise prices. Changes outside that, that the user isn't allowed to make, or that name
 * unknown items, are dropped here.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const book = await priceBook(u, String(b.orgId ?? ""), typeof b.storeId === "string" && b.storeId ? b.storeId : null);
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
      ? `(You are on ${book.store.name}'s prices page: change only prices at this store — storeId "${book.store.id}" on franchise-wide menus, storeId "" on menus that belong only to this store.)`
      : `(You are on the franchise prices page: change only franchise prices, storeId "", which every store without its own price shows.)`;
    result = await runPriceAgent(cfg, { book: bookText(book), instruction: `${instruction}\n\n${scope}` });
  } catch (e) {
    console.error("[ai/prices]", e);
    throw new HttpError(502, aiErrorMessage(e, cfg));
  } finally {
    await recordUsage(cfg, { orgId: book.org.id, storeId: book.store?.id, userId: u.id, feature: "prices" });
  }
  const stores = new Set(book.stores.map((s) => s.id));
  const changes = (result.changes ?? []).filter((c) => {
    const m = book.menus.find((x) => x.id === c.menuId);
    if (!m || !m.entries.some((e) => e.key === c.key) || typeof c.price !== "string") return false;
    if (book.store) {
      // one store: its own price on franchise menus; the menu price on its own menus
      return m.storeId ? !c.storeId && m.canEditBase && !!c.price.trim() : c.storeId === book.store.id;
    }
    return !c.storeId && m.canEditBase && !!c.price.trim();
  });
  return json({ summary: result.summary, changes });
});
