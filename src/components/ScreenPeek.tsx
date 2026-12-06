"use client";
import { useEffect, useRef, useState } from "react";
import { CANVAS_W, type Design } from "@/lib/design";
import { Modal } from "./ui";
import { SlideView } from "./SlideView";
import { api } from "@/lib/client";

interface Snapshot {
  takenAt: string; image: string | null; slide: number; slides: number;
  state: "menu" | "home" | "no-menu"; menuName: string | null; design: Design | null;
}

const POLL_MS = 1_500;
const GIVE_UP_MS = 25_000;
const VIEW_W = 640; // the picture's width in the dialog

/**
 * "See the screen": asks the TV what it's showing and shows it here. TV app 0.7+ sends a real picture of its screen;
 * an older app or a browser says which slide of which menu it shows, and that slide is drawn here instead.
 */
export function ScreenPeek({ screenId, name, open, onClose }: { screenId: string; name: string; open: boolean; onClose: () => void }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [phase, setPhase] = useState<"asking" | "done" | "no-answer" | "error">("asking");
  const [error, setError] = useState("");
  const [round, setRound] = useState(0); // "Take another"
  const stopped = useRef(false);

  useEffect(() => {
    if (!open) return;
    stopped.current = false;
    setPhase("asking"); setError("");
    let timer: ReturnType<typeof setTimeout>;
    (async () => {
      try {
        const { requestedAt } = await api<{ requestedAt: string }>("POST", `/api/screens/${screenId}/snapshot`);
        const asked = new Date(requestedAt).getTime();
        const until = Date.now() + GIVE_UP_MS;
        const tick = async () => {
          if (stopped.current) return;
          try {
            const { snapshot } = await api<{ snapshot: Snapshot | null }>("GET", `/api/screens/${screenId}/snapshot`);
            if (stopped.current) return;
            if (snapshot && new Date(snapshot.takenAt).getTime() >= asked) { setSnap(snapshot); setPhase("done"); return; }
            // the last one this TV sent, shown faded while waiting
            if (snapshot) setSnap((s) => s ?? snapshot);
          } catch { /* try again */ }
          if (Date.now() > until) { setPhase("no-answer"); return; }
          timer = setTimeout(tick, POLL_MS);
        };
        tick();
      } catch (e: any) { setError(e.message || "Couldn't ask the TV"); setPhase("error"); }
    })();
    return () => { stopped.current = true; clearTimeout(timer); };
  }, [open, screenId, round]);

  const when = snap ? new Date(snap.takenAt).toLocaleString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", month: "short", day: "numeric" }) : "";
  const slide = snap?.design?.slides[Math.min(snap.slide, snap.design.slides.length - 1)];
  const old = phase !== "done";

  return (
    <Modal open={open} onClose={onClose} title={`What “${name}” shows`} width={VIEW_W + 48}>
      <div className={`peek${old && snap ? " stale" : ""}`}>
        {!snap ? (
          <div className="peek-empty">{phase === "asking" ? "Asking the TV… it answers within 10 seconds." : phase === "error" ? error : "The TV didn't answer. It may be off or without internet."}</div>
        ) : snap.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={snap.image} alt={`What ${name} showed at ${when}`} width={VIEW_W} />
        ) : snap.state === "home" ? (
          <div className="peek-empty">The TV&apos;s Home screen is open (someone pressed the remote). The menu comes back when it&apos;s closed.</div>
        ) : snap.state === "no-menu" || !slide ? (
          <div className="peek-empty">The TV is connected but has no menu to show. Choose one for it in the Menu column.</div>
        ) : (
          <div className="peek-slide"><SlideView slide={slide} scale={VIEW_W / CANVAS_W} playVideo={false} /></div>
        )}
      </div>
      <p className="muted small peek-note">
        {phase === "asking" && snap ? "Asking the TV… this is the last picture it sent. " : ""}
        {phase === "no-answer" && snap ? "The TV didn't answer; this is the last picture it sent. " : ""}
        {snap && <>From {when}{snap.slides > 1 && snap.state === "menu" ? ` · slide ${snap.slide + 1} of ${snap.slides}` : ""}{snap.menuName ? ` · ${snap.menuName}` : ""}.</>}
        {snap && !snap.image && snap.state === "menu" && " Drawn from the menu, because this TV's app can't take a picture yet (update it to 0.7 for a real one)."}
      </p>
      <div className="dialog-foot inner">
        <span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Close</button>
        <button type="button" className="primary" disabled={phase === "asking"} onClick={() => setRound((r) => r + 1)}>{phase === "asking" ? "Asking…" : "Look again"}</button>
      </div>
    </Modal>
  );
}
