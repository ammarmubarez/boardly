import { route, body, json } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { priceBook, type PriceBook } from "@/lib/queries";
import { runPriceAgent, type PriceChange } from "@/lib/ai";
import { aiFor } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { NO_AI } from "@/lib/ai-access";

export const maxDuration = 120;

/** The price book as compact text for the model: ids, names, and "key = price [Store: own price]". */
function bookText(book: PriceBook): string {
  const lines = [`Brand: ${book.org.name}`, "Stores:", ...book.stores.map((s) => `  ${s.id}  ${s.name}`)];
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
 * POST /api/ai/prices — { orgId, instruction } -> { summary, changes } for the Prices page to show as unsaved
 * edits. Changes the user isn't allowed to make, or that name unknown items, are dropped here.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const book = await priceBook(u, String(b.orgId ?? ""));
  if (!book) throw new HttpError(404, "Franchise not found");
  const cfg = await aiFor(book.org.id);
  if (!cfg) throw new HttpError(503, NO_AI);
  const instruction = typeof b.instruction === "string" ? b.instruction.trim().slice(0, 2000) : "";
  if (!instruction) throw new HttpError(400, "Say what to change");

  let result: { summary: string; changes: PriceChange[] };
  try {
    result = await runPriceAgent(cfg, { book: bookText(book), instruction });
  } catch (e) {
    console.error("[ai/prices]", e);
    throw new HttpError(502, aiErrorMessage(e, cfg));
  }
  const stores = new Set(book.stores.map((s) => s.id));
  const changes = (result.changes ?? []).filter((c) => {
    const m = book.menus.find((x) => x.id === c.menuId);
    if (!m || !m.entries.some((e) => e.key === c.key) || typeof c.price !== "string") return false;
    if (!c.storeId) return m.canEditBase && !!c.price.trim();
    return !m.storeId && stores.has(c.storeId);
  });
  return json({ summary: result.summary, changes });
});
