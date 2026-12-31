"use client";
import { useEffect, useRef } from "react";
import type { SlideEffect } from "@/lib/design";

/**
 * The seasonal moving backdrops: snow falling (winter), leaves tumbling (fall), blossom petals drifting (spring),
 * warm glints of light rising (summer), and for Ramadan and Eid lanterns swaying under the stars, or a crescent moon. A few dozen shapes on a plain 2D canvas at 30 fps, light enough for a TV
 * stick, drawn behind everything on the slide. `strength` sets how many there are and how visible.
 */
const W = 1280, H = 720;
type Kind = "snow" | "leaves" | "petals" | "sun" | "lanterns" | "crescent";
interface P { x: number; y: number; r: number; vx: number; vy: number; a: number; va: number; phase: number; c: number }

const COUNT: Record<Kind, number> = { snow: 110, leaves: 26, petals: 40, sun: 45, lanterns: 70, crescent: 90 };
/** lanterns hanging along the top of a "lanterns" backdrop (the rest of its parts are stars) */
const LANTERNS = 7;

function spawn(kind: Kind, anywhere: boolean): P {
  const rnd = Math.random;
  const r = kind === "snow" ? 1.4 + rnd() * 3.2 : kind === "leaves" ? 13 + rnd() * 11 : kind === "petals" ? 5 + rnd() * 5 : 2 + rnd() * 5;
  const p: P = { x: rnd() * W, y: anywhere ? rnd() * H : -30, r, vx: 0, vy: 0, a: rnd() * Math.PI * 2, va: (rnd() - 0.5) * 0.05, phase: rnd() * Math.PI * 2, c: rnd() };
  if (kind === "snow") { p.vy = 0.35 + r * 0.18; p.vx = (rnd() - 0.5) * 0.2; }
  if (kind === "leaves") { p.vy = 0.7 + rnd() * 0.6; p.vx = (rnd() - 0.3) * 0.5; p.va = (rnd() - 0.5) * 0.06; }
  if (kind === "petals") { p.vy = 0.45 + rnd() * 0.4; p.vx = 0.35 + rnd() * 0.5; if (!anywhere) p.x = rnd() * W - W * 0.3; }
  if (kind === "sun") { p.vy = -(0.15 + rnd() * 0.3); p.vx = (rnd() - 0.5) * 0.15; if (!anywhere) p.y = H + 20; }
  if (kind === "lanterns" || kind === "crescent") { p.r = 0.6 + rnd() * 1.6; p.y = rnd() * H * 0.92; }  // stars stay put and twinkle
  return p;
}

/** One Ramadan lantern (fanoos) hanging on its string from the top edge: dome, glowing glass body and finial. */
function lantern(ctx: CanvasRenderingContext2D, p: P, e: SlideEffect, t: number, s: number) {
  const glow = e.color, metal = e.highlight ?? "#f2d27a";
  const size = p.r, len = p.y;
  const flicker = 0.82 + 0.18 * Math.sin(t * 2.3 + p.phase) * Math.sin(t * 1.1 + p.phase * 2);
  ctx.save();
  ctx.translate(p.x, 0);
  ctx.rotate(Math.sin(t * 0.7 + p.phase) * 0.05);  // a gentle sway from the top
  ctx.strokeStyle = rgba(metal, 0.55 * s); ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, len); ctx.stroke();
  ctx.translate(0, len);
  const w = size, h = size * 1.5;
  // soft light around it
  const halo = ctx.createRadialGradient(0, h * 0.75, 0, 0, h * 0.75, w * 2.6);
  halo.addColorStop(0, rgba(glow, 0.38 * s * flicker)); halo.addColorStop(1, rgba(glow, 0));
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, h * 0.75, w * 2.6, 0, Math.PI * 2); ctx.fill();
  // ring, dome
  ctx.strokeStyle = rgba(metal, 0.9 * s); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 3, 3, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = rgba(metal, 0.92 * s);
  ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(w * 0.55, h * 0.28); ctx.lineTo(-w * 0.55, h * 0.28); ctx.closePath(); ctx.fill();
  ctx.fillRect(-w * 0.6, h * 0.28, w * 1.2, h * 0.07);
  // glass body: wider in the middle, glowing from inside
  const body = ctx.createLinearGradient(0, h * 0.35, 0, h * 1.15);
  body.addColorStop(0, rgba(glow, 0.7 * s * flicker)); body.addColorStop(0.5, rgba("#fff6d8", 0.85 * s * flicker)); body.addColorStop(1, rgba(glow, 0.7 * s * flicker));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, h * 0.35); ctx.lineTo(w * 0.5, h * 0.35); ctx.lineTo(w * 0.62, h * 0.75);
  ctx.lineTo(w * 0.45, h * 1.15); ctx.lineTo(-w * 0.45, h * 1.15); ctx.lineTo(-w * 0.62, h * 0.75); ctx.closePath(); ctx.fill();
  // metal frame over the glass
  ctx.strokeStyle = rgba(metal, 0.85 * s); ctx.lineWidth = 1.3; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, h * 0.35); ctx.lineTo(0, h * 1.15); ctx.moveTo(-w * 0.62, h * 0.75); ctx.lineTo(w * 0.62, h * 0.75); ctx.stroke();
  // base and finial
  ctx.fillStyle = rgba(metal, 0.92 * s);
  ctx.fillRect(-w * 0.5, h * 1.15, w, h * 0.07);
  ctx.beginPath(); ctx.moveTo(-w * 0.28, h * 1.22); ctx.lineTo(w * 0.28, h * 1.22); ctx.lineTo(0, h * 1.42); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** A star: a small point of light that slowly twinkles. */
function star(ctx: CanvasRenderingContext2D, p: P, col: string, t: number, s: number) {
  const tw = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(t * (0.8 + p.c) + p.phase), 3);
  ctx.fillStyle = rgba(col, 0.9 * s * tw);
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  if (p.r > 1.7) {  // the brighter ones get a little cross of light
    ctx.strokeStyle = rgba(col, 0.45 * s * tw); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(p.x - p.r * 3, p.y); ctx.lineTo(p.x + p.r * 3, p.y); ctx.moveTo(p.x, p.y - p.r * 3); ctx.lineTo(p.x, p.y + p.r * 3); ctx.stroke();
  }
}

/** The crescent moon in the top-right corner, with a soft glow; the inner circle is cut out of the canvas. */
function moon(ctx: CanvasRenderingContext2D, e: SlideEffect, s: number) {
  const col = e.highlight ?? "#fff2c4", x = W * 0.9, y = H * 0.12, r = 32;
  ctx.save();
  const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.4);
  halo.addColorStop(0, rgba(col, 0.18 * s)); halo.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, Math.PI * 2); ctx.fill();
  // soft enough that prices drawn over it stay easy to read
  ctx.fillStyle = rgba(col, 0.6 * Math.max(0.5, s));
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.beginPath(); ctx.arc(x + r * 0.42, y - r * 0.22, r * 0.86, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

const rgbCache = new Map<string, string>();
function rgbPrefix(hex: string): string {
  let hit = rgbCache.get(hex);
  if (hit) return hit;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  hit = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  rgbCache.set(hex, hit);
  return hit;
}

function rgba(hex: string, alpha: number) {
  return `rgba(${rgbPrefix(hex)},${alpha.toFixed(3)})`;
}

type SpriteCache = { key: string; snowMain: HTMLCanvasElement; snowAlt: HTMLCanvasElement; sun: HTMLCanvasElement };
function makeGlowSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const gctx = c.getContext("2d");
  if (!gctx) return c;
  const half = size / 2;
  const g = gctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  gctx.fillStyle = g;
  gctx.fillRect(0, 0, size, size);
  return c;
}
function getSprites(cache: { current: SpriteCache | null }, main: string, second: string): SpriteCache {
  const key = `${main}|${second}`;
  if (cache.current?.key === key) return cache.current;
  const next: SpriteCache = {
    key,
    snowMain: makeGlowSprite(32, [[0, rgba(main, 0.95)], [1, rgba(main, 0)]]),
    snowAlt: makeGlowSprite(32, [[0, rgba(second, 0.95)], [1, rgba(main, 0)]]),
    sun: makeGlowSprite(64, [[0, rgba(second, 0.9)], [0.35, rgba(main, 0.45)], [1, rgba(main, 0)]]),
  };
  cache.current = next;
  return next;
}

function draw(ctx: CanvasRenderingContext2D, kind: Kind, p: P, e: SlideEffect, t: number, s: number, sprites: SpriteCache | null) {
  const main = e.color, second = e.highlight ?? "#ffffff";
  const col = p.c < 0.5 ? main : second;
  if (kind === "snow" && sprites) {
    const rad = p.r * 1.8;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = s;
    ctx.drawImage(p.c < 0.7 ? sprites.snowMain : sprites.snowAlt, p.x - rad, p.y - rad, rad * 2, rad * 2);
    ctx.globalAlpha = prev;
    return;
  }
  if (kind === "sun" && sprites) {
    const twinkle = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.6 + p.phase), 2);
    const rad = p.r * 3;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = s * twinkle;
    ctx.drawImage(sprites.sun, p.x - rad, p.y - rad, rad * 2, rad * 2);
    ctx.globalAlpha = prev;
    return;
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  if (kind === "snow") {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 1.8);
    g.addColorStop(0, rgba(p.c < 0.7 ? main : second, 0.95 * s));
    g.addColorStop(1, rgba(main, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, p.r * 1.8, 0, Math.PI * 2); ctx.fill();
  } else if (kind === "leaves") {
    // a leaf turning over as it falls: squash it across its width as it spins
    ctx.rotate(p.a);
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(p.phase + t * 1.3)));
    ctx.fillStyle = rgba(col, 0.85 * s);
    ctx.beginPath();
    ctx.moveTo(0, -p.r);
    ctx.quadraticCurveTo(p.r * 0.75, -p.r * 0.2, 0, p.r);
    ctx.quadraticCurveTo(-p.r * 0.75, -p.r * 0.2, 0, -p.r);
    ctx.fill();
    ctx.strokeStyle = rgba("#000000", 0.18 * s); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -p.r * 0.9); ctx.lineTo(0, p.r * 1.25); ctx.stroke();
  } else if (kind === "petals") {
    ctx.rotate(p.a);
    ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.phase + t)));
    ctx.fillStyle = rgba(col, 0.8 * s);
    ctx.beginPath();
    ctx.moveTo(0, -p.r);
    ctx.bezierCurveTo(p.r, -p.r * 0.6, p.r * 0.6, p.r, 0, p.r * 0.75);
    ctx.bezierCurveTo(-p.r * 0.6, p.r, -p.r, -p.r * 0.6, 0, -p.r);
    ctx.fill();
  } else {
    const twinkle = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.6 + p.phase), 2);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 3);
    g.addColorStop(0, rgba(second, 0.9 * s * twinkle));
    g.addColorStop(0.35, rgba(main, 0.45 * s * twinkle));
    g.addColorStop(1, rgba(main, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, p.r * 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function Seasonal({ effect, animate = true }: { effect: SlideEffect; animate?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(effect);
  const spriteRef = useRef<SpriteCache | null>(null);
  live.current = effect;
  const kind = effect.type as Kind;

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const strength = () => Math.max(0.1, Math.min(1, live.current.strength ?? 0.7));
    const parts = Array.from({ length: Math.round(COUNT[kind] * (0.5 + strength() / 2)) }, () => spawn(kind, true));
    if (kind === "lanterns") {
      // lanterns spread along the top at different heights (x across, y = string length, r = size); the rest are stars
      for (let i = 0; i < LANTERNS && i < parts.length; i++) {
        const p = parts[i];
        p.x = W * (0.07 + (0.86 * i) / (LANTERNS - 1)) + (Math.random() - 0.5) * 30;
        p.y = 8 + ((i * 29) % 46) + Math.random() * 10;  // short strings: they hang in the top band, above most prices
        p.r = 16 + ((i * 7) % 3) * 3;
      }
    }
    let raf = 0, last = 0;
    const start = performance.now();
    const frame = (now: number) => {
      if (animate) raf = requestAnimationFrame(frame);
      if (animate && (document.hidden || now - last < 32)) return;
      last = now;
      const t = animate ? (now - start) / 1000 : 2;
      const s = strength();
      ctx.clearRect(0, 0, W, H);
      const e = live.current;
      if (kind === "lanterns" || kind === "crescent") {
        for (let i = 0; i < parts.length; i++) if (kind === "crescent" || i >= LANTERNS) star(ctx, parts[i], kind === "crescent" ? e.color : e.highlight ?? "#fff2c4", t, s);
        if (kind === "crescent") moon(ctx, e, s);
        else for (let i = 0; i < LANTERNS && i < parts.length; i++) lantern(ctx, parts[i], e, t, s);
        return;
      }
      const sprites = (kind === "snow" || kind === "sun") ? getSprites(spriteRef, e.color, e.highlight ?? "#ffffff") : null;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (animate) {
          const sway = Math.sin(t * 0.8 + p.phase);
          p.x += p.vx + sway * (kind === "snow" ? 0.25 : kind === "leaves" ? 0.9 : kind === "petals" ? 0.5 : 0.12);
          p.y += p.vy;
          p.a += p.va;
          if (p.y > H + 30 || p.y < -40 || p.x > W + 40 || p.x < -60) parts[i] = spawn(kind, false);
        }
        draw(ctx, kind, p, e, t, s, sprites);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [kind, animate, animate ? "" : JSON.stringify(effect)]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={ref} width={W} height={H} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}
