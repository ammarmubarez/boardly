import { assertCredit } from "@/lib/ai-credits";
import { route, body } from "@/lib/api";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { aiFor, recordUsage } from "@/lib/ai-config";
import { aiErrorMessage, askJson } from "@/lib/ai-providers";
import { noAi } from "@/lib/ai-access";
import { READ_SCHEMA, READ_SYSTEM, cleanRead } from "@/lib/menu-read";

export const maxDuration = 600; // a dense menu can take a reasoning model a few minutes

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * POST /api/import/read — the import wizard reads one screen of a store's current menu.
 *   { locationId, image: {mediaType, data(base64)}, note? }
 * Answers with newline-delimited JSON: pings while the AI reads, then {t:"done", read} (src/lib/menu-read.ts) or
 * {t:"error", message}. Uses the store's AI (Boardly's within the store's monthly credit, or its own key) and is
 * recorded as an "import" request. Nothing is saved: the wizard builds the board from the read.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const loc = await getLocationFor(u, String(b.locationId ?? ""));
  const img = b.image;
  if (!img || !IMAGE_TYPES.includes(img.mediaType) || typeof img.data !== "string" || !img.data || img.data.length > 7_000_000)
    throw new HttpError(400, "Send the screen as a JPG, PNG or WebP under 5 MB");
  const cfg = await aiFor(loc.org_id, loc.id);
  if (!cfg) throw new HttpError(503, noAi(loc.name));
  await assertCredit(cfg, loc.org_id, loc.id, loc.name);
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";

  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: object) => {
        if (!open) return;
        try { controller.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch { open = false; }
      };
      const ping = setInterval(() => send({ t: "ping" }), 10_000);
      try {
        const text = await askJson(cfg, READ_SYSTEM,
          `Read this menu screen.${note ? ` The person importing it says: ${note}` : ""}`,
          READ_SCHEMA, { image: { mediaType: img.mediaType, data: img.data }, timeoutMs: 420_000, maxTokens: 32_000 });
        if (text === null) send({ t: "error", message: "The AI wouldn't read that picture. Try a clearer one." });
        else {
          let raw: unknown;
          try { raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { raw = null; }
          if (!raw) send({ t: "error", message: "The AI's answer was cut off. Try again, or split the screen into two pictures." });
          else send({ t: "done", read: cleanRead(raw) });
        }
      } catch (e) {
        console.error("[import/read]", e);
        send({ t: "error", message: aiErrorMessage(e, cfg) });
      } finally {
        clearInterval(ping);
        await recordUsage(cfg, { orgId: loc.org_id, storeId: loc.id, userId: u.id, feature: "import" });
        if (open) { open = false; controller.close(); }
      }
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});
