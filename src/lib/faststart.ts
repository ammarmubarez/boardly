/**
 * "Fast start" for MP4 / MOV videos.
 *
 * A video file has two big parts: the pictures (mdat) and an index of where each frame is (moov). Many editors (a Mac's
 * QuickTime / Final Cut / Premiere "Export .mov") write the index LAST. A TV or browser can't show a single frame
 * without the index, so with it at the end the player first has to fetch nearly the whole file: a 20 MB video stays
 * blank (Android shows a grey play icon) for many seconds. Moving the index to the front lets it start straight away.
 *
 * Nothing is re-encoded: the bytes are only re-ordered (ftyp, moov, then the rest), and the index's chunk offsets
 * (stco / co64) are moved by the index's size. The file stays exactly the same size. Used by the dashboard before an
 * upload (src/lib/media.ts) and by the server for videos uploaded before this (src/lib/storage.ts).
 */

export interface Atom { type: string; start: number; size: number }
/** bytes start..end (end not included) of the file */
export type Read = (start: number, end: number) => Promise<Uint8Array>;

/** What to change: the new index, and where it goes. The new file is
 *  [0, insertAt) + moov + [insertAt, moovStart) + [moovEnd, size) of the old one. */
export interface FastStart { moov: Uint8Array; insertAt: number; moovStart: number; moovEnd: number }

const str = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The file's top-level boxes, or null if it isn't a well-formed MP4 / MOV. */
export async function topAtoms(size: number, read: Read): Promise<Atom[] | null> {
  const out: Atom[] = [];
  let at = 0;
  while (at < size) {
    if (size - at < 8 || out.length > 1000) return null;
    const h = await read(at, Math.min(at + 16, size));
    if (h.length < 8) return null;
    const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let len = dv.getUint32(0);
    if (len === 1) {
      if (h.length < 16) return null;
      len = Number(dv.getBigUint64(8));
    } else if (len === 0) len = size - at;
    if (len < 8 || at + len > size) return null;
    out.push({ type: str(h, 4), start: at, size: len });
    at += len;
  }
  return out;
}

const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

/** Move every chunk offset in this index by `shift` bytes, in place. false if the index can't be changed safely. */
export function shiftOffsets(b: Uint8Array, shift: number, from = 0, to = b.length): boolean {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = from;
  while (at + 8 <= to) {
    let len = dv.getUint32(at);
    let hdr = 8;
    if (len === 1) {
      if (at + 16 > to) return false;
      len = Number(dv.getBigUint64(at + 8));
      hdr = 16;
    } else if (len === 0) len = to - at;
    if (len < hdr || at + len > to) return false;
    const type = str(b, at + 4);
    if (type === "cmov") return false; // a compressed index: leave the file as it is
    if (CONTAINERS.has(type)) {
      if (!shiftOffsets(b, shift, at + hdr, at + len)) return false;
    } else if (type === "stco" || type === "co64") {
      const wide = type === "co64";
      if (hdr + 8 > len) return false;
      const n = dv.getUint32(at + hdr + 4);
      if (hdr + 8 + n * (wide ? 8 : 4) > len) return false;
      const shiftBig = wide ? BigInt(shift) : 0n;
      for (let i = 0, p = at + hdr + 8; i < n; i++, p += wide ? 8 : 4) {
        if (wide) dv.setBigUint64(p, dv.getBigUint64(p) + shiftBig);
        else {
          const v = dv.getUint32(p) + shift;
          if (v > 0xffffffff) return false;
          dv.setUint32(p, v);
        }
      }
    }
    at += len;
  }
  return at === to || to - at < 8;
}

/** How to make this video start fast, or null if it already does (or isn't a file this can safely change). */
export async function planFastStart(size: number, read: Read): Promise<FastStart | null> {
  const atoms = await topAtoms(size, read);
  if (!atoms) return null;
  const mi = atoms.findIndex((a) => a.type === "moov");
  const firstData = atoms.findIndex((a) => a.type === "mdat");
  if (mi < 0 || firstData < 0 || mi < firstData) return null;
  if (atoms.some((a, i) => i > mi && a.type === "mdat")) return null; // pictures after the index too: not a layout we move
  const m = atoms[mi];
  if (m.size > 64 * 1024 * 1024) return null;
  const insertAt = atoms[0].type === "ftyp" ? atoms[0].size : 0;
  const moov = (await read(m.start, m.start + m.size)).slice(); // a copy we can change
  if (moov.length !== m.size || !shiftOffsets(moov, m.size)) return null;
  return { moov, insertAt, moovStart: m.start, moovEnd: m.start + m.size };
}

/** The pieces of the new file, in order: a byte range of the old file, or the new index. */
export type Segment = { from: number; to: number } | { bytes: Uint8Array };
export function fastStartLayout(size: number, p: FastStart): Segment[] {
  const all: Segment[] = [
    { from: 0, to: p.insertAt },
    { bytes: p.moov },
    { from: p.insertAt, to: p.moovStart },
    { from: p.moovEnd, to: size },
  ];
  return all.filter((s) => ("bytes" in s ? s.bytes.length > 0 : s.to > s.from));
}

/** In the browser: the same video with its index at the front (the file itself if nothing needs to change). */
export async function fastStartFile(file: Blob): Promise<Blob> {
  try {
    const p = await planFastStart(file.size, async (s, e) => new Uint8Array(await file.slice(s, e).arrayBuffer()));
    if (!p) return file;
    const parts = fastStartLayout(file.size, p).map((s) => ("bytes" in s ? (s.bytes as BlobPart) : file.slice(s.from, s.to)));
    return new Blob(parts, { type: file.type });
  } catch {
    return file;
  }
}
