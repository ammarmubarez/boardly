"use client";
import { useEffect, useRef, useState } from "react";
import type { Design } from "@/lib/design";

interface Turn { role: "user" | "assistant"; text: string; image?: string; error?: boolean }

const SUGGESTIONS = [
  "Make this board look more premium and on-brand",
  "Add a slide for seasonal specials",
  "Raise every latte by 50¢",
  "Make the prices easier to read from across the room",
];

/** Shrink a photo so it uploads fast and fits the model's image limits; returns base64 JPEG. */
async function shrink(file: File): Promise<{ data: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL("image/jpeg", 0.85);
    return { data: preview.split(",")[1], preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The editor's AI tab. Sends the current board and the request to /api/ai/design, shows progress while
 * Claude works, and applies the result as one change (Undo takes it back; nothing is saved until Save).
 */
export function Assistant({ menuId, service, setup, getDesign, apply }: {
  /** the AI service this menu's key uses ("OpenAI", …), or null when none is set up */
  menuId: string; service: string | null; getDesign: () => Design; apply: (d: Design) => void;
  setup: { href: string | null; scope: string; store: boolean };
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [photo, setPhoto] = useState<{ data: string; preview: string } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [turns, status]);

  if (!service) {
    return (
      <>
        <h3>AI assistant</h3>
        <p className="hint">The assistant designs and edits boards for you: recreate a menu from a photo, restyle it for your brand, add slides, change prices.</p>
        <p className="hint">{setup.store
          ? <>It isn&apos;t set up for {setup.scope} yet. Each store uses its own Claude, OpenAI or Gemini key, so its usage is billed to that store.</>
          : <>It isn&apos;t switched on for {setup.scope} yet.</>}{" "}
          {setup.href
            ? <a href={setup.href}>Add {setup.store ? `${setup.scope}'s` : "the franchise's"} AI key</a>
            : <>Ask the franchise owner to add {setup.store ? "your store's" : "an"} AI key.</>}</p>
      </>
    );
  }

  async function send(text: string) {
    const request = text.trim();
    if ((!request && !photo) || busy) return;
    const history = turns.filter((t) => !t.error).map(({ role, text }) => ({ role, text }));
    setTurns((t) => [...t, { role: "user", text: request || "Recreate this menu", image: photo?.preview }]);
    setInput(""); setBusy(true); setStatus("Thinking…");
    const image = photo ? { mediaType: "image/jpeg", data: photo.data } : undefined;
    setPhoto(null);
    abort.current = new AbortController();
    try {
      const res = await fetch("/api/ai/design", {
        method: "POST", headers: { "content-type": "application/json" }, signal: abort.current.signal,
        body: JSON.stringify({ menuId, design: getDesign(), request, history, image }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "The assistant couldn't start");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "", finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          const e = JSON.parse(line);
          if (e.t === "status") setStatus(e.text);
          else if (e.t === "error") throw new Error(e.message);
          else if (e.t === "done") {
            finished = true;
            if (e.design) apply(e.design);
            setTurns((t) => [...t, { role: "assistant", text: e.reply }]);
          }
        }
      }
      if (!finished) throw new Error("The connection dropped before the assistant finished.");
    } catch (err: any) {
      const text = err?.name === "AbortError" ? "Stopped." : err?.message || "Something went wrong.";
      setTurns((t) => [...t, { role: "assistant", text, error: true }]);
    } finally {
      setBusy(false); setStatus(""); abort.current = null;
    }
  }

  return (
    <div className="ai">
      <h3>AI assistant <span className="muted small">· {service}</span></h3>
      <div className="ai-log" ref={logRef}>
        {turns.length === 0 && (
          <>
            <p className="hint">Describe what you want, or attach a photo of a menu and I&apos;ll rebuild it here. Changes show up on the board right away — <b>Undo</b> takes them back, and nothing goes to your TVs until you press <b>Save</b>.</p>
            <button className="tile accent" onClick={() => fileRef.current?.click()}><b>📷 Recreate a menu from a photo</b><span>A picture of a board, a printed menu or a screenshot</span></button>
            {SUGGESTIONS.map((s) => <button key={s} className="tile" onClick={() => send(s)}>{s}</button>)}
          </>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`ai-msg ${t.role}${t.error ? " err" : ""}`}>
            {t.image && <img src={t.image} alt="Attached menu" />}
            {t.text}
          </div>
        ))}
        {busy && <div className="ai-status"><span className="spin" aria-hidden />{status}</div>}
      </div>
      <div className="ai-input">
        {photo && (
          <div className="ai-photo">
            <img src={photo.preview} alt="Attached" />
            <button className="sm" onClick={() => setPhoto(null)} aria-label="Remove photo">×</button>
          </div>
        )}
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3} disabled={busy}
          placeholder={photo ? "Anything to change while recreating it? (optional)" : "e.g. “Use our green, make the titles bigger, add a drinks slide”"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} aria-label="Message the assistant" />
        <div className="ai-actions">
          <button className="secondary sm" onClick={() => fileRef.current?.click()} disabled={busy} title="Attach a photo of a menu">📷 Photo</button>
          <span className="sp" />
          {busy
            ? <button className="secondary sm" onClick={() => abort.current?.abort()}>Stop</button>
            : <button className="primary sm" onClick={() => send(input)} disabled={!input.trim() && !photo}>Send</button>}
        </div>
      </div>
      <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPhoto(await shrink(f)); }} />
    </div>
  );
}
