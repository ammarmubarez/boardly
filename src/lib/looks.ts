import { uid, type Design, type El, type Slide, type SlideEffect } from "./design";

/**
 * Looks: one-click colour schemes for a whole board. A look recolours what makes up a menu board (background,
 * moving backdrop, price tables and lists, text, thin divider lines, the logo's shine) and leaves layout, photos,
 * custom HTML boards and every price alone. The editor shows each one on the board itself before you pick it.
 *
 * The first ones are the Mokafé looks tried while designing its board; the rest are starting points for other brands.
 */
export interface Look {
  id: string;
  name: string;
  note: string;
  background: string;
  effect?: SlideEffect;
  title: string;
  /** solid badge behind table titles, like a shop sign ("" for none) */
  titleBg: string;
  header: string;
  text: string;
  price: string;
  /** thin divider lines */
  rule: string;
  /** colour of the band that sweeps across a logo with shine */
  shine: string;
}

const SIGN = "linear-gradient(160deg, #1f5a33 0%, #123820 100%)";

export const LOOKS: Look[] = [
  { id: "sign-sparkle", name: "Sign green · sparkles", note: "Mokafé's sign: forest green, white letters, green dust drifting behind",
    background: SIGN, effect: { type: "sparkles", color: "#6fc48a", highlight: "#f2fff5", strength: 0.7 },
    title: "#ffffff", titleBg: "", header: "#d5e3d6", text: "#f4f1e6", price: "#ffffff", rule: "#6f9a7c", shine: "#ffffff" },
  { id: "sign", name: "Sign green", note: "The same sign green, perfectly still",
    background: SIGN, title: "#ffffff", titleBg: "", header: "#d5e3d6", text: "#f4f1e6", price: "#ffffff", rule: "#6f9a7c", shine: "#ffffff" },
  { id: "forest-sparkle", name: "Deep forest · sparkles", note: "A darker green that deepens to the corner; the sparkles show more",
    background: "linear-gradient(165deg, #1c5230 0%, #0f2f1b 100%)", effect: { type: "sparkles", color: "#5fb37a", highlight: "#eafff0", strength: 0.8 },
    title: "#ffffff", titleBg: "", header: "#cfe0d1", text: "#f4f1e6", price: "#ffffff", rule: "#5f8a6c", shine: "#ffffff" },
  { id: "night-badges", name: "Night green · sign badges", note: "Near-black green board; each title is a little green sign",
    background: "#08130c", effect: { type: "sparkles", color: "#2f8f52", highlight: "#bfe8c9", strength: 0.6 },
    title: "#f4f1e6", titleBg: "#1f5a33", header: "#f1ede2", text: "#f1ede2", price: "#f1ede2", rule: "#3c5a45", shine: "#6fc48a" },
  { id: "night-sage", name: "Night green · sage titles", note: "Near-black green with soft sage-green titles",
    background: "#08130c", effect: { type: "sparkles", color: "#2f8f52", highlight: "#bfe8c9", strength: 0.6 },
    title: "#a9d3a4", titleBg: "", header: "#c9d6c9", text: "#f1ede2", price: "#f1ede2", rule: "#3c5a45", shine: "#a9d3a4" },
  { id: "navy-badges", name: "Navy · green badges", note: "Navy board with green sign badges on the titles",
    background: "#060c18", title: "#f4f1e6", titleBg: "#1f5a33", header: "#e0e8f8", text: "#e0e8f8", price: "#e0e8f8", rule: "#c4cad5", shine: "#4f9a66" },
  { id: "navy", name: "Classic navy", note: "Navy with blue titles, like the board as first installed",
    background: "#060c18", title: "#6f93e6", titleBg: "", header: "#e0e8f8", text: "#e0e8f8", price: "#e0e8f8", rule: "#c4cad5", shine: "#9fb8f0" },
  { id: "gold-sparkle", name: "Black & gold · sparkles", note: "Warm black with gold titles and gold dust, after thobewear.com",
    background: "linear-gradient(160deg, #1a150d 0%, #0b0906 100%)", effect: { type: "sparkles", color: "#8a6f33", highlight: "#f2dca0", strength: 0.7 },
    title: "#f2dca0", titleBg: "", header: "#d9ccaa", text: "#f3eee2", price: "#f2dca0", rule: "#5a4a2a", shine: "#f2dca0" },
  { id: "espresso", name: "Espresso & cream", note: "Coffee-house brown with caramel titles",
    background: "#2b1d14", title: "#e9b872", titleBg: "", header: "#d8b98a", text: "#f4e3c1", price: "#e9b872", rule: "#6b4a33", shine: "#e9b872" },
  { id: "chalk", name: "Chalkboard", note: "Slate with warm yellow titles, easy to read from the door",
    background: "#23272a", title: "#ffd166", titleBg: "", header: "#c9cdd1", text: "#f5f5f0", price: "#ffd166", rule: "#555b60", shine: "#ffd166" },
  { id: "berry", name: "Berry night", note: "Deep plum with pink titles, for juice and dessert bars",
    background: "linear-gradient(160deg, #3a1340 0%, #1a0820 100%)", effect: { type: "sparkles", color: "#b04a9a", highlight: "#ffd6f2", strength: 0.6 },
    title: "#ff9fd8", titleBg: "", header: "#e6c9e0", text: "#fbeaf6", price: "#ffffff", rule: "#6d3a6a", shine: "#ff9fd8" },
];

const thin = (e: El) => e.type === "shape" && (e.w <= 8 || e.h <= 8);

function recolor(e: El, l: Look): El {
  switch (e.type) {
    case "table":
      return { ...e, titleColor: l.title, titleBg: l.titleBg, titleGlow: "", headerColor: l.header, color: l.text, priceColor: l.price };
    case "menu":
      return { ...e, titleColor: l.title, color: l.text, priceColor: l.price };
    case "text":
      // big text reads as a heading
      return { ...e, color: e.fontSize >= 60 ? l.title : l.text, ...(e.shine ? { shine: { ...e.shine, color: l.shine } } : {}) };
    case "shape":
      return thin(e) ? { ...e, fill: l.rule } : e;
    case "image":
      return e.shine ? { ...e, shine: { ...e.shine, color: l.shine } } : e;
    default:
      return e;
  }
}

export function applyLookToSlide(s: Slide, l: Look): Slide {
  const { effect: _old, ...rest } = s;
  return { ...rest, background: l.background, ...(l.effect ? { effect: { ...l.effect } } : {}), elements: s.elements.map((e) => recolor(e, l)) };
}

export const applyLook = (d: Design, l: Look): Design => ({ ...d, slides: d.slides.map((s) => applyLookToSlide(s, l)) });

/** The look a slide is wearing, if it matches one. */
export const currentLook = (s: Slide) => LOOKS.find((l) => l.background === s.background && (l.effect?.color ?? "") === (s.effect?.color ?? ""));

// ---------------------------------------------------------------- matching another menu's style

type TableStyle = Pick<Extract<El, { type: "table" }>, "fontFamily" | "titleColor" | "titleGlow" | "headerColor" | "color" | "priceColor" | "uppercase">
  & { titleBg?: string; titleLetters?: "outline" | "engraved" };

/** The table style most of a board's rows wear (a board can have one odd section, e.g. Mokafé's peach seasonal drinks). */
function mainTableStyle(d: Design): TableStyle | null {
  const count = new Map<string, { style: TableStyle; rows: number }>();
  for (const s of d.slides) for (const e of s.elements) {
    if (e.type !== "table") continue;
    const style: TableStyle = { fontFamily: e.fontFamily, titleColor: e.titleColor, titleGlow: e.titleGlow, headerColor: e.headerColor,
      color: e.color, priceColor: e.priceColor, uppercase: e.uppercase, titleBg: e.titleBg ?? "", ...(e.titleLetters ? { titleLetters: e.titleLetters } : {}) };
    const k = JSON.stringify(style);
    const c = count.get(k) ?? { style, rows: 0 };
    c.rows += e.rows.length + 1;
    count.set(k, c);
  }
  return [...count.values()].sort((a, b) => b.rows - a.rows)[0]?.style ?? null;
}

const isLogoish = (e: El) => e.type === "image" && e.y < 260 && e.w / e.h > 1.8;
const ratio = (e: El) => e.w / Math.max(1, e.h);

/**
 * `target` dressed in `source`'s style: slide background and moving backdrop, price tables' and lists' type and
 * colours (title letters, badges), text colours and type, divider lines, and shines (on a logo, on headings). Layout,
 * sizes, words, photos, custom HTML boards and every price stay as they are.
 */
/**
 * Background artwork: a faded picture (like the cup sketch behind Mokafé's prices) or one covering most of
 * the board. It belongs to the style, so Sync style brings it along; ordinary photos stay with the layout.
 */
export const isBackgroundArt = (e: El): e is Extract<El, { type: "image" }> =>
  e.type === "image" && ((e.opacity ?? 1) <= 0.6 || e.w * e.h >= 0.8 * 1920 * 1080);

export function syncStyle(target: Design, source: Design): Design {
  const all = source.slides.flatMap((s) => s.elements);
  const table = mainTableStyle(source);
  const list = all.find((e): e is Extract<El, { type: "menu" }> => e.type === "menu");
  const texts = all.filter((e): e is Extract<El, { type: "text" }> => e.type === "text");
  const big = texts.find((t) => t.fontSize >= 60), small = texts.find((t) => t.fontSize < 60);
  const rule = all.find((e): e is Extract<El, { type: "shape" }> => e.type === "shape" && (e.w <= 8 || e.h <= 8));
  const shinyImages = all.filter((e): e is Extract<El, { type: "image" }> => e.type === "image" && !!e.shine);
  const shinyText = texts.filter((t) => t.shine);

  const imageShine = (e: Extract<El, { type: "image" }>) => {
    // the same picture first (the logo uploaded once, used on both boards); else a logo-shaped picture near the top
    const same = shinyImages.find((s) => s.assetId === e.assetId);
    if (same) return same.shine;
    if (!isLogoish(e)) return undefined;
    return shinyImages.find((s) => isLogoish(s) && Math.abs(ratio(s) - ratio(e)) / ratio(s) < 0.35)?.shine;
  };
  const sourceHasLogo = all.some((e) => e.type === "image" && isLogoish(e));
  // every shine on the synced board runs at the source's speed: shines at different speeds drift apart
  const beat = shinyImages.find(isLogoish)?.shine ?? shinyImages[0]?.shine ?? shinyText[0]?.shine;
  const timed = (sh: NonNullable<Extract<El, { type: "image" }>["shine"]>) =>
    beat ? { color: sh.color, seconds: beat.seconds, ...(beat.sweep !== undefined ? { sweep: beat.sweep, pause: beat.pause ?? 0 } : {}) } : { ...sh };

  const restyle = (e: El): El => {
    switch (e.type) {
      case "table": {
        if (!table) return e;
        const { titleLetters: _l, titleBg: _b, ...rest } = e;
        return { ...rest, ...table, ...(table.titleBg ? { titleBg: table.titleBg } : {}) } as El;
      }
      case "menu":
        if (list) return { ...e, fontFamily: list.fontFamily, titleColor: list.titleColor, color: list.color, priceColor: list.priceColor };
        return table ? { ...e, fontFamily: table.fontFamily, titleColor: table.titleColor, color: table.color, priceColor: table.priceColor } : e;
      case "text": {
        const like = e.fontSize >= 60 ? big ?? small : small ?? big;
        const shine = shinyText.find((t) => t.text.trim() === e.text.trim())?.shine ?? (e.fontSize >= 60 ? big?.shine : undefined);
        const { shine: _s, ...rest } = e;
        const color = like?.color ?? (table ? (e.fontSize >= 60 ? table.titleColor : table.color) : e.color);
        return { ...rest, color, ...(like ? { fontFamily: like.fontFamily } : table ? { fontFamily: table.fontFamily } : {}),
          ...(shine ? { shine: timed(shine) } : {}) };
      }
      case "shape":
        return rule && (e.w <= 8 || e.h <= 8) ? { ...e, fill: rule.fill, opacity: rule.opacity } : e;
      case "image": {
        const shine = imageShine(e);
        if (shine) return { ...e, shine: timed(shine) };
        // a logo loses its shine only when the other board has a logo without one
        if (e.shine && isLogoish(e) && sourceHasLogo) { const { shine: _s, ...rest } = e; return rest; }
        return e.shine ? { ...e, shine: timed(e.shine) } : e;
      }
      default:
        return e;
    }
  };
  return {
    ...target,
    slides: target.slides.map((s, i) => {
      const from = source.slides[Math.min(i, source.slides.length - 1)];
      const { effect: _e, ...rest } = s;
      // background artwork comes from the matching slide and sits behind everything; if the source has
      // none, the target keeps its own
      const art = from.elements.filter(isBackgroundArt);
      const own = art.length ? s.elements.filter((e) => !isBackgroundArt(e)) : s.elements;
      const elements = [...art.map((e) => ({ ...e, id: uid() })), ...own.map(restyle)];
      return { ...rest, background: from.background, ...(from.effect ? { effect: { ...from.effect } } : {}), elements };
    }),
  };
}
