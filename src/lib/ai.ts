import { canvasOf, EFFECTS, FONTS, type Design } from "./design";
import { ToolError, describeTool, priceList, registerCategories, runTool, type ToolContext } from "./ai-tools";
import type { MenuRegister } from "./menu-register";
import { plain } from "./row-ids";
import { SECTION_LOOKS } from "./section-looks";
import { AiHttpError, PROVIDER_NAME, aiErrorMessage, askJson, openSession, rateLimitWait, serverHiccup, type AiConfig, type ToolDef, type ToolResult } from "./ai-providers";
import { LOOKS } from "./looks";

/**
 * The design and price assistants. Each franchise can use its own Claude, OpenAI or Gemini key (src/lib/ai-config.ts);
 * the provider details live in src/lib/ai-providers.ts. Server-only: keys never reach the browser.
 */

// ---------------------------------------------------------------- design assistant

const SYSTEM = `You are the design assistant inside Boardly, a service that runs digital menu boards on TVs in restaurants and cafés. You help the store owner build, restyle and maintain their menu board by editing its design with your tools. Every store's board should look like that brand, never like a generic template.

# The board
A menu is a list of slides that rotate on the TV. Every slide is a 1920x1080 canvas; elements are absolutely positioned boxes (x, y, w, h in canvas pixels, origin top-left). Elements later in a slide's list draw on top.

Element types (fields besides id/type/x/y/w/h):
- text: text ("\\n" for line breaks), fontSize, fontWeight (400|700|900), fontFamily (CSS font-family), color, align (left|center|right), shine? {color, sweep, pause} (a band of light that crosses it in \`sweep\` seconds, then waits \`pause\` seconds; e.g. sweep 3, pause 4).
- shape: fill (CSS color or gradient), radius, opacity (0-1).
- image / video: assetId (only ids from <uploads>), fit (contain|cover), radius (image only), opacity? (image only, 0-1: e.g. 0.25 for a picture set faintly behind the prices), shine? (image only; masked to the artwork, good for logos).
- table: a price table with size columns — title, columns [{label, group?, dx?}] (group labels like "HOT"/"ICED" span consecutive columns), rows [{name, note?, prices: string[] one per column, "" for none}], fontFamily, titleSize, itemSize, colWidth (width of each price column), gap?, rowHeight? (px per row), noteSize? (font size of row notes), uppercase, titleColor, titleGlow ("" for none), titleBg? (solid badge behind the title, like a shop sign), titleLetters? ("outline" | "engraved": hollow title letters, engraved adds fine diagonal lines), headerColor, color, priceColor, titleFont? (the title's own font-family), rowLine? (colour of a thin line under each item), panel? {fill, pad, radius?, border?, borderWidth?, dashed?} (a box behind the section, reaching pad px past it). Its height is computed from the content; set w, x, y. dress, group and takes are Boardly's own marks: leave them.
- Fonts that every TV has (use these fontFamily values): ${FONTS.map((f) => `${f.label}: ${f.value}`).join("; ")}.
- menu: a price list "Name ...... $4.50" — title, items [{name, price, description?}], fontFamily, titleSize, itemSize, titleColor, color, priceColor.
- html: a free-form board for anything the blocks above can't do — html (HTML + inline <style>), prices [{id, category, name, size?, price}]. Show each price with {{price:ID}}, and use {{asset:ASSET_ID}} as the src of an uploaded image. The html is laid out in a w x h box (usually the whole 1920x1080 slide). No scripts or event handlers (they are stripped/refused); CSS animations, gradients, grid, flexbox, SVG and Google Fonts via @import all work. Never type a price directly into html: every price must be a slot, so the owner can change it on the Prices page and per store.

# Prices
<prices> lists every price on the board as "category|item|size = price". Change prices with set_prices using those keys exactly; keep the store's existing format (e.g. "4.5" vs "$4.50"). Never change, invent or drop a price unless asked. If the owner asks for a new board or a redesign, carry every existing item and price over.

# The store's register
When the store has Clover or Square connected, <register> lists its categories. When the owner asks for items by category or by name ("add our specialty drinks"), use add_register_section: it puts the real items on the board, and each price then follows the register by itself. Never type a register item's name or price by hand into a table, and never make up items: if what they ask for isn't in <register>, say so. It leaves out items that are on the menu already, unless they are asked for by name. "To match the rest" is design "match"; for a named style use the nearest design (e.g. "cursive"), and for "cursive but matching" add it with "match" and then set only its titleFont. Never put a box (panel) behind a section unless the owner asks for one: the menu has its own background. Afterwards the section is an ordinary table: move, resize or restyle it like any other. Without <register>, the store has no register connected (Settings › Point of sale); say so if they ask for it.

# Designing for a TV across the room
- Item names and prices at least 24px (prefer 28-40), titles larger; strong contrast; keep 40px clear of the edges.
- No blur: avoid glows, text-shadows and blurred backgrounds behind text — they look soft on TVs. Prefer solid colour, badges, rules and spacing for emphasis.
- Align columns of prices; group items into clear sections; leave breathing room.
- Everything must fit: the TV squeezes a name, note or title that is wider than its space (and shrinks text that overflows its box), so when the owner says something doesn't fit, is cut off, overlaps the prices or asks to "scale to fit", give it real room: widen the table (w) or the name column (smaller colWidth, dx nearer 0 — a negative dx pulls a price column into the names), lower itemSize/noteSize, shorten line spacing, or move neighbours apart. Then call fit_to_slide. In a note, a line break is a real newline character in the string (JSON "\\n"), never a backslash followed by n.
- Prefer table/menu elements for prices because they stay editable in the visual editor. Use an html board when the owner wants a look those blocks can't produce (custom layouts, decorative type, illustration, animation), and then make it genuinely distinctive and on-brand.

# Pictures the owner attaches
First decide what the picture is, from it and from what the owner wrote:
- A menu (a photo of a board, a printed menu, a screenshot): transcribe every section, item, size and price exactly as shown, and rebuild the layout, colours and type style as closely as you can (tables/menus where they fit, an html board for unusual layouts). Mark anything unreadable with "?" and mention it.
- Anything else (a product photo, a cup, a logo, packaging, a poster, a style they like): it's a reference. Take its colours, type, mood and motifs into the design, or draw what it shows (e.g. an SVG line sketch inside an html board) when they ask for that. Never invent menu items or prices from it.
The picture attached to the latest message is listed in <uploads> with the id "attached": use that id like any upload (an image element's assetId, or {{asset:attached}} in an html board) to put the picture itself on the board; it is saved to the owner's uploads when you do. Pictures from earlier messages can't be placed this way.

# How to work
Act; don't ask for confirmation unless the request is genuinely ambiguous. <design> already holds every slide and element with its id, so you rarely need get_slide. Work in as few turns as you can: every turn re-sends the whole board, so send all the tool calls a change needs together in one turn (they run in order) — e.g. recolouring six sections is six update_element calls in the same turn, not six turns; a theme or colour scheme for the whole board is one restyle_board call — then check and finish. When done, always reply in one to three plain sentences saying what you changed (and anything you couldn't do); never just "Done". When the owner asks for ideas or suggestions, answer with a short numbered list of options (font, capitals, colour, badge…) in words and change nothing until they pick one. Your edits appear in the editor as one change the owner can undo; nothing is saved until they press Save.`;

const slideProp = { type: "integer", description: "Slide number, starting at 0" } as const;
const TOOLS: ToolDef[] = [
  { name: "get_slide", description: "Return one slide's full JSON (background, duration, elements).",
    parameters: { type: "object", properties: { slide: slideProp }, required: ["slide"] } },
  { name: "update_element", description: "Change fields of an existing element, e.g. {x, y, fontSize, color} or a table's rows. Fields you don't pass stay as they are. Arrays (rows, items, columns, prices) are replaced whole.",
    parameters: { type: "object", properties: { slide: slideProp, id: { type: "string" }, changes: { type: "object", description: "Fields to set" } }, required: ["slide", "id", "changes"] } },
  { name: "add_element", description: "Add an element to a slide (on top of the others). Give type, x, y, w, h and that type's fields; missing fields get sensible defaults. Returns the new id.",
    parameters: { type: "object", properties: { slide: slideProp, element: { type: "object", description: "The element, without id" } }, required: ["slide", "element"] } },
  { name: "delete_element", description: "Remove an element from a slide.",
    parameters: { type: "object", properties: { slide: slideProp, id: { type: "string" } }, required: ["slide", "id"] } },
  { name: "reorder_element", description: "Move an element in front of or behind everything else on its slide.",
    parameters: { type: "object", properties: { slide: slideProp, id: { type: "string" }, to: { type: "string", enum: ["front", "back"] } }, required: ["slide", "id", "to"] } },
  { name: "set_slide", description: "Change a slide's background (CSS colour or gradient), seconds on screen, and/or its moving backdrop behind everything, set with `sparkles`: {type, color, highlight, strength 0.1-1} where type is 'sparkles' (twinkling dust drifting in waves), 'snow' (winter), 'leaves' (fall; color and highlight are two leaf colours), 'petals' (spring blossom), 'sun' (summer: warm glints rising), 'lanterns' (Ramadan: glowing lanterns hanging along the top under stars; color = glow, highlight = metal) or 'crescent' (Ramadan/Eid: a crescent moon and twinkling stars; color = stars, highlight = moon); keep strength at or under 0.7 behind prices. {off: true} removes it. To re-theme the whole board use restyle_board instead.",
    parameters: { type: "object", properties: { slide: slideProp, background: { type: "string" }, duration: { type: "number" },
      sparkles: { type: "object", properties: { off: { type: "boolean" }, type: { type: "string", enum: [...EFFECTS] }, color: { type: "string" }, highlight: { type: "string" }, strength: { type: "number" } } } }, required: ["slide"] } },
  { name: "restyle_board", description: `Re-theme the whole board in ONE call: sets every slide's background and moving backdrop, and recolours every table and price list (titles, headers, items, prices), text and divider line. Use this first for any theme, season, holiday or colour-scheme request (Ramadan, Eid, Christmas, fall, "make it blue"…) instead of many update_element calls; then fix only what it can't reach (html boards, a single odd element). Either pick a ready look by id: ${LOOKS.map((l) => `${l.id} (${l.name})`).join(", ")}; or give your own colours (anything left out comes from the look, if one is given). sparkles is the backdrop, as in set_slide. titleBadge is a solid sign behind each table title ("" for none). panel (light backgrounds only) refills big shapes so dark text stays readable. Leave slides out to restyle every slide.`,
    parameters: { type: "object", properties: {
      look: { type: "string", enum: LOOKS.map((l) => l.id) }, background: { type: "string", description: "CSS colour or gradient" },
      sparkles: { type: "object", properties: { off: { type: "boolean" }, type: { type: "string", enum: [...EFFECTS] }, color: { type: "string" }, highlight: { type: "string" }, strength: { type: "number" } } },
      title: { type: "string" }, header: { type: "string" }, text: { type: "string" }, price: { type: "string" }, rule: { type: "string" },
      titleBadge: { type: "string" }, shine: { type: "string" }, panel: { type: "string" },
      slides: { type: "array", items: { type: "integer" }, description: "Only these slides (numbers from 0)" } }, required: [] } },
  { name: "style_titles", description: `Restyle every category title (the headings of tables and price lists, e.g. "HOT COFFEE") in ONE call. Use it whenever the owner asks to change the category text, headings or section titles. Fields you leave out stay as they are. font: one of ${FONTS.map((f) => f.label).join(", ")} (the title's own font; the items keep theirs). uppercase: all capitals. letters: 'plain', 'outline' (hollow) or 'engraved' (etched). titleSize in px. color: the title colour. badge: a solid sign colour behind each title ("" removes it). glow: a glow colour ("" removes it). Leave slides out for every slide.`,
    parameters: { type: "object", properties: {
      font: { type: "string", enum: FONTS.map((f) => f.label) }, uppercase: { type: "boolean" }, letters: { type: "string", enum: ["plain", "outline", "engraved"] },
      titleSize: { type: "number" }, color: { type: "string" }, badge: { type: "string" }, glow: { type: "string" },
      slides: { type: "array", items: { type: "integer" }, description: "Only these slides (numbers from 0)" } }, required: [] } },
  { name: "add_slide", description: "Add an empty slide at the end. Returns its number.",
    parameters: { type: "object", properties: { background: { type: "string" }, duration: { type: "number" } }, required: [] } },
  { name: "delete_slide", description: "Delete a slide.",
    parameters: { type: "object", properties: { slide: slideProp }, required: ["slide"] } },
  { name: "fit_to_slide", description: "Make everything fit on the TV: turns a typed \\n into real line breaks, matches table heights to their content, and moves (or shrinks) text, price lists, tables and custom boards that run off the 1920x1080 slide back inside it. Leave slide out to fit every slide. Use it when the owner asks to fit, scale to fit or stop things being cut off, and after big layout changes.",
    parameters: { type: "object", properties: { slide: slideProp }, required: [] } },
  { name: "list_register_items", description: "The items and prices of one category in the store's Clover or Square (see <register>). Only needed to choose some of them: add_register_section takes a whole category without it.",
    parameters: { type: "object", properties: { category: { type: "string" } }, required: ["category"] } },
  { name: "add_register_section", description: `Add a section with items from the store's Clover or Square, at their real prices, each linked so it changes when the register does. Without x and y it goes in a free place (or on a new slide when there's no room). design: 'match' (default: copies the rest of the menu) or ${SECTION_LOOKS.map((l) => `'${l.id}' (${l.note})`).join(", ")}. items: only these, by name; left out: every item of the category that isn't on the menu yet. takes_new (default true): items added to that category later join the section by themselves. Returns the new elements' ids and boxes.`,
    parameters: { type: "object", properties: { slide: slideProp, category: { type: "string" }, items: { type: "array", items: { type: "string" } }, title: { type: "string", description: "The category's name when left out" },
      design: { type: "string", enum: ["match", ...SECTION_LOOKS.map((l) => l.id)] }, x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, include_existing: { type: "boolean" }, takes_new: { type: "boolean" } }, required: ["slide", "category"] } },
  { name: "restyle_section", description: "Put one of the designs of add_register_section on a section (table or menu element) that is on the board: its letters, box and lines, in colours that suit the board. Its items and prices stay.",
    parameters: { type: "object", properties: { slide: slideProp, id: { type: "string" }, design: { type: "string", enum: ["match", ...SECTION_LOOKS.map((l) => l.id)] } }, required: ["slide", "id", "design"] } },
  { name: "set_prices", description: "Change prices anywhere on the board by key from <prices>. Every place the item appears changes.",
    parameters: { type: "object", properties: { changes: { type: "array", items: { type: "object", properties: { key: { type: "string" }, price: { type: "string" } }, required: ["key", "price"] } } }, required: ["changes"] } },
];

export interface ChatTurn { role: "user" | "assistant"; text: string; image?: { mediaType: string; data: string } }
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
export async function* runDesignAgent(cfg: AiConfig, opts: {
  design: Design; history: ChatTurn[]; request: string; image?: { mediaType: string; data: string };
  menuName: string; uploads: { id: string; filename: string; mime: string }[];
  register?: MenuRegister | null; tones?: ToolContext["tones"];
}): AsyncGenerator<AgentEvent> {
  const ctx: ToolContext = { design: JSON.parse(JSON.stringify(opts.design)), assetIds: new Set(opts.uploads.map((u) => u.id)), changed: false, register: opts.register, tones: opts.tones };
  const context = [
    `<menu_name>${opts.menuName}</menu_name>`,
    canvasNote(ctx.design),
    `<design>${JSON.stringify(plain(ctx.design))}</design>`,
    `<prices>\n${priceList(ctx.design) || "(none yet)"}\n</prices>`,
    `<uploads>\n${opts.uploads.map((u) => `${u.id}  ${u.mime}  ${u.filename}`).join("\n") || "(none)"}\n</uploads>`,
    ...(opts.register ? [`<register name="${opts.register.provider}" store="${opts.register.store.name}">\n${registerCategories(opts.register).map((c) => { const on = c.dishes.filter((x) => x.on).length; return `${c.name}: ${c.dishes.length} item(s)${on ? `, ${on} on this menu` : ""}`; }).join("\n")}\n</register>`] : []),
  ].join("\n");

  const session = openSession(cfg, SYSTEM, TOOLS);
  // earlier turns of this chat, as plain text (the design in the last message is always the current one)
  const history = opts.history.slice(-12);
  if (history[0]?.role === "assistant") history.shift();
  for (const h of history) session.addTurn(h.role, h.text, h.role === "user" ? h.image : undefined);
  session.addTurn("user", `${context}\n\n${opts.request}`, opts.image);

  let reply = "";
  let waited = 0; // seconds spent waiting for the provider's per-minute limit in this request
  let hiccups = 0; // the provider's own passing errors (500/503) asked again in this request
  for (let step = 0; step < MAX_STEPS; step++) {
    let r;
    for (;;) {
      try { r = await session.step(); break; } catch (e) {
        // asked to slow down: wait it out and carry on (up to ~3 minutes in all), saying so, instead of failing
        const wait = rateLimitWait(e);
        const hiccup = e instanceof AiHttpError && serverHiccup(e.status);
        if (wait === null || waited + wait > 200 || (hiccup && ++hiccups > 3)) {
          // keep what's been done so far (the owner can undo it as one change) rather than throwing it away
          if (!ctx.changed) throw e;
          yield { t: "done", reply: `${reply ? reply + " " : ""}I made part of the change, then ${aiErrorMessage(e, cfg)}`, design: ctx.design };
          return;
        }
        waited += wait;
        for (let left = Math.ceil(wait); left > 0; left -= 5) {
          yield { t: "status", text: hiccup ? `${PROVIDER_NAME[cfg.provider]} had a hiccup. Trying again in ${left} s…`
            : `${PROVIDER_NAME[cfg.provider]} asked Boardly to slow down for a moment. Carrying on in ${left} s…` };
          await new Promise((res) => setTimeout(res, Math.min(5, left) * 1000));
        }
        yield { t: "status", text: "Carrying on…" };
      }
    }
    if (r.stop === "refusal") { yield { t: "error", message: "The assistant can't help with that request." }; return; }
    if (r.stop === "max_tokens") { yield { t: "error", message: "That was too much for one go — try asking for part of it." }; return; }
    if (r.text) { reply = r.text; yield { t: "text", text: reply }; }
    if (r.stop !== "tools") break;

    const results: ToolResult[] = [];
    for (const c of r.calls) {
      yield { t: "status", text: describeTool(c.name, c.input) };
      try {
        if (c.input?.__invalid !== undefined) throw new ToolError("the arguments weren't valid JSON; send them again");
        results.push({ id: c.id, name: c.name, content: runTool(ctx, c.name, c.input) });
      } catch (e) {
        if (!(e instanceof ToolError)) throw e;
        results.push({ id: c.id, name: c.name, content: e.message, isError: true });
      }
    }
    session.addResults(results);
    if (step === MAX_STEPS - 1) reply ||= "I stopped after many steps; here is what I have so far.";
  }
  // never a bare "Done." when nothing happened: say so, so the owner can ask again
  yield { t: "done", reply: reply || (ctx.changed ? "Done: the changes are on the board." : `${PROVIDER_NAME[cfg.provider]} didn't answer that one, so nothing changed. Try asking again, maybe in other words.`),
    design: ctx.changed ? ctx.design : null };
}

// ---------------------------------------------------------------- price assistant

export interface PriceChange { storeId: string; key: string; price: string }

const PRICE_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "changes"],
  properties: {
    summary: { type: "string", description: "One or two sentences describing the changes, or why none were made" },
    changes: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["storeId", "key", "price"],
        properties: {
          storeId: { type: "string", description: "Store id for that store's own price; empty string for the price every store charges" },
          key: { type: "string" },
          price: { type: "string", description: "New price in the same style as the current one; empty string puts a store back to the price every store charges" },
        },
      },
    },
  },
};

const PRICE_SYSTEM = `You maintain menu prices for a restaurant/café brand with one or more stores. You get the brand's price book and an instruction from the owner, and you answer with the exact price changes to make. The owner reviews them before anything is saved.

The price book lists the stores and every item once, by section, as "key = price", followed by any store that charges something else as [Store name: price]. An item marked (only at …) is only on those stores' menus.

Rules:
- "Change the price" with no store named means the price every store charges (storeId ""). Stores listed with their own price keep it, so when the owner clearly means those too ("at every store, whatever they charge"), change them as well. Naming a store means that store's own price (its storeId).
- Use keys exactly as given. Keep each price's existing format (decimals, currency sign).
- For relative changes ("raise lattes 25¢", "+5%") compute from the price that store currently shows. Round sensibly (cents; for % increases, to the nearest 0.05 unless the board uses whole numbers).
- Only change what was asked. If the instruction is unclear or matches nothing, make no changes and say so in summary.`;

export async function runPriceAgent(cfg: AiConfig, opts: { book: string; instruction: string }): Promise<{ summary: string; changes: PriceChange[] }> {
  const text = await askJson(cfg, PRICE_SYSTEM, `<price_book>\n${opts.book}\n</price_book>\n\n${opts.instruction}`, PRICE_SCHEMA);
  if (text === null) return { summary: "The assistant can't help with that request.", changes: [] };
  try {
    const r = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
    return { summary: String(r.summary ?? ""), changes: Array.isArray(r.changes) ? r.changes : [] };
  } catch {
    return { summary: "The assistant's answer was cut off — try a smaller change.", changes: [] };
  }
}

/** The menu's canvas, when it isn't the usual one landscape TV (portrait, or spread over several TVs). */
function canvasNote(d: Design) {
  const c = canvasOf(d);
  if (c.across === 1 && c.orientation === "landscape") return "<canvas>1920x1080, one landscape TV</canvas>";
  return `<canvas>This menu's slides are ${c.w}x${c.h}, not 1920x1080: ${c.across > 1
    ? `${c.across} ${c.orientation} TVs side by side, each showing a ${c.tvW}x${c.tvH} part (x from 0 to ${c.tvW}, ${c.tvW} to ${c.tvW * 2}${c.across > 2 ? ", …" : ""}). Keep text and prices from straddling the gap between two TVs.`
    : "one TV turned on its side (portrait)."} Lay everything out on this canvas.</canvas>`;
}
