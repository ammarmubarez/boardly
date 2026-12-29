"use client";
import { useEffect, useMemo, useState } from "react";
import { assetUrl, SlideView } from "@/components/SlideView";
import { fillsCanvas, tableHeight, type Canvas, type Design, type El, type MenuEl, type Slide, type TableEl } from "@/lib/design";
import { matchStyle, SECTION_LOOKS } from "@/lib/section-looks";

type Section = TableEl | MenuEl;
export type Tone = "light" | "dark" | undefined;

/** Whether the picture filling a slide is a light or a dark one, so letters put on it can be read. */
export function useTone(slide: Slide, cv: Canvas): Tone {
  const pic = [...slide.elements].reverse().find((e) => e.type === "image" && fillsCanvas(e, cv.w, cv.h));
  const id = pic?.type === "image" ? pic.assetId : null;
  const [tone, setTone] = useState<Tone>();
  useEffect(() => {
    setTone(undefined);
    if (!id) return;
    let on = true;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = 32; c.height = 18;
      const g = c.getContext("2d");
      if (!g || !on) return;
      g.fillStyle = slide.background.startsWith("#") ? slide.background : "#111"; g.fillRect(0, 0, 32, 18);
      g.drawImage(img, 0, 0, 32, 18);
      const d = g.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      setTone(sum / (d.length / 4) > 140 ? "light" : "dark");
    };
    img.src = assetUrl(id);
    return () => { on = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return tone;
}

/** The first lines of a section on the slide's own background. */
function Sample({ el, slide, cv, width }: { el: Section; slide: Slide; cv: Canvas; width: number }) {
  // two sizes are enough to see it, and lines that have a price under them
  const two = el.type === "table" ? el.columns.slice(0, 2).map(({ label }) => ({ label })) : [];
  const filled = el.type === "table" ? el.rows.filter((r) => r.prices.slice(0, 2).some((p) => p.trim())) : [];
  const few: Section = el.type === "table" ? { ...el, columns: two, rows: (filled.length ? filled : el.rows).slice(0, 3).map((r) => ({ name: r.name, prices: r.prices.slice(0, 2) })) } : { ...el, items: el.items.slice(0, 3) };
  // short lines, so the letters are big enough to judge
  const w = el.type === "table" ? el.itemSize * 7.5 + el.colWidth * two.length : Math.min(el.w, el.itemSize * 12), pad = Math.max(el.itemSize * 1.1, (el.panel?.pad ?? 0) + el.itemSize * 0.5);
  const h = few.type === "table" ? tableHeight(few) : few.titleSize * 1.2 + few.itemSize * (0.5 + 1.65 * few.items.length);
  const W = Math.max(w + 2 * pad, ((h + 2 * pad) * 16) / 11), H = (W * 11) / 16;
  const back = slide.elements.filter((e) => e.type === "image" && fillsCanvas(e, cv.w, cv.h)).map((e): El => ({ ...e, x: 0, y: 0, w: W, h: H, ...(e.type === "image" ? { fit: "cover" as const } : null) } as El));
  const at = { ...few, id: "sample", x: (W - w) / 2, y: Math.max(pad, (H - h) / 2), w, h } as El;
  return <SlideView slide={{ id: "s", duration: 1, background: slide.background, elements: [...back, at] }} scale={width / W} playVideo={false} canvas={{ w: W, h: H }} />;
}

/**
 * The ready-made designs for a section, each shown with the section's own first lines. `draw` gives the section in a
 * design. "Match this menu" comes first when there's something to match.
 */
export function SectionDesigns({ design, at, cv, draw, value, onPick, width }: {
  design: Design; at: number; cv: Canvas; draw: (style: string) => Section; value: string; onPick: (style: string) => void; width: number;
}) {
  const slide = design.slides[at];
  const cards = useMemo(() => [
    ...(matchStyle(design, at) ? [{ id: "match", name: "Match this menu", note: "The letters and colours the rest of the menu has" }] : []),
    ...SECTION_LOOKS,
  ].map((l) => ({ ...l, el: draw(l.id) })), [design, at, draw]);
  return (
    <div className="sdesigns" role="group" aria-label="Design" style={{ gridTemplateColumns: `repeat(auto-fill, ${width}px)` }}>
      {cards.map((c) => (
        <button key={c.id} type="button" className={`look${value === c.id ? " on" : ""}`} aria-pressed={value === c.id} onClick={() => onPick(c.id)} title={c.note}>
          <span className="look-thumb"><Sample el={c.el} slide={slide} cv={cv} width={width} /></span>
          <b>{c.name}</b>
        </button>
      ))}
    </div>
  );
}
