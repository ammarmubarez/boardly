"use client";
import { canvasOf, thumbFit, type ScreenFormat, type Slide } from "@/lib/design";
import { SlideView } from "./SlideView";

/**
 * A small picture of a menu's slide in a w × h box (16:9 unless told otherwise). A landscape menu fills it; a portrait
 * menu or one spread over several TVs is fitted inside, on black, the way it looks.
 */
export function MenuThumb({ slide, screen, w, h, effects = false }: { slide: Slide; screen?: ScreenFormat | null; w: number; h?: number; effects?: boolean }) {
  const c = canvasOf({ screen: screen ?? undefined });
  const box = { w, h: h ?? Math.round((w * 9) / 16) };
  const f = thumbFit(c, box.w, box.h);
  const fills = Math.abs(f.w - box.w) < 1 && Math.abs(f.h - box.h) < 1;
  if (fills) return <SlideView slide={slide} scale={f.scale} canvas={c} playVideo={false} effects={effects} />;
  return (
    <span className="menu-thumb-box" style={{ width: box.w, height: box.h }}>
      <SlideView slide={slide} scale={f.scale} canvas={c} playVideo={false} effects={effects} />
    </span>
  );
}
