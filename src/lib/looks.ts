import type { Design, El, Slide, SlideEffect } from "./design";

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
