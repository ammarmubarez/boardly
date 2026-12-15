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
