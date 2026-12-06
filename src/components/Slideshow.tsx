"use client";
import { useEffect, useState } from "react";
import { CANVAS_H, CANVAS_W, type Design } from "@/lib/design";
import { SlideView } from "./SlideView";

/**
 * Full-viewport slideshow, letterboxed to 16:9. Used by the TV player and the editor's preview.
 * `paused`: something covers the whole board (the TV's Home screen), so it draws nothing and its effects and
 * videos stop, leaving the TV's small processor to the screen on top; it carries on from the same slide after.
 */
export function Slideshow({ design, paused = false, onIndex }: { design: Design; paused?: boolean; onIndex?: (i: number, of: number) => void }) {
  const [index, setIndex] = useState(0);
  const [scale, setScale] = useState(1);
  const slides = design.slides;

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / CANVAS_W, window.innerHeight / CANVAS_H));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Restart on a new design (e.g. the store edited their menu) without leaving an out-of-range index.
  useEffect(() => setIndex(0), [design]);

  const slide = slides[Math.min(index, slides.length - 1)];
  const at = Math.min(index, slides.length - 1);
  useEffect(() => { onIndex?.(at, slides.length); }, [at, slides.length, onIndex]);
  useEffect(() => {
    if (paused || slides.length < 2 || !slide) return;
    const t = setTimeout(() => setIndex((i) => (i + 1) % slides.length), slide.duration * 1000);
    return () => clearTimeout(t);
  }, [index, slides.length, slide, paused]);

  if (!slide || paused) return null;
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", display: "grid", placeItems: "center", overflow: "hidden", cursor: "none" }}>
      <div key={slide.id + ":" + index} className="slide-fade">
        <SlideView slide={slide} scale={scale} crisp effects />
      </div>
    </div>
  );
}
