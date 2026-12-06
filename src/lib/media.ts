/**
 * Pictures and videos people add to menus. Safe to use in the browser (no database).
 *
 * iPhone and Mac videos come as .mov (QuickTime). A .mov is the same kind of file as an .mp4 inside, so Boardly
 * keeps it and serves it as video/mp4, which every TV's browser plays when the video inside is H.264 (most
 * exports) or HEVC on TVs that decode it (onn 4K, Chromecast, Fire TV). Before adding one, the dashboard checks it
 * really plays (`videoInfo`); a video that doesn't (e.g. ProRes) is refused with a note to export it as MP4.
 */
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
