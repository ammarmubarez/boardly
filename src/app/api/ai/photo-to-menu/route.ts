import { route, json, body, str } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, assertOrgAccess, getLocationFor, HttpError } from "@/lib/auth";
import { aiFor } from "@/lib/ai-config";
import { assertCredit } from "@/lib/ai-credits";
import { CANVAS_H, CANVAS_W, type Design, type El, type MenuEl, type TableEl } from "@/lib/design";
import { logActivity } from "@/lib/activity";

interface ExtractedSection {
  title: string;
  sizes?: string[];
  items: { name: string; note?: string; prices: string[] }[];
}

const PROMPT = `You are reading a photo of a café, pizzeria, or restaurant menu (paper menu, whiteboard, or existing board).
Extract EVERY category, item, optional short description, size columns (if multiple sizes exist), and prices.
Return ONLY valid JSON matching this exact shape (no markdown fences):
{
  "menuName": "string",
  "bg": "#141414",
  "accent": "#e5b869",
  "sections": [
    {
      "title": "Category Name",
      "sizes": ["12 oz", "16 oz"],
      "items": [
        { "name": "Item Name", "note": "optional short note", "prices": ["$4.50", "$5.25"] }
      ]
    }
  ]
}
If a category has only a single price per item, omit "sizes" (or use []) and put a 1-element "prices" array.`;

function buildDesignFromSections(sections: ExtractedSection[], bg = "#141414", accent = "#e5b869"): Design {
  const cols = Math.min(3, Math.max(1, sections.length));
  const pad = 56;
  const gap = 42;
  const colW = Math.floor((CANVAS_W - pad * 2 - gap * (cols - 1)) / cols);
  const elements: El[] = [];
  const colY = new Array<number>(cols).fill(pad);

  sections.forEach((sec, idx) => {
    const col = idx % cols;
    const x = pad + col * (colW + gap);
    const y = colY[col];
    const sizes = (sec.sizes ?? []).filter(Boolean);
    if (sizes.length > 1) {
      const rows = sec.items.map((it, ri) => ({
        id: `r_${idx}_${ri}`,
        name: it.name,
        ...(it.note ? { note: it.note } : {}),
        prices: sizes.map((_, si) => it.prices?.[si] ?? ""),
      }));
      const h = Math.min(CANVAS_H - pad - y, 70 + rows.length * 46);
      const el: TableEl = {
        id: `sec_${idx}`,
        type: "table",
        x, y, w: colW, h: Math.max(160, h),
        title: sec.title,
        columns: sizes.map((label, ci) => ({ id: `c_${ci}`, label })),
        rows,
        fontFamily: "'Glacial Indifference', Helvetica, Arial, sans-serif",
        titleSize: 34,
        itemSize: 25,
        titleColor: accent,
        headerColor: "#a8a29e",
        color: "#f5f5f4",
        priceColor: "#ffffff",
        colWidth: 96,
        uppercase: false,
        titleGlow: "",
      };
      elements.push(el);
      colY[col] += el.h + 36;
    } else {
      const items = sec.items.map((it, ri) => ({
        id: `i_${idx}_${ri}`,
        name: it.name,
        price: it.prices?.[0] ?? "",
        ...(it.note ? { description: it.note } : {}),
      }));
      const h = Math.min(CANVAS_H - pad - y, 64 + items.length * 52);
      const el: MenuEl = {
        id: `sec_${idx}`,
        type: "menu",
        x, y, w: colW, h: Math.max(160, h),
        title: sec.title,
        items,
        fontFamily: "'Glacial Indifference', Helvetica, Arial, sans-serif",
        titleSize: 34,
        itemSize: 25,
        titleColor: accent,
        color: "#f5f5f4",
        priceColor: "#ffffff",
      };
      elements.push(el);
      colY[col] += el.h + 36;
    }
  });

  return {
    slides: [{ id: "s1", background: bg, duration: 15, elements }],
  };
}

/**
 * POST /api/ai/photo-to-menu — AI Photo-to-Menu Importer (#23).
 * Takes a base64 photo (data URL or raw base64 + mime) of a paper menu or whiteboard,
 * extracts sections/items/prices using the store's/franchise's configured vision AI,
 * and creates a ready-to-edit Boardly menu.
 */
export const POST = route(async (req) => {
  const u = await apiUser();
  const b = await body(req);
  const orgId = u.role === "platform_admin" ? str(b.orgId, "orgId") : u.org_id!;
  await assertOrgAccess(u, orgId);
  let locationId: string | null = u.role === "location_manager" ? u.location_id : (b.locationId ? String(b.locationId) : null);
  if (locationId) {
    const loc = await getLocationFor(u, locationId);
    locationId = loc.id;
  }

  const rawImage = str(b.image, "image", 12_000_000);
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(rawImage);
  const mime = match ? match[1] : (typeof b.mime === "string" && /^image\/(jpeg|png|webp)$/.test(b.mime) ? b.mime : "image/jpeg");
  const base64 = match ? match[2] : rawImage;

  const cfg = await aiFor(orgId, locationId);
  if (!cfg) throw new HttpError(400, "Set up an AI key in Settings before using Photo-to-Menu.");
  await assertCredit(cfg, orgId, locationId);

  let text = "";
  if (cfg.provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": cfg.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 4096,
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: mime, data: base64 } }, { type: "text", text: PROMPT }] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, d?.error?.message || "AI vision request failed");
    text = d?.content?.find((c: any) => c.type === "text")?.text ?? "";
  } else if (cfg.provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 4096,
        messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } }] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, d?.error?.message || "AI vision request failed");
    text = d?.choices?.[0]?.message?.content ?? "";
  } else {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: mime, data: base64 } }, { text: PROMPT }] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, d?.error?.message || "AI vision request failed");
    text = d?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
  }

  const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  let parsed: { menuName?: string; bg?: string; accent?: string; sections?: ExtractedSection[] };
  try { parsed = JSON.parse(cleaned); } catch { throw new HttpError(422, "Could not parse menu items from that photo. Try a clearer, well-lit shot."); }
  const sections = Array.isArray(parsed.sections) ? parsed.sections.filter((s) => s?.title && Array.isArray(s.items) && s.items.length > 0) : [];
  if (!sections.length) throw new HttpError(422, "No menu items were detected in that photo.");

  const name = (typeof b.name === "string" && b.name.trim()) || parsed.menuName?.trim() || "Imported Menu";
  const design = buildDesignFromSections(sections, parsed.bg || "#141414", parsed.accent || "#e5b869");
  const created = await q1<{ id: string; name: string; version: number }>(
    "insert into menus (org_id, location_id, name, design) values ($1, $2, $3, $4) returning id, name, version",
    [orgId, locationId, name.slice(0, 120), JSON.stringify(design)],
  );
  if (!created) throw new HttpError(500, "Failed to save imported menu");
  await logActivity(u, {
    orgId,
    locationId,
    action: "menu.create",
    targetId: created.id,
    targetName: created.name,
    summary: `imported “${created.name}” from a menu photo (${sections.reduce((n, s) => n + s.items.length, 0)} items)`,
  });
  return json({ id: created.id, name: created.name, sections: sections.length, items: sections.reduce((n, s) => n + s.items.length, 0) }, 201);
});
