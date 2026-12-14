/**
 * Videos TVs can't count on playing (iPhone HEVC, H.264 "High 10" or 4:2:2 from cameras, AV1, ProRes the browser
 * can open) are turned into H.264 MP4 in the browser before they're uploaded, so every TV plays them. Browser only.
 *
 * The onn 4K and most Android TV sticks decode HEVC in hardware, but only some of their browsers hand it to the
 * hardware, so an HEVC video shows a black or green picture on some TVs. H.264 plays everywhere.
 */
import { MAX_UPLOAD } from "./media";

/** H.264 profiles TVs don't decode: High 10, High 4:2:2 and High 4:4:4 (the profile number in "avc1.PPCCLL"). */
const AVC_BAD_PROFILES = new Set([110, 122, 244]);
/** Biggest original this page will convert: it's read in pieces, the new file is kept in memory. */
export const MAX_CONVERT = 1024 * 1024 * 1024;

/** Why a video needs converting ("HEVC (iPhone)"), or null when TVs play it as it is. Null too when it can't be read. */
export async function needsH264(file: Blob): Promise<string | null> {
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    try {
      const v = await input.getPrimaryVideoTrack();
      if (!v) return null;
      const c = v.codec;
      if (c === "vp8" || c === "vp9") return null; // WebM: every TV browser plays these
      if (c === "avc") {
        const s = (await v.getCodecParameterString().catch(() => null)) ?? "";
        const profile = parseInt(s.slice(5, 7), 16);
        return AVC_BAD_PROFILES.has(profile) ? "H.264 High 10 / 4:2:2" : null;
      }
      return c === "hevc" ? "HEVC (iPhone)" : c ? c.toUpperCase() : "an unknown format";
    } finally { input.dispose?.(); }
  } catch { return null; }
}

/** The size to make it: at most 1920 × 1080 (1080 × 1920 standing), even sides, ~6 Mbit/s at full HD. */
export function fitTv(w: number, h: number) {
  const [mw, mh] = w >= h ? [1920, 1080] : [1080, 1920];
  const k = Math.min(1, mw / w, mh / h);
  const ow = Math.max(2, Math.round((w * k) / 2) * 2), oh = Math.max(2, Math.round((h * k) / 2) * 2);
  return { w: ow, h: oh, bitrate: Math.round(Math.max(1_500_000, (6_000_000 * ow * oh) / (1920 * 1080))) };
}

/**
 * The video as H.264 MP4 (index first, no sound: TVs play videos muted), named like the original with .mp4.
 * `onProgress` gets 0-100. Throws an Error with a message to show.
 */
export async function toH264(file: File, onProgress?: (pct: number) => void): Promise<File> {
  const fail = (why: string) => new Error(`“${file.name}” is a video format some TVs can't play, and this browser couldn't convert it (${why}). Export it as MP4 (H.264): on an iPhone, Settings → Camera → Formats → Most Compatible; on a Mac, File → Export → 1080p.`);
  if (file.size > MAX_CONVERT) throw fail(`it's over ${MAX_CONVERT / 1048576 / 1024} GB`);
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") throw fail("use Chrome, Edge or Safari 17 or newer");
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const main = await input.getPrimaryVideoTrack();
    if (!main) throw fail("there's no picture in it");
    const out = fitTv(main.displayWidth, main.displayHeight);
    if (!(await mb.canEncodeVideo("avc", { width: out.w, height: out.h, bitrate: out.bitrate }))) throw fail("it can't make H.264 videos");
    // HDR (an iPhone's default): drawn onto a plain canvas first, which turns it into normal colours; encoded as it
    // is, it comes out grey and washed out on TVs
    const hdr = await main.hasHighDynamicRange().catch(() => false);
    let canvas: OffscreenCanvas | null = null, g: OffscreenCanvasRenderingContext2D | null = null;
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const conversion = await mb.Conversion.init({
      input, output,
      audio: { discard: true },
      tags: {}, // an iPhone or Mac file's cover picture would come along as a full-size image TVs never show
      video: (track) => track.id !== main.id ? { discard: true } : {
        codec: "avc", bitrate: out.bitrate, keyFrameInterval: 2, forceTranscode: true,
        width: out.w, height: out.h, fit: "fill",
        allowTransformationMetadata: false, // a phone video filmed standing is turned upright in the picture itself
        ...(hdr ? {
          process: (sample) => {
            if (!canvas) { canvas = new OffscreenCanvas(out.w, out.h); g = canvas.getContext("2d")!; }
            sample.draw(g!, 0, 0, out.w, out.h);
            return canvas;
          },
          processedWidth: out.w, processedHeight: out.h,
        } : null),
      },
      showWarnings: false,
    });
    if (!conversion.isValid) throw fail(conversion.discardedTracks.map((d) => d.reason).join(", ") || "it can't read it");
    conversion.onProgress = (p) => onProgress?.(Math.min(99, Math.round(p * 100)));
    try { await conversion.execute(); } catch (e: any) { throw fail(e?.message || "it stopped part way"); }
    if (!target.buffer || target.buffer.byteLength === 0) throw fail("the new video came out empty");
    const name = file.name.replace(/\.[a-z0-9]+$/i, "") + ".mp4";
    if (target.buffer.byteLength > MAX_UPLOAD) {
      throw new Error(`“${file.name}” comes to ${Math.round(target.buffer.byteLength / 1048576)} MB once converted for TVs. Files can be up to ${MAX_UPLOAD / 1048576} MB: use a shorter clip.`);
    }
    onProgress?.(100);
    return new File([target.buffer], name, { type: "video/mp4" });
  } finally { input.dispose?.(); }
}
