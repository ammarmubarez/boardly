"use client";
import { useEffect, useRef, useState } from "react";
import type { ScreenFormat, Slide } from "@/lib/design";
import { MenuThumb } from "./MenuThumb";

/** A menu's picture that fills whatever width its card has (16:9), drawn once it's near the screen. */
export function FitThumb({ slide, screen }: { slide?: Slide | null; screen?: ScreenFormat | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let near = false;
    const measure = () => { if (near && el.clientWidth) setW(el.clientWidth); };
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { near = true; measure(); io.disconnect(); } }, { rootMargin: "400px" });
    const ro = new ResizeObserver(measure);
    io.observe(el); ro.observe(el);
    return () => { io.disconnect(); ro.disconnect(); };
  }, []);
  return <span className="fit-thumb" ref={ref}>{slide && w > 0 && <MenuThumb slide={slide} screen={screen} w={w} />}</span>;
}
