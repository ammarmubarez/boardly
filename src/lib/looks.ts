import { uid, type Design, type El, type Slide, type SlideEffect } from "./design";

/**
 * Looks: one-click colour schemes for a whole board. A look recolours what makes up a menu board (background,
 * moving backdrop, price tables and lists, text, thin divider lines, the logo's shine) and leaves layout, photos,
 * custom HTML boards and every price alone. The editor shows each one on the board itself before you pick it.
 *
 * The first ones are the Mokafé looks tried while designing its board; the rest are starting points for other brands.
 */
export type Season = "winter" | "spring" | "summer" | "fall";
export interface Look {
  id: string;
  name: string;
  note: string;
  /** a seasonal look, suggested first in its season */
  season?: Season;
  /** a look for a holiday or occasion (Ramadan, Eid…), shown in its own group */
  occasion?: boolean;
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
  /**
   * Light looks: the fill for big shapes (header bands, panels), so the look's dark text stays readable on them.
   * Dark looks leave shapes as they are.
   */
  panel?: string;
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

  // ---- occasions: Ramadan and Eid
  { id: "ramadan-night", occasion: true, name: "Ramadan nights", note: "Midnight blue, gold titles, glowing lanterns under the stars",
    background: "linear-gradient(170deg, #0f1d3d 0%, #070d1f 100%)", effect: { type: "lanterns", color: "#f5b754", highlight: "#e8c66a", strength: 0.75 },
    title: "#f2d27a", titleBg: "", header: "#e6dcc0", text: "#f6f1e3", price: "#f2d27a", rule: "#5d5a4a", shine: "#f2d27a" },
  { id: "ramadan-lantern", occasion: true, name: "Lantern glow", note: "Plum dusk with warm amber lanterns, like a street lit for iftar",
    background: "linear-gradient(165deg, #3b1840 0%, #1a0b22 100%)", effect: { type: "lanterns", color: "#ff9d3c", highlight: "#f0c27a", strength: 0.7 },
    title: "#f5b754", titleBg: "", header: "#ecd6c8", text: "#fbefe4", price: "#f5b754", rule: "#6e4560", shine: "#f5b754" },
  { id: "ramadan-teal", occasion: true, name: "Ramadan Kareem", note: "Deep teal with gold sign badges and a crescent moon",
    background: "linear-gradient(165deg, #0b3b3f 0%, #05211f 100%)", effect: { type: "crescent", color: "#f2e3b0", highlight: "#f2d27a", strength: 0.7 },
    title: "#0b2b2e", titleBg: "#e2bf5f", header: "#d9e6e1", text: "#f4f1e6", price: "#f2d27a", rule: "#3f6b66", shine: "#f2d27a" },
  { id: "eid-green-gold", occasion: true, name: "Eid green & gold", note: "Emerald with gold badges on the titles and a crescent moon",
    background: "linear-gradient(165deg, #0f4a3a 0%, #062a20 100%)", effect: { type: "crescent", color: "#fff4cc", highlight: "#f2d27a", strength: 0.65 },
    title: "#1a1307", titleBg: "#d4af37", header: "#e8e1c8", text: "#f6f1e3", price: "#f2d27a", rule: "#4f7a64", shine: "#f2d27a" },
  { id: "eid-ivory", occasion: true, name: "Eid morning", note: "Bright ivory with emerald titles and gold prices, for the Eid morning rush",
    background: "linear-gradient(170deg, #fbf6ea 0%, #efe2c4 100%)", effect: { type: "crescent", color: "#c9a24a", highlight: "#c9a24a", strength: 0.6 },
    title: "#0f5a43", titleBg: "", header: "#6b5a3a", text: "#2d2618", price: "#9a7420", rule: "#d8c79a", shine: "#ffffff", panel: "#f5ecd6" },

  // ---- seasonal: each with a moving backdrop for its season
  { id: "winter-frost", season: "winter", name: "Winter frost", note: "Icy midnight blue with snow falling",
    background: "linear-gradient(170deg, #12263d 0%, #08121f 100%)", effect: { type: "snow", color: "#ffffff", highlight: "#cfe8ff", strength: 0.7 },
    title: "#cfe8ff", titleBg: "", header: "#dbe7f3", text: "#f2f7ff", price: "#ffffff", rule: "#5b7899", shine: "#e8f4ff" },
  { id: "winter-holiday", season: "winter", name: "Holiday red & gold", note: "Deep festive red, gold titles, a light snowfall",
    background: "linear-gradient(165deg, #5a1016 0%, #2e070b 100%)", effect: { type: "snow", color: "#ffffff", highlight: "#f2d27a", strength: 0.55 },
    title: "#f2d27a", titleBg: "", header: "#f3dccb", text: "#fff4e8", price: "#f2d27a", rule: "#8a3a3a", shine: "#f2d27a" },
  { id: "winter-evergreen", season: "winter", name: "Evergreen & snow", note: "Pine green with red sign badges on the titles",
    background: "linear-gradient(165deg, #173a26 0%, #0a1d12 100%)", effect: { type: "snow", color: "#ffffff", highlight: "#e9f5ec", strength: 0.6 },
    title: "#ffffff", titleBg: "#a3262a", header: "#dfe9e1", text: "#f4f1e6", price: "#ffffff", rule: "#4f7a5d", shine: "#ffffff" },

  { id: "spring-blossom", season: "spring", name: "Cherry blossom", note: "Soft blush pink with blossom petals drifting by",
    background: "linear-gradient(170deg, #fdf1f4 0%, #f6dbe4 100%)", effect: { type: "petals", color: "#e5809c", highlight: "#ffffff", strength: 0.75 },
    title: "#a8324f", titleBg: "", header: "#7a5260", text: "#3b2a30", price: "#a8324f", rule: "#e0aebe", shine: "#ffffff", panel: "#f8e3ea" },
  { id: "spring-green", season: "spring", name: "Spring garden", note: "Fresh green with pink petals and lime titles",
    background: "linear-gradient(165deg, #21401f 0%, #132813 100%)", effect: { type: "petals", color: "#f7c6d6", highlight: "#ffffff", strength: 0.6 },
    title: "#c4e682", titleBg: "", header: "#dcebd0", text: "#f4f8ec", price: "#ffffff", rule: "#4f7a42", shine: "#c4e682" },
  { id: "spring-lavender", season: "spring", name: "Lavender", note: "Dusky lavender with pale petals",
    background: "linear-gradient(165deg, #2d2445 0%, #1a142b 100%)", effect: { type: "petals", color: "#c9b6f2", highlight: "#f6e3ff", strength: 0.6 },
    title: "#dccbff", titleBg: "", header: "#e3dcf2", text: "#f3effa", price: "#ffffff", rule: "#574a78", shine: "#dccbff" },

  { id: "summer-sun", season: "summer", name: "Summer sun", note: "Sunset orange with warm glints of light",
    background: "linear-gradient(165deg, #d9582a 0%, #9e3416 100%)", effect: { type: "sun", color: "#ffc857", highlight: "#fff6d6", strength: 0.7 },
    title: "#fff1c9", titleBg: "", header: "#ffe2cf", text: "#ffffff", price: "#ffffff", rule: "#f0a27a", shine: "#fff1c9" },
  { id: "summer-ocean", season: "summer", name: "Ocean breeze", note: "Sea blue with sunny yellow titles",
    background: "linear-gradient(165deg, #0c5470 0%, #062f42 100%)", effect: { type: "sun", color: "#7fd8e8", highlight: "#fffbe6", strength: 0.6 },
    title: "#ffd36b", titleBg: "", header: "#d6eef5", text: "#effaff", price: "#ffffff", rule: "#3f8aa3", shine: "#ffd36b" },
  { id: "summer-lemonade", season: "summer", name: "Lemonade", note: "Sunny pale yellow with green titles, bright and fresh",
    background: "linear-gradient(170deg, #fff9dc 0%, #ffeea0 100%)", effect: { type: "sun", color: "#ffb703", highlight: "#ffffff", strength: 0.6 },
    title: "#2f7d32", titleBg: "", header: "#6b5a2a", text: "#3a3320", price: "#2f7d32", rule: "#e3c95c", shine: "#ffffff", panel: "#fff4c2" },

  { id: "fall-harvest", season: "fall", name: "Harvest", note: "Warm chestnut brown with orange and gold leaves falling",
    background: "linear-gradient(165deg, #3d2615 0%, #21140b 100%)", effect: { type: "leaves", color: "#d9752b", highlight: "#c9a227", strength: 0.6 },
    title: "#f0a24a", titleBg: "", header: "#ead6bd", text: "#f6e7d2", price: "#f0c27a", rule: "#6e4a2e", shine: "#f0a24a" },
  { id: "fall-pumpkin", season: "fall", name: "Pumpkin spice", note: "Burnt orange with cream text and tumbling leaves",
    background: "linear-gradient(165deg, #82381a 0%, #4a1e08 100%)", effect: { type: "leaves", color: "#f3c06b", highlight: "#b8461b", strength: 0.55 },
    title: "#fff0d6", titleBg: "", header: "#f7dcc0", text: "#fff4e3", price: "#ffd27a", rule: "#a85a2e", shine: "#ffd27a" },
  { id: "fall-maple", season: "fall", name: "Maple night", note: "Near-black with red and amber maple leaves",
    background: "linear-gradient(165deg, #1b140e 0%, #0d0a07 100%)", effect: { type: "leaves", color: "#c0392b", highlight: "#e67e22", strength: 0.6 },
    title: "#e98a2f", titleBg: "", header: "#e5d8c8", text: "#f2e8dc", price: "#f2e8dc", rule: "#4a3a2c", shine: "#e98a2f" },
];

export const SEASON_NAMES: Record<Season, string> = { winter: "Winter", spring: "Spring", summer: "Summer", fall: "Fall" };

/** The season on a date (northern hemisphere, by month: December starts winter). */
export function seasonOf(d = new Date()): Season {
  const m = d.getMonth();
  return m === 11 || m <= 1 ? "winter" : m <= 4 ? "spring" : m <= 7 ? "summer" : "fall";
}

/** Looks in the order to suggest them: this season's first, then Ramadan & Eid, then the other seasons in turn, then the colour schemes. */
export function suggestedLooks(d = new Date()): { title: string; looks: Look[] }[] {
  const order: Season[] = ["winter", "spring", "summer", "fall"];
  const now = order.indexOf(seasonOf(d));
  const seasons = [0, 1, 2, 3].map((i) => order[(now + i) % 4]);
  const season = (s: Season, i: number) => ({ title: i === 0 ? `${SEASON_NAMES[s]} · this season` : SEASON_NAMES[s], looks: LOOKS.filter((l) => l.season === s) });
  return [
    season(seasons[0], 0),
    { title: "Ramadan & Eid", looks: LOOKS.filter((l) => l.occasion) },
    ...seasons.slice(1).map((s, i) => season(s, i + 1)),
    { title: "Colour schemes", looks: LOOKS.filter((l) => !l.season && !l.occasion) },
  ];
}

const thin = (e: El) => e.type === "shape" && (e.w <= 8 || e.h <= 8);

function recolor(e: El, l: Look): El {
  switch (e.type) {
    case "table":
      // a section in a box of its own keeps its colours: they were chosen for the box
      if (e.panel) return e;
      return { ...e, ...(e.rowLine ? { rowLine: `${l.text}38` } : {}), titleColor: l.title, titleBg: l.titleBg, titleGlow: "", headerColor: l.header, color: l.text, priceColor: l.price };
    case "menu":
      if (e.panel) return e;
      return { ...e, ...(e.rowLine ? { rowLine: `${l.text}38` } : {}), titleColor: l.title, color: l.text, priceColor: l.price };
    case "text":
      // big text reads as a heading
      return { ...e, color: e.fontSize >= 60 ? l.title : l.text, ...(e.shine ? { shine: { ...e.shine, color: l.shine } } : {}) };
    case "shape":
      return thin(e) ? { ...e, fill: l.rule } : l.panel ? { ...e, fill: l.panel } : e;
    case "image": {
      // the brand's logo takes the look's title colour; other pictures keep their own colours
      const inked = e.logo ? { ...e, ink: l.title } : e;
      return e.shine ? { ...inked, shine: { ...e.shine, color: l.shine } } : inked;
    }
    default:
      return e;
  }
}

/**
 * A slide that is just one video or picture filling the screen (an imported promo video): the look can't be seen
 * behind it, so the look frames it — the video sits a little in from the edges, with rounded corners, on the
 * look's background and moving backdrop. Framed once; another look only changes what's around it.
 */
function frame(els: El[]): El[] {
  if (els.length !== 1) return els;
  const e = els[0];
  if ((e.type !== "video" && e.type !== "image") || e.framed || e.x > 8 || e.y > 8 || e.w < 1000 || e.h < 1000) return els; // the whole screen, landscape or portrait
  const m = Math.round(Math.min(e.w, e.h) * 0.06);
  return [{ ...e, x: e.x + m, y: e.y + m, w: e.w - 2 * m, h: e.h - 2 * m, radius: 28, framed: true } as El];
}

export function applyLookToSlide(s: Slide, l: Look): Slide {
  const { effect: _old, ...rest } = s;
  return { ...rest, background: l.background, ...(l.effect ? { effect: { ...l.effect } } : {}), elements: frame(s.elements).map((e) => recolor(e, l)) };
}

export const applyLook = (d: Design, l: Look): Design => ({ ...d, slides: d.slides.map((s) => applyLookToSlide(s, l)) });

/** The look a slide is wearing, if it matches one. */
export const currentLook = (s: Slide) => LOOKS.find((l) => l.background === s.background && (l.effect?.color ?? "") === (s.effect?.color ?? ""));

// ---------------------------------------------------------------- matching another menu's style

/** What makes a section's style: its letters, colours and box. Its words, prices, sizes and place are its own. */
const WORN = ["fontFamily", "titleFont", "titleColor", "titleGlow", "titleBg", "titleLetters", "headerColor", "color", "priceColor", "uppercase", "panel", "rowLine", "dress"] as const;
type Table = Extract<El, { type: "table" }>;
type TableStyle = Pick<Table, (typeof WORN)[number]>;
const styleOf = (e: Table) => Object.fromEntries(WORN.flatMap((k) => (e[k] === undefined || (k === "titleBg" && !e[k]) ? [] : [[k, e[k]]]))) as unknown as TableStyle;
/** A section in another one's style, without what it wore before. */
export function wear<T extends { type: string }>(e: T, style: Partial<TableStyle>): T {
  const bare = Object.fromEntries(Object.entries(e).filter(([k]) => !(WORN as readonly string[]).includes(k)));
  return { ...bare, ...style } as T;
}

/** The table style most of a board's rows wear (a board can have one odd section, e.g. Mokafé's peach seasonal drinks), and its largest table. */
export function mainTable(slides: Slide[]): { style: TableStyle; like: Table } | null {
  const count = new Map<string, { style: TableStyle; rows: number; like: Table }>();
  for (const s of slides) for (const e of s.elements) {
    if (e.type !== "table") continue;
    const style = styleOf(e), k = JSON.stringify(style);
    const c = count.get(k) ?? { style, rows: 0, like: e };
    c.rows += e.rows.length + 1;
    if (e.rows.length > c.like.rows.length) c.like = e;
    count.set(k, c);
  }
  const best = [...count.values()].sort((a, b) => b.rows - a.rows)[0];
  return best ? { style: best.style, like: best.like } : null;
}
const mainTableStyle = (d: Design) => mainTable(d.slides)?.style ?? null;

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
        return wear(e, table);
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
