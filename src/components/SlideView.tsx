"use client";
import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { htmlBoardDoc } from "@/lib/prices";
import { Sparkles } from "./Sparkles";
import { Seasonal } from "./Seasonal";
import { serverNow } from "@/lib/clock";
import { localUrl } from "@/lib/media";
import { CANVAS_H, CANVAS_W, coveredVideos, noteLines, shineTiming, tableMetrics, type El, type HtmlEl, type VideoEl, videoLook, videoPlan, type MenuEl, type Panel, type Shine, type Slide, type TableEl } from "@/lib/design";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Squeezed further than this, letters look too narrow: the text is then also made smaller (scaled both ways). */
const MIN_SQUEEZE = 0.78;

/**
 * Single line of text that always fits its box: when it is wider, it is squeezed horizontally (never wrapped,
 * never overlapping what is next to it); past MIN_SQUEEZE it also shrinks in height so it stays readable.
 */
function FitText({ children, style, clip = true }: { children: React.ReactNode; style?: CSSProperties; clip?: boolean }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [k, setK] = useState(1);
  const textDep = typeof children === "string" || typeof children === "number" ? children : undefined;
  const fsDep = style?.fontSize;
  const ffDep = style?.fontFamily;
  const fwDep = style?.fontWeight;
  const lsDep = style?.letterSpacing;
  const padDep = style?.padding;
  useIsoLayoutEffect(() => {
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const o = outer.current, i = inner.current;
      if (!o || !i) return;
      const cs = getComputedStyle(o);
      const need = i.scrollWidth, avail = o.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const next = need > avail && avail > 0 ? avail / need : 1;
      setK((prev) => (Math.abs(prev - next) < 0.005 ? prev : next));
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => {});
    return () => { alive = false; };
  }, [textDep, fsDep, ffDep, fwDep, lsDep, padDep]);
  const sy = k < MIN_SQUEEZE ? k / MIN_SQUEEZE : 1;
  return (
    <div ref={outer} style={{ minWidth: 0, overflow: clip ? "hidden" : "visible", whiteSpace: "nowrap", ...style }}>
      <span ref={inner} style={{ display: "inline-block", transformOrigin: "left center", transform: k < 1 ? `scale(${k}, ${sy})` : undefined }}>
        {children}
      </span>
    </div>
  );
}

/**
 * Text box whose words always fit: when they need more room than the box has, the font is made smaller
 * (a few quick passes) instead of the last lines being cut off.
 */
function FitBlock({ style, children, deps }: { style: CSSProperties; children: React.ReactNode; deps: unknown[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  const key = JSON.stringify(deps);
  const lastKey = useRef(key);
  if (lastKey.current !== key) { lastKey.current = key; if (k !== 1) setK(1); }
  useIsoLayoutEffect(() => {
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const b = box.current;
      if (!b) return;
      const over = Math.max(b.scrollHeight / Math.max(1, b.clientHeight), b.scrollWidth / Math.max(1, b.clientWidth));
      if (b.scrollHeight - b.clientHeight > 3 || b.scrollWidth - b.clientWidth > 3)
        setK((prev) => (prev <= 0.3 ? prev : Math.max(0.3, prev * Math.min(0.97, 1 / Math.sqrt(over)))));
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => {});
    return () => { alive = false; };
  }, [key, k]);
  const fs = typeof style.fontSize === "number" ? style.fontSize * k : style.fontSize;
  return <div ref={box} style={{ ...style, fontSize: fs }}>{children}</div>;
}

/** The box behind a section, reaching a little past it on every side. */
export function PanelBox({ p }: { p?: Panel }) {
  if (!p) return null;
  return <div aria-hidden style={{ position: "absolute", inset: -p.pad, background: p.fill, borderRadius: p.radius ?? 0, boxSizing: "border-box",
    ...(p.border ? { border: `${p.borderWidth ?? 3}px ${p.dashed ? "dashed" : "solid"} ${p.border}` } : null) }} />;
}
/** Handwriting in capitals can't be read: those titles keep their small letters. */
const isScript = (font: string) => /cursive\s*$/.test(font);
/** A section title's own font and case. */
export const titleFace = (el: { fontFamily: string; titleFont?: string; uppercase?: boolean }): CSSProperties => {
  const f = el.titleFont || el.fontFamily;
  return { ...(el.titleFont ? { fontFamily: el.titleFont } : null), ...(isScript(f) ? { textTransform: "none" } : el.uppercase ? { textTransform: "uppercase" } : null) };
};
export const lineUnder = (c?: string): CSSProperties | null => (c ? { boxShadow: `inset 0 -2px 0 ${c}` } : null);

import { BADGE_BY_ID, type BadgeId } from "@/lib/badges";

function RowBadges({ badges, size }: { badges?: BadgeId[]; size: number }) {
  if (!badges?.length) return null;
  const fs = Math.max(11, Math.round(size * 0.44));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: Math.max(4, Math.round(fs * 0.4)), marginLeft: Math.max(8, Math.round(fs * 0.6)), verticalAlign: "middle" }}>
      {badges.map((id) => {
        const b = BADGE_BY_ID.get(id);
        if (!b) return null;
        return (
          <span key={id} style={{
            display: "inline-block",
            background: b.bg,
            color: b.fg,
            fontSize: fs,
            fontWeight: 800,
            lineHeight: 1.25,
            padding: `${Math.max(2, Math.round(fs * 0.16))}px ${Math.max(6, Math.round(fs * 0.5))}px`,
            borderRadius: 999,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            whiteSpace: "nowrap",
          }}>
            {b.short}
          </span>
        );
      })}
    </span>
  );
}

function TableBlock({ el }: { el: TableEl }) {
  const m = tableMetrics(el);
  const cols = el.columns.length;
  const grid: CSSProperties = {
    display: "grid",
    gridTemplateColumns: `minmax(0, 1fr)${cols ? ` repeat(${cols}, ${el.colWidth}px)` : ""}`,
  };
  const up: CSSProperties = el.uppercase ? { textTransform: "uppercase" } : {};
  const cell: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center", whiteSpace: "nowrap" };
  // price columns nudged to the left (dx) reach into the name column: names and the title stop short of them
  const reach = Math.max(0, ...el.columns.map((c, i) => -(c.dx ?? 0) - i * el.colWidth));
  const nameEnd: CSSProperties = reach ? { paddingRight: Math.ceil(reach + el.itemSize * 0.3) } : {};

  // consecutive columns with the same group label share one header cell
  const groups: { label: string; start: number; span: number; dx: number }[] = [];
  el.columns.forEach((c, i) => {
    const g = c.group ?? "";
    const last = groups[groups.length - 1];
    if (last && last.label === g) { last.span++; last.dx += c.dx ?? 0; }
    else groups.push({ label: g, start: i, span: 1, dx: c.dx ?? 0 });
  });

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", fontFamily: el.fontFamily, color: el.color, fontWeight: 700 }}>
      <PanelBox p={el.panel} />
      <div style={{ position: "relative" }}>
      {m.hasGroups && (
        <div style={{ ...grid, height: m.groupH, color: el.headerColor, fontSize: el.itemSize }}>
          <div />
          {groups.map((g, i) => (
            <div key={i} style={{ ...cell, gridColumn: `${g.start + 2} / span ${g.span}`, transform: `translateX(${g.dx / g.span}px)` }}>{g.label}</div>
          ))}
        </div>
      )}
      {m.hasHeader && (
        <div style={{ ...grid, height: m.headerH, alignItems: "center", marginBottom: m.gapH }}>
          <FitText clip={false} style={{ ...titleFace(el), lineHeight: 1, ...(el.columns.some((c) => c.label) ? nameEnd : { gridColumn: "1 / -1" }) }}><span style={tableTitleStyle(el)}>{el.title}</span></FitText>
          {el.columns.some((c) => c.label) && el.columns.map((c, i) => (
            <div key={i} style={{ ...cell, color: el.headerColor, fontSize: el.itemSize, transform: c.dx ? `translateX(${c.dx}px)` : undefined }}>{c.label}</div>
          ))}
        </div>
      )}
      {el.rows.map((r, ri) => (
        <div key={ri} style={{ ...grid, height: m.rowHeights[ri], alignItems: "start", gridTemplateRows: `${m.rowH}px`, ...lineUnder(ri < el.rows.length - 1 ? el.rowLine : "") }}>
          <FitText style={{ ...up, fontSize: el.itemSize, height: m.rowH, lineHeight: `${m.rowH}px`, ...nameEnd }}>
            {r.name}
            <RowBadges badges={r.badges} size={el.itemSize} />
          </FitText>
          {el.columns.map((c, i) => (
            <div key={i} style={{ ...cell, height: m.rowH, fontSize: el.itemSize, color: el.priceColor, transform: c.dx ? `translateX(${c.dx}px)` : undefined }}>{r.prices[i] ?? ""}</div>
          ))}
          {r.note && (
            // below the prices, so a note may use the whole width of the table
            <div style={{ gridColumn: "1 / -1", minWidth: 0, marginTop: -m.noteGap, opacity: 0.9 }}>
              {noteLines(r.note).map((line, li) => (
                <FitText key={li} style={{ ...up, fontSize: m.noteSize, height: m.noteLineH, lineHeight: `${m.noteLineH}px` }}>{line || "\u00a0"}</FitText>
              ))}
            </div>
          )}
        </div>
      ))}
      </div>
    </div>
  );
}

/** Category title of a price table: plain, glowing, white-on-colour badge (like a shop sign), or hollow letters. */
export function tableTitleStyle(el: Pick<TableEl, "titleSize" | "titleColor" | "titleGlow" | "titleBg" | "titleLetters">): CSSProperties {
  if (el.titleLetters) {
    const stroke = Math.max(1, Math.round(el.titleSize / 26 * 10) / 10);
    const line = Math.max(1, Math.round(el.titleSize / 30));
    return {
      fontSize: el.titleSize, fontWeight: 700, lineHeight: 1, letterSpacing: "0.01em", color: "transparent",
      WebkitTextStroke: `${stroke}px ${el.titleColor}`,
      ...(el.titleLetters === "engraved" ? {
        backgroundImage: `repeating-linear-gradient(135deg, ${el.titleColor} 0 ${line}px, transparent ${line}px ${line * 3.2}px)`,
        WebkitBackgroundClip: "text", backgroundClip: "text",
      } : {}),
      ...(el.titleBg ? { display: "inline-block", backgroundColor: el.titleBg, padding: "0.2em 0.45em 0.16em", borderRadius: "0.18em" } : {}),
    };
  }
  return {
    fontSize: el.titleSize, fontWeight: 900, color: el.titleColor, lineHeight: 1,
    textShadow: el.titleGlow ? `0 0 8px ${el.titleGlow}, 0 0 20px ${el.titleGlow}` : undefined,
    ...(el.titleBg ? { display: "inline-block", background: el.titleBg, padding: "0.2em 0.45em 0.16em", borderRadius: "0.18em" } : {}),
  };
}

/** A file's address; one this page just uploaded is shown straight from the computer (instant). */
export const assetUrl = (id: string) => localUrl(id) ?? `/api/assets/${id}`;

/**
 * Colours and timing for a shine. The band starts just outside the left edge and leaves past the right edge in
 * `sweep` seconds, then waits `pause` seconds. CSS keyframe percentages can't come from variables, so each
 * sweep/pause ratio gets its own small @keyframes rule, returned as `css` to render next to the element.
 */
function shineAnim(sh: Shine, base: string | undefined, startedAt: number | null): { style: CSSProperties; css: string } {
  const { sweep, pause } = shineTiming(sh);
  const total = sweep + pause;
  // Every shine runs on the wall clock, not from when it appeared: all shines on a board, and every TV in the
  // store (their clocks are set over the internet), sweep at the same moment. A negative delay jumps the
  // animation forward to where the clock says it should be.
  const delay = -((startedAt ?? 0) % Math.round(total * 1000));
  const at = Math.round((sweep / total) * 1000) / 10;
  // background-position where the band is just off the left / right edge (text has a narrower band than images)
  const [from, to] = base === undefined ? [96, 4] : [86, 14];
  const name = `bd-sh-${base === undefined ? "i" : "t"}-${String(at).replace(".", "_")}`;
  return {
    // before the page is live (server render) the band waits off the edge: the clock is only read in the browser
    style: { "--shine": sh.color, "--shine-base": base,
      ...(startedAt === null ? { animation: "none", backgroundPosition: `${from}% 50%` } : { animation: `${name} ${total}s linear ${delay}ms infinite` }) } as unknown as CSSProperties,
    css: `@keyframes ${name}{0%{background-position:${from}% 50%}${at}%,100%{background-position:${to}% 50%}}`,
  };
}

/**
 * The time this element's animation starts: read once, in the browser, right as the animation is applied. Server-rendered
 * pages (dashboard previews) start without it, so the server's clock never fixes a shine's position.
 */
function useStartedAt() {
  const epoch = useContext(ClockEpoch);
  const [t, setT] = useState<number | null>(null);
  useEffect(() => setT(serverNow()), [epoch]);
  return t;
}

function ShineText({ sh, color, text }: { sh: Shine; color: string; text: string }) {
  const a = shineAnim(sh, color, useStartedAt());
  return <><style>{a.css}</style><span className="bd-shine-text" style={a.style}>{text}</span></>;
}

function ShineMask({ sh, mask }: { sh: Shine; mask: string }) {
  const a = shineAnim(sh, undefined, useStartedAt());
  return <><style>{a.css}</style><div className="bd-shine" style={{ ...a.style, WebkitMask: mask, mask }} /></>;
}

function MenuBlock({ el }: { el: MenuEl }) {
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", fontFamily: el.fontFamily, color: el.color }}>
      <PanelBox p={el.panel} />
      <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {el.title && (
        <div style={{ ...titleFace(el), fontSize: el.titleSize, fontWeight: 800, color: el.titleColor, lineHeight: 1.1, marginBottom: el.itemSize * 0.5 }}>
          {el.title}
        </div>
      )}
      {el.items.map((it, i) => (
        <div key={i} style={{ marginBottom: el.itemSize * 0.45, ...lineUnder(i < el.items.length - 1 ? el.rowLine : "") }}>
          <div style={{ display: "flex", alignItems: "baseline", fontSize: el.itemSize, fontWeight: 600, lineHeight: 1.2 }}>
            <FitText style={{ flex: "0 1 auto" }}>{it.name}<RowBadges badges={it.badges} size={el.itemSize} /></FitText>
            <span style={{ flex: "1 0 24px", borderBottom: `3px dotted ${el.color}55`, margin: "0 14px", transform: "translateY(-6px)" }} />
            <span style={{ color: el.priceColor, fontWeight: 800, whiteSpace: "nowrap" }}>{it.price}</span>
          </div>
          {it.description && (
            <div style={{ fontSize: el.itemSize * 0.62, opacity: 0.75, marginTop: 2, lineHeight: 1.25 }}>{it.description}</div>
          )}
        </div>
      ))}
      </div>
    </div>
  );
}

/**
 * Free-form HTML board in a locked-down frame: sandbox="" means no scripts, forms or navigation, and the
 * page's own Content-Security-Policy blocks loading anything from other sites.
 */
function HtmlBlock({ el }: { el: HtmlEl }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  if (!origin) return null;
  return <iframe title="Menu board" sandbox="" srcDoc={htmlBoardDoc(el, origin)} scrolling="no"
    style={{ width: "100%", height: "100%", border: 0, display: "block", pointerEvents: "none", background: "transparent" }} />;
}

/** Renders the *content* of one element. Positioning is done by the caller. */
/**
 * On a TV: when the slide on screen began, on the server's clock. A video starts from where the slide is, so a TV
 * that comes on halfway through shows the same moment as the TVs beside it.
 */
export const SlideClock = createContext<{ began: number; now: () => number } | null>(null);
/**
 * Goes up when the TV's idea of the server's clock is corrected: shines take their place again on the new time. The
 * menu itself stays as it is; drawing it afresh would show black for a moment.
 */
export const ClockEpoch = createContext(0);
/** This slide is next, loading out of sight (Slideshow.tsx): its videos load and wait on their first picture. */
export const SlidePrepare = createContext(false);

/**
 * A see-through background. "screen" drops the black (the extra contrast pushes an almost-black backdrop to true
 * black first, so no faint box is left); "multiply" drops the white the same way.
 */
const blendStyle = (b: "screen" | "multiply" | undefined): CSSProperties | null =>
  b === "screen" ? { mixBlendMode: "screen", filter: "contrast(1.3)" } : b === "multiply" ? { mixBlendMode: "multiply", filter: "contrast(1.15) brightness(1.05)" } : null;

/** A video's look on screen: fit, corners, frame, see-through background and the video editor's colour and opacity. */
function videoStyle(el: VideoEl, visible = true): CSSProperties {
  const blend = blendStyle(el.blend);
  const filter = [blend?.filter, videoLook(el)].filter(Boolean).join(" ") || undefined;
  return {
    width: "100%", height: "100%", objectFit: el.fit, display: "block", borderRadius: el.radius ?? 0,
    opacity: visible ? el.opacity ?? 1 : 0,
    ...(el.framed && !el.blend ? { boxShadow: "0 24px 70px rgba(0,0,0,.45)", background: "#000" } : null),
    ...blend, filter,
  };
}

const MEDIA_ERRORS: Record<number, string> = { 1: "stopped", 2: "network error", 3: "can't decode it", 4: "format not supported" };
/** What a video did, for the TV's diagnostic log: the player page listens for these (src/app/player/Player.tsx). */
function videoNote(k: string, assetId: string, m: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("boardly:video", { detail: { k, assetId, m } }));
}

/**
 * Give the TV's video decoder back as soon as a video leaves the page. A removed <video> otherwise keeps its decoder
 * until the browser gets round to clearing it away, and a TV has only a few (the onn 4K logged
 * "kTooManyDecoders" after a slideshow of video slides had gone round for a while, and then showed nothing).
 */
function useFreeDecoder(ref: React.RefObject<HTMLVideoElement | null>, src: string) {
  useEffect(() => {
    const v = ref.current;
    // put back on a remount of the same element (React's development check unmounts and remounts once)
    if (v && !v.getAttribute("src")) { v.setAttribute("src", src); v.load(); }
    return () => { if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} } };
  }, [ref, src]);
}

/** What a video is doing, for the TV's log: "readyState 1, networkState 1, paused, 0 s buffered, 2 videos on the page". */
function videoState(v: HTMLVideoElement) {
  let buf = 0;
  try { if (v.buffered.length) buf = v.buffered.end(v.buffered.length - 1); } catch {}
  const n = typeof document !== "undefined" ? document.querySelectorAll("video").length : 0;
  return `readyState ${v.readyState}, networkState ${v.networkState}, ${v.paused ? "paused" : "playing"}, ${Math.round(buf * 10) / 10} s buffered, ${n} video${n === 1 ? "" : "s"} on the page`;
}

function Video({ el }: { el: VideoEl }) {
  const clock = useContext(SlideClock);
  const ref = useRef<HTMLVideoElement>(null);
  const { start, end, speed } = videoPlan(el);
  const trimmed = start > 0 || end != null;
  // without a clock (the editor) it loops, so it keeps playing while you work
  const looping = !el.once || !clock;
  // the next slide, loading out of sight: wait on the first picture, and play from the start once it's on screen
  const preparing = useContext(SlidePrepare);
  const prepRef = useRef(preparing);
  prepRef.current = preparing;
  useFreeDecoder(ref, assetUrl(el.assetId));
  useEffect(() => {
    const v = ref.current;
    if (v && !preparing && v.paused && !v.ended && !(end != null && v.currentTime >= end - 0.05)) {
      // (AbortError: a reload or the slide changing stopped it, which is fine; anything else is worth knowing)
      v.play().catch((e) => { if (e?.name !== "AbortError") videoNote("video_error", el.assetId, `won't start: ${e?.name || "error"}${e?.message ? ` (${e.message})` : ""}`); });
    }
  }, [preparing]); // eslint-disable-line react-hooks/exhaustive-deps
  // hidden until it has a picture: until then an Android TV draws a grey box with a play icon in its place (also what
  // "See the screen" would show); the slide's background, or the video's cover picture, shows instead while it loads
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.readyState >= 2) return setShown(true);
    setShown(false);
    const on = () => setShown(true);
    // a video that didn't load (the connection dropped, Boardly was busy, the TV's decoders were all in use): try
    // again, sooner at first, then every 30 s, for as long as it's on screen, rather than stay blank
    let tries = 0, t: ReturnType<typeof setTimeout> | undefined;
    const reload = () => {
      v.load();
      if (!prepRef.current) v.play().catch(() => {});
    };
    const retry = () => {
      const e = v.error;
      videoNote("video_error", el.assetId, `${MEDIA_ERRORS[e?.code ?? 0] ?? "error"}${e?.message ? `: ${e.message}` : ""} (try ${tries + 1}; ${videoState(v)})`);
      clearTimeout(t);
      t = setTimeout(reload, Math.min(30_000, 2000 * ++tries));
    };
    // on a TV (the player listens): say when a video shows its first picture; with none after 12 s (it loaded the
    // start of the file, then stopped), say what it's doing and start it again
    const first = () => videoNote("video_playing", el.assetId, `${v.videoWidth}×${v.videoHeight}${tries ? ` after ${tries} tr${tries === 1 ? "y" : "ies"}` : ""}`);
    let stuck: ReturnType<typeof setTimeout> | undefined;
    const watch = (after: number) => {
      stuck = setTimeout(() => {
        if (v.readyState >= 2 || v.error) return;
        videoNote("video_no_picture", el.assetId, `after ${Math.round(after / 1000)} s: ${videoState(v)}`);
        tries++;
        reload();
        watch(30_000);
      }, after);
    };
    watch(12_000);
    v.addEventListener("loadeddata", on);
    v.addEventListener("loadeddata", first, { once: true });
    v.addEventListener("error", retry);
    return () => { clearTimeout(t); clearTimeout(stuck); v.removeEventListener("loadeddata", on); v.removeEventListener("loadeddata", first); v.removeEventListener("error", retry); };
  }, [el.assetId]);
  // Trim and speed: start at `start`, and at `end` go round again (or stop on that frame when it plays once).
  // Checked on every frame where the browser can (requestVideoFrameCallback), else a few times a second.
  useEffect(() => {
    const v = ref.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (h: number) => void }) | null;
    if (!v) return;
    const meta = () => {
      v.defaultPlaybackRate = speed; v.playbackRate = speed;
      if (start > 0 && v.currentTime < start - 0.05) v.currentTime = start;
    };
    const check = () => {
      if (!trimmed) return;
      if (v.currentTime < start - 0.25 && !v.seeking) { v.currentTime = start; return; }
      if (end != null && v.currentTime >= end - 0.04) {
        if (looping) v.currentTime = start;
        else if (!v.paused) v.pause();
      }
    };
    const ended = () => { if (looping && trimmed) { v.currentTime = start; v.play().catch(() => {}); } };
    let handle = 0, alive = true;
    const frame = () => { if (!alive) return; check(); handle = v.requestVideoFrameCallback!(frame); };
    if (trimmed && v.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(frame);
    v.addEventListener("loadedmetadata", meta);
    v.addEventListener("timeupdate", check);
    v.addEventListener("ended", ended);
    if (v.readyState >= 1) meta();
    return () => {
      alive = false;
      if (handle) v.cancelVideoFrameCallback?.(handle);
      v.removeEventListener("loadedmetadata", meta); v.removeEventListener("timeupdate", check); v.removeEventListener("ended", ended);
    };
  }, [start, end, speed, looping, trimmed]);
  // in step with the slide's clock (every TV showing the menu is at the same point of the video)
  useEffect(() => {
    const v = ref.current;
    if (!v || !clock) return;
    const seek = () => {
      const into = (clock.now() - clock.began) / 1000;
      if (!(v.duration > 0) || into < 0.5) return;
      const len = Math.max(0.1, (end ?? v.duration) - start);
      const at = into * speed;
      const want = start + (el.once ? Math.min(at, Math.max(0, len - 0.05)) : at % len);
      if (Math.abs(v.currentTime - want) > 0.4) v.currentTime = want; // a seek makes the picture stop for a moment
    };
    if (v.readyState >= 1) seek(); else v.addEventListener("loadedmetadata", seek, { once: true });
    return () => v.removeEventListener("loadedmetadata", seek);
  }, [clock, el.once, start, end, speed, el.assetId]); // (a scene: the same player, a new file)
  // "once": the video plays to its end (or its trimmed end) and holds that frame until the slide changes
  return <video ref={ref} data-asset={el.assetId} src={assetUrl(el.assetId)} poster={el.poster ? assetUrl(el.poster) : undefined}
    autoPlay={!preparing} muted loop={looping && !trimmed} playsInline preload="auto" style={videoStyle(el, shown || !!el.poster)} />;
}

/** Seconds the last picture of a scene takes to fade into the next scene (0: a straight cut). */
export const SceneFade = createContext(0);

/**
 * The menu's one video player (Slideshow.tsx): every scene plays in this same <video>, one after another, like the
 * scenes of a film, so a TV only ever decodes one video for them. At a change of scene the last picture is kept on a
 * canvas over the player until the next scene has its first picture (no blank between scenes), then fades away.
 */
function SceneVideo({ el }: { el: VideoEl }) {
  const [cur, setCur] = useState(el);
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const stillStyle = useRef<CSSProperties>({});
  const fade = useContext(SceneFade);
  const [frozen, setFrozen] = useState<"" | "on" | "fading">("");
  // a new scene: keep the picture on screen, then hand the player the new file (before the screen is drawn)
  useIsoLayoutEffect(() => {
    if (el === cur) return;
    if (el.assetId !== cur.assetId) {
      const v = box.current?.querySelector("video"), c = still.current;
      let kept = false;
      if (v && c && v.readyState >= 2 && v.videoWidth) {
        try {
          const k = Math.min(1, 1280 / v.videoWidth);
          c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
          c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
          stillStyle.current = videoStyle(cur);
          kept = true;
        } catch { /* no picture to keep: the slide's background shows for a moment */ }
      }
      setFrozen(kept ? "on" : "");
    }
    setCur(el);
  }, [el]); // eslint-disable-line react-hooks/exhaustive-deps
  // the new scene has its first picture (or 8 s went by): the kept picture fades away
  useEffect(() => {
    if (frozen !== "on") return;
    const v = box.current?.querySelector("video");
    const go = () => setFrozen("fading");
    if (v && v.dataset.asset === cur.assetId && v.readyState >= 2) { go(); return; }
    const t = setTimeout(go, 8000);
    v?.addEventListener("loadeddata", go);
    v?.addEventListener("error", go);
    return () => { clearTimeout(t); v?.removeEventListener("loadeddata", go); v?.removeEventListener("error", go); };
  }, [frozen, cur.assetId]);
  useEffect(() => {
    if (frozen !== "fading") return;
    const t = setTimeout(() => { setFrozen(""); const c = still.current; if (c) { c.width = 0; c.height = 0; } }, fade * 1000 + 150);
    return () => clearTimeout(t);
  }, [frozen, fade]);
  return (
    <div ref={box} style={{ position: "relative", width: "100%", height: "100%" }}>
      <Video el={cur} />
      <canvas ref={still} aria-hidden style={{ ...stillStyle.current, position: "absolute", inset: 0, pointerEvents: "none",
        opacity: frozen === "on" ? 1 : 0, visibility: frozen ? "visible" : "hidden",
        transition: frozen === "fading" && fade > 0 ? `opacity ${fade}s ease` : "none" }} />
    </div>
  );
}

/** A still of a video (the editor's slides and thumbnails): its cover picture, else the frame it starts on. */
function VideoStill({ el }: { el: VideoEl }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (el.poster) return <img src={assetUrl(el.poster)} alt="" draggable={false} style={videoStyle(el)} />;
  const at = el.coverAt ?? (el.start ? el.start : 0.1);
  return <StillFrame src={`${assetUrl(el.assetId)}#t=${Math.round(at * 100) / 100}`} muted playsInline preload="metadata" style={videoStyle(el)} />;
}

/** One frame of a video (it holds a decoder while it's on the page, given back as it leaves). */
function StillFrame(props: React.VideoHTMLAttributes<HTMLVideoElement> & { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useFreeDecoder(ref, props.src);
  return <video ref={ref} {...props} />;
}

export const ElementContent = memo(function ElementContent({ el, playVideo = true }: { el: El; playVideo?: boolean }) {
  switch (el.type) {
    case "text":
      return (
        <FitBlock deps={[el.text, el.fontSize, el.w, el.h, el.fontFamily, el.fontWeight]}
          style={{
            width: "100%", height: "100%", overflow: "hidden", whiteSpace: "pre-wrap", lineHeight: 1.15,
            fontSize: el.fontSize, fontWeight: el.fontWeight, fontFamily: el.fontFamily, color: el.color, textAlign: el.align,
          }}
        >
          {el.shine ? <ShineText sh={el.shine} color={el.color} text={el.text} /> : el.text}
        </FitBlock>
      );
    case "shape":
      return <div style={{ width: "100%", height: "100%", background: el.fill, borderRadius: el.radius, opacity: el.opacity }} />;
    case "image": {
      const src = assetUrl(el.assetId);
      const mask = `url("${src}") center / ${el.fit} no-repeat`;
      const pos = el.focalX !== undefined || el.focalY !== undefined ? `${el.focalX ?? 50}% ${el.focalY ?? 50}%` : undefined;
      // a logo painted in the look's colour: the picture's own shape, filled with one colour
      const img = el.ink ? (
        <div style={{ width: "100%", height: "100%", background: el.ink, WebkitMask: mask, mask,
          ...(el.opacity !== undefined && el.opacity < 1 ? { opacity: el.opacity } : null) }} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" draggable={false}
          style={{ width: "100%", height: "100%", objectFit: el.fit, objectPosition: pos, borderRadius: el.radius, display: "block",
            ...(el.opacity !== undefined && el.opacity < 1 ? { opacity: el.opacity } : null),
            // "screen" drops the black; the extra contrast pushes an almost-black backdrop to true black first, so no faint box is left
            ...blendStyle(el.blend) }} />
      );
      if (!el.shine && !(el.dim && el.dim > 0)) return img;
      // the band is masked by the image itself, so only the artwork's own pixels light up
      return (
        <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: el.radius, overflow: "hidden" }}>
          {img}
          {el.dim && el.dim > 0 ? <div aria-hidden style={{ position: "absolute", inset: 0, background: `rgba(0,0,0,${Math.min(0.85, el.dim)})`, pointerEvents: "none" }} /> : null}
          {el.shine && <ShineMask sh={el.shine} mask={mask} />}
        </div>
      );
    }
    case "video": {
      const inner = playVideo ? <Video el={el} /> : <VideoStill el={el} />;
      if (!(el.dim && el.dim > 0)) return inner;
      return (
        <div style={{ position: "relative", width: "100%", height: "100%", borderRadius: el.radius ?? 0, overflow: "hidden" }}>
          {inner}
          <div aria-hidden style={{ position: "absolute", inset: 0, background: `rgba(0,0,0,${Math.min(0.85, el.dim)})`, pointerEvents: "none" }} />
        </div>
      );
    }
    case "menu":
      return <MenuBlock el={el} />;
    case "table":
      return <TableBlock el={el} />;
    case "html":
      return <HtmlBlock el={el} />;
  }
});

let zoomOk: boolean | null = null;
const canZoom = () => (zoomOk ??= typeof CSS !== "undefined" && CSS.supports("zoom", "0.5"));

/**
 * One slide at a given scale. `children` is rendered on top in canvas coordinates (the editor
 * puts its selection handles there). `hideId` skips one element's content (the editor draws an editable copy instead).
 */
export function SlideView({
  slide, scale, playVideo = true, children, style, hideId, crisp = false, effects = false, canvas, part, scene = false, dragOffset = null,
}: {
  slide: Slide; scale: number; playVideo?: boolean; children?: React.ReactNode; style?: CSSProperties; hideId?: string;
  /** The menu's canvas (canvasOf); 1920 × 1080 when left out. */
  canvas?: { w: number; h: number };
  /** Only this part of the canvas, from x and w wide (one TV of a menu spread over several). */
  part?: { x: number; w: number };
  /**
   * Lay the slide out at the screen's real size (CSS zoom) instead of drawing it at 1920x1080 and shrinking the
   * picture (transform). TVs use this: text is drawn at its final size, so it stays sharp.
   */
  crisp?: boolean;
  /** Draw the slide's moving backdrop (off for thumbnails: browsers allow only a few WebGL canvases per page). */
  effects?: boolean;
  /** The menu's video player for its scenes (Slideshow.tsx): its one video keeps playing, from file to file. */
  scene?: boolean;
  /** GPU-accelerated live drag offset (#1) so dragging doesn't re-render the full design tree. */
  dragOffset?: { ids: Set<string>; dx: number; dy: number } | null;
}) {
  const fit: CSSProperties = crisp && canZoom() ? { zoom: scale } : { transform: `scale(${scale})`, transformOrigin: "0 0" };
  const W = canvas?.w ?? CANVAS_W, H = canvas?.h ?? CANVAS_H;
  const shown = part ?? { x: 0, w: W };
  // videos hidden under a full-screen picture or video aren't loaded at all (TVs run out of video decoders)
  const covered = coveredVideos(slide, W, H);
  return (
    <div style={{ width: shown.w * scale, height: H * scale, position: "relative", overflow: "hidden", background: slide.background, ...style }}>
      {/* the background is repeated on the scaled layer so blended photos have the board behind them to blend with */}
      <div style={{ position: "absolute", left: -shown.x * scale, top: 0, width: W * scale, height: H * scale }}>
      <div style={{ width: W, height: H, position: "absolute", left: 0, top: 0, background: slide.background, ...fit }}>
        {effects && slide.effect?.type === "sparkles" && <Sparkles effect={slide.effect} />}
        {effects && slide.effect && slide.effect.type !== "sparkles" && <Seasonal effect={slide.effect} />}
        {slide.elements.map((el) => {
          const moving = dragOffset && dragOffset.ids.has(el.id);
          return (
            <div
              key={el.id}
              style={{
                position: "absolute",
                left: el.x,
                top: el.y,
                width: el.w,
                height: el.h,
                ...(moving ? { transform: `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)`, willChange: "transform" } : null),
              }}
            >
              {el.id !== hideId && !(covered.has(el.id)) && (scene && el.type === "video" ? <SceneVideo el={el} /> : <ElementContent el={el} playVideo={playVideo} />)}
            </div>
          );
        })}
        {children}
      </div>
      </div>
    </div>
  );
}
