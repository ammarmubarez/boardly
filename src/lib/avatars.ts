/** Colours for a person's initials badge, chosen in Profile & settings. Each works on light and dark pages. */
export const AVATAR_COLORS: Record<string, { label: string; bg: string; fg: string }> = {
  ink: { label: "Black", bg: "#1f1f22", fg: "#ffffff" },
  blue: { label: "Blue", bg: "#2f6fed", fg: "#ffffff" },
  green: { label: "Green", bg: "#17875a", fg: "#ffffff" },
  violet: { label: "Violet", bg: "#6d4ae0", fg: "#ffffff" },
  rose: { label: "Rose", bg: "#d6406e", fg: "#ffffff" },
  orange: { label: "Orange", bg: "#e5731f", fg: "#ffffff" },
  sand: { label: "Sand", bg: "#d9c58f", fg: "#2a2412" },
  sky: { label: "Sky", bg: "#a9d4f5", fg: "#0d2a40" },
};
const KEYS = Object.keys(AVATAR_COLORS);

/** The chosen colour, or one picked from the login's id so everyone gets a steady, different colour. */
export function avatarColor(id: string, chosen?: string | null) {
  if (chosen && AVATAR_COLORS[chosen]) return { key: chosen, ...AVATAR_COLORS[chosen] };
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const key = KEYS[h % KEYS.length];
  return { key, ...AVATAR_COLORS[key] };
}

export function initialsOf(name: string, email: string) {
  const src = name.trim() || email;
  return src.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join("");
}
