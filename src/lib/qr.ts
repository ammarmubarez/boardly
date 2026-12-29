/**
 * A QR code (ISO 18004) for a short text such as a web address: byte mode, error correction M (15% can be hidden or
 * damaged), sizes 1 to 6, so up to 106 characters. The rows of dark (true) and light squares, without the quiet border
 * a code needs around it; null when the text is too long.
 */
export function qrCode(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  // [error correction per block, blocks, data per block] at level M
  const SIZES = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]] as const;
  const version = SIZES.findIndex(([, blocks, data]) => bytes.length + 2 <= blocks * data) + 1;
  if (!version) return null;
  const [ecLen, blocks, dataLen] = SIZES[version - 1];

  // the text: mode, length, bytes, end, then filler
  const bits: number[] = [];
  const push = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  push(4, 4); push(bytes.length, 8); bytes.forEach((b) => push(b, 8));
  const room = blocks * dataLen * 8;
  push(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = Array.from({ length: room / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));

  // Reed-Solomon error correction, over GF(256) with 0x11d
  const mul = (x: number, y: number) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >> 7) * 0x11d); z ^= ((y >> i) & 1) * x; } return z & 255; };
  const gen = Array<number>(ecLen).fill(0); gen[ecLen - 1] = 1;
  for (let i = 0, root = 1; i < ecLen; i++, root = mul(root, 2)) for (let j = 0; j < ecLen; j++) gen[j] = mul(gen[j], root) ^ (gen[j + 1] ?? 0);
  const parts = Array.from({ length: blocks }, (_, b) => data.slice(b * dataLen, (b + 1) * dataLen));
  const ecs = parts.map((part) => {
    const rem = Array<number>(ecLen).fill(0);
    for (const b of part) { const f = b ^ rem.shift()!; rem.push(0); gen.forEach((g, i) => { rem[i] ^= mul(g, f); }); }
    return rem;
  });
  const stream = [...Array(dataLen).keys()].flatMap((i) => parts.map((p) => p[i])).concat([...Array(ecLen).keys()].flatMap((i) => ecs.map((e) => e[i])));

  // the fixed squares: finders, timing, alignment, and room for the format
  const n = 17 + version * 4;
  const dark = Array.from({ length: n }, () => Array<boolean>(n).fill(false)), fixed = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const set = (x: number, y: number, on: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { dark[y][x] = on; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4);
  }
  if (version > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const format = (mask: number) => {
    let rem = mask; // level M is 00
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412, bit = (i: number) => ((f >> i) & 1) === 1;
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
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - v : v;
      if (!fixed[y][x] && i < stream.length * 8) { dark[y][x] = ((stream[i >> 3] >> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }

  // of the eight masks, the one that leaves the fewest patterns a camera could trip on
  const MASKS: ((x: number, y: number) => boolean)[] = [
    (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const flip = (m: number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[m](x, y)) dark[y][x] = !dark[y][x]; };
  const penalty = () => {
    let p = 0, on = 0;
    for (let a = 0; a < n; a++) for (const line of [dark[a], dark.map((r) => r[a])]) {
      const s = line.map((d) => (d ? "1" : "0")).join("");
      for (const run of s.match(/0{5,}|1{5,}/g) ?? []) p += run.length - 2;
      for (let k = 0; k + 11 <= n; k++) { const w = s.slice(k, k + 11); if (w === "10111010000" || w === "00001011101") p += 40; }
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (dark[y][x]) on++;
      if (x < n - 1 && y < n - 1 && dark[y][x] === dark[y][x + 1] && dark[y][x] === dark[y + 1][x] && dark[y][x] === dark[y + 1][x + 1]) p += 3;
    }
    return p + Math.floor(Math.abs((on * 20) / (n * n) - 10)) * 10;
  };
  let best = 0, least = Infinity;
  for (let m = 0; m < 8; m++) { flip(m); format(m); const p = penalty(); if (p < least) { least = p; best = m; } flip(m); }
  flip(best); format(best);
  return dark;
}
