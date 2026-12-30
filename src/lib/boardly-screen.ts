import type { Design, Shine, Slide } from "./design";

const SHINE: Shine = { color: "#ffffff", sweep: 4, pause: 5, seconds: 9 };

/**
 * What a TV shows when nothing was chosen for it and its franchise has no logo screen (logo-screen.ts): Boardly's
 * own logo, never another franchise's. `hint`: a small line at the bottom that says what to do next.
 */
export function boardlyScreen(hint = "", portrait = false): Design {
  const W = portrait ? 1080 : 1920, H = portrait ? 1920 : 1080, font = "Helvetica, Arial, sans-serif", mark = 220, top = H / 2 - 230;
  const words = { type: "text" as const, x: 0, w: W, align: "center" as const, fontFamily: font };
  return {
    ...(portrait ? { screen: { orientation: "portrait" as const, across: 1 } } : null),
    slides: [{
      id: "boardly", duration: 60, background: "radial-gradient(ellipse at 50% 46%, #1f1f23 0%, #050506 72%)",
      elements: [
        { id: "mark", type: "shape", x: (W - mark) / 2, y: top, w: mark, h: mark, fill: "#ffffff", radius: 56, opacity: 1 },
        { ...words, id: "b", y: top + 22, h: 176, text: "B", fontSize: 150, fontWeight: 700, color: "#0e0e0f" },
        { ...words, id: "name", y: top + mark + 34, h: 150, text: "Boardly", fontSize: 120, fontWeight: 700, color: "#d9d9de", shine: SHINE },
        ...(hint ? [{ ...words, id: "hint", y: H - 120, h: 44, text: hint, fontSize: 30, fontWeight: 400 as const, color: "#8d8d96" }] : []),
      ],
    }],
  };
}

/** The same as a picture on the dashboard. */
export const BOARDLY_SLIDE: Slide = boardlyScreen().slides[0];
