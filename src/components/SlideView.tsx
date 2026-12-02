"use client";
import type { CSSProperties } from "react";
import { CANVAS_H, CANVAS_W, type El, type MenuEl, type Slide } from "@/lib/design";

export const assetUrl = (id: string) => `/api/assets/${id}`;

function MenuBlock({ el }: { el: MenuEl }) {
  return (
    <div style={{ width: "100%", height: "100%", overflow: "hidden", fontFamily: el.fontFamily, color: el.color }}>
      {el.title && (
        <div style={{ fontSize: el.titleSize, fontWeight: 800, color: el.titleColor, lineHeight: 1.1, marginBottom: el.itemSize * 0.5 }}>
          {el.title}
        </div>
      )}
      {el.items.map((it, i) => (
        <div key={i} style={{ marginBottom: el.itemSize * 0.45 }}>
          <div style={{ display: "flex", alignItems: "baseline", fontSize: el.itemSize, fontWeight: 600, lineHeight: 1.2 }}>
            <span>{it.name}</span>
            <span style={{ flex: 1, borderBottom: `3px dotted ${el.color}55`, margin: "0 14px", transform: "translateY(-6px)" }} />
            <span style={{ color: el.priceColor, fontWeight: 800 }}>{it.price}</span>
          </div>
          {it.description && (
            <div style={{ fontSize: el.itemSize * 0.62, opacity: 0.75, marginTop: 2, lineHeight: 1.25 }}>{it.description}</div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Renders the *content* of one element. Positioning is done by the caller. */
export function ElementContent({ el, playVideo = true }: { el: El; playVideo?: boolean }) {
  switch (el.type) {
    case "text":
      return (
        <div
          style={{
            width: "100%", height: "100%", overflow: "hidden", whiteSpace: "pre-wrap", lineHeight: 1.15,
            fontSize: el.fontSize, fontWeight: el.fontWeight, fontFamily: el.fontFamily, color: el.color, textAlign: el.align,
          }}
        >
          {el.text}
        </div>
      );
    case "shape":
      return <div style={{ width: "100%", height: "100%", background: el.fill, borderRadius: el.radius, opacity: el.opacity }} />;
    case "image":
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={assetUrl(el.assetId)} alt="" draggable={false}
          style={{ width: "100%", height: "100%", objectFit: el.fit, borderRadius: el.radius, display: "block" }} />
      );
    case "video":
      return playVideo ? (
        <video src={assetUrl(el.assetId)} autoPlay muted loop playsInline style={{ width: "100%", height: "100%", objectFit: el.fit, display: "block" }} />
      ) : (
        <video src={assetUrl(el.assetId) + "#t=0.1"} muted playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: el.fit, display: "block" }} />
      );
    case "menu":
      return <MenuBlock el={el} />;
  }
}

/**
 * One slide at a given scale. `children` is rendered on top in canvas coordinates (the editor
 * puts its selection handles there).
 */
export function SlideView({
  slide, scale, playVideo = true, children, style,
}: {
  slide: Slide; scale: number; playVideo?: boolean; children?: React.ReactNode; style?: CSSProperties;
}) {
  return (
    <div style={{ width: CANVAS_W * scale, height: CANVAS_H * scale, position: "relative", overflow: "hidden", background: slide.background, ...style }}>
      <div style={{ width: CANVAS_W, height: CANVAS_H, transform: `scale(${scale})`, transformOrigin: "0 0", position: "absolute", left: 0, top: 0 }}>
        {slide.elements.map((el) => (
          <div key={el.id} style={{ position: "absolute", left: el.x, top: el.y, width: el.w, height: el.h }}>
            <ElementContent el={el} playVideo={playVideo} />
          </div>
        ))}
        {children}
      </div>
    </div>
  );
}
