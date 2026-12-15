"use client";
import type { Design } from "@/lib/design";
import { PLAYER_VERSION } from "@/lib/player-version";
import { ls } from "./native";
import { note } from "./diag";

/**
 * A one-time video check on each TV (once per player version), for the TV's diagnostic log: the same tiny clip, and
 * the menu's first video, played a few different ways, one after the other, in a small box under the menu. Each way
 * notes whether it showed a picture. Comparing them says what stops videos on a TV: the TV's decoder, the copy the
 * TV keeps for when it's offline (the service worker), how the file is fetched, or the video being see-through.
 */
const KEY = "boardly.videoProbe";
const CLIP = "/probe/clip.mp4";
const WAIT_MS = 15_000;

type Way = { name: string; src: () => Promise<string | null>; opacity?: number; done?: (src: string) => void };

export function probeVideos(design: () => Design | null) {
  if (typeof window === "undefined" || ls.get(KEY) === PLAYER_VERSION) return;
  ls.set(KEY, PLAYER_VERSION);
  setTimeout(() => { run(design()).catch((e) => note("video_probe", `check stopped: ${(e as Error)?.message ?? e}`)); }, 20_000);
}

async function run(design: Design | null) {
  const ua = navigator.userAgent.match(/(Chrome|Version)\/[\d.]+/g)?.join(" ") ?? "";
  const sw = !!navigator.serviceWorker?.controller;
  note("video_probe", `start: ${ua}; offline copy ${sw ? "in charge" : "not in charge"}; ${await canDecode()}`);
  const asset = firstVideo(design);
  const blob = async (url: string) => URL.createObjectURL(await (await fetch(url)).blob());
  const ways: Way[] = [
    { name: "test clip", src: async () => CLIP },
    { name: "test clip, see-through", src: async () => CLIP, opacity: 0 },
    { name: "test clip, from memory", src: () => blob(CLIP), done: (s) => URL.revokeObjectURL(s) },
  ];
  if (asset) {
    const url = `/api/assets/${asset}`;
    ways.push(
      { name: "menu video", src: async () => url },
      { name: "menu video, skipping the offline copy", src: async () => `${url}?direct=1` },
      { name: "menu video, from memory", src: () => blob(`${url}?direct=1`), done: (s) => URL.revokeObjectURL(s) },
    );
  }
  for (const w of ways) note("video_probe", `${w.name}: ${await tryWay(w)}`);
  // the browser's own decoder, frames drawn onto a canvas (no <video>): with the TV's chip, in software, either
  for (const hw of ["prefer-hardware", "prefer-software", "no-preference"] as const) {
    note("video_probe", `test clip, decoded to a canvas (${hw.replace("prefer-", "")}): ${await tryDecoder(hw)}`);
  }
}

/** Decode the test clip's first frames with WebCodecs and draw one: "12 frames in 0.4 s, picture ok", or why not. */
async function tryDecoder(hw: HardwareAcceleration): Promise<string> {
  if (typeof VideoDecoder === "undefined") return "this browser has no decoder to call";
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.UrlSource(CLIP), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const config = await track?.getDecoderConfig();
    if (!track || !config) return "couldn't read the clip";
    const cfg = { ...config, hardwareAcceleration: hw };
    const support = await VideoDecoder.isConfigSupported(cfg).catch(() => null);
    if (!support?.supported) return "not supported";
    let frames = 0, err = "", drawn = "";
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 18;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const began = performance.now();
    const dec = new VideoDecoder({
      output: (f) => {
        frames++;
        if (frames === 5 && ctx) {
          try {
            ctx.drawImage(f, 0, 0, 32, 18);
            const px = ctx.getImageData(0, 0, 32, 18).data;
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
            drawn = sum > 32 * 18 * 30 ? "picture ok" : "picture is black";
          } catch (e) { drawn = `couldn't draw it (${(e as Error)?.message ?? e})`; }
        }
        f.close();
      },
      error: (e) => { err = e?.message || String(e); },
    });
    dec.configure(cfg);
    const sink = new mb.EncodedPacketSink(track);
    let n = 0;
    for await (const pkt of sink.packets()) {
      dec.decode(pkt.toEncodedVideoChunk());
      if (++n >= 12) break;
    }
    await Promise.race([dec.flush(), new Promise((r) => setTimeout(r, 8000))]).catch((e) => { err ||= (e as Error)?.message ?? String(e); });
    const secs = ((performance.now() - began) / 1000).toFixed(1);
    try { dec.close(); } catch {}
    if (err && !frames) return `error: ${err}`;
    return `${frames} of ${n} frames in ${secs} s${drawn ? `, ${drawn}` : ""}${err ? ` (then: ${err})` : ""}`;
  } catch (e) { return `stopped: ${(e as Error)?.message ?? e}`; }
}

function firstVideo(d: Design | null): string | null {
  for (const s of d?.slides ?? []) for (const el of s.elements) if (el.type === "video" && el.assetId) return el.assetId;
  return null;
}

async function canDecode() {
  const mc = (navigator as Navigator & { mediaCapabilities?: MediaCapabilities }).mediaCapabilities;
  if (!mc?.decodingInfo) return "no decoding info";
  const ask = async (label: string, contentType: string, width: number, height: number) => {
    try {
      const r = await mc.decodingInfo({ type: "file", video: { contentType, width, height, bitrate: 4_000_000, framerate: 30 } });
      return `${label} ${r.supported ? (r.smooth ? "smooth" : "not smooth") + (r.powerEfficient ? ", hardware" : ", software") : "unsupported"}`;
    } catch { return `${label} ?`; }
  };
  return [
    await ask("H.264 small", 'video/mp4; codecs="avc1.42E01F"', 1024, 576),
    await ask("H.264 1080p", 'video/mp4; codecs="avc1.640028"', 1920, 1080),
  ].join(", ");
}

/** Play one way in a small box under the menu: "picture in 1.2 s (320×180)", or what it was doing when it gave up. */
async function tryWay(w: Way): Promise<string> {
  let src: string | null = null;
  try { src = await w.src(); } catch (e) { return `couldn't fetch it (${(e as Error)?.message ?? e})`; }
  if (!src) return "skipped";
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.autoplay = true; v.loop = true; v.preload = "auto";
  Object.assign(v.style, { position: "fixed", right: "0", bottom: "0", width: "64px", height: "36px", zIndex: "-1", opacity: String(w.opacity ?? 1), pointerEvents: "none" });
  const began = performance.now();
  const result = await new Promise<string>((resolve) => {
    const t = setTimeout(() => {
      let buf = 0;
      try { if (v.buffered.length) buf = v.buffered.end(v.buffered.length - 1); } catch {}
      resolve(`no picture after ${WAIT_MS / 1000} s (readyState ${v.readyState}, networkState ${v.networkState}, ${v.paused ? "paused" : "playing"}, ${Math.round(buf * 10) / 10} s loaded, at ${Math.round(v.currentTime * 10) / 10} s)`);
    }, WAIT_MS);
    v.addEventListener("loadeddata", () => { clearTimeout(t); resolve(`picture in ${((performance.now() - began) / 1000).toFixed(1)} s (${v.videoWidth}×${v.videoHeight})`); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(t); resolve(`error ${v.error?.code ?? "?"}: ${v.error?.message || "no message"}`); }, { once: true });
    document.body.appendChild(v);
    v.src = src!;
    v.play().catch((e) => { if (e?.name !== "AbortError") { clearTimeout(t); resolve(`won't start: ${e?.name} ${e?.message ?? ""}`); } });
  });
  try { v.pause(); v.removeAttribute("src"); v.load(); } catch {}
  v.remove();
  w.done?.(src);
  return result;
}
