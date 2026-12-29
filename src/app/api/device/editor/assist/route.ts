import { assertCredit } from "@/lib/ai-credits";
import { route, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { validateDesign } from "@/lib/design";
import { runDesignAgent, type AgentEvent, type ChatTurn } from "@/lib/ai";
import { aiFor, recordUsage } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { noAi } from "@/lib/ai-access";
import { menuRegister } from "@/lib/menu-register";
import { editorScreen, shownMenu } from "@/lib/tv-editor";

export const maxDuration = 800;

/**
 * POST /api/device/editor/assist { design, request, history? } — the AI assistant on the TV (typed or spoken).
 * Works on the TV's draft: the answer's design is only a preview on the TV until someone chooses Save. Paid by the
 * store's own AI key. Newline-delimited JSON events, like the editor's assistant.
 */
export const POST = route(async (req) => {
  const s = await editorScreen(req);
  const b = await body(req);
  const found = await aiFor(s.org_id, s.location_id);
  if (!found) {
    const store = await q1<{ name: string }>("select name from locations where id = $1", [s.location_id]);
    throw new HttpError(503, noAi(store?.name ?? "this store"));
  }
  const store = await q1<{ name: string }>("select name from locations where id = $1", [s.location_id]);
  await assertCredit(found, s.org_id, s.location_id, store?.name);
  // on the TV people wait with a remote in hand: a quick, lighter pass is enough for one spoken change
  const cfg = { ...found, effort: "low" as const };
  if (!validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const request = typeof b.request === "string" ? b.request.trim().slice(0, 2000) : "";
  if (!request) throw new HttpError(400, "Say or type what to change first.");
  const history: ChatTurn[] = (Array.isArray(b.history) ? b.history : [])
    .filter((h: any) => (h?.role === "user" || h?.role === "assistant") && typeof h.text === "string" && h.text)
    .map((h: any) => ({ role: h.role, text: h.text.slice(0, 2000) }));
  const m = await shownMenu(s);
  const uploads = await q<{ id: string; filename: string; mime: string }>(
    "select id, filename, mime from assets where org_id = $1 and ready order by created_at desc limit 200", [s.org_id]);

  const register = m ? await menuRegister({ role: "location_manager", location_id: s.location_id }, { id: m.id, org_id: s.org_id, location_id: s.location_id, design: b.design }).catch(() => null) : null;

  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent | { t: "ping" }) => {
        if (!open) return;
        try { controller.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch { open = false; }
      };
      const ping = setInterval(() => send({ t: "ping" }), 15_000);
      try {
        for await (const e of runDesignAgent(cfg, {
          design: b.design, history, uploads, register, menuName: m?.name ?? "Menu",
          // spoken requests come through speech-to-text: read them generously
          request: `${request}\n\n(Asked on the store's TV with the remote, possibly by voice: allow for speech-to-text mistakes. Reply in one or two short sentences.)`,
        })) send(e);
      } catch (e) {
        console.error("[device/editor/assist]", e);
        send({ t: "error", message: aiErrorMessage(e, cfg) });
      } finally {
        clearInterval(ping);
        await recordUsage(cfg, { orgId: s.org_id, storeId: s.location_id, userId: null as unknown as string, feature: "design" });
        if (open) { open = false; controller.close(); }
      }
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});
