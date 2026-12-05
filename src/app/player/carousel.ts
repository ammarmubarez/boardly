"use client";
import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps the card under the remote in the middle of a carousel (Home's "Choose the menu", the Editor's looks).
 * The track slides with a CSS transform rather than scrolling: the TV's graphics chip moves it in one piece,
 * so a cheap box like the onn doesn't redraw the cards on every press. The box around the track clips
 * (`overflow: clip`), so focusing a card can't scroll it behind our back either.
 */
export function useCenteredTrack(start: number) {
  const track = useRef<HTMLDivElement>(null);
  const center = useCallback((i: number, smooth = true) => {
    const t = track.current, el = t?.children[i] as HTMLElement | undefined;
    if (!t || !el) return;
    const x = el.offsetLeft + el.offsetWidth / 2 - t.clientWidth / 2;
    t.style.transition = smooth ? "" : "none";
    t.style.transform = `translate3d(${-Math.round(x)}px, 0, 0)`;
  }, []);
  useEffect(() => { center(start, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { track, center };
}
