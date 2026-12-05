"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { CANVAS_W, type Design, type Slide } from "@/lib/design";
import { fitDesign } from "@/lib/fit";
import { applyLook, applyLookToSlide, currentLook, suggestedLooks, type Look } from "@/lib/looks";
import { SlideView } from "@/components/SlideView";
import { ls, native } from "./native";

const TOKEN_KEY = "boardly.token";
const auth = () => ({ authorization: `Bearer ${ls.get(TOKEN_KEY)}` });

interface EditorData {
  pinSet: boolean; unlocked: boolean; store?: string; screen?: string; ai?: boolean; otherScreens?: number;
  menu?: { id: string; name: string; version: number; shared: boolean; design: Design; updatedAt: string } | null;
}
interface Turn { role: "user" | "assistant"; text: string }

const SUGGESTIONS = [
  "Make the prices bigger and easier to read",
  "Raise every latte by 25 cents",
  "Give the board a cozy winter feel",
  "Add a pumpkin spice latte for $5.25",
];

/**
 * The Editor on the TV (Home → Editor, after the store's PIN unless the store turned the PIN off): change the menu this TV shows with the AI assistant
 * (typed, or spoken into the remote) and Suggested Looks, seasonal ones first. Every change is a preview on the TV
 * only; nothing is saved until someone chooses Save. A franchise-wide menu is saved as this store's own copy.
 */
export function Editor({ backRef, onExit, onSaved }: {
  /** Back on the remote: true when the Editor handled it */
  backRef: MutableRefObject<() => boolean>;
  onExit: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<EditorData | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Design | null>(null);
  const [history, setHistory] = useState<{ design: Design; what: string }[]>([]);
  const [tab, setTab] = useState<"assistant" | "looks">("assistant");
  const [slide, setSlide] = useState(0);
  const [peek, setPeek] = useState<Look | null>(null); // the look under the remote's focus, shown on the preview
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [relock, setRelock] = useState(false); // the Editor locked itself meanwhile: PIN again, the draft is kept

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/device/editor", { headers: auth(), cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const d: EditorData = await res.json();
      setData(d);
      if (d.unlocked && d.menu) setDraft((cur) => cur ?? d.menu!.design);
    } catch {
      setError("Can't reach Boardly right now. Try again when the internet is back.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = history.length > 0;
  const whats = history.map((h) => h.what);

  // the remote needs something focused: the first button of whatever the Editor shows now
  const view = !data ? "loading" : !data.pinSet ? "nopin" : !data.unlocked || relock ? "pin" : confirmLeave ? "confirm" : `edit-${tab}`;
  useEffect(() => {
    const t = setTimeout(() => {
      const scope = document.querySelector<HTMLElement>(".ed [data-trap]") ?? document.querySelector<HTMLElement>(".ed");
      (scope?.querySelector<HTMLElement>("[data-nav][data-first]:not(:disabled)") ?? scope?.querySelector<HTMLElement>("[data-nav]:not(:disabled)"))?.focus();
    }, 40);
    return () => clearTimeout(t);
  }, [view]);

  backRef.current = () => {
    if (confirmLeave) { setConfirmLeave(false); return true; }
    if (dirty && !saved) { setConfirmLeave(true); return true; }
    return false;
  };

  const change = (design: Design, what: string) => {
    if (!draft) return;
    setHistory((h) => [...h, { design: draft, what }]);
    setDraft(design);
    setFitMsg("");
  };
  const [fitMsg, setFitMsg] = useState("");
  const fitScreen = () => {
    if (!draft) return;
    const r = fitDesign(draft);
    if (r.design === draft) { setFitMsg("Everything already fits. Long names and notes are squeezed to fit on their own."); return; }
    setFitMsg("");
    change(r.design, "fit to screen");
  };
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setDraft(last.design);
    setHistory((h) => h.slice(0, -1));
  };

  async function save() {
    if (!data?.menu || !draft) return;
    setSaving(true); setError("");
    try {
      const res = await fetch("/api/device/editor/save", {
        method: "POST", headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ menuId: data.menu.id, version: data.menu.version, design: draft, what: summary(whats) }),
      });
      const b = await res.json().catch(() => ({}));
      if (res.status === 403) { setRelock(true); return; }
      if (!res.ok) throw new Error(b.error || "Couldn't save");
      setSaved(b.copied ? `Saved as “${b.name}”, this store's own copy. It's on this TV now.` : "Saved. It's on the TV now.");
      setTimeout(onSaved, 1800);
    } catch (e: any) {
      setError(e.message === "Failed to fetch" ? "Can't reach Boardly right now. Your changes are still here; try Save again." : e.message);
    } finally {
      setSaving(false);
    }
  }

  // ---- locked: the PIN first
  if (!data) return <div className="ed ed-center"><p className="th-lead">{error || "Opening the Editor…"}</p>{error && <button className="th-cta" data-nav data-first onClick={load}>Try again</button>}</div>;
  if (!data.pinSet) {
    return (
      <div className="ed ed-center">
        <h2>The Editor isn&apos;t set up yet</h2>
        <p className="th-lead">To change menus from the TV, the store owner or manager turns it on first: on the Boardly website, open this store
          and choose <b>Set a PIN</b> (or <b>Turn on without a PIN</b>) under “Editor on the TVs”.</p>
        <button className="th-cta" data-nav data-first onClick={onExit}>Back to Home</button>
      </div>
    );
  }
  if (!data.unlocked || relock) {
    return <PinPad relock={relock} onUnlocked={() => { setRelock(false); load(); }} onCancel={() => (relock ? setRelock(false) : onExit())} />;
  }
  if (!data.menu || !draft) {
    return (
      <div className="ed ed-center">
        <h2>No menu on this TV</h2>
        <p className="th-lead">Choose a menu for this TV first (Home → Choose the menu), then open the Editor.</p>
        <button className="th-cta" data-nav data-first onClick={onExit}>Back to Home</button>
      </div>
    );
  }

  const menu = data.menu;
  const n = Math.min(slide, draft.slides.length - 1);
  const PREVIEW = 1120 / CANVAS_W;

  return (
    <div className="ed">
      <div className="ed-main">
        <div className="ed-preview">
          <div className="ed-frame"><Preview key={n} slide={draft.slides[n]} look={peek} /></div>
          <div className="ed-under">
            <span className={`ed-badge${dirty ? " ed-badge-draft" : ""}`}>{peek ? `Trying: ${peek.name}` : dirty ? "Preview — not saved yet" : "On the TV now"}</span>
            {draft.slides.length > 1 && (
              <span className="ed-slides">
                <button className="ed-mini" data-nav onClick={() => setSlide((n - 1 + draft.slides.length) % draft.slides.length)}>◀</button>
                Slide {n + 1} of {draft.slides.length}
                <button className="ed-mini" data-nav onClick={() => setSlide((n + 1) % draft.slides.length)}>▶</button>
              </span>
            )}
          </div>
          <p className="ed-note">
            {menu.shared
              ? `“${menu.name}” is shared by every store. Saving makes ${data.store}'s own copy for this TV; other stores don't change.`
              : data.otherScreens
                ? `Saving changes “${menu.name}” on this TV and ${data.otherScreens} other TV${data.otherScreens === 1 ? "" : "s"} at ${data.store}.`
                : `Saving changes “${menu.name}” on this TV.`}
          </p>
        </div>

        <div className="ed-side">
          <div className="ed-tabs" role="tablist">
            <button className={`ed-tab${tab === "assistant" ? " on" : ""}`} data-nav data-first={tab === "assistant" ? "" : undefined} onClick={() => { setTab("assistant"); setPeek(null); }}>AI Assistant</button>
            <button className={`ed-tab${tab === "looks" ? " on" : ""}`} data-nav data-first={tab === "looks" ? "" : undefined} onClick={() => setTab("looks")}>Suggested Looks</button>
          </div>
          {tab === "assistant"
            ? <AssistantPanel ai={!!data.ai} store={data.store ?? "this store"} design={draft} onDesign={change} onLocked={() => setRelock(true)} />
            : <LooksPanel design={draft} slide={n} onPeek={setPeek} onPick={(l) => { setPeek(null); change(applyLook(draft, l), `${l.name} look`); }} />}
        </div>
      </div>

      <footer className="ed-bar">
        <button className="th-cta ed-save" data-nav disabled={!dirty || saving || !!saved} onClick={save}>
          {saving ? "Saving…" : saved ? "Saved ✓" : menu.shared ? `Save for ${data.store}` : "Save"}
        </button>
        <button className="ed-btn" data-nav disabled={saving} onClick={fitScreen}>Fit to screen</button>
        <button className="ed-btn" data-nav disabled={!dirty || saving} onClick={undo}>Undo{history.length ? ` (${history.length})` : ""}</button>
        <button className="ed-btn" data-nav disabled={saving} onClick={() => (dirty && !saved ? setConfirmLeave(true) : onExit())}>{dirty && !saved ? "Discard" : "Close"}</button>
        <span className={`ed-msg${error ? " th-error" : ""}`}>{saved || error || fitMsg || (dirty ? `Changes: ${summary(whats)}` : "Try a look or ask the assistant. Nothing changes on the TV until you save.")}</span>
      </footer>

      {confirmLeave && (
        <div className="ed-confirm" role="alertdialog" data-trap>
          <div>
            <h2>Discard your changes?</h2>
            <p className="th-lead">The TV keeps showing the menu as it was.</p>
            <div className="ed-confirm-btns">
              <button className="th-cta" data-nav data-first onClick={() => setConfirmLeave(false)}>Keep editing</button>
              <button className="ed-btn" data-nav onClick={onExit}>Discard</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The big preview. Trying a look recolours the same board in place: no rebuilding it (and its snow or leaves) for
 * every look the remote passes over, and nothing redrawn while the remote moves elsewhere.
 */
const Preview = memo(function Preview({ slide, look }: { slide: Slide; look: Look | null }) {
  const shown = useMemo(() => (look ? applyLookToSlide(slide, look) : slide), [slide, look]);
  return <SlideView slide={shown} scale={1120 / CANVAS_W} effects />;
});

const summary = (whats: string[]) => {
  const uniq = [...new Set(whats)];
  return uniq.length <= 2 ? uniq.join(", ") : `${uniq.slice(-2).join(", ")} and ${uniq.length - 2} more`;
};

// ---------------------------------------------------------------- the PIN

function PinPad({ relock, onUnlocked, onCancel }: { relock: boolean; onUnlocked: () => void; onCancel: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = useCallback(async (p: string) => {
    if (p.length < 4) { setError("The PIN is 4 to 6 digits."); return; }
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/device/editor/unlock", { method: "POST", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify({ pin: p }) });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error || "That didn't work");
      onUnlocked();
    } catch (e: any) {
      setError(e.message === "Failed to fetch" ? "Can't reach Boardly right now." : e.message);
      setPin("");
    } finally {
      setBusy(false);
    }
  }, [onUnlocked]);
  // number keys on a remote or keyboard type straight in
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); setPin((p) => (p.length < 6 ? p + e.key : p)); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const press = (k: string) => {
    if (k === "⌫") setPin((p) => p.slice(0, -1));
    else if (k === "OK") submit(pin);
    else setPin((p) => (p.length < 6 ? p + k : p));
  };
  return (
    <div className="ed ed-center">
      <h2>{relock ? "The Editor locked itself" : "Editor"}</h2>
      <p className="th-lead">{relock ? "It locks after 10 minutes without a change. Enter the PIN to carry on; your changes are still here." : "Enter the store's PIN to change this TV's menu."}</p>
      <div className="pin-dots" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? "on" : ""} />)}
      </div>
      <div className="pin-pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].map((k) => (
          <button key={k} className={`pin-key${k === "OK" ? " ok" : ""}`} data-nav data-first={k === "5" ? "" : undefined} disabled={busy} onClick={() => press(k)}>{k}</button>
        ))}
      </div>
      {error && <p className="th-error th-lead">{error}</p>}
      <button className="ed-btn" data-nav onClick={onCancel}>{relock ? "Back to my changes" : "Back to Home"}</button>
    </div>
  );
}

// ---------------------------------------------------------------- AI assistant

function AssistantPanel({ ai, store, design, onDesign, onLocked }: {
  ai: boolean; store: string; design: Design; onDesign: (d: Design, what: string) => void; onLocked: () => void;
}) {
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const n = native();
  const canListen = !!n?.listen && (n.canListen?.() ?? true);

  // speech from the TV app (Android's speech recogniser, app 0.5+)
  useEffect(() => {
    const w = window as unknown as { boardlySpeech?: (s: string) => void };
    w.boardlySpeech = (raw) => {
      setListening(false);
      let r: { text?: string; error?: string } = {};
      try { r = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { r = { text: String(raw) }; }
      if (r.text) { setText(r.text); setTimeout(() => input.current?.focus(), 30); }
      else if (r.error) setStatus(r.error);
    };
    return () => { delete w.boardlySpeech; };
  }, []);

  async function ask(request: string) {
    const q = request.trim();
    if (!q || busy) return;
    setBusy(true); setStatus("Thinking…"); setText("");
    const history = turns;
    setTurns((t) => [...t, { role: "user", text: q }]);
    try {
      const res = await fetch("/api/device/editor/assist", {
        method: "POST", headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ design, request: q, history }),
      });
      if (res.status === 403) { onLocked(); throw new Error("The Editor locked itself. Enter the PIN, then ask again."); }
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "The assistant didn't answer.");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "", reply = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const e = JSON.parse(line);
          if (e.t === "status") setStatus(e.text);
          else if (e.t === "text") reply = e.text;
          else if (e.t === "error") throw new Error(e.message);
          else if (e.t === "done") {
            reply = e.reply || reply;
            if (e.design) onDesign(e.design, `“${q.length > 40 ? q.slice(0, 40) + "…" : q}”`);
          }
        }
      }
      setTurns((t) => [...t, { role: "assistant", text: reply || "Done." }]);
      setStatus("");
    } catch (e: any) {
      setStatus(e.message === "Failed to fetch" ? "Can't reach Boardly right now." : e.message);
      setTurns((t) => t.slice(0, -1));
      setText(q);
    } finally {
      setBusy(false);
    }
  }

  if (!ai) {
    return (
      <div className="ed-panel">
        <p className="th-lead">The AI assistant isn&apos;t set up for {store} yet. The franchise owner adds the store&apos;s AI key on the Boardly website
          (the franchise&apos;s AI assistant tab). Suggested Looks work without it.</p>
      </div>
    );
  }
  return (
    <div className="ed-panel">
      <form className="ed-ask" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input ref={input} className="ed-input" data-nav value={text} disabled={busy} enterKeyHint="send"
          placeholder={canListen ? "Type or speak…" : "Type here (the keyboard has a mic)"}
          onChange={(e) => setText(e.target.value)} aria-label="What should the assistant change?" />
        {canListen && (
          <button type="button" className="ed-btn ed-speak" data-nav disabled={busy || listening}
            onClick={() => { setListening(true); setStatus("Listening… speak now"); n!.listen!(); }}>
            {listening ? "Listening…" : "🎤 Speak"}
          </button>
        )}
        <button type="submit" className="ed-btn" data-nav disabled={busy || !text.trim()}>Ask</button>
      </form>
      {status && <p className={`ed-status${busy ? " busy" : ""}`}>{status}</p>}
      <div className="ed-chat th-scroll">
        {turns.length === 0 ? (
          <>
            <p className="ed-hint">Say or type what to change. For example:</p>
            {SUGGESTIONS.map((s) => <button key={s} className="ed-suggest" data-nav disabled={busy} onClick={() => ask(s)}>{s}</button>)}
          </>
        ) : turns.slice(-6).map((t, i) => <p key={i} className={`ed-turn ${t.role}`}>{t.text}</p>)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Suggested Looks

const LOOK_W = 488; // a look card's picture, on the TV's 1920-wide screen

/**
 * Suggested Looks as a carousel of cards, like Home's "Choose the menu": one big card in the middle, ← → move,
 * OK puts the look on the draft. The preview tries the card under the remote once it rests there a moment, so
 * holding → to skim the looks stays smooth.
 */
function LooksPanel({ design, slide, onPeek, onPick }: { design: Design; slide: number; onPeek: (l: Look | null) => void; onPick: (l: Look) => void }) {
  const looks = useMemo(() => suggestedLooks().flatMap((g) => g.looks.map((look) => ({ look, group: g.title }))), []);
  const base = design.slides[slide];
  const now = currentLook(base);
  const start = Math.max(0, looks.findIndex((x) => x.look.id === now?.id));
  const [at, setAt] = useState(start);
  const [inside, setInside] = useState(false); // the remote is on a card (not on the tabs or the buttons)
  const [drawn, setDrawn] = useState(() => new Set([start - 1, start, start + 1, start + 2]));
  const track = useRef<HTMLDivElement>(null);
  const center = (i: number, smooth = true) => requestAnimationFrame(() => {
    const t = track.current, el = t?.children[i] as HTMLElement | undefined;
    if (t && el) t.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - t.clientWidth / 2, behavior: smooth ? "smooth" : "auto" });
  });
  useEffect(() => { center(start, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // pictures are drawn for the cards near the middle (and kept once drawn)
  useEffect(() => setDrawn((d) => (d.has(at - 1) && d.has(at + 1) && d.has(at + 2) ? d : new Set([...d, at - 1, at, at + 1, at + 2]))), [at]);
  // try the look on the preview after the remote rests on it for a moment
  useEffect(() => {
    if (!inside) { onPeek(null); return; }
    const t = setTimeout(() => onPeek(looks[at].look), 160);
    return () => clearTimeout(t);
  }, [at, inside, looks, onPeek]);
  useEffect(() => () => onPeek(null), [onPeek]);
  return (
    <div className="ed-panel ed-looks">
      <p className="ed-hint">← → to see the looks on the preview, <b>OK</b> to use one.</p>
      <div className="ed-car">
        <div className="ed-track" ref={track} data-row
          onBlur={(e) => { if (!track.current?.contains(e.relatedTarget as Node | null)) setInside(false); }}>
          {looks.map(({ look: l, group }, i) => (
            <button key={l.id} className={`ed-lcard${i === at ? " at" : ""}${now?.id === l.id ? " on" : ""}`} data-nav data-first={i === start ? "" : undefined}
              onFocus={() => { setAt(i); setInside(true); center(i); }} onClick={() => onPick(l)}>
              <span className="ed-lcard-pic">
                {drawn.has(i) && <LookPic slide={base} look={l} />}
                <span className="ed-lcard-tag">{group}</span>
                {now?.id === l.id && <span className="ed-lcard-on">In use</span>}
              </span>
              <span className="ed-lcard-body"><b>{l.name}</b><span>{l.note}</span></span>
            </button>
          ))}
        </div>
        {at > 0 && <span className="ed-car-peek left" aria-hidden>‹</span>}
        {at < looks.length - 1 && <span className="ed-car-peek right" aria-hidden>›</span>}
      </div>
      <div className="th-dots ed-dots" aria-hidden>
        {looks.map((x, i) => <span key={x.look.id} className={i === at ? "on" : ""} />)}
        <span className="th-count">{at + 1} of {looks.length}</span>
      </div>
    </div>
  );
}

/** A card's picture: the board wearing the look. Worked out once per board and look, not on every key press. */
const LookPic = memo(function LookPic({ slide, look }: { slide: Slide; look: Look }) {
  const s = useMemo(() => applyLookToSlide(slide, look), [slide, look]);
  return <SlideView slide={s} scale={LOOK_W / CANVAS_W} playVideo={false} />;
});
