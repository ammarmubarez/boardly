/**
 * Pictures and videos people add to menus. Safe to use in the browser (no database).
 *
 * iPhone and Mac videos come as .mov (QuickTime). A .mov is the same kind of file as an .mp4 inside, so Boardly
 * keeps it and serves it as video/mp4, which every TV's browser plays when the video inside is H.264. HEVC (an
 * iPhone's default) doesn't play on every TV, so `uploadFile` converts it to H.264 in the browser first
 * (src/lib/to-h264.ts). Before adding one, the dashboard checks it really plays (`videoInfo`); a video that doesn't
 * (e.g. ProRes) is refused with a note to export it as MP4.
 */
import { fastStartFile } from "./faststart";

export const MEDIA_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/x-m4v,.mov,.m4v";
export const MEDIA_NAMES = "PNG, JPG, WebP, GIF, MP4, MOV or WebM";

export function mediaKind(f: { type: string; name: string }): "image" | "video" | null {
  if (/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return "image";
  if (/^video\/(mp4|webm|quicktime|x-m4v)$/.test(f.type)) return "video";
  if ((!f.type || f.type === "application/octet-stream") && /\.(mov|m4v|mp4)$/i.test(f.name)) return "video"; // some systems send no type for these
  return null;
}

/** Its length and size, or null when this browser can't play it (then TVs most likely can't either). */
export function videoInfo(src: File | string): Promise<{ seconds: number; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = typeof src === "string" ? src : URL.createObjectURL(src);
    const done = (r: { seconds: number; w: number; h: number } | null) => {
      clearTimeout(t); v.removeAttribute("src"); v.load();
      if (typeof src !== "string") URL.revokeObjectURL(url);
      resolve(r);
    };
    const t = setTimeout(() => done(null), 20_000);
    v.preload = "metadata"; v.muted = true;
    // a video the browser can't decode either errors or reports no picture (0 × 0)
    v.onloadedmetadata = () => done(v.videoWidth > 0 && Number.isFinite(v.duration) ? { seconds: v.duration, w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

export const cantPlay = (name: string) =>
  `“${name}” can't be played here, so TVs likely can't play it either. Export it as MP4 (H.264): on a Mac, File → Export → 1080p; on an iPhone, Settings → Camera → Formats → Most Compatible.`;

/** Files are sent and kept in pieces of this many bytes (src/lib/storage.ts). Never change it: stored files rely on it. */
export const PART = 4 * 1024 * 1024;
export const MAX_UPLOAD = 150 * 1024 * 1024;

// Files this page just uploaded, shown straight from the computer (instant) instead of fetched back from Boardly.
const local = new Map<string, string>();
export const localUrl = (id: string) => local.get(id);
/** Show a picture that isn't uploaded yet under a made-up id (the import wizard's previews, before saving). */
export const setLocalUrl = (id: string, url: string) => { local.set(id, url); };

function put(url: string, body: Blob, onBytes: (n: number) => void): Promise<{ ok: boolean; status: number; error?: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("content-type", "application/octet-stream");
    x.upload.onprogress = (e) => onBytes(e.loaded);
    x.onload = () => {
      let error: string | undefined;
      try { error = JSON.parse(x.responseText).error; } catch {}
      resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, error });
    };
    x.onerror = x.ontimeout = () => resolve({ ok: false, status: 0, error: "the connection dropped" });
    x.timeout = 120_000;
    x.send(body);
  });
}

/**
 * Upload a picture or video to a franchise's files, a piece at a time (so a big video doesn't need to fit in the
 * server's memory), retrying a piece that fails. `onProgress` gets 0-100. Throws an Error with a message to show.
 */
export async function uploadFile(original: File, orgId: string, onProgress?: (pct: number, step?: "converting") => void, locationId?: string | null): Promise<{ id: string; url: string; mime: string; filename: string }> {
  let file = original;
  // an iPhone's HEVC (or another format TVs can't count on) becomes H.264 MP4 here first (src/lib/to-h264.ts)
  const h = mediaKind(file) === "video" ? await import("./to-h264") : null;
  const converted = !!h && !!(await h.needsH264(file));
  if (converted) file = await h!.toH264(file, (p) => onProgress?.(p, "converting"));
  if (file.size > MAX_UPLOAD) throw new Error(`“${file.name}” is ${Math.round(file.size / 1048576)} MB. Files can be up to ${MAX_UPLOAD / 1048576} MB: export a shorter or smaller (1080p) version.`);
  // a video saved with its index at the end (a .mov from a Mac, often) can't start until it's all downloaded: put the
  // index first, so TVs start playing it straight away (same size, nothing re-encoded; src/lib/faststart.ts)
  const data = mediaKind(file) === "video" && !converted ? await fastStartFile(file) : file;
  const res = await fetch("/api/assets", {
    method: "POST", headers: { "content-type": "application/json" },
    // locationId: the store it's for (an upload from a store's menu), so the store's share of the room is known
    body: JSON.stringify({ orgId, locationId: locationId || undefined, filename: file.name, type: file.type, size: file.size }),
  });
  const s = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(s.error || `Couldn't upload “${file.name}”`);
  const parts = Math.max(1, Math.ceil(file.size / PART));
  for (let n = 0; n < parts; n++) {
    const body = data.slice(n * PART, (n + 1) * PART);
    let r: Awaited<ReturnType<typeof put>> = { ok: false, status: 0 };
    for (let tries = 0; tries < 4; tries++) {
      r = await put(`/api/assets/${s.id}?n=${n}`, body, (b) => onProgress?.(Math.min(99, Math.round(((n * PART + b) / Math.max(file.size, 1)) * 100))));
      if (r.ok || (r.status >= 400 && r.status < 500)) break;
      await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1)));
    }
    if (!r.ok) throw new Error(`Couldn't upload “${file.name}”: ${r.error || "Boardly didn't answer"}. Try again.`);
  }
  onProgress?.(100);
  try { local.set(s.id, URL.createObjectURL(data)); } catch {}
  return { id: s.id, url: `/api/assets/${s.id}`, mime: s.mime, filename: file.name };
}

/** 1.4 MB, 820 KB, 120 MB */
export const fileSize = (n: number) => (n >= 1048576 * 100 ? `${Math.round(n / 1048576)} MB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
