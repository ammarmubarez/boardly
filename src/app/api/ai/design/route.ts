import { route, body } from "@/lib/api";
import { q } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { validateDesign } from "@/lib/design";
import { runDesignAgent, type AgentEvent, type ChatTurn } from "@/lib/ai";
import { aiFor } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { NO_AI } from "@/lib/ai-access";

export const maxDuration = 300; // design work can take a couple of minutes

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * POST /api/ai/design — the editor's assistant.
 *   { menuId, design, request, history?: [{role, text}], image?: {mediaType, data(base64)} }
 * Answers with newline-delimited JSON events (status / text / done / error). The design in `done` is applied in
 * the editor as one undoable change; nothing is saved here.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const menu = await getMenuFor(u, String(b.menuId ?? ""));
  const cfg = await aiFor(menu.org_id);
  if (!cfg) throw new HttpError(503, NO_AI);
  if (!validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const request = typeof b.request === "string" ? b.request.trim().slice(0, 4000) : "";
  if (!request && !b.image) throw new HttpError(400, "Ask for something first");
  const history: ChatTurn[] = (Array.isArray(b.history) ? b.history : [])
    .filter((h: any) => (h?.role === "user" || h?.role === "assistant") && typeof h.text === "string" && h.text)
    .map((h: any) => ({ role: h.role, text: h.text.slice(0, 4000) }));
  let image: { mediaType: string; data: string } | undefined;
  if (b.image) {
    if (!IMAGE_TYPES.includes(b.image.mediaType) || typeof b.image.data !== "string" || b.image.data.length > 7_000_000)
      throw new HttpError(400, "Attach a JPG, PNG, WebP or GIF under 5 MB");
    image = { mediaType: b.image.mediaType, data: b.image.data };
  }
  const uploads = await q<{ id: string; filename: string; mime: string }>(
    "select id, filename, mime from assets where org_id = $1 order by created_at desc limit 200", [menu.org_id]);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        for await (const e of runDesignAgent(cfg, {
          design: b.design, history, image, uploads, menuName: menu.name,
          request: request || "Recreate the menu in this picture as this board, as faithfully as you can.",
        })) send(e);
      } catch (e) {
        console.error("[ai/design]", e);
        send({ t: "error", message: aiErrorMessage(e, cfg) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});


