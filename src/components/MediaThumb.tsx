"use client";
import { useEffect, useRef, useState } from "react";
import { assetUrl } from "./SlideView";

/**
 * A picture or video as a small preview. A video shows a real frame from it (a second in) and its length, read once
 * in the browser when it scrolls into view, then kept for this visit. Browsers don't reliably paint a frame for a
 * <video preload="metadata">, so the frame is drawn onto a canvas instead.
 */
type Info = { img: string | null; seconds: number | null };
const done = new Map<string, Info>();
const pending = new Map<string, Promise<Info>>();
let running = 0;
const queue: (() => void)[] = [];
const next = () => { running--; queue.shift()?.(); };

function grab(id: string): Promise<Info> {
  const hit = done.get(id);
  if (hit) return Promise.resolve(hit);
  try {
    const saved = sessionStorage.getItem(`bd-thumb:${id}`);
    if (saved) { const v = JSON.parse(saved) as Info; done.set(id, v); return Promise.resolve(v); }
  } catch {}
  const p = pending.get(id);
  if (p) return p;
  const job = new Promise<Info>((resolve) => {
    const start = () => {
      running++;
      const v = document.createElement("video");
      let seconds: number | null = null;
      const finish = (img: string | null) => {
        clearTimeout(t); v.removeAttribute("src"); v.load(); next();
        const info = { img, seconds };
        done.set(id, info); pending.delete(id);
        if (img) { try { sessionStorage.setItem(`bd-thumb:${id}`, JSON.stringify(info)); } catch {} }
        resolve(info);
      };
      const t = setTimeout(() => finish(null), 25_000);
      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.onloadedmetadata = () => {
        seconds = Number.isFinite(v.duration) ? v.duration : null;
        v.currentTime = Math.min(1, (seconds ?? 2) / 3);
      };
      v.onseeked = () => {
        try {
          const w = 320, h = Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16));
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          c.getContext("2d")!.drawImage(v, 0, 0, w, h);
          finish(c.toDataURL("image/jpeg", 0.72));
        } catch { finish(null); }
      };
      v.onerror = () => finish(null);
      v.src = assetUrl(id);
    };
    // two at a time, so a long list doesn't ask Boardly for every video at once
    if (running < 2) start(); else queue.push(start);
  });
  pending.set(id, job);
  return job;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function MediaThumb({ id, mime, fit }: { id: string; mime: string; fit?: "cover" | "contain" }) {
  const video = mime.startsWith("video/");
  // a picture is shown whole (a logo mustn't be cropped); a video fills the box
  fit ??= video ? "cover" : "contain";
  const ref = useRef<HTMLSpanElement>(null);
  const [info, setInfo] = useState<Info | null>(() => (video ? done.get(id) ?? null : null));
  useEffect(() => {
    if (!video || info) return;
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      grab(id).then((i) => live && setInfo(i));
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => { live = false; io.disconnect(); };
  }, [id, video, info]);

  return (
    <span ref={ref} className={`mthumb ${fit}`}>
      {video ? (
        info?.img
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={info.img} alt="" />
          : <span className={info ? "mthumb-none" : "mthumb-wait"} aria-hidden>
              {info && <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3z" fill="currentColor" /></svg>}
            </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={assetUrl(id)} alt="" loading="lazy" />
      )}
      {video && (
        <span className="mthumb-badge">
          <svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>
          {info?.seconds ? clock(info.seconds) : "Video"}
        </span>
      )}
    </span>
  );
}
