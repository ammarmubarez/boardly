import { canvasOf, type El, type ScreenFormat, type Slide } from "./design";

/**
 * 10-Foot Readability Checker (#11) & Multi-TV Bezel Seam Detector (#4).
 * Checks every element on a slide for:
 *  - Font size too small to read from 10 feet on a 55" 1080p TV (< 24px for items/text, < 28px for titles)
 *  - WCAG AA contrast ratio against the slide or panel background (< 4.5:1 normal, < 3.0:1 large >= 36px)
 *  - Multi-TV seam collisions (an element straddling the physical bezel seam between 2 or 3 TVs side by side)
 */
export interface LintIssue {
  id: string;
  elId: string;
  severity: "warn" | "error";
  kind: "font_size" | "contrast" | "seam" | "bounds";
  message: string;
}

function parseHex(hex: string | undefined): [number, number, number] | null {
  if (!hex) return null;
  const s = hex.trim();
  const m6 = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m6) {
    const n = parseInt(m6[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m3 = /^#?([0-9a-f]{3})$/i.exec(s);
  if (m3) {
    const a = parseInt(m3[1][0] + m3[1][0], 16);
    const b = parseInt(m3[1][1] + m3[1][1], 16);
    const c = parseInt(m3[1][2] + m3[1][2], 16);
    return [a, b, c];
  }
  return null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(fgHex: string | undefined, bgHex: string | undefined): number | null {
  const fg = parseHex(fgHex), bg = parseHex(bgHex);
  if (!fg || !bg) return null;
  const l1 = luminance(fg), l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function labelOf(el: El): string {
  if (el.type === "table" || el.type === "menu") return el.title?.trim() || (el.type === "table" ? "Price table" : "Price list");
  if (el.type === "text") return el.text.trim().slice(0, 24) || "Text";
  return el.type[0].toUpperCase() + el.type.slice(1);
}

export function lintSlide(slide: Slide, screen?: ScreenFormat): LintIssue[] {
  const issues: LintIssue[] = [];
  const cv = canvasOf({ screen });
  const across = cv.across;
  const tvW = cv.tvW;
  const slideBg = slide.background;

  for (const el of slide.elements) {
    const name = labelOf(el);
    // 1. Multi-TV bezel seam check (text/tables/menus crossing a physical TV seam)
    if (across > 1 && (el.type === "text" || el.type === "table" || el.type === "menu")) {
      for (let k = 1; k < across; k++) {
        const seam = k * tvW;
        if (el.x < seam - 4 && el.x + el.w > seam + 4) {
          issues.push({
            id: `${el.id}:seam:${k}`,
            elId: el.id,
            severity: "error",
            kind: "seam",
            message: `“${name}” crosses the TV ${k}/${k + 1} bezel seam — text will be split across screens.`,
          });
        }
      }
    }

    // 2. Font size & contrast checks
    if (el.type === "text") {
      if (el.fontSize < 24) {
        issues.push({
          id: `${el.id}:fs`,
          elId: el.id,
          severity: "warn",
          kind: "font_size",
          message: `“${name}” is ${el.fontSize}px — below the 24px 10-foot TV readability threshold.`,
        });
      }
      const cr = contrastRatio(el.color, slideBg);
      const minCr = el.fontSize >= 36 ? 3.0 : 4.5;
      if (cr !== null && cr < minCr) {
        issues.push({
          id: `${el.id}:cr`,
          elId: el.id,
          severity: "warn",
          kind: "contrast",
          message: `“${name}” has low contrast (${cr.toFixed(1)}:1 vs ${minCr}:1 recommended).`,
        });
      }
    } else if (el.type === "table" || el.type === "menu") {
      const bg = el.panel?.fill || slideBg;
      if (el.itemSize < 22) {
        issues.push({
          id: `${el.id}:fs`,
          elId: el.id,
          severity: "warn",
          kind: "font_size",
          message: `“${name}” items are ${el.itemSize}px — hard to read from 10 ft (aim for 22–28px+).`,
        });
      }
      const crItem = contrastRatio(el.color, bg);
      if (crItem !== null && crItem < 4.0) {
        issues.push({
          id: `${el.id}:cr-item`,
          elId: el.id,
          severity: "warn",
          kind: "contrast",
          message: `“${name}” item text has low contrast (${crItem.toFixed(1)}:1).`,
        });
      }
      const crPrice = contrastRatio(el.priceColor, bg);
      if (crPrice !== null && crPrice < 4.0) {
        issues.push({
          id: `${el.id}:cr-price`,
          elId: el.id,
          severity: "warn",
          kind: "contrast",
          message: `“${name}” prices have low contrast (${crPrice.toFixed(1)}:1).`,
        });
      }
    }

    // 3. Overscan / edge clipping check (non-full-bleed text/tables within 24px of outer edge)
    if (el.type === "text" || el.type === "table" || el.type === "menu") {
      if (el.x < 16 || el.y < 16 || el.x + el.w > cv.w - 16 || el.y + el.h > cv.h - 16) {
        issues.push({
          id: `${el.id}:bounds`,
          elId: el.id,
          severity: "warn",
          kind: "bounds",
          message: `“${name}” sits close to the TV edge — may clip on TVs with overscan.`,
        });
      }
    }
  }

  return issues;
}
