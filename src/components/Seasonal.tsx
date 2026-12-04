"use client";
import { useEffect, useRef } from "react";
import type { SlideEffect } from "@/lib/design";

/**
 * The seasonal moving backdrops: snow falling (winter), leaves tumbling (fall), blossom petals drifting (spring) and
 * warm glints of light rising (summer). A few dozen shapes on a plain 2D canvas at 30 fps, light enough for a TV
 * stick, drawn behind everything on the slide. `strength` sets how many there are and how visible.
 */
const W = 1280, H = 720;
type Kind = "snow" | "leaves" | "petals" | "sun";
interface P { x: number; y: number; r: number; vx: number; vy: number; a: number; va: number; phase: number; c: number }

const COUNT: Record<Kind, number> = { snow: 110, leaves: 26, petals: 40, sun: 45 };

function spawn(kind: Kind, anywhere: boolean): P {
  const rnd = Math.random;
  const r = kind === "snow" ? 1.4 + rnd() * 3.2 : kind === "leaves" ? 13 + rnd() * 11 : kind === "petals" ? 5 + rnd() * 5 : 2 + rnd() * 5;
  const p: P = { x: rnd() * W, y: anywhere ? rnd() * H : -30, r, vx: 0, vy: 0, a: rnd() * Math.PI * 2, va: (rnd() - 0.5) * 0.05, phase: rnd() * Math.PI * 2, c: rnd() };
  if (kind === "snow") { p.vy = 0.35 + r * 0.18; p.vx = (rnd() - 0.5) * 0.2; }
  if (kind === "leaves") { p.vy = 0.7 + rnd() * 0.6; p.vx = (rnd() - 0.3) * 0.5; p.va = (rnd() - 0.5) * 0.06; }
  if (kind === "petals") { p.vy = 0.45 + rnd() * 0.4; p.vx = 0.35 + rnd() * 0.5; if (!anywhere) p.x = rnd() * W - W * 0.3; }
  if (kind === "sun") { p.vy = -(0.15 + rnd() * 0.3); p.vx = (rnd() - 0.5) * 0.15; if (!anywhere) p.y = H + 20; }
  return p;
}

function rgba(hex: string, alpha: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha.toFixed(3)})`;
}

function draw(ctx: CanvasRenderingContext2D, kind: Kind, p: P, e: SlideEffect, t: number, s: number) {
  const main = e.color, second = e.highlight ?? "#ffffff";
  const col = p.c < 0.5 ? main : second;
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
  live.current = effect;
  const kind = effect.type as Kind;

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const strength = () => Math.max(0.1, Math.min(1, live.current.strength ?? 0.7));
    const parts = Array.from({ length: Math.round(COUNT[kind] * (0.5 + strength() / 2)) }, () => spawn(kind, true));
    let raf = 0, last = 0;
    const start = performance.now();
    const frame = (now: number) => {
      if (animate) raf = requestAnimationFrame(frame);
      if (animate && now - last < 32) return;
      last = now;
      const t = animate ? (now - start) / 1000 : 2;
      const s = strength();
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (animate) {
          const sway = Math.sin(t * 0.8 + p.phase);
          p.x += p.vx + sway * (kind === "snow" ? 0.25 : kind === "leaves" ? 0.9 : kind === "petals" ? 0.5 : 0.12);
          p.y += p.vy;
          p.a += p.va;
          if (p.y > H + 30 || p.y < -40 || p.x > W + 40 || p.x < -60) parts[i] = spawn(kind, false);
        }
        draw(ctx, kind, p, live.current, t, s);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [kind, animate, animate ? "" : JSON.stringify(effect)]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={ref} width={W} height={H} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}
