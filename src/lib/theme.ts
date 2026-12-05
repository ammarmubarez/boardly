export type ThemeChoice = "system" | "light" | "dark";

/** Draws the page in the chosen look right away; "system" follows the device's light / dark setting. */
export function applyTheme(t: ThemeChoice) {
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

// ---------------------------------------------------------------- display settings (Profile & settings → Appearance)

/** Accent colours: buttons, the selected tab and sidebar page, focus rings. Each has a light-mode and a dark-mode shade. */
export const ACCENTS = {
  classic: { label: "Classic", note: "Black and white, like Square", light: "#000000", dark: "#f4f4f5" },
  green: { label: "Mokafé green", note: "The sign's forest green", light: "#1f6b3a", dark: "#6fcf8f" },
  blue: { label: "Ocean blue", note: "Bright and clear", light: "#006aff", dark: "#6aa6ff" },
  plum: { label: "Plum", note: "Deep violet", light: "#6b2fd1", dark: "#b9a3ff" },
  espresso: { label: "Espresso", note: "Coffee brown and caramel", light: "#8a4b22", dark: "#e9b872" },
  rose: { label: "Rose", note: "Raspberry pink", light: "#c2185b", dark: "#ff8fb8" },
  sunset: { label: "Sunset", note: "Burnt orange", light: "#c2410c", dark: "#ff9a5c" },
} as const;
export type Accent = keyof typeof ACCENTS;
export type Density = "comfortable" | "compact";
export type PageWidth = "standard" | "full";
export type TextSize = "default" | "large" | "larger";
export interface Appearance { accent: Accent; density: Density; width: PageWidth; text: TextSize }
export const DEFAULT_APPEARANCE: Appearance = { accent: "classic", density: "comfortable", width: "standard", text: "default" };
const CHOICES: { [K in keyof Appearance]: readonly Appearance[K][] } = {
  accent: Object.keys(ACCENTS) as Accent[], density: ["comfortable", "compact"], width: ["standard", "full"], text: ["default", "large", "larger"],
};

/** A saved or sent appearance with anything unknown replaced by the default. */
export function cleanAppearance(v: unknown): Appearance {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = <K extends keyof Appearance>(k: K) => ((CHOICES[k] as readonly unknown[]).includes(o[k]) ? o[k] : DEFAULT_APPEARANCE[k]) as Appearance[K];
  return { accent: pick("accent"), density: pick("density"), width: pick("width"), text: pick("text") };
}
export const isAppearanceValue = <K extends keyof Appearance>(k: K, v: unknown): v is Appearance[K] => (CHOICES[k] as readonly unknown[]).includes(v);

/** Cookie value read by THEME_SCRIPT: accent.density.width.text */
export const appearanceCookie = (a: Appearance) => `${a.accent}.${a.density}.${a.width}.${a.text}`;
export const APPEARANCE_COOKIE = "boardly_look";

/** Puts the display settings on <html> (data-accent, data-density, data-width, data-text); defaults leave no attribute. */
export function applyAppearance(a: Appearance) {
  const el = document.documentElement;
  const set = (name: string, v: string, d: string) => (v === d ? el.removeAttribute(name) : el.setAttribute(name, v));
  set("data-accent", a.accent, "classic");
  set("data-density", a.density, "comfortable");
  set("data-width", a.width, "standard");
  set("data-text", a.text, "default");
}

/** Runs in <head> before the page paints, so a dark page never flashes white and the chosen accent, density and size are there at once. */
export const THEME_SCRIPT = `try{var d=document.documentElement,c=document.cookie,m=c.match(/(?:^|; )boardly_theme=(light|dark)(?:;|$)/);if(m)d.setAttribute("data-theme",m[1]);`
  + `var l=c.match(/(?:^|; )boardly_look=([a-z]+)\\.([a-z]+)\\.([a-z]+)\\.([a-z]+)(?:;|$)/);`
  + `if(l){if(l[1]!=="classic")d.setAttribute("data-accent",l[1]);if(l[2]!=="comfortable")d.setAttribute("data-density",l[2]);`
  + `if(l[3]!=="standard")d.setAttribute("data-width",l[3]);if(l[4]!=="default")d.setAttribute("data-text",l[4])}}catch(e){}`;
