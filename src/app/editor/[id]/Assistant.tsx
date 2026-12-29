"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Design } from "@/lib/design";

/** A picture attached to a message: `data` (base64 JPEG) is what the AI sees, `thumb` what the chat shows. */
interface Photo { data: string; thumb: string }
interface Turn {
  role: "user" | "assistant";
  text: string;
  /** small preview of the picture sent with this message */
  thumb?: string;
  /** the picture itself, kept in memory so follow-ups can still refer to it (not kept across reloads) */
  data?: string;
  error?: boolean;
  /** on a failed answer: the message to send again */
  retry?: { text: string; photo: Photo | null };
}

const SUGGESTIONS = [
  "Make this board look more premium and on-brand",
  "Add a slide for seasonal specials",
  "Raise every latte by 50¢",
  "Make the prices easier to read from across the room",
];

/** Shrink a picture so it uploads fast and fits the models' image limits. */
async function shrink(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const draw = (max: number, quality: number) => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); // transparent PNGs: white, not black, behind
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", quality);
    };
    return { data: draw(1600, 0.85).split(",")[1], thumb: draw(360, 0.7) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const storeKey = (menuId: string) => `boardly.assistant.${menuId}`;
const pickKey = (menuId: string) => `boardly.assistant.model.${menuId}`;
interface Choice { provider: string; name: string; keyHint: string; inUse: boolean; model: string; models: { id: string; label: string }[]; error?: string }
function loadTurns(menuId: string): Turn[] {
  try {
    const raw = sessionStorage.getItem(storeKey(menuId));
    return raw ? (JSON.parse(raw) as Turn[]).map(({ retry: _r, ...t }) => t) : [];
  } catch { return []; }
}
function saveTurns(menuId: string, turns: Turn[]) {
  try {
    // pictures stay as thumbnails only, so a long chat still fits
    sessionStorage.setItem(storeKey(menuId), JSON.stringify(turns.slice(-40).map(({ data: _d, retry: _r, ...t }) => t)));
  } catch { /* storage full or blocked: the chat still works, it just isn't kept */ }
}

/**
 * The editor's AI tab. Sends the current board and the request to /api/ai/design, shows progress while
 * the AI works, and applies the result as one change (Undo takes it back; nothing is saved until Save).
 * The editor keeps this mounted while other tabs are open, so a request keeps running and the chat stays;
 * the chat is also kept for the browser tab's session, so it survives a reload.
 */
export function Assistant({ menuId, service, setup, store, tones, getDesign, apply }: {
  /** the store whose Clover or Square items it can use */
  store?: string | null;
  /** whether a slide's full-screen picture is light or dark, so letters can be read on it */
  tones?: Record<string, "light" | "dark">;
  /** the AI service this menu's key uses ("OpenAI", …), or null when none is set up */
  menuId: string; service: string | null; getDesign: () => Design; apply: (d: Design) => void;
  setup: { href: string | null; scope: string; store: boolean };
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const fileRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  // which AI service and model to use: this menu's saved keys, each with its models; the pick is remembered per menu
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [pick, setPick] = useState<{ provider: string; model: string } | null>(null);
  useEffect(() => {
    if (!service) return;
    let gone = false;
    fetch(`/api/ai/choices?menuId=${encodeURIComponent(menuId)}`).then((r) => r.json()).then((d) => {
      if (gone || !Array.isArray(d.choices)) return;
      setChoices(d.choices);
      let mine: { provider: string; model: string } | null = null;
      try { mine = JSON.parse(localStorage.getItem(pickKey(menuId)) ?? "null"); } catch { /* none */ }
      const ok = mine && d.choices.some((c: Choice) => c.provider === mine!.provider && c.models.some((m) => m.id === mine!.model));
      const def = d.choices.find((c: Choice) => c.inUse) ?? d.choices[0];
      setPick(ok ? mine : def ? { provider: def.provider, model: def.model } : null);
    }).catch(() => {});
    return () => { gone = true; };
  }, [menuId, service]);
  // Boardly's own AI (no key of the store's): how much of this month's allowance is used
  const [credit, setCredit] = useState<{ pct: number; resetsOn: string; left: boolean } | null>(null);
  const loadCredit = useCallback(() => {
    fetch(`/api/ai/credit?menuId=${encodeURIComponent(menuId)}`).then((r) => r.json()).then((d) => setCredit(d.credit ?? null)).catch(() => {});
  }, [menuId]);
  useEffect(() => { if (service) loadCredit(); }, [service, loadCredit]);
  const onBoardly = !!choices && !!pick && choices.find((c) => c.provider === pick.provider)?.keyHint === "";
  const choose = (v: string) => {
    const [provider, ...rest] = v.split("|");
    const next = { provider, model: rest.join("|") };
    setPick(next);
    try { localStorage.setItem(pickKey(menuId), JSON.stringify(next)); } catch { /* private window */ }
  };

  useEffect(() => { setTurns(loadTurns(menuId)); setLoaded(true); }, [menuId]);
  useEffect(() => { if (loaded) saveTurns(menuId, turns); }, [menuId, turns, loaded]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [turns, status]);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    setElapsed(0);
    const t = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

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

  async function send(text: string, pic: Photo | null = photo) {
    const request = text.trim();
    if ((!request && !pic) || busy) return;
    // earlier turns, leaving out failed exchanges (an error and the message it answered)
    const ok = turns.filter((t, i) => !t.error && !turns[i + 1]?.error);
    // the latest earlier picture still in memory goes along, so "make it look more like the photo" works
    const lastPic = pic ? -1 : ok.map((t) => !!t.data).lastIndexOf(true);
    const history = ok.map(({ role, text, data }, i) => ({ role, text, ...(i === lastPic && data ? { image: { mediaType: "image/jpeg", data } } : {}) }));
    setTurns((t) => [...t, { role: "user", text: request, thumb: pic?.thumb, data: pic?.data }]);
    setInput(""); setBusy(true); setStatus("Thinking…");
    setPhoto(null); setPhotoError("");
    abort.current = new AbortController();
    try {
      const res = await fetch("/api/ai/design", {
        method: "POST", headers: { "content-type": "application/json" }, signal: abort.current.signal,
        body: JSON.stringify({ menuId, store, tones, design: getDesign(), request, history, image: pic ? { mediaType: "image/jpeg", data: pic.data } : undefined, ...(pick ?? {}) }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `The assistant couldn't start (${res.status}).`);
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
            if (e.design) applyRef.current(e.design);
            setTurns((t) => [...t, { role: "assistant", text: e.reply }]);
          }
        }
      }
      if (!finished) throw new Error("The connection dropped before the assistant finished.");
    } catch (err: any) {
      const stopped = err?.name === "AbortError";
      const msg = stopped ? "Stopped." : err?.message || "Something went wrong.";
      // the failed message comes out of the chat, so it isn't sent as history next time; Try again resends it
      setTurns((t) => [...t, { role: "assistant", text: msg, error: true, retry: { text: request, photo: pic } }]);
    } finally {
      setBusy(false); setStatus(""); abort.current = null;
      loadCredit();
    }
  }

  function retry(i: number) {
    const t = turns[i];
    if (!t.retry || busy) return;
    // drop the failed exchange (the user's message and the error), then send it again
    setTurns((all) => all.filter((_, j) => j !== i && j !== i - 1));
    send(t.retry.text, t.retry.photo);
  }

  async function attach(f: File) {
    setPhotoError("");
    try { setPhoto(await shrink(f)); }
    catch { setPhotoError("That picture couldn't be opened. Try a JPG, PNG or WebP."); }
  }

  return (
    <div className="ai">
      <div className="ai-head">
        <h3>AI assistant{!choices && <span className="muted small"> · {service}</span>}</h3>
        {turns.length > 0 && !busy && <button className="link sm" onClick={() => setTurns([])}>New chat</button>}
      </div>
      {choices && pick && (
        <div className="ai-model">
          <select value={`${pick.provider}|${pick.model}`} onChange={(e) => choose(e.target.value)} disabled={busy} aria-label="AI service and model">
            {choices.map((c) => (
              <optgroup key={c.provider} label={`${c.name}${c.keyHint ? ` · key …${c.keyHint}` : ""}${c.error ? ` (${c.error})` : ""}`}>
                {c.models.map((m) => <option key={m.id} value={`${c.provider}|${m.id}`}>{c.name} · {m.label}</option>)}
              </optgroup>
            ))}
          </select>
          {setup.href && <a className="link small" href={setup.href}>Keys</a>}
        </div>
      )}
      {onBoardly && credit && (
        <div className={`ai-credit${credit.left ? "" : " out"}`} title="Boardly AI is included with your screens each month. It resets on the 1st.">
          <div className="ai-credit-bar"><i style={{ width: `${credit.pct}%` }} /></div>
          <span>{credit.left ? `This month's AI: ${credit.pct}% used` : "This month's AI is used up"} · resets {resets(credit.resetsOn)}</span>
        </div>
      )}
      <div className="ai-log" ref={logRef}>
        {turns.length === 0 && (
          <>
            <p className="hint">Describe what you want, or attach a picture: a menu to rebuild here, or a photo, logo or design to work from. Changes show up on the board right away — <b>Undo</b> takes them back, and nothing goes to your TVs until you press <b>Save</b>.</p>
            <button className="tile accent" onClick={() => fileRef.current?.click()}><b>📷 Start from a picture</b><span>A menu to recreate, or a photo or design to use as a reference</span></button>
            {SUGGESTIONS.map((s) => <button key={s} className="tile" onClick={() => send(s, null)}>{s}</button>)}
          </>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`ai-msg ${t.role}${t.error ? " err" : ""}`}>
            {t.thumb && <img src={t.thumb} alt="Attached picture" />}
            {t.text || (t.thumb ? <span className="muted">Picture</span> : null)}
            {t.retry && i === turns.length - 1 && !busy && (
              <div><button className="secondary sm ai-retry" onClick={() => retry(i)}>Try again</button></div>
            )}
          </div>
        ))}
        {busy && <div className="ai-status"><span className="spin" aria-hidden />{status}{elapsed >= 5 ? ` · ${elapsed}s` : ""}</div>}
      </div>
      <div className="ai-input">
        {photoError && <p className="hint err-text">{photoError}</p>}
        {photo && (
          <div className="ai-photo">
            <img src={photo.thumb} alt="Attached" />
            <button className="sm" onClick={() => setPhoto(null)} aria-label="Remove picture">×</button>
          </div>
        )}
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3} disabled={busy}
          placeholder={photo ? "What should I do with it? e.g. “Recreate this menu” or “Use this cup in the background”" : "e.g. “Use our green, make the titles bigger, add a drinks slide”"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} aria-label="Message the assistant" />
        <div className="ai-actions">
          <button className="secondary sm" onClick={() => fileRef.current?.click()} disabled={busy} title="Attach a picture">📷 Picture</button>
          <span className="sp" />
          {busy
            ? <button className="secondary sm" onClick={() => abort.current?.abort()}>Stop</button>
            : <button className="primary sm" onClick={() => send(input)} disabled={!input.trim() && !photo}>Send</button>}
        </div>
      </div>
      <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) attach(f); }} />
    </div>
  );
}

/** "January 1" from "2027-01-01" */
function resets(ymd: string) {
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "on the 1st" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}
