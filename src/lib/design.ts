/**
 * Menu design format. A menu is a list of slides that rotate on the TV.
 * Every slide is a 1920x1080 canvas with absolutely-positioned elements (1080x1920 for a portrait menu, and as
 * many TVs wide as the menu spans; see canvasOf).
 * The same JSON is rendered by the editor, the preview and the TV player.
 */
export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

export const FONTS = [
  { label: "Modern Sans", value: "Helvetica, Arial, sans-serif" },
  { label: "Classic Serif", value: "Georgia, 'Times New Roman', serif" },
  { label: "Bold Display", value: "Impact, 'Arial Black', sans-serif" },
  { label: "Friendly Rounded", value: "'Trebuchet MS', Verdana, sans-serif" },
  { label: "Typewriter", value: "'Courier New', monospace" },
  // served from /public/fonts (SIL Open Font License), so every TV draws them the same
  { label: "Glacial (Mokafé)", value: "'Glacial Indifference', Helvetica, Arial, sans-serif" },
  { label: "League Spartan", value: "'League Spartan', Helvetica, Arial, sans-serif" },
  { label: "Cursive (Pacifico)", value: "'Pacifico', 'Brush Script MT', cursive" },
  { label: "Elegant cursive (Great Vibes)", value: "'Great Vibes', 'Brush Script MT', cursive" },
  { label: "Light cursive (Dancing Script)", value: "'Dancing Script', 'Brush Script MT', cursive" },
  { label: "Handwritten (Caveat)", value: "'Caveat', 'Comic Sans MS', cursive" },
  { label: "Chalk (Cabin Sketch)", value: "'Cabin Sketch', 'Trebuchet MS', sans-serif" },
  { label: "Retro (Lobster)", value: "'Lobster', 'Brush Script MT', cursive" },
  { label: "Fine Serif (Playfair)", value: "'Playfair Display', Georgia, serif" },
  { label: "Tall (Oswald)", value: "'Oswald', Impact, sans-serif" },
  { label: "Roman Capitals (Cinzel)", value: "'Cinzel', Georgia, serif" },
];
/** A font from FONTS by the start of its name in the list ("Pacifico"). */
export const fontNamed = (name: string) => FONTS.find((f) => f.label.includes(name))?.value ?? FONTS[0].value;

interface Base {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** stays where it is in the editor until it's unlocked (a full-screen picture behind the prices) */
  locked?: boolean;
  /** shared id for grouped elements (Ctrl+G / Ctrl+Shift+G) so they select, move, and align together */
  groupId?: string;
}
/** What a price table and a price list can wear besides their fonts and colours (src/lib/section-looks.ts). */
export interface Dress {
  /** the section title's own font, when it isn't the items' */
  titleFont?: string;
  /** a box behind the section, reaching `pad` px past it on every side */
  panel?: Panel;
  /** a thin line under each item, in this colour */
  rowLine?: string;
  /** the ready-made design it wears, so changing to another one starts from the same letter size */
  dress?: string;
  /** parts of one section (items with other sizes stand in a table of their own): they move, resize and dress together */
  group?: string;
  /** the category at the register whose new items join this section by themselves */
  takes?: string;
}
export interface Panel { fill: string; pad: number; radius?: number; border?: string; borderWidth?: number; dashed?: boolean }

/**
 * A highlight that sweeps across the element every `seconds` (modelled on the ThobeWear logo sheen):
 * a colour band masked to the artwork (images) or to the letters (text). Plays on the TVs and in the editor.
 */
/**
 * A band of light that sweeps across a logo or text. `sweep` is how long one pass across takes and `pause` the wait
 * before the next one. Shines saved before those existed only have `seconds`, the whole cycle (see shineTiming).
 */
export interface Shine { color: string; seconds: number; sweep?: number; pause?: number }
export const DEFAULT_SHINE: Shine = { color: "#ffffff", seconds: 7, sweep: 3, pause: 4 };
/** How long a shine's pass takes and the wait between passes, also for shines saved before those settings existed. */
export function shineTiming(sh: Shine): { sweep: number; pause: number } {
  if (sh.sweep !== undefined) return { sweep: Math.max(0.5, sh.sweep), pause: Math.max(0, sh.pause ?? 0) };
  const s = Math.max(1, sh.seconds || 6); // the old animation crossed the visible area in ~53% of the cycle
  return { sweep: Math.round(s * 0.53 * 10) / 10, pause: Math.round(s * 0.47 * 10) / 10 };
}

export interface TextEl extends Base {
  type: "text";
  text: string;
  fontSize: number;
  fontWeight: 400 | 700 | 900;
  fontFamily: string;
  color: string;
  align: "left" | "center" | "right";
  shine?: Shine;
}
export interface ShapeEl extends Base {
  type: "shape";
  fill: string;
  radius: number;
  opacity: number;
}
export interface ImageEl extends Base {
  type: "image";
  assetId: string;
  fit: "cover" | "contain";
  radius: number;
  shine?: Shine;
  /**
   * A see-through background: "screen" lets the slide show through the dark parts of a photo (a picture shot on
   * black sits on any board), "multiply" through the light parts (a logo on white).
   */
  blend?: "screen" | "multiply";
  /** 0-1; below 1 the picture is see-through, e.g. a drawing set faintly behind the prices */
  opacity?: number;
  /** the brand's logo: a suggested look paints it in the look's title colour (`ink`) */
  logo?: boolean;
  /** paint the picture's own shape in one colour (a logo in gold on a black-and-gold look); "" or unset keeps its colours */
  ink?: string;
  /** a suggested look set it in from the edges (see looks.ts) */
  framed?: boolean;
  /** crop focal point (0-100%, default 50) for object-position */
  focalX?: number;
  focalY?: number;
  /** dark overlay scrim (0-0.85) so menu text stays crisp over bright photos */
  dim?: number;
}
export interface VideoEl extends Base {
  type: "video";
  assetId: string;
  fit: "cover" | "contain";
  /** play to the end once and hold the last frame (a slide made for the video lasts as long as it); else loop */
  once?: boolean;
  /** the video's length in seconds, read when it was added */
  seconds?: number;
  /** rounded corners (a framed video) */
  radius?: number;
  /** a suggested look set it in from the edges (see looks.ts) */
  framed?: boolean;
  /** a see-through background, as for pictures (ImageEl.blend) */
  blend?: "screen" | "multiply";
  // ----- the video editor (src/app/editor/[id]/VideoEditor.tsx): how the TV plays the file; the file isn't changed
  /** Trim: play only seconds start..end of the file (unset: from its start / to its end) */
  start?: number;
  end?: number;
  /** playback speed, 0.5 to 2 (unset: 1) */
  speed?: number;
  /** colour, 1 = as it is: 0.5 to 1.5 (brightness, contrast), 0 to 2 (saturation; 0 is black and white) */
  brightness?: number;
  contrast?: number;
  saturate?: number;
  /** 0-1; below 1 the video is see-through */
  opacity?: number;
  /** Cover: the frame (seconds into the file) shown while the video loads and in thumbnails, and that frame as a
   *  picture (an upload's id) */
  coverAt?: number;
  poster?: string;
  /** crop focal point (0-100%, default 50) */
  focalX?: number;
  focalY?: number;
  /** dark overlay scrim (0-0.85) so menu text stays crisp over bright videos */
  dim?: number;
}

export const VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const clampN = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** The part of the file a video plays, its speed, and how long that takes (seconds; `length`: the file's, if known). */
export function videoPlan(el: VideoEl, length?: number): { start: number; end: number | null; speed: number; seconds: number | null } {
  const full = length ?? el.seconds ?? null;
  const start = clampN(el.start, 0, full ?? 86_400, 0);
  let end = typeof el.end === "number" && Number.isFinite(el.end) ? el.end : null;
  if (end != null && full != null) end = Math.min(end, full);
  if (end != null && end <= start + 0.1) end = null;
  const speed = clampN(el.speed, 0.25, 4, 1);
  const stop = end ?? full;
  return { start, end, speed, seconds: stop == null ? null : Math.max(0.1, (stop - start) / speed) };
}

/** The CSS filter for a video's colour settings (undefined: none). */
export function videoLook(el: VideoEl): string | undefined {
  const b = clampN(el.brightness, 0.2, 2, 1), c = clampN(el.contrast, 0.2, 2, 1), s = clampN(el.saturate, 0, 3, 1);
  const parts = [b !== 1 ? `brightness(${b})` : "", c !== 1 ? `contrast(${c})` : "", s !== 1 ? `saturate(${s})` : ""].filter(Boolean);
  return parts.length ? parts.join(" ") : undefined;
}

/** The video editor's settings from untrusted input (the AI's tools), checked; anything else is left out. */
export function videoEdits(raw: Record<string, unknown>): Partial<VideoEl> {
  const out: Partial<VideoEl> = {};
  const n = (k: keyof VideoEl, lo: number, hi: number) => {
    const v = raw[k];
    if (typeof v === "number" && Number.isFinite(v)) (out as Record<string, number>)[k] = Math.min(hi, Math.max(lo, v));
  };
  n("start", 0, 86_400); n("end", 0, 86_400); n("speed", 0.25, 4); n("brightness", 0.2, 2); n("contrast", 0.2, 2);
  n("saturate", 0, 3); n("opacity", 0.02, 1); n("coverAt", 0, 86_400); n("radius", 0, 2000); n("seconds", 0, 86_400);
  if (typeof raw.poster === "string" && /^[0-9a-f-]{36}$/.test(raw.poster)) out.poster = raw.poster;
  if (typeof raw.once === "boolean") out.once = raw.once;
  if (raw.blend === "screen" || raw.blend === "multiply") out.blend = raw.blend;
  if (typeof raw.framed === "boolean") out.framed = raw.framed;
  return out;
}
export interface MenuItem extends RowMark {
  name: string;
  price: string;
  description?: string;
}
import type { BadgeId } from "./badges";

/** Per-screen display calibration (#6): overscan safe-margin (0..8%), brightness & contrast (0.5..1.5). */
export interface ScreenCalibration {
  overscan?: number;
  brightness?: number;
  contrast?: number;
}

/** Franchise Brand Kit (#10): official palette, fonts, logo asset, and price format style. */
export interface BrandKit {
  colors?: string[];
  fonts?: string[];
  logoAssetId?: string | null;
  priceStyle?: string;
}

/**
 * What tells a line apart from its words, so its price keeps following the same item at the register when it's renamed
 * or moved (src/lib/row-ids.ts). `pos`: only until the menu is saved, the register item each price was picked from.
 * `badges`: dietary/allergen/promo tags (including auto Clover Best Seller).
 */
export interface RowMark { id?: string; pos?: string[]; badges?: BadgeId[] }
/** A priced list: "Latte ........ $4.50". The bread and butter of a menu board. */
export interface MenuEl extends Base, Dress {
  type: "menu";
  title: string;
  items: MenuItem[];
  fontFamily: string;
  titleSize: number;
  itemSize: number;
  titleColor: string;
  color: string;
  priceColor: string;
}
/**
 * A price table with size columns, e.g. "HOT BEVERAGES   12 oz  16 oz". Optional column groups
 * ("HOT" / "ICED") sit above the labels. Row heights are fixed and derived from the font sizes so the
 * editor, preview and TV all lay the table out identically (see tableMetrics).
 */
export interface TableColumn {
  id?: string;
  label: string;
  group?: string; // consecutive columns sharing a group get one label above them
  dx?: number; // nudge this column left/right (px) for hand-tuned alignment
}
export interface TableRow extends RowMark {
  name: string;
  note?: string; // small text under the name; "\n" starts a new line
  prices: string[]; // one entry per column; "" leaves the cell empty
}
export interface TableEl extends Base, Dress {
  type: "table";
  title: string;
  columns: TableColumn[];
  rows: TableRow[];
  fontFamily: string;
  titleSize: number;
  itemSize: number;
  colWidth: number;
  gap?: number; // space between the header and the first row
  /** height of one row in px (default 1.3 x itemSize), for matching a printed menu's line spacing */
  rowHeight?: number;
  /** font size of the small line under an item (default 0.62 x itemSize) */
  noteSize?: number;
  uppercase: boolean;
  titleColor: string;
  titleGlow: string; // "" for none
  /** Colour of a solid badge behind the title (like a shop sign), "" or absent for none. Crisp on TVs, unlike a glow. */
  titleBg?: string;
  /** Hollow title letters: "outline", or "engraved" (outline filled with fine diagonal lines, like an etched sign). */
  titleLetters?: "outline" | "engraved";
  headerColor: string;
  color: string;
  priceColor: string;
}
/**
 * One price inside a free-form HTML board. The board's markup shows it with {{price:ID}}, so prices stay
 * editable (Prices page, per-store prices, AI) however the board itself is designed.
 */
export interface PriceSlot {
  id: string;
  category: string;
  name: string;
  size?: string;
  price: string;
}
/**
 * Free-form board: any HTML + CSS (written by our designers or the AI assistant), drawn in a locked-down
 * frame — no scripts, no network access beyond our own images. {{price:ID}} shows a price from `prices`,
 * {{asset:ID}} is the URL of an uploaded image.
 */
export interface HtmlEl extends Base {
  type: "html";
  html: string;
  prices: PriceSlot[];
}
export type El = TextEl | ShapeEl | ImageEl | VideoEl | MenuEl | TableEl | HtmlEl;
export const ELEMENT_TYPES = ["text", "shape", "image", "video", "menu", "table", "html"] as const;

/** A row note's lines. "\n" starts a new line, whether it is a real line break or typed as backslash + n. */
export const noteLines = (note?: string) => (note ? note.replace(/\\n/g, "\n").split("\n") : []);

export function tableMetrics(el: Pick<TableEl, "title" | "titleSize" | "itemSize" | "columns" | "rows" | "gap" | "rowHeight" | "noteSize">) {
  const rowH = el.rowHeight && el.rowHeight > 0 ? el.rowHeight : Math.round(el.itemSize * 1.3);
  const noteSize = el.noteSize && el.noteSize > 0 ? el.noteSize : Math.round(el.itemSize * 0.62);
  const noteLineH = el.noteSize && el.noteSize > 0 ? Math.round(el.noteSize * 1.375) : Math.round(el.itemSize * 0.88);
  const noteGap = Math.round(el.itemSize * 0.12);
  const hasGroups = el.columns.some((c) => c.group);
  const hasHeader = !!el.title || el.columns.some((c) => c.label);
  const groupH = hasGroups ? Math.round(el.itemSize * 1.5) : 0;
  const headerH = hasHeader ? Math.round(el.title ? Math.max(el.titleSize, el.itemSize) * 1.35 : el.itemSize * 1.15) : 0;
  const gapH = hasHeader ? (el.gap ?? Math.round(el.itemSize * 0.54)) : 0;
  const rowHeights = el.rows.map((r) => rowH + (r.note ? noteLines(r.note).length * noteLineH + noteGap : 0));
  const total = groupH + headerH + gapH + rowHeights.reduce((a, b) => a + b, 0);
  return { rowH, noteSize, noteLineH, noteGap, groupH, headerH, gapH, rowHeights, total, hasHeader, hasGroups };
}
export const tableHeight = (el: Parameters<typeof tableMetrics>[0]) => tableMetrics(el).total;

/**
 * Moving backdrop behind a slide's elements. "sparkles" is a slow field of twinkling dust drifting in waves
 * (after thobewear.com); the seasonal ones fall or float across the board: "snow" (winter), "leaves" (fall),
 * "petals" (spring), "sun" (summer: warm motes of light rising), "lanterns" (Ramadan: lanterns hanging along the top,
 * swaying and glowing, with twinkling stars; `color` is the glow, `highlight` the metal) and "crescent" (Ramadan and Eid:
 * a crescent moon in a sky of twinkling stars; `color` the stars, `highlight` the moon). `color` is the main colour, `highlight` a second
 * one, `strength` 0-1 how visible.
 */
export const EFFECTS = ["sparkles", "snow", "leaves", "petals", "sun", "lanterns", "crescent"] as const;
export type EffectType = (typeof EFFECTS)[number];
export const EFFECT_NAMES: Record<EffectType, string> = {
  sparkles: "Sparkles — drifting, twinkling dust", snow: "Snow — gently falling flakes", leaves: "Leaves — autumn leaves tumbling down",
  petals: "Petals — spring blossom drifting by", sun: "Summer light — warm glints rising",
  lanterns: "Lanterns — Ramadan lanterns glowing under the stars", crescent: "Crescent moon — a starry night sky, for Ramadan and Eid",
};
export interface SlideEffect { type: EffectType; color: string; highlight?: string; strength?: number }
export interface Slide {
  id: string;
  duration: number; // seconds on screen
  background: string; // css color
  effect?: SlideEffect;
  elements: El[];
  /** how this slide comes in, if not the menu's own transition */
  transition?: Transition;
}

/**
 * How one slide gives way to the next. Every style moves only opacity, position, scale (and blur), which a TV's
 * graphics chip does without slowing the board.
 */
export const TRANSITIONS = [
  { key: "fade", label: "Crossfade", hint: "The next slide fades in over this one" },
  { key: "fade-black", label: "Fade through black", hint: "Fades out to black, then the next fades in" },
  { key: "slide", label: "Slide", hint: "The next slide slides in from the right" },
  { key: "push-up", label: "Push up", hint: "The next slide pushes this one up and off" },
  { key: "zoom", label: "Zoom", hint: "The next slide settles in from slightly larger" },
  { key: "blur", label: "Soft focus", hint: "This slide blurs away as the next comes into focus" },
  { key: "wipe", label: "Wipe", hint: "The next slide is uncovered from left to right" },
  { key: "cut", label: "Cut", hint: "Straight to the next slide" },
] as const;
export type TransitionStyle = (typeof TRANSITIONS)[number]["key"];
export interface Transition { style: TransitionStyle; /** seconds, 0.3–3 */ seconds?: number }
export const DEFAULT_TRANSITION: Transition = { style: "fade", seconds: 0.8 };
export const isTransition = (t: any): t is Transition =>
  !!t && TRANSITIONS.some((x) => x.key === t.style) && (t.seconds === undefined || (typeof t.seconds === "number" && t.seconds >= 0.3 && t.seconds <= 3));
/** The transition into slide `i`. */
export const transitionInto = (d: Design, i: number): Required<Transition> => {
  const t = d.slides[i]?.transition ?? d.transition ?? DEFAULT_TRANSITION;
  return { style: t.style, seconds: t.style === "cut" ? 0 : t.seconds ?? DEFAULT_TRANSITION.seconds! };
};
/**
 * What shape of screen a menu is made for. Most are one landscape TV (1920 × 1080). A portrait menu is for a TV
 * turned on its side (1080 × 1920). `across` spans one menu over 2–4 TVs side by side, each showing its part.
 */
export type Orientation = "landscape" | "portrait";
export interface ScreenFormat { orientation?: Orientation; across?: number }
export interface Design {
  slides: Slide[];
  screen?: ScreenFormat;
  /** how slides give way to each other (crossfade when unset) */
  transition?: Transition;
  /** "slow-zoom": pictures drift slowly closer while they're on (the Ken Burns effect); videos play as they are */
  motion?: "slow-zoom";
  /**
   * A video menu's one video: its scenes joined into one file when the menu was saved (src/lib/movie.ts). TVs play
   * this file, start to end and round again, with the slides' text and prices on top. `key` says which scenes it was
   * made from: once they change (and until the next save makes it again) TVs play the scenes one by one instead.
   */
  movie?: Movie;
  /**
   * Several TVs in a store showing this menu: "together" (unset) plays it in step on all of them; "staggered" starts
   * each TV at a different point, spread evenly round the menu, so TVs side by side show different things at once.
   */
  playback?: "together" | "staggered";
  /**
   * With "staggered": the slide (scene) each TV starts with, by screen id → slide id. A TV not listed, or whose slide
   * was deleted, starts where [[staggerStart]] spreads it.
   */
  starts?: Record<string, string>;
}

/**
 * "Out of sync": which slide a TV starts with. Its own choice when it has one; otherwise the store's TVs on this menu
 * (`peers`, in the order of their names) are spread evenly over the slides: 2 TVs and 4 slides start on 1 and 3.
 * Returns the slide's index.
 */
export function staggerStart(slides: { id: string }[], starts: Record<string, string> | undefined, peers: string[], screenId: string): number {
  if (!slides.length) return 0;
  const chosen = starts?.[screenId];
  const i = chosen ? slides.findIndex((s) => s.id === chosen) : -1;
  if (i >= 0) return i;
  const k = Math.max(0, peers.indexOf(screenId));
  return peers.length ? Math.floor((k * slides.length) / peers.length) % slides.length : 0;
}

/** How far into the menu (ms) the slide at this index starts: the TV's clock moves on by that much. */
export function slideStartMs(slides: { duration: number }[], index: number): number {
  let t = 0;
  for (let j = 0; j < index && j < slides.length; j++) t += Number(slides[j].duration) || 0;
  return Math.round(t * 1000);
}
export interface Movie { assetId: string; seconds: number; key: string }

/** The canvas a design is drawn on, and the part of it one TV shows. */
export function canvasOf(d?: { screen?: ScreenFormat } | null) {
  const orientation: Orientation = d?.screen?.orientation === "portrait" ? "portrait" : "landscape";
  const across = Math.min(4, Math.max(1, Math.round(Number(d?.screen?.across) || 1)));
  const tvW = orientation === "portrait" ? CANVAS_H : CANVAS_W, tvH = orientation === "portrait" ? CANVAS_W : CANVAS_H;
  return { w: tvW * across, h: tvH, tvW, tvH, across, orientation };
}
export type Canvas = ReturnType<typeof canvasOf>;

/** The shapes offered when making a menu, and in the editor's Screen setting. */
export const FORMATS: { key: string; label: string; hint: string; screen: ScreenFormat }[] = [
  { key: "landscape", label: "One TV", hint: "Landscape, the usual way", screen: {} },
  { key: "portrait", label: "One TV, portrait", hint: "A TV turned on its side", screen: { orientation: "portrait" } },
  { key: "landscape-2", label: "2 TVs side by side", hint: "One menu across both", screen: { across: 2 } },
  { key: "landscape-3", label: "3 TVs side by side", hint: "One menu across all three", screen: { across: 3 } },
  { key: "portrait-2", label: "2 portrait TVs", hint: "Side by side, turned on their sides", screen: { orientation: "portrait", across: 2 } },
  { key: "portrait-3", label: "3 portrait TVs", hint: "Side by side, turned on their sides", screen: { orientation: "portrait", across: 3 } },
];
export const formatKey = (d?: { screen?: ScreenFormat } | null) => {
  const c = canvasOf(d);
  return `${c.orientation}${c.across > 1 ? `-${c.across}` : ""}`;
};
export const formatLabel = (d?: { screen?: ScreenFormat } | null) => FORMATS.find((f) => f.key === formatKey(d))?.label ?? "One TV";

/**
 * How big a slide's picture can be inside a box (thumbnails), keeping its shape: the scale and the drawn size.
 * A landscape menu fills the width; a portrait or wide one fits inside.
 */
export function thumbFit(c: Canvas, boxW: number, boxH = boxW * CANVAS_H / CANVAS_W) {
  const scale = Math.min(boxW / c.w, boxH / c.h);
  return { scale, w: c.w * scale, h: c.h * scale };
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * A slide that is one picture or video, filling the screen (an imported Canva page, a promo video). A video's
 * slide lasts exactly as long as the video, which plays once and changes slide as it ends.
 */
/** A picture or video that fills the whole canvas (give or take a nudge of 2%), solid: nothing behind it shows. */
export function fillsCanvas(el: El, W: number, H: number) {
  if (el.type !== "video" && el.type !== "image") return false;
  const solid = (el.opacity ?? 1) >= 1 && !el.blend;
  const dx = W * 0.02, dy = H * 0.02;
  return solid && el.x <= dx && el.y <= dy && el.x + el.w >= W - dx && el.y + el.h >= H - dy;
}

/**
 * The videos on a slide that something solid covers completely (a full-screen picture or video above them). They
 * can't be seen, and a TV decodes only two or three videos at once: stacked full-screen videos left TVs showing
 * nothing but the slide's background. TVs skip these, and saving a menu drops them (dropCoveredVideos).
 */
export function coveredVideos(slide: Slide, W: number, H: number): Set<string> {
  const out = new Set<string>();
  let covered = false;
  for (let i = slide.elements.length - 1; i >= 0; i--) {
    const el = slide.elements[i];
    if (covered && el.type === "video") out.add(el.id);
    if (fillsCanvas(el, W, H)) covered = true;
  }
  return out;
}

/**
 * Where a slide's scene is: the index of the video that fills the screen with only text, prices and smaller things on
 * top of it (the top-most full-screen element is that video), else -1. A menu's scenes all play, one after another,
 * in the TV's one video player, like the scenes of a film (Slideshow.tsx), so a TV only ever decodes one of them.
 */
export function sceneIndex(slide: Slide, W: number, H: number): number {
  for (let i = slide.elements.length - 1; i >= 0; i--) {
    const el = slide.elements[i];
    if (fillsCanvas(el, W, H)) return el.type === "video" ? i : -1;
  }
  return -1;
}

/**
 * What a video menu's one video is made of: a fingerprint of its scenes (each file, its part, speed, look and how long
 * its slide lasts), or null when the menu isn't a video menu (two or more slides, each a video filling one TV).
 */
export function movieKey(d: Design): string | null {
  const c = canvasOf(d);
  if (c.across !== 1 || d.slides.length < 2) return null;
  const parts: unknown[] = [c.w, c.h];
  for (let i = 0; i < d.slides.length; i++) {
    const s = d.slides[i];
    const at = sceneIndex(s, c.w, c.h);
    if (at < 0) return null;
    const v = s.elements[at] as VideoEl;
    const t = transitionInto(d, i);
    parts.push([v.assetId, v.start ?? 0, v.end ?? null, v.speed ?? 1, !!v.once, v.fit, v.brightness ?? 1, v.contrast ?? 1, v.saturate ?? 1,
      s.background, s.duration, t.style === "cut" ? 0 : t.seconds]);
  }
  const str = JSON.stringify(parts);
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  return `m1-${(h >>> 0).toString(36)}-${d.slides.length}`;
}

/** The menu's one video, when it's up to date with the menu's scenes (else null: TVs play the scenes one by one). */
export function movieOf(d: Design): Movie | null {
  const m = d.movie;
  return m && m.key === movieKey(d) ? m : null;
}

/** The menu without videos hidden under a full-screen picture or video (stacked by mistake); the same design when there are none. */
export function dropCoveredVideos(d: Design): Design {
  const c = canvasOf(d);
  let changed = false;
  const slides = d.slides.map((s) => {
    const hidden = coveredVideos(s, c.w, c.h);
    if (!hidden.size) return s;
    changed = true;
    return { ...s, elements: s.elements.filter((e) => !hidden.has(e.id)) };
  });
  return changed ? { ...d, slides } : d;
}

/**
 * A design with one uploaded file taken off it (the file was deleted): a slide that was only that file goes, one with
 * other things keeps them, a video whose cover picture it was keeps playing without the cover, and a menu is never
 * left without a slide. Returns the same design when the file isn't on it.
 */
export function withoutFile(design: Design, id: string): Design {
  if (!JSON.stringify(design).includes(id)) return design;
  const slides = design.slides
    .map((s) => {
      const elements = s.elements.filter((e) => !("assetId" in e && e.assetId === id))
        .map((e) => (e.type === "video" && e.poster === id ? { ...e, poster: undefined, coverAt: undefined } : e));
      return elements.length === 0 && s.elements.length > 0 ? null : { ...s, elements };
    })
    .filter((s): s is Slide => s !== null);
  const out: Design = { ...design, slides: slides.length ? slides : [{ id: design.slides[0]?.id ?? "s1", duration: 12, background: design.slides[0]?.background ?? "#111111", elements: [] }] };
  if (out.movie?.assetId === id) delete out.movie;
  return out;
}

export function mediaSlide(assetId: string, video: { seconds: number } | null, c: { w: number; h: number } = { w: CANVAS_W, h: CANVAS_H }): Slide {
  const base = { id: uid(), x: 0, y: 0, w: c.w, h: c.h, assetId, fit: "contain" as const };
  return video
    ? { id: uid(), duration: Math.min(3600, Math.max(1, Math.ceil(video.seconds))), background: "#000000", elements: [{ ...base, type: "video", once: true, seconds: video.seconds }] }
    : { id: uid(), duration: 10, background: "#000000", elements: [{ ...base, type: "image", radius: 0 }] };
}

export function blankSlide(background = "#111111"): Slide {
  return { id: uid(), duration: 12, background, elements: [] };
}

export function validateDesign(d: any): d is Design {
  if (!d || !Array.isArray(d.slides) || d.slides.length > 50) return false;
  if (d.screen !== undefined && (typeof d.screen !== "object" || d.screen === null
    || (d.screen.orientation !== undefined && d.screen.orientation !== "landscape" && d.screen.orientation !== "portrait")
    || (d.screen.across !== undefined && !(Number.isInteger(d.screen.across) && d.screen.across >= 1 && d.screen.across <= 4)))) return false;
  if (d.transition !== undefined && !isTransition(d.transition)) return false;
  if (d.motion !== undefined && d.motion !== "slow-zoom") return false;
  if (d.playback !== undefined && d.playback !== "together" && d.playback !== "staggered") return false;
  if (d.starts !== undefined && !(d.starts && typeof d.starts === "object" && !Array.isArray(d.starts)
    && Object.keys(d.starts).length <= 500
    && Object.entries(d.starts).every(([k, v]) => /^[0-9a-f-]{36}$/.test(k) && typeof v === "string" && v.length <= 64))) return false;
  if (d.movie !== undefined && !(d.movie && typeof d.movie === "object" && typeof d.movie.assetId === "string"
    && typeof d.movie.key === "string" && typeof d.movie.seconds === "number" && d.movie.seconds > 0)) return false;
  return d.slides.every(
    (s: any) =>
      s &&
      typeof s.id === "string" &&
      typeof s.duration === "number" &&
      s.duration >= 1 &&
      s.duration <= 3600 &&
      (s.transition === undefined || isTransition(s.transition)) &&
      typeof s.background === "string" &&
      Array.isArray(s.elements) &&
      s.elements.length <= 200 &&
      s.elements.every((e: any) => e && typeof e.id === "string" && (ELEMENT_TYPES as readonly string[]).includes(e.type)
        && (e.type !== "html" || (typeof e.html === "string" && e.html.length <= 200_000 && Array.isArray(e.prices)))),
  );
}

// ---------- starter templates ----------

const text = (x: number, y: number, w: number, h: number, t: string, o: Partial<TextEl> = {}): TextEl => ({
  id: uid(), type: "text", x, y, w, h, text: t, fontSize: 48, fontWeight: 700,
  fontFamily: FONTS[0].value, color: "#ffffff", align: "left", ...o,
});
const menu = (x: number, y: number, w: number, h: number, title: string, items: MenuItem[], o: Partial<MenuEl> = {}): MenuEl => ({
  id: uid(), type: "menu", x, y, w, h, title, items, fontFamily: FONTS[0].value,
  titleSize: 56, itemSize: 38, titleColor: "#ffd166", color: "#ffffff", priceColor: "#ffd166", ...o,
});
const shape = (x: number, y: number, w: number, h: number, fill: string, o: Partial<ShapeEl> = {}): ShapeEl => ({
  id: uid(), type: "shape", x, y, w, h, fill, radius: 0, opacity: 1, ...o,
});

export const TEMPLATES: Record<string, { label: string; design: () => Design }> = {
  blank: { label: "Blank", design: () => ({ slides: [blankSlide()] }) },
  cafe: {
    label: "Café",
    design: () => ({
      slides: [
        {
          id: uid(), duration: 15, background: "#2b1d14",
          elements: [
            shape(0, 0, 1920, 170, "#4a2f1d"),
            text(80, 40, 1100, 100, "THE DAILY GRIND", { fontSize: 84, fontWeight: 900, fontFamily: FONTS[1].value, color: "#f4e3c1" }),
            text(1200, 62, 640, 70, "Fresh roasted · Made to order", { fontSize: 36, fontWeight: 400, align: "right", color: "#d8b98a" }),
            menu(80, 230, 840, 760, "Espresso Bar", [
              { name: "Espresso", price: "$3.00" }, { name: "Americano", price: "$3.75" },
              { name: "Cappuccino", price: "$4.50" }, { name: "Latte", price: "$4.75" },
              { name: "Flat White", price: "$4.75" }, { name: "Mocha", price: "$5.25" },
            ], { fontFamily: FONTS[1].value, titleColor: "#e9b872", priceColor: "#e9b872" }),
            menu(1000, 230, 840, 760, "Bakery", [
              { name: "Butter Croissant", price: "$3.50" }, { name: "Blueberry Muffin", price: "$3.25" },
              { name: "Cinnamon Roll", price: "$4.25" }, { name: "Avocado Toast", price: "$8.50" },
              { name: "Breakfast Sandwich", price: "$7.95" },
            ], { fontFamily: FONTS[1].value, titleColor: "#e9b872", priceColor: "#e9b872" }),
          ],
        },
        {
          id: uid(), duration: 10, background: "#4a2f1d",
          elements: [
            text(160, 340, 1600, 200, "Ask about our seasonal specials", { fontSize: 110, fontWeight: 900, align: "center", fontFamily: FONTS[1].value, color: "#f4e3c1" }),
            text(160, 600, 1600, 80, "Free refills on drip coffee all day", { fontSize: 48, fontWeight: 400, align: "center", color: "#e9b872" }),
          ],
        },
      ],
    }),
  },
  pizzeria: {
    label: "Pizzeria",
    design: () => ({
      slides: [
        {
          id: uid(), duration: 15, background: "#1c1c1c",
          elements: [
            shape(0, 0, 1920, 160, "#b3261e"),
            text(80, 30, 1200, 100, "TONY'S PIZZERIA", { fontSize: 88, fontWeight: 900, fontFamily: FONTS[2].value, color: "#ffffff" }),
            text(1200, 55, 640, 60, "Hand-tossed since 1989", { fontSize: 36, fontWeight: 400, align: "right", color: "#ffe9e6" }),
            menu(80, 210, 840, 800, "Classic Pies", [
              { name: "Cheese", price: "$14 / $18", description: "Mozzarella, house red sauce" },
              { name: "Pepperoni", price: "$16 / $20", description: "Cup-and-char pepperoni" },
              { name: "Margherita", price: "$16 / $20", description: "Fresh basil, olive oil" },
              { name: "Supreme", price: "$19 / $24", description: "Everything but the kitchen sink" },
            ], { fontFamily: FONTS[0].value, titleColor: "#ff6b5e", priceColor: "#ffd166", itemSize: 36 }),
            menu(1000, 210, 840, 800, "Sides & Drinks", [
              { name: "Garlic Knots (6)", price: "$6.50" }, { name: "Caesar Salad", price: "$8.00" },
              { name: "Wings (10)", price: "$13.00" }, { name: "Fountain Drink", price: "$2.75" },
              { name: "Bottled Water", price: "$1.75" },
            ], { fontFamily: FONTS[0].value, titleColor: "#ff6b5e", priceColor: "#ffd166", itemSize: 36 }),
          ],
        },
        {
          id: uid(), duration: 10, background: "#b3261e",
          elements: [
            text(160, 330, 1600, 220, "LUNCH SPECIAL", { fontSize: 150, fontWeight: 900, align: "center", fontFamily: FONTS[2].value }),
            text(160, 590, 1600, 100, "2 slices + fountain drink — $8.99", { fontSize: 66, fontWeight: 700, align: "center", color: "#ffe9e6" }),
          ],
        },
      ],
    }),
  },
};
