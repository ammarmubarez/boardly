/**
 * A video menu's one video: its scenes joined into one H.264 MP4, made in the browser when the menu is saved. TVs
 * then play one file, start to end and round again, like a film, instead of a video per slide. Browser only.
 *
 * Each scene is drawn the way TVs showed it: its part of the file (trim), at its speed, filling the screen or fitted
 * into it on the slide's colour, with its colour look, for exactly as long as its slide lasts (a video that plays once
 * holds its last picture; one that loops goes round). Between scenes the picture fades through black when the menu
 * has a transition (none on "Cut").
 */
import { canvasOf, movieKey, sceneIndex, transitionInto, videoLook, videoPlan, type Design, type VideoEl } from "./design";
import { MAX_UPLOAD } from "./media";

const FPS = 30;

export class MovieError extends Error {}

/** The menu's scenes joined into one video file; `onProgress` gets 0-100. Throws MovieError with a message to show. */
export async function makeMovie(design: Design, name: string, onProgress?: (pct: number) => void): Promise<{ file: File; seconds: number; key: string }> {
  const key = movieKey(design);
  if (!key) throw new MovieError("This menu isn't a video menu");
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    throw new MovieError("this browser can't make videos (use Chrome, Edge or Safari 17 or newer)");
  }
  const mb = await import("mediabunny");
  const c = canvasOf(design);
  const W = c.w, H = c.h;
  const bitrate = 6_000_000;
  if (!(await mb.canEncodeVideo("avc", { width: W, height: H, bitrate }))) throw new MovieError("this browser can't make H.264 videos");

  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext("2d", { alpha: false })!;
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const source = new mb.CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 2, latencyMode: "quality" });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();

  const slides = design.slides;
  const total = slides.reduce((t, s) => t + s.duration, 0);
  const frames = Math.round(total * FPS);
  let done = 0, at = 0;
  try {
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const el = s.elements[sceneIndex(s, W, H)] as VideoEl;
      // fades through black: in at the start of this scene, out at the end (half the transition each side)
      const fadeIn = transitionInto(design, i).seconds / 2;
      const fadeOut = transitionInto(design, (i + 1) % slides.length).seconds / 2;
      const n = Math.round(s.duration * FPS);
      const input = new mb.Input({ source: new mb.UrlSource(new URL(`/api/assets/${el.assetId}`, location.href).href), formats: mb.ALL_FORMATS });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new MovieError(`scene ${i + 1}'s file has no video in it`);
        const length = await track.computeDuration();
        const { start, end, speed } = videoPlan(el, length);
        const stop = Math.max(start + 0.05, end ?? length);
        const len = stop - start;
        // where in the file each of this scene's frames comes from
        const times: number[] = [];
        for (let f = 0; f < n; f++) {
          const into = (f / FPS) * speed;
          times.push(start + (el.once ? Math.min(into, len - 0.02) : into % len));
        }
        const sink = new mb.CanvasSink(track, { width: W, height: H, fit: el.fit === "cover" ? "cover" : "contain", alpha: true, poolSize: 2 });
        const look = videoLook(el);
        let f = 0;
        for await (const frame of sink.canvasesAtTimestamps(times)) {
          const t = f / FPS, left = s.duration - t;
          g.globalAlpha = 1;
          g.filter = "none";
          g.fillStyle = "#000";
          g.fillRect(0, 0, W, H);
          const k = Math.min(1, fadeIn > 0 ? t / fadeIn : 1, fadeOut > 0 ? left / fadeOut : 1);
          g.globalAlpha = Math.max(0, k);
          g.fillStyle = s.background;
          g.fillRect(0, 0, W, H);
          if (frame) {
            if (look) g.filter = look;
            g.drawImage(frame.canvas, 0, 0, W, H);
          }
          await source.add(at + t, 1 / FPS);
          f++; done++;
          if (done % 15 === 0) onProgress?.(Math.min(99, Math.round((done / frames) * 100)));
        }
        at += n / FPS;
      } finally { input.dispose?.(); }
    }
    source.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    if (e instanceof MovieError) throw e;
    throw new MovieError(e instanceof Error && e.message ? e.message : "it stopped part way");
  }
  const buf = target.buffer;
  if (!buf || buf.byteLength === 0) throw new MovieError("the video came out empty");
  if (buf.byteLength > MAX_UPLOAD) throw new MovieError(`it comes to ${Math.round(buf.byteLength / 1048576)} MB (up to ${MAX_UPLOAD / 1048576} MB): use shorter scenes`);
  onProgress?.(100);
  const safe = name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "Menu";
  return { file: new File([buf], `${safe} – whole video.mp4`, { type: "video/mp4" }), seconds: at, key };
}
