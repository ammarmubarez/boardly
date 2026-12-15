"use client";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { canvasOf, coveredVideos, movieOf, sceneIndex, transitionInto, type Design, type Slide, type VideoEl } from "@/lib/design";
import { SceneFade, SlideClock, SlidePrepare, SlideView } from "./SlideView";

export type Rotation = 0 | 90 | 270;

/**
 * Full-viewport slideshow, letterboxed to the menu's shape. Used by the TV player and the editor's preview.
 * `paused`: something covers the whole board (the TV's Home screen), so it draws nothing and its effects and
 * videos stop, leaving the TV's small processor to the screen on top; it carries on from the same slide after.
 * `clock` (the TV player): which slide shows is worked out from the server's clock, so every TV showing the menu
 * (and every TV with the same slide times) changes slide at the same moment, whenever each one started.
 * `rotate`: the TV is turned on its side; the menu is turned this many degrees to stand upright (270 for a TV turned clockwise). `part`: this TV is one of several side by side
 * showing one wide menu (0 = the leftmost).
 */
export function Slideshow({ design, paused = false, onIndex, clock, rotate = 0, part, start = 0 }: {
  design: Design; paused?: boolean; onIndex?: (i: number, of: number) => void;
  clock?: () => number; rotate?: Rotation; part?: number | null;
  /** the slide to begin with (the editor's "Play from this slide"; TVs follow the clock) */
  start?: number;
}) {
  const [index, setIndex] = useState(start);
  // when the slide on screen began, on the clock the slides keep (videos start from where the slide is)
  const [began, setBegan] = useState(() => (clock ? 0 : Date.now()));
  const [view, setView] = useState({ w: 1920, h: 1080 });
  const slides = design.slides;
  const canvas = canvasOf(design);
  const sideways = rotate === 90 || rotate === 270;
  const piece = canvas.across > 1 && part != null && part >= 0 ? Math.min(part, canvas.across - 1) : null;
  const shown = piece == null ? { x: 0, w: canvas.w } : { x: piece * canvas.tvW, w: canvas.tvW };

  useEffect(() => {
    const fit = () => setView(sideways ? { w: window.innerHeight, h: window.innerWidth } : { w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [sideways]);
  const scale = Math.min(view.w / shown.w, view.h / canvas.h);

  // Restart on a new design (e.g. the store edited their menu) without leaving an out-of-range index.
  useEffect(() => { if (!clock) setIndex(start); }, [design, clock]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = Math.min(index, slides.length - 1);
  const slide = slides[at];
  useEffect(() => { onIndex?.(at, slides.length); }, [at, slides.length, onIndex]);

  // timed by the server's clock: the slide whose turn it is now, and a timer for the next change
  useEffect(() => {
    if (!clock || paused || slides.length === 0) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = clock();
      const { i, left } = slideAt(slides.map((s) => s.duration), now);
      setIndex(i);
      setBegan(now - (slides[i].duration * 1000 - left));
      if (slides.length > 1) t = setTimeout(tick, Math.max(50, left));
    };
    tick();
    return () => clearTimeout(t);
  }, [clock, paused, slides]);

  // timed on its own (the editor's preview)
  useEffect(() => {
    if (clock || paused || slides.length < 2 || !slide) return;
    const t = setTimeout(() => { setIndex((i) => (i + 1) % slides.length); setBegan(Date.now()); }, slide.duration * 1000);
    return () => clearTimeout(t);
  }, [clock, index, slides.length, slide, paused]);

  // The slide that's leaving stays under the new one until the transition is over. Worked out while rendering
  // (not after), so the new slide never shows for a frame on its own.
  // A new slide with a video: the slide that's leaving stays ON TOP (a finished video holds its last frame) until the
  // new video has its first picture, then the change happens. Otherwise a TV shows a blank (Android: a grey play
  // icon) while the video loads. At most HOLD_MS, so a video that won't load doesn't stop the slideshow.
  const key = slide ? slide.id + ":" + at : "";
  const into = transitionInto(design, at);
  type Shown = { key: string; slide: Slide };
  const [pair, setPair] = useState<{ cur: Shown | null; out: Shown | null; hold: boolean }>({ cur: null, out: null, hold: false });
  if (slide && pair.cur?.key !== key) {
    const hold = !!pair.cur && hasVideo(slide);
    setPair({ cur: { key, slide }, out: pair.cur && (into.seconds > 0 || hold) ? pair.cur : null, hold });
  } else if (slide && pair.cur && pair.cur.slide !== slide) setPair({ cur: { key, slide }, out: pair.out, hold: pair.hold }); // same slide, edited
  const incoming = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDivElement>(null);
  // A video menu saved as one video: TVs play that one file under the slides (their text and prices on top)
  const movie = useMemo(() => movieOf(design), [design]);
  const curScene = pair.cur && !movie ? split(pair.cur.slide, canvas).scene : null;
  useEffect(() => {
    if (!pair.hold) return;
    const els = [incoming.current, player.current].filter((e): e is HTMLDivElement => !!e);
    const release = () => setPair((p) => (p.hold ? { ...p, hold: false } : p));
    const ready = (v: HTMLVideoElement) => v.readyState >= 2 || !!v.error;
    const check = () => {
      const vids = incoming.current ? [...incoming.current.querySelectorAll("video")] : [];
      // a scene: the player has the new file (it changes over just after this) and its first picture
      const pv = curScene ? player.current?.querySelector("video") : null;
      if (vids.every(ready) && (!curScene || (!!pv && pv.dataset.asset === curScene.assetId && ready(pv)))) release();
    };
    check();
    // media events don't bubble; capture sees them
    for (const e of els) { e.addEventListener("loadeddata", check, true); e.addEventListener("error", check, true); }
    const t = setTimeout(release, HOLD_MS);
    return () => { clearTimeout(t); for (const e of els) { e.removeEventListener("loadeddata", check, true); e.removeEventListener("error", check, true); } };
  }, [pair.hold, pair.cur?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pair.out || pair.hold) return;
    const t = setTimeout(() => setPair((p) => ({ ...p, out: null })), into.seconds * 1000 + 100);
    return () => clearTimeout(t);
  }, [pair.out, pair.hold, into.seconds]);
  const leaving = pair.out;
  const holding = pair.hold && !!leaving;

  // The next slide's videos load out of sight in the last PREP_MS of this slide, so the change to it is instant:
  // the same, already loaded video comes on screen (React keeps it, by its key) and plays from the start.
  const nextAt = slides.length > 1 ? (at + 1) % slides.length : -1;
  const nextSlide = nextAt >= 0 ? slides[nextAt] : null;
  const nextKey = nextSlide ? nextSlide.id + ":" + nextAt : "";
  const [prep, setPrep] = useState("");
  // ...unless that would have the TV decode more than MAX_VIDEOS at once (a TV runs out: "kTooManyDecoders")
  const budget = !!slide && !!nextSlide && playing(slide, canvas) + split(nextSlide, canvas).loose <= MAX_VIDEOS;
  useEffect(() => {
    if (!slide || !nextSlide || !split(nextSlide, canvas).loose || !budget || paused) return;
    const left = clock ? began + slide.duration * 1000 - clock() : slide.duration * 1000;
    const t = setTimeout(() => setPrep(nextKey), Math.max(0, left - PREP_MS));
    return () => clearTimeout(t);
  }, [key, nextKey, began, paused, budget]); // eslint-disable-line react-hooks/exhaustive-deps
  const preparing = budget && prep === nextKey && !!nextSlide && nextKey !== key && nextKey !== leaving?.key;
  // the same object while the slide is the same: a new one would make each video check its place again
  const slideClock = useMemo(() => (clock ? { began, now: clock } : null), [clock, began]);
  // the one video goes round with the slides: it began when the first slide last began
  const cycleBegan = began - slides.slice(0, at).reduce((t, s) => t + s.duration * 1000, 0);
  const movieClock = useMemo(() => ({ began: cycleBegan, now: clock ?? Date.now }), [clock, cycleBegan]);
  const movieSlide = useMemo<Slide | null>(() => (movie ? { id: "movie", duration: 1, background: "#000000",
    elements: [{ id: "movie", type: "video", x: 0, y: 0, w: canvas.w, h: canvas.h, assetId: movie.assetId, fit: "contain" }] } : null),
  [movie, canvas.w, canvas.h]);

  if (!slide || paused) return null;
  const drift = design.motion === "slow-zoom";
  const area = piece == null ? undefined : shown;
  // A scene's video plays in the menu's one player, under the slide; the slide's layer has only what's on top of it.
  const leavingScene = leaving && leaving.key !== key && !movie ? split(leaving.slide, canvas).scene : null;
  const sceneSlide = curScene ? split(slide, canvas).player : leavingScene ? split(leaving!.slide, canvas).player : null;
  // from a slide that isn't a scene, the player comes in over it like a slide; otherwise it stays underneath
  const playerOver = !!curScene && !!leaving && leaving.key !== key && !leavingScene;
  const layer = (s: Slide, k: string, role: "in" | "out" | "hold" | "wait" | "prep") => {
    const { overlay, scene } = split(s, canvas);
    return (
      // every layer has the same insides, so the next slide's layer becomes the shown one without starting again
      <div key={k} ref={role === "in" || role === "wait" ? incoming : undefined} className={`tr-layer tr-${role} tr-${into.style}`}
        style={{ "--tr": `${into.seconds}s`, ...(role === "wait" && scene ? { visibility: "hidden" } : null), zIndex: role === "in" ? 2 : role === "hold" ? 3 : undefined } as CSSProperties}>
        <SlidePrepare.Provider value={role === "prep"}>
          <SlideClock.Provider value={role === "prep" ? null : slideClock}>
            <div className={drift && !hasVideo(s) ? "tr-drift" : undefined} style={{ "--dur": `${s.duration + into.seconds}s` } as CSSProperties}>
              <SlideView slide={overlay} scale={scale} crisp effects={role !== "prep"} canvas={canvas} part={area} />
            </div>
          </SlideClock.Provider>
        </SlidePrepare.Provider>
      </div>
    );
  };
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", display: "grid", placeItems: "center", overflow: "hidden", cursor: "none" }}>
      {/* centred on the screen before turning, so a sideways box taller than the screen isn't pinned to its top */}
      <div style={{ position: "absolute", left: "50%", top: "50%", width: view.w, height: view.h, display: "grid", placeItems: "center",
        transform: `translate(-50%, -50%)${rotate ? ` rotate(${rotate}deg)` : ""}` }}>
        <div className="tr-stage">
          {movieSlide && (
            <div key="movie" ref={player} className="tr-layer" style={{ zIndex: -1 }}>
              <SlideClock.Provider value={movieClock}>
                <SlideView slide={movieSlide} scale={scale} crisp canvas={canvas} part={area} />
              </SlideClock.Provider>
            </div>
          )}
          {sceneSlide && (
            <div key="player" ref={player} className={`tr-layer${playerOver && !holding ? ` tr-in tr-${into.style}` : ""}`}
              style={{ "--tr": `${into.seconds}s`, zIndex: playerOver ? 1 : -1 } as CSSProperties}>
              <SceneFade.Provider value={into.seconds}>
                <SlideClock.Provider value={slideClock}>
                  <SlideView slide={sceneSlide} scale={scale} crisp canvas={canvas} part={area} scene />
                </SlideClock.Provider>
              </SceneFade.Provider>
            </div>
          )}
          {leaving && leaving.key !== key && layer(leaving.slide, leaving.key, holding ? "hold" : "out")}
          {layer(slide, key, holding ? "wait" : "in")}
          {preparing && layer(nextSlide!, nextKey, "prep")}
        </div>
      </div>
    </div>
  );
}

const HOLD_MS = 8000;
const PREP_MS = 6000;
/** Videos a TV is asked to decode at once, at most: the scene, and one more (a small video on a board, the next slide's) */
const MAX_VIDEOS = 2;
const hasVideo = (s: Slide) => s.elements.some((e) => e.type === "video");

type Split = {
  /** the slide without its scene and what's under it: drawn over the player, see-through */
  overlay: Slide;
  /** the scene's video, if the slide is a scene */
  scene: VideoEl | null;
  /** what the player shows for it (always the same element id, so it's the same <video> from scene to scene) */
  player: Slide | null;
  /** the videos the slide's own layer plays (not the scene's) */
  loose: number;
};
const splits = new WeakMap<Slide, { at: string; v: Split }>();
/** A slide taken apart into its scene (played by the menu's one video player) and the rest (drawn on top). */
function split(s: Slide, c: { w: number; h: number }): Split {
  const at = `${c.w}x${c.h}`;
  const known = splits.get(s);
  if (known && known.at === at) return known.v;
  const i = sceneIndex(s, c.w, c.h);
  let v: Split;
  if (i < 0) {
    const hidden = coveredVideos(s, c.w, c.h);
    v = { overlay: s, scene: null, player: null, loose: s.elements.filter((e) => e.type === "video" && !hidden.has(e.id)).length };
  } else {
    const scene = s.elements[i] as VideoEl;
    const overlay: Slide = { ...s, background: "transparent", effect: undefined, elements: s.elements.slice(i + 1) };
    const hidden = coveredVideos(overlay, c.w, c.h);
    v = {
      overlay, scene,
      player: { id: "player", duration: s.duration, background: s.background, elements: [{ ...scene, id: "scene" }] },
      loose: overlay.elements.filter((e) => e.type === "video" && !hidden.has(e.id)).length,
    };
  }
  splits.set(s, { at, v });
  return v;
}
/** The videos a TV decodes while this slide is on: its scene (if any) and its own. */
const playing = (s: Slide, c: { w: number; h: number }) => { const p = split(s, c); return (p.scene ? 1 : 0) + p.loose; };

/** Which slide is on at time `now` (ms) when the slides take turns forever from 1970, and ms until the next one. */
export function slideAt(durations: number[], now: number): { i: number; left: number } {
  const total = durations.reduce((t, d) => t + d * 1000, 0);
  if (total <= 0) return { i: 0, left: 60_000 };
  let pos = ((now % total) + total) % total;
  for (let i = 0; i < durations.length; i++) {
    const d = durations[i] * 1000;
    if (pos < d) return { i, left: d - pos };
    pos -= d;
  }
  return { i: 0, left: durations[0] * 1000 };
}
