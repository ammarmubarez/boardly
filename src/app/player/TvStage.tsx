"use client";
import { useEffect, useState } from "react";

/**
 * The setup screens are laid out on a 1920x1080 canvas and scaled to the TV. A 1080p Android TV box
 * usually gives its WebView a 960x540 viewport, so fixed pixel sizes would overflow without this.
 */
export function TvStage({ children }: { children: React.ReactNode }) {
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div className="player-bg">
      <div className="tv-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})`, visibility: scale ? "visible" : "hidden" }}>{children}</div>
    </div>
  );
}

