export type ThemeChoice = "system" | "light" | "dark";

/** Draws the page in the chosen look right away; "system" follows the device's light / dark setting. */
export function applyTheme(t: ThemeChoice) {
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

/** Runs in <head> before the page paints, so a dark page never flashes white. */
export const THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )boardly_theme=(light|dark)(?:;|$)/);if(m)document.documentElement.setAttribute("data-theme",m[1])}catch(e){}`;
