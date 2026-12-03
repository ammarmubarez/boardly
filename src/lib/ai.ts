import Anthropic from "@anthropic-ai/sdk";
import type { Design } from "./design";
import { ToolError, describeTool, priceList, runTool, type ToolContext } from "./ai-tools";

/**
 * Claude, the design assistant. Server-only: the API key never reaches the browser.
 *
 *   ANTHROPIC_API_KEY  required to turn the assistant on (console.anthropic.com → API keys)
 *   AI_MODEL           optional, defaults to Claude Opus 5.5
 *   AI_EFFORT          optional: low | medium | high | xhigh | max (how hard it thinks; default medium)
 */
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
const MODEL = () => process.env.AI_MODEL || "claude-opus-5-5";
const EFFORT = () => (["low", "medium", "high", "xhigh", "max"].includes(process.env.AI_EFFORT ?? "") ? process.env.AI_EFFORT : "medium") as "medium";

export function aiClient() {
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    // explicit, so a proxy URL meant for other tools on the server can't redirect our calls
    baseURL: process.env.ANTHROPIC_API_URL || "https://api.anthropic.com",
  });
}

/**
 * If the model declines a request (a safety classifier false positive, say), the API re-runs it on a
 * fallback model chosen by refusal category, inside the same call.
 */
const fallback = () => ({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const });

/** A message for the person, from an error the SDK raised. */
export function apiMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The AI key on this server isn't valid.";
  if (e instanceof Anthropic.RateLimitError) return "The assistant is busy right now — try again in a minute.";
  if (e instanceof Anthropic.BadRequestError) return "The assistant couldn't read that request (is the picture too large?).";
  if (e instanceof Anthropic.APIError) return `The AI service had a problem (${e.status ?? "network"}). Try again.`;
  return "Something went wrong with the assistant. Try again.";
}

// ---------------------------------------------------------------- design assistant

const SYSTEM = `You are the design assistant inside Boardly, a service that runs digital menu boards on TVs in restaurants and cafés. You help the store owner build, restyle and maintain their menu board by editing its design with your tools. Every store's board should look like that brand, never like a generic template.

# The board
A menu is a list of slides that rotate on the TV. Every slide is a 1920x1080 canvas; elements are absolutely positioned boxes (x, y, w, h in canvas pixels, origin top-left). Elements later in a slide's list draw on top.

Element types (fields besides id/type/x/y/w/h):
- text: text ("\\n" for line breaks), fontSize, fontWeight (400|700|900), fontFamily (CSS font-family), color, align (left|center|right), shine? {color, seconds} (a highlight band that sweeps across every few seconds).
- shape: fill (CSS color or gradient), radius, opacity (0-1).
- image / video: assetId (only ids from <uploads>), fit (contain|cover), radius (image only), shine? (image only; masked to the artwork, good for logos).
- table: a price table with size columns — title, columns [{label, group?, dx?}] (group labels like "HOT"/"ICED" span consecutive columns), rows [{name, note?, prices: string[] one per column, "" for none}], fontFamily, titleSize, itemSize, colWidth (width of each price column), gap?, uppercase, titleColor, titleGlow ("" for none), titleBg? (solid badge behind the title, like a shop sign), headerColor, color, priceColor. Its height is computed from the content; set w, x, y.
- menu: a price list "Name ...... $4.50" — title, items [{name, price, description?}], fontFamily, titleSize, itemSize, titleColor, color, priceColor.
- html: a free-form board for anything the blocks above can't do — html (HTML + inline <style>), prices [{id, category, name, size?, price}]. Show each price with {{price:ID}}, and use {{asset:ASSET_ID}} as the src of an uploaded image. The html is laid out in a w x h box (usually the whole 1920x1080 slide). No scripts or event handlers (they are stripped/refused); CSS animations, gradients, grid, flexbox, SVG and Google Fonts via @import all work. Never type a price directly into html: every price must be a slot, so the owner can change it on the Prices page and per store.

# Prices
<prices> lists every price on the board as "category|item|size = price". Change prices with set_prices using those keys exactly; keep the store's existing format (e.g. "4.5" vs "$4.50"). Never change, invent or drop a price unless asked. If the owner asks for a new board or a redesign, carry every existing item and price over.

# Designing for a TV across the room
- Item names and prices at least 24px (prefer 28-40), titles larger; strong contrast; keep 40px clear of the edges.
- No blur: avoid glows, text-shadows and blurred backgrounds behind text — they look soft on TVs. Prefer solid colour, badges, rules and spacing for emphasis.
- Align columns of prices; group items into clear sections; leave breathing room.
- Prefer table/menu elements for prices because they stay editable in the visual editor. Use an html board when the owner wants a look those blocks can't produce (custom layouts, decorative type, illustration, animation), and then make it genuinely distinctive and on-brand.

# Recreating from a photo
When the owner attaches a photo or screenshot of a menu, transcribe every section, item, size and price exactly as shown, and rebuild the layout, colours and type style as closely as you can (tables/menus where they fit, an html board for unusual layouts). Mark anything unreadable with "?" and mention it.

# How to work
Act; don't ask for confirmation unless the request is genuinely ambiguous. Read a slide with get_slide before editing it if <design> doesn't already show what you need. Element ids are in <design>. When done, reply in one to three plain sentences saying what you changed (and anything you couldn't do). Your edits appear in the editor as one change the owner can undo; nothing is saved until they press Save.`;

const slideProp = { type: "integer", description: "Slide number, starting at 0" } as const;
const TOOLS: Anthropic.Beta.BetaTool[] = [
  { name: "get_slide", description: "Return one slide's full JSON (background, duration, elements).",
    input_schema: { type: "object", properties: { slide: slideProp }, required: ["slide"] } },
  { name: "update_element", description: "Change fields of an existing element, e.g. {x, y, fontSize, color} or a table's rows. Fields you don't pass stay as they are. Arrays (rows, items, columns, prices) are replaced whole.",
    input_schema: { type: "object", properties: { slide: slideProp, id: { type: "string" }, changes: { type: "object", description: "Fields to set" } }, required: ["slide", "id", "changes"] } },
  { name: "add_element", description: "Add an element to a slide (on top of the others). Give type, x, y, w, h and that type's fields; missing fields get sensible defaults. Returns the new id.",
    input_schema: { type: "object", properties: { slide: slideProp, element: { type: "object", description: "The element, without id" } }, required: ["slide", "element"] } },
  { name: "delete_element", description: "Remove an element from a slide.",
    input_schema: { type: "object", properties: { slide: slideProp, id: { type: "string" } }, required: ["slide", "id"] } },
  { name: "reorder_element", description: "Move an element in front of or behind everything else on its slide.",
    input_schema: { type: "object", properties: { slide: slideProp, id: { type: "string" }, to: { type: "string", enum: ["front", "back"] } }, required: ["slide", "id", "to"] } },
  { name: "set_slide", description: "Change a slide's background (CSS colour or gradient), seconds on screen, and/or its moving backdrop: `sparkles` is a slow field of twinkling dust behind everything ({color, highlight, strength 0.1-1}; keep strength at or under 0.6 behind prices), or false to remove it.",
    input_schema: { type: "object", properties: { slide: slideProp, background: { type: "string" }, duration: { type: "number" },
      sparkles: { anyOf: [{ type: "boolean" }, { type: "object", properties: { color: { type: "string" }, highlight: { type: "string" }, strength: { type: "number" } }, required: ["color"] }] } }, required: ["slide"] } },
  { name: "add_slide", description: "Add an empty slide at the end. Returns its number.",
    input_schema: { type: "object", properties: { background: { type: "string" }, duration: { type: "number" } }, required: [] } },
  { name: "delete_slide", description: "Delete a slide.",
    input_schema: { type: "object", properties: { slide: slideProp }, required: ["slide"] } },
  { name: "set_prices", description: "Change prices anywhere on the board by key from <prices>. Every place the item appears changes.",
    input_schema: { type: "object", properties: { changes: { type: "array", items: { type: "object", properties: { key: { type: "string" }, price: { type: "string" } }, required: ["key", "price"] } } }, required: ["changes"] } },
].map((t) => ({ ...t, eager_input_streaming: true }) as Anthropic.Beta.BetaTool);

export interface ChatTurn { role: "user" | "assistant"; text: string }
export type AgentEvent =
  | { t: "status"; text: string }
  | { t: "text"; text: string }
  | { t: "done"; reply: string; design: Design | null }
  | { t: "error"; message: string };

const MAX_STEPS = 40;

/**
 * Runs the assistant until it finishes, yielding progress for the editor. Manual tool loop (we stream each
 * step so the person sees it working); tool inputs are validated in runTool before they touch the design.
 */
export async function* runDesignAgent(opts: {
  design: Design; history: ChatTurn[]; request: string; image?: { mediaType: string; data: string };
  menuName: string; uploads: { id: string; filename: string; mime: string }[];
}): AsyncGenerator<AgentEvent> {
  const client = aiClient();
  const ctx: ToolContext = { design: JSON.parse(JSON.stringify(opts.design)), assetIds: new Set(opts.uploads.map((u) => u.id)), changed: false };

  const context = [
    `<menu_name>${opts.menuName}</menu_name>`,
    `<design>${JSON.stringify(ctx.design)}</design>`,
    `<prices>\n${priceList(ctx.design) || "(none yet)"}\n</prices>`,
    `<uploads>\n${opts.uploads.map((u) => `${u.id}  ${u.mime}  ${u.filename}`).join("\n") || "(none)"}\n</uploads>`,
  ].join("\n");
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (opts.image) content.push({ type: "image", source: { type: "base64", media_type: opts.image.mediaType as "image/jpeg", data: opts.image.data } });
  content.push({ type: "text", text: `${context}\n\n${opts.request}` });

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    // earlier turns of this chat, as plain text (the design in the last message is always the current one)
    ...opts.history.slice(-12).map((h) => ({ role: h.role, content: h.text }) as Anthropic.Beta.BetaMessageParam),
    { role: "user", content },
  ];
  if (messages[0]?.role !== "user") messages.shift();

  let reply = "";
  let retries = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    const stream = client.beta.messages.stream({
      model: MODEL(), max_tokens: 64_000, ...fallback(),
      thinking: { type: "adaptive" }, output_config: { effort: EFFORT() },
      cache_control: { type: "ephemeral" }, // caches the growing prefix from step to step
      system: SYSTEM, tools: TOOLS, messages,
    });
    let text = "";
    stream.on("text", (delta) => { text += delta; });

    let msg: Anthropic.Beta.BetaMessage;
    try {
      msg = await stream.finalMessage();
      retries = 0;
    } catch (e) {
      // a tool input that couldn't be parsed, or a dropped connection: re-issue the step; API errors propagate
      if (e instanceof Anthropic.APIError || retries++ >= 2) throw e;
      yield { t: "status", text: "Retrying…" };
      continue;
    }

    if (text.trim()) { reply = text.trim(); yield { t: "text", text: reply }; }
    if (msg.stop_reason === "refusal") { yield { t: "error", message: "The assistant can't help with that request." }; return; }
    if (msg.stop_reason === "max_tokens") { yield { t: "error", message: "That was too much for one go — try asking for part of it." }; return; }
    messages.push({ role: "assistant", content: msg.content });
    if (msg.stop_reason === "pause_turn") continue;
    if (msg.stop_reason !== "tool_use") break;

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const block of msg.content) {
      if (block.type !== "tool_use") continue;
      yield { t: "status", text: describeTool(block.name, block.input) };
      try {
        results.push({ type: "tool_result", tool_use_id: block.id, content: runTool(ctx, block.name, block.input) });
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        results.push({ type: "tool_result", tool_use_id: block.id, content: e.message, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
    if (step === MAX_STEPS - 1) reply ||= "I stopped after many steps; here is what I have so far.";
  }
  yield { t: "done", reply: reply || "Done.", design: ctx.changed ? ctx.design : null };
}

// ---------------------------------------------------------------- price assistant

export interface PriceChange { menuId: string; storeId: string; key: string; price: string }

const PRICE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "changes"],
  properties: {
    summary: { type: "string", description: "One or two sentences describing the changes, or why none were made" },
    changes: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["menuId", "storeId", "key", "price"],
        properties: {
          menuId: { type: "string" },
          storeId: { type: "string", description: "Store id for that store's own price; empty string for the menu's price" },
          key: { type: "string" },
          price: { type: "string", description: "New price in the same style as the current one; empty string clears a store's own price" },
        },
      },
    },
  },
};

const PRICE_SYSTEM = `You maintain menu prices for a restaurant/café brand with one or more stores. You get the brand's price book and an instruction from the owner, and you answer with the exact price changes to make. The owner reviews them before anything is saved.

The price book lists each menu, the stores, and every item as "key = menu price", followed by any store's own price as [Store name: price]. A franchise-wide menu shows on every store's TVs; a store can have its own price for an item, which then replaces the menu price on that store's TVs. A store-only menu belongs to one store and has no store prices.

Rules:
- "Change the price" with no store named means the menu price (storeId ""). Naming a store means that store's own price on franchise-wide menus, or the menu price if the menu belongs only to that store.
- Use keys exactly as given. Keep each price's existing format (decimals, currency sign).
- For relative changes ("raise lattes 25¢", "+5%") compute from the price that store currently shows. Round sensibly (cents; for % increases, to the nearest 0.05 unless the board uses whole numbers).
- Only change what was asked. If the instruction is unclear or matches nothing, make no changes and say so in summary.
- Stores marked (read-only menu price) cannot change that menu's price, only their own store price.`;

export async function runPriceAgent(opts: { book: string; instruction: string }): Promise<{ summary: string; changes: PriceChange[] }> {
  const msg = await aiClient().beta.messages.create({
    model: MODEL(), max_tokens: 16_000, ...fallback(),
    thinking: { type: "adaptive" }, output_config: { effort: EFFORT(), format: { type: "json_schema", schema: PRICE_SCHEMA } },
    system: PRICE_SYSTEM,
    messages: [{ role: "user", content: `<price_book>\n${opts.book}\n</price_book>\n\n${opts.instruction}` }],
  });
  if (msg.stop_reason === "refusal") return { summary: "The assistant can't help with that request.", changes: [] };
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return JSON.parse(text);
  } catch {
    return { summary: "The assistant's answer was cut off — try a smaller change.", changes: [] };
  }
}
