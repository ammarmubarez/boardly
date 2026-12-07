"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

/**
 * Keeps a page's TV status current without reloading: it re-reads the page from the server every `every` seconds
 * while the tab is open (TVs check in every 30 seconds), and again when the tab comes back into view. It waits
 * while someone is typing in a field or has a dialog open, so nothing they are doing is disturbed.
 * With `button`, it also shows a Refresh button that does it at once.
 */
export function LiveRefresh({ every = 10, button = false }: { every?: number; button?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [at, setAt] = useState(() => Date.now());
  const [, tick] = useState(0);
  const last = useRef(at);

  const refresh = useCallback(() => {
    start(() => router.refresh());
    last.current = Date.now();
    setAt(last.current);
  }, [router]);

  useEffect(() => {
    const busy = () => {
      const a = document.activeElement;
      return !!(a && a.matches("input, textarea, select, [contenteditable=true]")) || !!document.querySelector("[role=dialog]");
    };
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !busy() && Date.now() - last.current >= every * 1000) refresh();
      tick((n) => n + 1); // keeps "Updated … ago" current
    }, 1000 * Math.min(every, 5));
    const back = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 3000) refresh(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [every, refresh]);

  if (!button) return null;
  const secs = Math.max(0, Math.round((Date.now() - at) / 1000));
  return (
    <span className="live-refresh">
      <span className="muted">{pending ? "Updating…" : secs < 5 ? "Updated just now" : `Updated ${secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)} min`} ago`}</span>
      <button type="button" className="secondary" onClick={refresh} disabled={pending} title="Check the TVs again now">
        <svg className={pending ? "turning" : ""} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
        </svg>
        Refresh
      </button>
    </span>
  );
}
