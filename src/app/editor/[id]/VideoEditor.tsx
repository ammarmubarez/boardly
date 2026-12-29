"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import { VIDEO_SPEEDS, videoLook, videoPlan, type Canvas, type VideoEl } from "@/lib/design";
import { useOutsideTap } from "@/components/ui";
import { assetUrl } from "@/components/SlideView";
import { uploadFile } from "@/lib/media";

/**
 * The video editor (a video on a slide → "Edit video").
 *
 * Trim, colour, opacity, corners, speed and the cover frame change how TVs play the file; the file itself stays as it
 * is, so they're instant and can be changed again any time (src/components/SlideView.tsx plays them). "Make a new
 * video" (Crop & export) does change the file: it cuts, crops and re-encodes the video in the browser (Mediabunny,
 * WebCodecs) into a new, usually much lighter, MP4 that replaces this one on the slide. The original stays in Files.
 */

type Tab = "trim" | "look" | "cover" | "export";
type Rect = { x: number; y: number; w: number; h: number };
type Aspect = "free" | "slide" | "16:9" | "9:16" | "1:1";

export interface VideoEditorProps {
  el: VideoEl;
  cv: Canvas;
  orgId: string;
  locationId: string | null;
  /** the file's name in the franchise's files, for the new video's name */
  fileName?: string;
  /** the video is the slide (it plays once, alone): the slide's length follows the trimmed length */
  sizesSlide: boolean;
  onApply: (patch: Partial<VideoEl>, slideSeconds?: number) => void;
  /** a new file was made (export, cover picture): add it to the Uploads library */
  onUploaded?: (u: { id: string; filename: string; mime: string }) => void;
  onClose: () => void;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
export const clock = (s: number) => {
  if (!Number.isFinite(s)) return "0:00.0";
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`;
};

export function VideoEditor({ el, cv, orgId, locationId, fileName, sizesSlide, onApply, onUploaded, onClose }: VideoEditorProps) {
  const src = assetUrl(el.assetId);
  const ref = useRef<HTMLVideoElement>(null);
  const [len, setLen] = useState(el.seconds ?? 0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [tab, setTab] = useState<Tab>("trim");
  const [start, setStart] = useState(el.start ?? 0);
  const [end, setEnd] = useState<number | null>(el.end ?? null);
  const [speed, setSpeed] = useState(el.speed ?? 1);
  const [brightness, setBrightness] = useState(el.brightness ?? 1);
  const [contrast, setContrast] = useState(el.contrast ?? 1);
  const [saturate, setSaturate] = useState(el.saturate ?? 1);
  const [opacity, setOpacity] = useState(el.opacity ?? 1);
  const [radius, setRadius] = useState(el.radius ?? 0);
  const [once, setOnce] = useState(!!el.once);
  const [coverAt, setCoverAt] = useState<number | null>(el.coverAt ?? null);
  const [coverPic, setCoverPic] = useState<string | null>(null);
  const [t, setT] = useState(el.start ?? 0);
  const [playing, setPlaying] = useState(false);
  const [crop, setCrop] = useState<Rect | null>(null);
  const [aspect, setAspect] = useState<Aspect>("free");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [strip, setStrip] = useState<string[]>([]);

  const stop = end ?? len;
  const look: VideoEl = { ...el, brightness, contrast, saturate };
  const filter = videoLook(look);
  const trimmedSeconds = Math.max(0.1, stop - start) / speed;

  // ---- the preview: plays the trimmed part round and round at the chosen speed
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const meta = () => {
      if (Number.isFinite(v.duration)) setLen(v.duration);
      setSize({ w: v.videoWidth, h: v.videoHeight });
      v.currentTime = start;
    };
    v.addEventListener("loadedmetadata", meta);
    if (v.readyState >= 1) meta();
    return () => v.removeEventListener("loadedmetadata", meta);
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = ref.current; if (v) { v.playbackRate = speed; v.defaultPlaybackRate = speed; } }, [speed]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      if (v.currentTime >= stop - 0.03 || v.currentTime < start - 0.25) v.currentTime = start;
      setT(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start, stop]);
  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) { v.play().then(() => setPlaying(true)).catch(() => {}); } else { v.pause(); setPlaying(false); }
  };
  const seek = (s: number) => { const v = ref.current; if (v) { v.currentTime = Math.max(0, Math.min(len, s)); setT(v.currentTime); } };

  // ---- the filmstrip under the timeline: a dozen frames, taken from a second, hidden copy of the video
  useEffect(() => {
    if (!len) return;
    let dead = false;
    const v = document.createElement("video");
    v.muted = true; v.preload = "auto"; v.src = src; v.crossOrigin = "anonymous";
    const c = document.createElement("canvas");
    (async () => {
      await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error("load")); });
      const n = 12, out: string[] = [];
      c.height = 54; c.width = Math.max(48, Math.round((54 * v.videoWidth) / Math.max(1, v.videoHeight)));
      const g = c.getContext("2d")!;
      for (let i = 0; i < n && !dead; i++) {
        await seekTo(v, Math.min(len - 0.05, ((i + 0.5) * len) / n));
        g.drawImage(v, 0, 0, c.width, c.height);
        out.push(c.toDataURL("image/jpeg", 0.6));
        if (!dead) setStrip([...out]);
      }
    })().catch(() => {});
    return () => { dead = true; v.removeAttribute("src"); v.load(); };
  }, [src, len]);

  // ---- the cover: a picture of one frame, shown while the video loads on a TV and in thumbnails
  useEffect(() => {
    if (coverAt == null) { setCoverPic(el.poster ? assetUrl(el.poster) : null); return; }
    let dead = false;
    grabFrame(src, coverAt, 320).then((b) => { if (!dead && b) setCoverPic(URL.createObjectURL(b)); }).catch(() => {});
    return () => { dead = true; };
  }, [coverAt, src, el.poster]);

  // ---- crop box: in the video's own pixels; the presets keep a shape
  const ratio = useMemo(() => {
    if (aspect === "free") return null;
    if (aspect === "slide") return cv.w / cv.h;
    const [a, b] = aspect.split(":").map(Number);
    return a / b;
  }, [aspect, cv.w, cv.h]);
  const startCrop = useCallback((a: Aspect) => {
    if (!size) return;
    setAspect(a);
    const r = a === "free" ? null : a === "slide" ? cv.w / cv.h : (() => { const [x, y] = a.split(":").map(Number); return x / y; })();
    if (!r) { setCrop({ x: 0, y: 0, w: size.w, h: size.h }); return; }
    // the biggest box of that shape, in the middle
    let w = size.w, h = Math.round(w / r);
    if (h > size.h) { h = size.h; w = Math.round(h * r); }
    setCrop({ x: Math.round((size.w - w) / 2), y: Math.round((size.h - h) / 2), w, h });
  }, [size, cv.w, cv.h]);

  // ---- apply: the settings (and a cover picture, when a new frame was chosen)
  async function apply() {
    setError(null);
    let poster = el.poster, cover = el.coverAt;
    try {
      if (coverAt == null) { poster = undefined; cover = undefined; }
      else if (coverAt !== el.coverAt || !el.poster) {
        setBusy("Saving the cover…");
        const blob = await grabFrame(src, coverAt, 1280);
        if (!blob) throw new Error("Couldn't take a picture of that frame. Try another one.");
        const up = await uploadFile(new File([blob], `${baseName(fileName)} cover.jpg`, { type: "image/jpeg" }), orgId, undefined, locationId);
        onUploaded?.({ id: up.id, filename: `${baseName(fileName)} cover.jpg`, mime: up.mime });
        poster = up.id; cover = coverAt;
      }
    } catch (e) { setBusy(null); setError((e as Error).message); return; }
    const patch: Partial<VideoEl> = {
      start: start > 0.04 ? round(start) : undefined,
      end: end != null && len && end < len - 0.04 ? round(end) : undefined,
      speed: speed !== 1 ? speed : undefined,
      brightness: brightness !== 1 ? brightness : undefined,
      contrast: contrast !== 1 ? contrast : undefined,
      saturate: saturate !== 1 ? saturate : undefined,
      opacity: opacity < 1 ? opacity : undefined,
      radius, once, coverAt: cover, poster,
      ...(len ? { seconds: round(len) } : null),
    };
    const plan = videoPlan({ ...el, ...patch }, len || undefined);
    setBusy(null);
    onApply(patch, sizesSlide && plan.seconds ? Math.max(1, Math.ceil(plan.seconds)) : undefined);
  }

  function reset() {
    setStart(0); setEnd(null); setSpeed(1); setBrightness(1); setContrast(1); setSaturate(1); setOpacity(1); setCrop(null); setAspect("free");
  }

  // ---- export: a new file, trimmed, cropped and with its colour baked in
  const [progress, setProgress] = useState(0);
  const out = outputSize(crop ?? (size ? { x: 0, y: 0, w: size.w, h: size.h } : null));
  async function exportVideo() {
    if (!size || !out) return;
    setError(null); setProgress(0); setBusy("Making the new video…");
    try {
      const made = await makeVideo({ src, start, end: stop, crop, out, filter });
      setBusy("Uploading the new video…");
      const name = `${baseName(fileName)} (edited).mp4`;
      const up = await uploadFile(new File([made.data], name, { type: "video/mp4" }), orgId, (p) => setProgress(p / 100), locationId);
      onUploaded?.({ id: up.id, filename: name, mime: up.mime });
      const patch: Partial<VideoEl> = {
        assetId: up.id, seconds: round(made.seconds), start: undefined, end: undefined,
        brightness: undefined, contrast: undefined, saturate: undefined, coverAt: undefined, poster: undefined,
        speed: speed !== 1 ? speed : undefined, opacity: opacity < 1 ? opacity : undefined, radius, once,
      };
      setBusy(null);
      onApply(patch, sizesSlide ? Math.max(1, Math.ceil(made.seconds / speed)) : undefined);
    } catch (e) {
      setBusy(null);
      setError((e as Error).message || "Couldn't make the new video");
    }
  }

  const outside = useOutsideTap(() => { if (!busy) onClose(); });
  const pct = (s: number) => `${len ? (s / len) * 100 : 0}%`;
  const box: CSSProperties = size ? { aspectRatio: `${size.w} / ${size.h}` } : { aspectRatio: "16 / 9" };

  return (
    <div className="scrim ve-scrim" {...outside}>
      <div className="dialog ve" role="dialog" aria-modal="true" aria-label="Edit video">
        <div className="dialog-top">
          <button type="button" className="x" onClick={onClose} aria-label="Close" disabled={!!busy}>
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <h2>Edit video</h2>
        </div>
        <div className="ve-body">
          <div className="ve-main">
            <div className="ve-stage">
              <div className="ve-frame" style={box}>
                <video ref={ref} src={src} muted playsInline preload="auto" crossOrigin="anonymous" onClick={toggle}
                  style={{ filter, opacity, borderRadius: radius ? `${(radius / cv.w) * 100}%` : 0 }} />
                {tab === "export" && crop && size && (
                  <CropBox crop={crop} size={size} ratio={ratio} onChange={setCrop} />
                )}
              </div>
            </div>
            <div className="ve-controls">
              <button type="button" className="ve-play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
                {playing
                  ? <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
                  : <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>}
              </button>
              <span className="ve-time">{clock(Math.max(0, t - start) / speed)} <i>/ {clock(trimmedSeconds)}</i></span>
              <span className="ve-grow" />
              {tab === "cover" && <button type="button" className="sm" onClick={() => setCoverAt(round(t))}>Use this frame as the cover</button>}
              {tab === "trim" && <>
                <button type="button" className="sm" onClick={() => setStart(Math.min(round(t), stop - 0.2))}>Start here</button>
                <button type="button" className="sm" onClick={() => setEnd(Math.max(round(t), start + 0.2))}>End here</button>
              </>}
            </div>
            <Timeline len={len} start={start} end={stop} t={t} coverAt={coverAt} strip={strip}
              onStart={(s) => { setStart(s); seek(s); }} onEnd={(s) => { setEnd(s); seek(Math.max(start, s - 0.5)); }} onSeek={seek} pct={pct} />
          </div>

          <div className="ve-side">
            <div className="seg ve-tabs" role="tablist" aria-label="Video tools">
              {([["trim", "Trim"], ["look", "Look"], ["cover", "Cover"], ["export", "Crop & export"]] as [Tab, string][]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""}
                  onClick={() => { setTab(k); if (k === "export" && !crop && size) startCrop("free"); }}>{label}</button>
              ))}
            </div>

            {tab === "trim" && (
              <div className="ve-pane">
                <p className="hint">Drag the ends of the strip, or play to a moment and press Start here / End here.</p>
                <div className="ve-two">
                  <div className="stack"><label>Starts at</label>
                    <input type="number" min={0} step={0.1} value={round(start, 1)} onChange={(e) => setStart(Math.max(0, Math.min(stop - 0.2, +e.target.value || 0)))} aria-label="Starts at, seconds" /></div>
                  <div className="stack"><label>Ends at</label>
                    <input type="number" min={0} step={0.1} value={round(stop, 1)} onChange={(e) => setEnd(Math.max(start + 0.2, Math.min(len, +e.target.value || len)))} aria-label="Ends at, seconds" /></div>
                </div>
                <div className="stack"><label>On the TV</label>
                  <div className="seg" role="group" aria-label="On the TV">
                    <button type="button" className={once ? "on" : ""} onClick={() => setOnce(true)}>Play once</button>
                    <button type="button" className={once ? "" : "on"} onClick={() => setOnce(false)}>Loop</button>
                  </div>
                  <p className="hint">{once ? "Plays to the end, then holds the last frame until the next slide." : "Goes round again until the next slide."}</p>
                </div>
                <div className="stack"><label>Speed</label>
                  <div className="seg ve-speeds" role="group" aria-label="Speed">
                    {VIDEO_SPEEDS.map((s) => <button key={s} type="button" className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>{s}×</button>)}
                  </div>
                </div>
                <p className="hint ve-len">Plays for <b>{clock(trimmedSeconds)}</b>{sizesSlide ? `; the slide lasts ${Math.max(1, Math.ceil(trimmedSeconds))}s` : ""}.</p>
              </div>
            )}

            {tab === "look" && (
              <div className="ve-pane">
                <Slider label="Brightness" value={brightness} min={0.5} max={1.5} onChange={setBrightness} />
                <Slider label="Contrast" value={contrast} min={0.5} max={1.5} onChange={setContrast} />
                <Slider label="Colour" value={saturate} min={0} max={2} onChange={setSaturate} hint={saturate === 0 ? "Black and white" : undefined} />
                <Slider label="Opacity" value={opacity} min={0.1} max={1} onChange={setOpacity} pct />
                <div className="stack"><label>Rounded corners</label>
                  <input type="range" min={0} max={160} step={2} value={radius} onChange={(e) => setRadius(+e.target.value)} aria-label="Rounded corners" /></div>
              </div>
            )}

            {tab === "cover" && (
              <div className="ve-pane">
                <p className="hint">The cover shows while the video loads on a TV, in your slide thumbnails and in “See the screen”. Play or drag to a frame, then press <b>Use this frame as the cover</b>.</p>
                <div className="ve-cover">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {coverPic ? <img src={coverPic} alt="The cover" style={{ filter }} /> : <span className="muted small">No cover yet: the first frame shows.</span>}
                </div>
                {coverAt != null && <p className="hint">Frame at {clock(coverAt)}. <button type="button" className="linkbtn" onClick={() => setCoverAt(null)}>Remove the cover</button></p>}
              </div>
            )}

            {tab === "export" && (
              <div className="ve-pane">
                <p className="hint">Makes a new, lighter video from the trimmed part, with the crop and colour built in. It replaces this one on the slide; the original stays in Files. Sound is left out (TVs play videos muted).</p>
                <div className="stack"><label>Crop</label>
                  <div className="seg ve-aspects" role="group" aria-label="Crop shape">
                    {([["free", "Free"], ["slide", cv.orientation === "portrait" ? "Slide (9:16)" : "Slide"], ["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "Square"]] as [Aspect, string][]).map(([k, label]) => (
                      <button key={k} type="button" className={aspect === k ? "on" : ""} onClick={() => startCrop(k)}>{label}</button>
                    ))}
                  </div>
                  <p className="hint">Drag the box on the video, or its corners.</p>
                </div>
                {out && <p className="hint ve-len">New video: <b>{out.w} × {out.h}</b>, {clock(Math.max(0.1, stop - start))} long, about <b>{Math.max(1, Math.round((out.bitrate * Math.max(0.1, stop - start)) / 8 / 1048576))} MB</b>.</p>}
                <button type="button" className="primary wide" onClick={exportVideo} disabled={!!busy || !size}>Make the new video</button>
                {busy && tab === "export" && <div className="ve-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
              </div>
            )}
          </div>
        </div>
        <div className="dialog-foot ve-foot">
          {error && <span className="err-text small ve-err">{error}</span>}
          {busy && <span className="muted small">{busy}{progress > 0 && progress < 1 ? ` ${Math.round(progress * 100)}%` : ""}</span>}
          <span className="ve-grow" />
          <button type="button" onClick={reset} disabled={!!busy}>Reset</button>
          <button type="button" onClick={onClose} disabled={!!busy}>Cancel</button>
          <button type="button" className="primary" onClick={apply} disabled={!!busy}>Apply</button>
        </div>
      </div>
    </div>
  );

  // the export's progress also shows while converting
  function makeVideo(o: Parameters<typeof convert>[0]) { return convert(o, setProgress); }
}

function Slider({ label, value, min, max, onChange, pct, hint }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; pct?: boolean; hint?: string }) {
  const shown = pct ? `${Math.round(value * 100)}%` : value === 1 ? "As it is" : `${value > 1 ? "+" : ""}${Math.round((value - 1) * 100)}%`;
  return (
    <div className="stack ve-slider">
      <label><span>{label}</span><i>{hint ?? shown}</i></label>
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(1)} aria-label={label} />
    </div>
  );
}

/** The filmstrip, the kept part between two handles, the playhead and the cover's mark. */
function Timeline({ len, start, end, t, coverAt, strip, onStart, onEnd, onSeek, pct }: {
  len: number; start: number; end: number; t: number; coverAt: number | null; strip: string[];
  onStart: (s: number) => void; onEnd: (s: number) => void; onSeek: (s: number) => void; pct: (s: number) => string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const at = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.max(0, Math.min(len, ((x - r.left) / r.width) * len));
  };
  const drag = (which: "start" | "end" | "seek") => (e: RPointerEvent) => {
    if (!len) return;
    e.preventDefault(); e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const move = (x: number) => {
      const s = round(at(x));
      if (which === "start") onStart(Math.min(s, end - 0.2));
      else if (which === "end") onEnd(Math.max(s, start + 0.2));
      else onSeek(s);
    };
    move(e.clientX);
    const mm = (ev: PointerEvent) => move(ev.clientX);
    const up = () => { window.removeEventListener("pointermove", mm); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mm);
    window.addEventListener("pointerup", up);
  };
  const key = (which: "start" | "end") => (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
    if (!d) return;
    e.preventDefault();
    if (which === "start") onStart(Math.max(0, Math.min(end - 0.2, round(start + d * (e.shiftKey ? 10 : 1)))));
    else onEnd(Math.min(len, Math.max(start + 0.2, round(end + d * (e.shiftKey ? 10 : 1)))));
  };
  return (
    <div className="ve-timeline">
      <div className="ve-track" ref={track} onPointerDown={drag("seek")}>
        <div className="ve-strip">{strip.map((s, i) => <img key={i} src={s} alt="" draggable={false} />)}</div>
        <div className="ve-out" style={{ left: 0, width: pct(start) }} />
        <div className="ve-out" style={{ left: pct(end), right: 0 }} />
        <div className="ve-keep" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
        <button type="button" className="ve-handle ve-h-start" style={{ left: pct(start) }} onPointerDown={drag("start")} onKeyDown={key("start")}
          aria-label={`Start, ${clock(start)}. Arrow keys move it.`} />
        <button type="button" className="ve-handle ve-h-end" style={{ left: pct(end) }} onPointerDown={drag("end")} onKeyDown={key("end")}
          aria-label={`End, ${clock(end)}. Arrow keys move it.`} />
        {coverAt != null && <span className="ve-cover-mark" style={{ left: pct(coverAt) }} title={`Cover, ${clock(coverAt)}`} />}
        <span className="ve-head" style={{ left: pct(t) }} />
      </div>
      <div className="ve-ticks"><span>{clock(0)}</span><span>{clock(len)}</span></div>
    </div>
  );
}

/** The crop box over the preview, in the video's own pixels: drag it, or its corners. */
function CropBox({ crop, size, ratio, onChange }: { crop: Rect; size: { w: number; h: number }; ratio: number | null; onChange: (r: Rect) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const begin = (mode: "move" | "nw" | "ne" | "sw" | "se") => (e: RPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const r = host.current!.getBoundingClientRect();
    const k = size.w / r.width; // video pixels per screen pixel
    const from = { x: e.clientX, y: e.clientY, c: crop };
    const mm = (ev: PointerEvent) => {
      const dx = (ev.clientX - from.x) * k, dy = (ev.clientY - from.y) * k;
      const c = from.c;
      if (mode === "move") {
        onChange({ ...c, x: Math.round(Math.max(0, Math.min(size.w - c.w, c.x + dx))), y: Math.round(Math.max(0, Math.min(size.h - c.h, c.y + dy))) });
        return;
      }
      // the corner opposite the one dragged stays put
      const left = mode === "nw" || mode === "sw", top = mode === "nw" || mode === "ne";
      const ax = left ? c.x + c.w : c.x, ay = top ? c.y + c.h : c.y;
      let w = Math.max(32, left ? c.w - dx : c.w + dx), h = Math.max(32, top ? c.h - dy : c.h + dy);
      if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
      w = Math.min(w, left ? ax : size.w - ax); h = Math.min(h, top ? ay : size.h - ay);
      if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
      onChange({ x: Math.round(left ? ax - w : ax), y: Math.round(top ? ay - h : ay), w: Math.round(w), h: Math.round(h) });
    };
    const up = () => { window.removeEventListener("pointermove", mm); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mm);
    window.addEventListener("pointerup", up);
  };
  const p = (n: number, of: number) => `${(n / of) * 100}%`;
  return (
    <div className="ve-crop" ref={host}>
      <div className="ve-crop-box" style={{ left: p(crop.x, size.w), top: p(crop.y, size.h), width: p(crop.w, size.w), height: p(crop.h, size.h) }}
        onPointerDown={begin("move")} aria-label="Crop box">
        {(["nw", "ne", "sw", "se"] as const).map((m) => <span key={m} className={`ve-crop-k ${m}`} onPointerDown={begin(m)} />)}
        <span className="ve-crop-size">{crop.w} × {crop.h}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- helpers

const baseName = (n?: string) => (n || "Video").replace(/\.[a-z0-9]+$/i, "").slice(0, 80);

function seekTo(v: HTMLVideoElement, s: number) {
  return new Promise<void>((ok) => {
    if (Math.abs(v.currentTime - s) < 0.001 && v.readyState >= 2) return ok();
    const done = () => { v.removeEventListener("seeked", done); ok(); };
    v.addEventListener("seeked", done);
    v.currentTime = s;
  });
}

/** A JPEG of one frame (at most `maxW` wide), or null if the browser wouldn't draw it. */
async function grabFrame(src: string, at: number, maxW: number): Promise<Blob | null> {
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.crossOrigin = "anonymous"; v.src = src;
  try {
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error("load")); });
    await seekTo(v, Math.min(at, Math.max(0, v.duration - 0.05)));
    const k = Math.min(1, maxW / v.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.86));
  } finally { v.removeAttribute("src"); v.load(); }
}

/**
 * The new video's size: the crop (or whole frame), made to fit a TV (at most 1920 × 1080, or 1080 × 1920 standing),
 * with even sides (H.264 needs them), and a bitrate for that size (6 Mbit/s at full HD: sharp on a TV, light to load).
 */
export function outputSize(c: Rect | null): { w: number; h: number; bitrate: number } | null {
  if (!c || c.w < 2 || c.h < 2) return null;
  const [mw, mh] = c.w >= c.h ? [1920, 1080] : [1080, 1920];
  const k = Math.min(1, mw / c.w, mh / c.h);
  const w = Math.max(2, Math.round((c.w * k) / 2) * 2), h = Math.max(2, Math.round((c.h * k) / 2) * 2);
  return { w, h, bitrate: Math.round(Math.max(1_500_000, (6_000_000 * w * h) / (1920 * 1080))) };
}

/** Cut, crop, resize and re-encode (H.264 MP4, index at the front, no sound) in the browser. */
async function convert(o: { src: string; start: number; end: number; crop: Rect | null; out: { w: number; h: number; bitrate: number }; filter?: string },
  onProgress: (p: number) => void): Promise<{ data: ArrayBuffer; seconds: number }> {
  const mb = await import("mediabunny");
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't make videos. Use Chrome, Edge or Safari 17 or newer.");
  if (!(await mb.canEncodeVideo("avc", { width: o.out.w, height: o.out.h, bitrate: o.out.bitrate }))) {
    throw new Error("This browser can't make H.264 videos at this size. Try Chrome or Edge.");
  }
  const source = o.src.startsWith("blob:") ? new mb.BlobSource(await (await fetch(o.src)).blob()) : new mb.UrlSource(new URL(o.src, location.href).href);
  const input = new mb.Input({ source, formats: mb.ALL_FORMATS });
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
  let canvas: OffscreenCanvas | null = null, g: OffscreenCanvasRenderingContext2D | null = null;
  // the picture itself only: a .mov can carry more video tracks (a cover picture, a second angle), which TVs don't use
  const main = await input.getPrimaryVideoTrack();
  if (!main) throw new Error("This file has no video in it");
  const conversion = await mb.Conversion.init({
    input, output,
    trim: { start: o.start, end: o.end },
    audio: { discard: true },
    // no metadata: an exported .mov's cover picture would come along as a full-size image TVs never show
    tags: {},
    video: (track) => track.id !== main.id ? { discard: true } : {
      codec: "avc", bitrate: o.out.bitrate, keyFrameInterval: 2, forceTranscode: true,
      ...(o.crop ? { crop: { left: o.crop.x, top: o.crop.y, width: o.crop.w, height: o.crop.h } } : null),
      width: o.out.w, height: o.out.h, fit: "fill",
      // colour: each frame drawn with the look's filter
      ...(o.filter ? {
        process: (sample) => {
          if (!canvas) { canvas = new OffscreenCanvas(o.out.w, o.out.h); g = canvas.getContext("2d")!; }
          g!.filter = o.filter!;
          sample.draw(g!, 0, 0, o.out.w, o.out.h);
          return canvas;
        },
        processedWidth: o.out.w, processedHeight: o.out.h,
      } : null),
    },
    showWarnings: false,
  });
  if (!conversion.isValid) throw new Error("This video can't be converted here (" + conversion.discardedTracks.map((d) => d.reason).join(", ") + ").");
  conversion.onProgress = (p) => onProgress(Math.min(0.99, p));
  await conversion.execute();
  onProgress(1);
  if (!target.buffer) throw new Error("The new video came out empty");
  return { data: target.buffer, seconds: Math.max(0.1, o.end - o.start) };
}
