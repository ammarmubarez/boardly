"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { canvasOf, transitionInto, type Design, type Slide } from "@/lib/design";
import { SlideClock, SlideView } from "./SlideView";

export type Rotation = 0 | 90 | 270;

/**
 * Full-viewport slideshow, letterboxed to the menu's shape. Used by the TV player and the editor's preview.
 * `paused`: something covers the whole board (the TV's Home screen), so it draws nothing and its effects and
 * videos stop, leaving the TV's small processor to the screen on top; it carries on from the same slide after.
 * `clock` (the TV player): which slide shows is worked out from the server's clock, so every TV showing the menu
 * (and every TV with the same slide times) changes slide at the same moment, whenever each one started.
 * `rotate`: the TV is turned on its side; the menu is turned this many degrees to stand upright (270 for a TV turned clockwise). `part`: this TV is one of several side by side
 * showing one wide menu (0 = the leftmost).
 */
export function Slideshow({ design, paused = false, onIndex, clock, rotate = 0, part, start = 0 }: {
  design: Design; paused?: boolean; onIndex?: (i: number, of: number) => void;
  clock?: () => number; rotate?: Rotation; part?: number | null;
  /** the slide to begin with (the editor's "Play from this slide"; TVs follow the clock) */
  start?: number;
}) {
  const [index, setIndex] = useState(start);
  // when the slide on screen began, on the clock the slides keep (videos start from where the slide is)
  const [began, setBegan] = useState(0);
  const [view, setView] = useState({ w: 1920, h: 1080 });
  const slides = design.slides;
  const canvas = canvasOf(design);
  const sideways = rotate === 90 || rotate === 270;
  const piece = canvas.across > 1 && part != null && part >= 0 ? Math.min(part, canvas.across - 1) : null;
  const shown = piece == null ? { x: 0, w: canvas.w } : { x: piece * canvas.tvW, w: canvas.tvW };

  useEffect(() => {
    const fit = () => setView(sideways ? { w: window.innerHeight, h: window.innerWidth } : { w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [sideways]);
  const scale = Math.min(view.w / shown.w, view.h / canvas.h);

  // Restart on a new design (e.g. the store edited their menu) without leaving an out-of-range index.
  useEffect(() => { if (!clock) setIndex(start); }, [design, clock]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = Math.min(index, slides.length - 1);
  const slide = slides[at];
  useEffect(() => { onIndex?.(at, slides.length); }, [at, slides.length, onIndex]);

  // timed by the server's clock: the slide whose turn it is now, and a timer for the next change
  useEffect(() => {
    if (!clock || paused || slides.length === 0) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = clock();
      const { i, left } = slideAt(slides.map((s) => s.duration), now);
      setIndex(i);
      setBegan(now - (slides[i].duration * 1000 - left));
      if (slides.length > 1) t = setTimeout(tick, Math.max(50, left));
    };
    tick();
    return () => clearTimeout(t);
  }, [clock, paused, slides]);

  // timed on its own (the editor's preview)
  useEffect(() => {
    if (clock || paused || slides.length < 2 || !slide) return;
    const t = setTimeout(() => { setIndex((i) => (i + 1) % slides.length); setBegan(Date.now()); }, slide.duration * 1000);
    return () => clearTimeout(t);
  }, [clock, index, slides.length, slide, paused]);

  // The slide that's leaving stays under the new one until the transition is over. Worked out while rendering
  // (not after), so the new slide never shows for a frame on its own.
  const key = slide ? slide.id + ":" + at : "";
  const into = transitionInto(design, at);
  const [pair, setPair] = useState<{ cur: { key: string; slide: Slide } | null; out: { key: string; slide: Slide } | null }>({ cur: null, out: null });
  if (slide && pair.cur?.key !== key) setPair({ cur: { key, slide }, out: pair.cur && into.seconds > 0 ? pair.cur : null });
  else if (slide && pair.cur && pair.cur.slide !== slide) setPair({ cur: { key, slide }, out: pair.out }); // same slide, edited
  useEffect(() => {
    if (!pair.out) return;
    const t = setTimeout(() => setPair((p) => ({ ...p, out: null })), into.seconds * 1000 + 100);
    return () => clearTimeout(t);
  }, [pair.out, into.seconds]);
  const leaving = pair.out;

  if (!slide || paused) return null;
  const drift = design.motion === "slow-zoom";
  const layer = (s: Slide, k: string, role: "in" | "out") => (
    <div key={k} className={`tr-layer tr-${role} tr-${into.style}`} style={{ "--tr": `${into.seconds}s` } as CSSProperties}>
      <div className={drift && !s.elements.some((e) => e.type === "video") ? "tr-drift" : undefined} style={{ "--dur": `${s.duration + into.seconds}s` } as CSSProperties}>
        <SlideView slide={s} scale={scale} crisp effects canvas={canvas} part={piece == null ? undefined : shown} />
      </div>
    </div>
  );
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", display: "grid", placeItems: "center", overflow: "hidden", cursor: "none" }}>
      {/* centred on the screen before turning, so a sideways box taller than the screen isn't pinned to its top */}
      <div style={{ position: "absolute", left: "50%", top: "50%", width: view.w, height: view.h, display: "grid", placeItems: "center",
        transform: `translate(-50%, -50%)${rotate ? ` rotate(${rotate}deg)` : ""}` }}>
        <SlideClock.Provider value={clock ? { began, now: clock } : null}>
          <div className="tr-stage">
            {leaving && leaving.key !== key && layer(leaving.slide, leaving.key, "out")}
            {layer(slide, key, "in")}
          </div>
        </SlideClock.Provider>
      </div>
    </div>
  );
}

/** Which slide is on at time `now` (ms) when the slides take turns forever from 1970, and ms until the next one. */
export function slideAt(durations: number[], now: number): { i: number; left: number } {
  const total = durations.reduce((t, d) => t + d * 1000, 0);
  if (total <= 0) return { i: 0, left: 60_000 };
  let pos = ((now % total) + total) % total;
  for (let i = 0; i < durations.length; i++) {
    const d = durations[i] * 1000;
    if (pos < d) return { i, left: d - pos };
    pos -= d;
  }
  return { i: 0, left: durations[0] * 1000 };
}
