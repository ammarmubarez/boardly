/**
 * A QR code (ISO 18004) for a short text such as a web address: byte mode, error correction M (15% can be hidden or
 * damaged), sizes 1 to 6, so up to 106 characters. The rows of dark (true) and light squares, without the quiet border
 * a code needs around it; null when the text is too long.
 */
const ENCODER = new TextEncoder();
// [error correction per block, blocks, data per block] at level M
const SIZES = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]] as const;

// Precomputed GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
for (let i = 0, v = 1; i < 255; i++) {
  GF_EXP[i] = v;
  GF_EXP[i + 255] = v;
  GF_LOG[v] = i;
  v = (v << 1) ^ (v & 0x80 ? 0x11d : 0);
}
const gfMul = (x: number, y: number) => (x && y ? GF_EXP[GF_LOG[x] + GF_LOG[y]] : 0);

const GEN_CACHE = new Map<number, Uint8Array>();
function rsGen(ecLen: number): Uint8Array {
  let gen = GEN_CACHE.get(ecLen);
  if (gen) return gen;
  gen = new Uint8Array(ecLen);
  gen[ecLen - 1] = 1;
  for (let i = 0, root = 1; i < ecLen; i++, root = gfMul(root, 2)) {
    for (let j = 0; j < ecLen; j++) gen[j] = gfMul(gen[j], root) ^ (gen[j + 1] ?? 0);
  }
  GEN_CACHE.set(ecLen, gen);
  return gen;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => ((x + y) & 1) === 0,
  (_, y) => (y & 1) === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (((x / 3 | 0) + (y >> 1)) & 1) === 0,
  (x, y) => ((x * y) & 1) + ((x * y) % 3) === 0,
  (x, y) => ((((x * y) & 1) + ((x * y) % 3)) & 1) === 0,
  (x, y) => ((((x + y) & 1) + ((x * y) % 3)) & 1) === 0,
];

// 11-bit finder-like penalty patterns: 10111010000 (0x5d0) and 00001011101 (0x05d)
const PAT_A = 0b10111010000;
const PAT_B = 0b00001011101;

export function qrCode(text: string): boolean[][] | null {
  const bytes = ENCODER.encode(text);
  const version = SIZES.findIndex(([, blocks, data]) => bytes.length + 2 <= blocks * data) + 1;
  if (!version) return null;
  const [ecLen, blocks, dataLen] = SIZES[version - 1];

  // the text: mode (4 bits), length (8 bits), bytes, end, then filler
  const totalBytes = blocks * dataLen;
  const data = new Uint8Array(totalBytes);
  let bitPos = 0;
  const putBits = (v: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      if ((v >> i) & 1) data[bitPos >> 3] |= 1 << (7 - (bitPos & 7));
      bitPos++;
    }
  };
  putBits(4, 4);
  putBits(bytes.length, 8);
  for (let k = 0; k < bytes.length; k++) putBits(bytes[k], 8);
  const room = totalBytes * 8;
  bitPos += Math.min(4, room - bitPos);
  let bytePos = (bitPos + 7) >> 3;
  for (let pad = 0xec; bytePos < totalBytes; bytePos++, pad ^= 0xec ^ 0x11) data[bytePos] = pad;

  // Reed-Solomon error correction, over GF(256) with 0x11d
  const gen = rsGen(ecLen);
  const stream = new Uint8Array(totalBytes + blocks * ecLen);
  const rem = new Uint8Array(ecLen);
  for (let b = 0; b < blocks; b++) {
    rem.fill(0);
    const off = b * dataLen;
    for (let j = 0; j < dataLen; j++) {
      const byte = data[off + j];
      stream[j * blocks + b] = byte;
      const f = byte ^ rem[0];
      for (let k = 0; k < ecLen - 1; k++) rem[k] = rem[k + 1] ^ gfMul(gen[k], f);
      rem[ecLen - 1] = gfMul(gen[ecLen - 1], f);
    }
    for (let k = 0; k < ecLen; k++) stream[totalBytes + k * blocks + b] = rem[k];
  }

  // the fixed squares: finders, timing, alignment, and room for the format
  const n = 17 + version * 4;
  const dark = new Uint8Array(n * n);
  const fixed = new Uint8Array(n * n);
  const set = (x: number, y: number, on: boolean) => {
    if (x >= 0 && y >= 0 && x < n && y < n) {
      const idx = y * n + x;
      dark[idx] = on ? 1 : 0;
      fixed[idx] = 1;
    }
  };
  for (let i = 0; i < n; i++) { set(6, i, (i & 1) === 0); set(i, 6, (i & 1) === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4);
  }
  if (version > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const format = (mask: number) => {
    let r = mask; // level M is 00
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
    const f = ((mask << 10) | r) ^ 0x5412;
    const bit = (i: number) => ((f >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);

  // the data, in two-wide columns from the right, up and down
  let i = 0;
  const maxBits = stream.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let v = 0; v < n; v++) {
      const y = up ? n - 1 - v : v;
      const rowOff = y * n;
      for (let j = 0; j < 2; j++) {
        const idx = rowOff + right - j;
        if (!fixed[idx] && i < maxBits) {
          dark[idx] = (stream[i >> 3] >> (7 - (i & 7))) & 1;
          i++;
        }
      }
    }
  }

  // of the eight masks, the one that leaves the fewest patterns a camera could trip on
  const flip = (m: number) => {
    const fn = MASKS[m];
    for (let y = 0; y < n; y++) {
      const rowOff = y * n;
      for (let x = 0; x < n; x++) {
        const idx = rowOff + x;
        if (!fixed[idx] && fn(x, y)) dark[idx] ^= 1;
      }
    }
  };
  const penalty = () => {
    let p = 0, on = 0;
    // rows + 2x2 blocks + dark count
    for (let y = 0; y < n; y++) {
      const rowOff = y * n;
      let runVal = -1, runLen = 0, bits = 0;
      for (let x = 0; x < n; x++) {
        const v = dark[rowOff + x];
        on += v;
        if (v === runVal) runLen++;
        else {
          if (runLen >= 5) p += runLen - 2;
          runVal = v;
          runLen = 1;
        }
        bits = ((bits << 1) | v) & 0x7ff;
        if (x >= 10 && (bits === PAT_A || bits === PAT_B)) p += 40;
        if (x < n - 1 && y < n - 1 && v === dark[rowOff + x + 1] && v === dark[rowOff + n + x] && v === dark[rowOff + n + x + 1]) p += 3;
      }
      if (runLen >= 5) p += runLen - 2;
    }
    // columns
    for (let x = 0; x < n; x++) {
      let runVal = -1, runLen = 0, bits = 0;
      for (let y = 0; y < n; y++) {
        const v = dark[y * n + x];
        if (v === runVal) runLen++;
        else {
          if (runLen >= 5) p += runLen - 2;
          runVal = v;
          runLen = 1;
        }
        bits = ((bits << 1) | v) & 0x7ff;
        if (y >= 10 && (bits === PAT_A || bits === PAT_B)) p += 40;
      }
      if (runLen >= 5) p += runLen - 2;
    }
    return p + Math.floor(Math.abs((on * 20) / (n * n) - 10)) * 10;
  };
  let best = 0, least = Infinity;
  for (let m = 0; m < 8; m++) { flip(m); format(m); const p = penalty(); if (p < least) { least = p; best = m; } flip(m); }
  flip(best); format(best);
  const out: boolean[][] = new Array(n);
  for (let y = 0; y < n; y++) {
    const row = new Array<boolean>(n);
    const rowOff = y * n;
    for (let x = 0; x < n; x++) row[x] = dark[rowOff + x] === 1;
    out[y] = row;
  }
  return out;
}
