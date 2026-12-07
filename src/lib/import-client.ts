"use client";
import { cleanRead, type MenuRead, type ReadBox } from "./menu-read";

/**
 * The import wizard's work in the browser: turning a store's files (pictures, PDF pages, videos, photos of their
 * TV) into pictures the AI can read, straightening a photo of a TV, cutting the food photos out of a screen, and
 * asking the server to read a screen (/api/import/read). Nothing is uploaded until the wizard saves.
 */

export type Picture = HTMLCanvasElement;

/** A picture file as a canvas, the right way up (its full size, up to 4000 px across). */
export async function loadPicture(file: Blob): Promise<Picture> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bmp) throw new Error("That picture couldn't be opened. Save it as a JPG or PNG and try again.");
  const k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/** Every page of a PDF as a picture, 2000 px across (up to 12 pages). */
export async function pdfPages(file: Blob): Promise<Picture[]> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const out: Picture[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 12); n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(4, 2000 / Math.max(v1.width, v1.height)) });
    const c = canvas(Math.round(vp.width), Math.round(vp.height));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas: c } as any).promise;
    out.push(c);
  }
  await task.destroy();
  return out;
}

/** A frame of a video (at `at` seconds, or a third of the way in for a short one), and its length. */
export function videoFrame(file: Blob, at = 1): Promise<{ picture: Picture; seconds: number; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (e?: Error) => { URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); if (e) reject(e); };
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.onerror = () => done(new Error("That video can't be played here. Export it as an MP4 (H.264) and try again."));
    v.onloadedmetadata = () => { v.currentTime = Math.min(at, (v.duration || 3) / 3); };
    v.onseeked = () => {
      const c = canvas(v.videoWidth, v.videoHeight);
      c.getContext("2d")!.drawImage(v, 0, 0);
      const r = { picture: c, seconds: v.duration, w: v.videoWidth, h: v.videoHeight };
      done(); resolve(r);
    };
  });
}

/** What the AI is sent: a JPEG at most 2000 px across and under ~5 MB. */
export function forAi(p: Picture): { mediaType: string; data: string } {
  for (const [max, q] of [[2000, 0.86], [1600, 0.8], [1200, 0.75]] as const) {
    const k = Math.min(1, max / Math.max(p.width, p.height));
    const c = canvas(Math.round(p.width * k), Math.round(p.height * k));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(p, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", q).split(",")[1];
    if (data.length < 6_500_000) return { mediaType: "image/jpeg", data };
  }
  throw new Error("That picture is too big to read.");
}

/** A small preview of a picture (for the wizard's lists), as a data URL. */
export function thumbUrl(p: Picture, max = 900): string {
  const k = Math.min(1, max / Math.max(p.width, p.height));
  const c = canvas(Math.round(p.width * k), Math.round(p.height * k));
  c.getContext("2d")!.drawImage(p, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

/** The part of a picture inside a box (0–1000 across and down), as a JPEG. */
export function cropBox(p: Picture, b: ReadBox): Promise<Blob> {
  const x = Math.round((b.x / 1000) * p.width), y = Math.round((b.y / 1000) * p.height);
  const w = Math.max(1, Math.round((b.w / 1000) * p.width)), h = Math.max(1, Math.round((b.h / 1000) * p.height));
  const c = canvas(w, h);
  c.getContext("2d")!.drawImage(p, x, y, w, h, 0, 0, w, h);
  return new Promise((ok, bad) => c.toBlob((blob) => (blob ? ok(blob) : bad(new Error("Couldn't cut out a picture"))), "image/jpeg", 0.9));
}

/**
 * A photo of a TV made square-on: the screen inside `corners` (0–1000; top-left, top-right, bottom-right,
 * bottom-left) stretched to a flat 1920 × 1080 picture (1080 × 1920 if the screen stands upright).
 */
export function straighten(p: Picture, corners: { x: number; y: number }[]): Picture {
  const pts = corners.map((c) => ({ x: (c.x / 1000) * p.width, y: (c.y / 1000) * p.height }));
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const wide = (d(pts[0], pts[1]) + d(pts[3], pts[2])) / 2, tall = (d(pts[0], pts[3]) + d(pts[1], pts[2])) / 2;
  const [W, H] = wide >= tall ? [1920, 1080] : [1080, 1920];
  const h = homography([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], pts);
  const src = p.getContext("2d")!.getImageData(0, 0, p.width, p.height).data;
  const out = canvas(W, H);
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const o = img.data;
  const sw = p.width, sh = p.height;
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const z = h[6] * u + h[7] * v + 1;
      const x = (h[0] * u + h[1] * v + h[2]) / z, y = (h[3] * u + h[4] * v + h[5]) / z;
      const i = (v * W + u) * 4;
      if (x < 0 || y < 0 || x >= sw - 1 || y >= sh - 1) { o[i + 3] = 255; continue; }
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      const a = (y0 * sw + x0) * 4, b = a + 4, c2 = a + sw * 4, e = c2 + 4;
      for (let k = 0; k < 3; k++) {
        o[i + k] = (src[a + k] * (1 - fx) + src[b + k] * fx) * (1 - fy) + (src[c2 + k] * (1 - fx) + src[e + k] * fx) * fy;
      }
      o[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** The 3×3 projective map (last entry 1) taking each `from` point to its `to` point. */
function homography(from: { x: number; y: number }[], to: { x: number; y: number }[]): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], { x: X, y: Y } = to[i];
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y, X]);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y, Y]);
  }
  // Gaussian elimination with partial pivoting on the 8 × 9 augmented matrix
  for (let c = 0; c < 8; c++) {
    let best = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c || !A[c][c]) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, i) => row[8] / row[i]);
}

/** Whether four corners make a sensible screen (not a sliver, not the whole photo already). */
export function worthStraightening(corners: { x: number; y: number }[]): boolean {
  if (corners.length !== 4) return false;
  const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const edge = corners.every((c) => c.x < 25 || c.x > 975 || c.y < 25 || c.y > 975);
  return w > 150 && h > 150 && !edge;
}

/** Ask Boardly's AI to read one screen. Throws an Error with a message to show. */
export async function readScreen(locationId: string, p: Picture, note = "", signal?: AbortSignal): Promise<MenuRead> {
  const res = await fetch("/api/import/read", {
    method: "POST", headers: { "content-type": "application/json" }, signal,
    body: JSON.stringify({ locationId, image: forAi(p), note }),
  });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error || `Boardly couldn't read that screen (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      const e = JSON.parse(line);
      if (e.t === "done") return cleanRead(e.read);
      if (e.t === "error") throw new Error(e.message);
    }
    if (done) throw new Error("The connection dropped while reading. Try again.");
  }
}
