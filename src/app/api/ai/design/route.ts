import { assertCredit } from "@/lib/ai-credits";
import { route, body } from "@/lib/api";
import { saveAsset } from "@/lib/storage";
import { q, q1 } from "@/lib/db";
import { apiUser, getMenuFor, HttpError } from "@/lib/auth";
import { validateDesign, type Design } from "@/lib/design";
import { runDesignAgent, type AgentEvent, type ChatTurn } from "@/lib/ai";
import { aiChoiceFrom, aiFor, recordUsage } from "@/lib/ai-config";
import { aiErrorMessage } from "@/lib/ai-providers";
import { isId } from "@/lib/ids";
import { noAi } from "@/lib/ai-access";
import { menuRegister } from "@/lib/menu-register";

export const maxDuration = 800; // design work can take several minutes (a whole board from a picture)

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
/** the id the assistant uses for the picture attached to the latest message, until it is saved as an upload */
const ATTACHED = "attached";

function readImage(v: any): { mediaType: string; data: string } | undefined {
  if (!v) return undefined;
  if (!IMAGE_TYPES.includes(v.mediaType) || typeof v.data !== "string" || v.data.length > 7_000_000)
    throw new HttpError(400, "Attach a JPG, PNG, WebP or GIF under 5 MB");
  return { mediaType: v.mediaType, data: v.data };
}

/** Whether a design puts the attached picture on the board, and the design with it pointing at a saved upload. */
const usesAttached = (d: Design) => /"assetId":"attached"|\{\{\s*asset:attached\s*\}\}/.test(JSON.stringify(d));
const pointAt = (d: Design, id: string): Design =>
  JSON.parse(JSON.stringify(d).replace(/"assetId":"attached"/g, `"assetId":"${id}"`).replace(/\{\{\s*asset:attached\s*\}\}/g, `{{asset:${id}}}`));

/**
 * POST /api/ai/design — the editor's assistant.
 *   { menuId, design, request, history?: [{role, text}], image?: {mediaType, data(base64)}, provider?, model? }
 * Answers with newline-delimited JSON events (status / text / done / error). The design in `done` is applied in
 * the editor as one undoable change; nothing is saved here. The tokens used are recorded against the key that paid.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const menu = await getMenuFor(u, String(b.menuId ?? ""));
  // a store's own menu uses that store's key (billed to it); a franchise-wide menu the franchise's
  // a provider and model picked in the assistant (one of this menu's own saved keys), else the one in use
  const cfg = await aiFor(menu.org_id, menu.location_id, aiChoiceFrom(b));
  if (!cfg) {
    const store = menu.location_id ? await q1<{ name: string }>("select name from locations where id = $1", [menu.location_id]) : null;
    throw new HttpError(503, noAi(store?.name ?? (menu.location_id ? "this store" : null)));
  }
  // Boardly's own AI: within this store's (or the franchise's) monthly credits
  await assertCredit(cfg, menu.org_id, menu.location_id ?? null,
    menu.location_id ? (await q1<{ name: string }>("select name from locations where id = $1", [menu.location_id]))?.name : null);
  if (!validateDesign(b.design)) throw new HttpError(400, "Invalid design");
  const request = typeof b.request === "string" ? b.request.trim().slice(0, 4000) : "";
  if (!request && !b.image) throw new HttpError(400, "Ask for something first");
  const image = readImage(b.image);
  // earlier turns as text; at most one earlier picture (the latest) comes along, so follow-ups can refer to it
  let pictures = image ? 1 : 0;
  const history: ChatTurn[] = (Array.isArray(b.history) ? b.history : [])
    .filter((h: any) => (h?.role === "user" || h?.role === "assistant") && typeof h.text === "string" && (h.text || h.image))
    .map((h: any) => {
      const pic = h.role === "user" && h.image && pictures++ === 0 ? readImage(h.image) : undefined;
      return { role: h.role, text: (h.text || "(a picture)").slice(0, 4000), ...(pic ? { image: pic } : {}) };
    });
  const uploads = await q<{ id: string; filename: string; mime: string }>(
    "select id, filename, mime from assets where org_id = $1 and ready order by created_at desc limit 200", [menu.org_id]);
  if (image) uploads.unshift({ id: ATTACHED, filename: "(the picture attached to this message)", mime: image.mediaType });

  // the store's Clover or Square items, for "add our specialty drinks"
  const register = await menuRegister(u, { ...menu, design: b.design }, isId(b.store) ? b.store : null).catch((e) => { console.error("[ai/design] register", e); return null; });

  const tones = Object.fromEntries(Object.entries(b.tones && typeof b.tones === "object" ? b.tones : {}).filter((x): x is [string, "light" | "dark"] => x[1] === "light" || x[1] === "dark").slice(0, 50));

  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent | { t: "ping" }) => {
        if (!open) return;
        try { controller.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch { open = false; }
      };
      // a model can think for minutes without a word: keep the connection visibly alive
      const ping = setInterval(() => send({ t: "ping" }), 15_000);
      try {
        for await (const e of runDesignAgent(cfg, {
          design: b.design, history, image, uploads, register, tones, menuName: menu.name,
          request: request || "Here is a picture. If it's a menu, recreate it as this board as faithfully as you can; otherwise use it as the reference for this board's design.",
        })) {
          if (e.t === "done" && e.design && image && usesAttached(e.design)) {
            // the assistant put the attached picture on the board: save it as one of the franchise's uploads
            const data = Buffer.from(image.data, "base64");
            const ext = image.mediaType.split("/")[1].replace("jpeg", "jpg");
            const row = await q1<{ id: string }>("insert into assets (org_id, filename, mime, size) values ($1,$2,$3,$4) returning id",
              [menu.org_id, `assistant-picture.${ext}`, image.mediaType, data.length]);
            await saveAsset(row!.id, data);
            send({ ...e, design: pointAt(e.design, row!.id) });
          } else send(e);
        }
      } catch (e) {
        console.error("[ai/design]", e);
        send({ t: "error", message: aiErrorMessage(e, cfg) });
      } finally {
        clearInterval(ping);
        await recordUsage(cfg, { orgId: menu.org_id, storeId: menu.location_id, userId: u.id, feature: "design" });
        if (open) { open = false; controller.close(); }
      }
    },
    cancel() { open = false; }, // the editor went away; the model's answer is dropped
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});


