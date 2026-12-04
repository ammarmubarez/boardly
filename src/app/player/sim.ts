"use client";
import type { NativeStore } from "./native";

/**
 * The TV simulator (/admin/simulator) runs this player in a frame and plays the part of the Boardly TV app: it hands
 * over a stand-in for the app's bridge (window.BoardlyNative) with storage of its own per simulated TV, can cut the
 * TV's internet, and gives it an Android TV user agent so the dashboard shows the box's model.
 * Runs before the player's first render, so the player only ever sees the simulated "app".
 */
export interface SimHost {
  native(id: string): (NativeStore & { isolated: true }) | null;
  online(id: string): boolean;
  userAgent(id: string): string;
}

function install() {
  try {
    const id = new URLSearchParams(window.location.search).get("sim");
    if (!id || window.parent === window) return;
    const host = (window.parent as unknown as { __boardlySim?: SimHost }).__boardlySim;
    if (!host) return;
    const bridge = host.native(id);
    if (bridge) (window as unknown as { BoardlyNative?: NativeStore }).BoardlyNative = bridge;
    const ua = host.userAgent(id);
    try { Object.defineProperty(window.navigator, "userAgent", { get: () => ua, configurable: true }); } catch {}
    // On a TV the page is the whole screen; here, focusing a button inside the frame would also scroll the
    // simulator page to it. Keep the page around the frame where it was.
    const frame = window.frameElement as HTMLElement | null;
    const realFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, opts?: FocusOptions) {
      const pw = window.parent; // null once the simulator has replaced this frame (app restarted)
      if (!pw || pw === window || !frame?.isConnected) return realFocus.call(this, opts);
      const saved: [Element, number, number][] = [];
      for (let el: Element | null = frame.parentElement; el; el = el.parentElement) saved.push([el, el.scrollTop, el.scrollLeft]);
      const px = pw.scrollX, py = pw.scrollY;
      realFocus.call(this, opts);
      for (const [el, t, l] of saved) if (el.scrollTop !== t || el.scrollLeft !== l) { el.scrollTop = t; el.scrollLeft = l; }
      if (pw.scrollX !== px || pw.scrollY !== py) pw.scrollTo(px, py);
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
      !window.frameElement?.isConnected || host.online(id) ? realFetch(input, init) : Promise.reject(new TypeError("Failed to fetch (the simulated TV has no internet)"));
  } catch {}
}

if (typeof window !== "undefined") install();
