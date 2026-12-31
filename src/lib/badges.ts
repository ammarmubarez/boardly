/**
 * Dietary, allergen, and promo badges attached to menu/table rows (#14) and auto-applied
 * by Clover Best Seller tagging (1 best seller per category).
 */
export type BadgeId = "best_seller" | "new" | "halal" | "vegan" | "gf" | "spicy";

export interface BadgeDef {
  id: BadgeId;
  label: string;
  short: string;
  bg: string;
  fg: string;
  border?: string;
}

export const BADGES: BadgeDef[] = [
  { id: "best_seller", label: "Best Seller", short: "★ BEST SELLER", bg: "#f59e0b", fg: "#18181b" },
  { id: "new", label: "New", short: "NEW", bg: "#10b981", fg: "#052e16" },
  { id: "halal", label: "Halal", short: "HALAL", bg: "#065f46", fg: "#ecfdf5" },
  { id: "vegan", label: "Vegan", short: "V", bg: "#15803d", fg: "#f0fdf4" },
  { id: "gf", label: "Gluten-Free", short: "GF", bg: "#0369a1", fg: "#f0f9ff" },
  { id: "spicy", label: "Spicy", short: "SPICY", bg: "#dc2626", fg: "#fef2f2" },
];

export const BADGE_BY_ID = new Map<BadgeId, BadgeDef>(BADGES.map((b) => [b.id, b]));

export function cleanBadges(raw: unknown): BadgeId[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: BadgeId[] = [];
  for (const x of raw) {
    if (typeof x === "string" && BADGE_BY_ID.has(x as BadgeId) && !out.includes(x as BadgeId)) {
      out.push(x as BadgeId);
    }
  }
  return out.length ? out : undefined;
}
