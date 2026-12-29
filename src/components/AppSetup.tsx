"use client";
import { useEffect } from "react";

/** The dashboard as an app: the "no internet" page, and a status bar in the colour of the chosen look. Draws nothing. */
export function AppSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      navigator.serviceWorker.register("/app-sw.js", { scope: "/" }).catch(() => {});
    const paint = () => {
      const color = getComputedStyle(document.documentElement).getPropertyValue("--surface").trim();
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
    };
    paint();
    const seen = new MutationObserver(paint);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", paint);
    return () => { seen.disconnect(); dark.removeEventListener("change", paint); };
  }, []);
  return null;
}
