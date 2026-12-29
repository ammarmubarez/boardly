/** Relative luminance of #rrggbb (0 dark – 1 light), and how far apart two colours are (1–21). */
export function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** a colour that reads on `bg`: `want` if it does, else white or near-black */
export const readable = (want: string, bg: string, min = 3) => (contrast(want, bg) >= min ? want : luminance(bg) > 0.4 ? "#1a1a1a" : "#ffffff");
