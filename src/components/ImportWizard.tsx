"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import { canvasOf, mediaSlide, uid, type Design, type HtmlEl, type ScreenFormat, type Slide } from "@/lib/design";
import { applyLookToSlide, suggestedLooks, type Look } from "@/lib/looks";
import { MEDIA_ACCEPT, mediaKind, setLocalUrl, uploadFile } from "@/lib/media";
import {
  MENU, UNREADABLE, fromDishes, hasLayout, parseMenuText, readCounts, readToSlides, unreadable,
  type LayoutMode, type MenuRead, type ReadItem, type ReadSection,
} from "@/lib/menu-read";
import { cropBox, loadPicture, pdfPages, readScreen, straighten, thumbUrl, videoFrame, worthStraightening, type Picture } from "@/lib/import-client";
import { importHtml, pointPictures, type HtmlImport } from "@/lib/html-import";
import { HTML_PROMPT, MENU_LIST_PROMPT } from "@/lib/import-prompts";
import type { Dish } from "@/lib/register";
import { letterSlides } from "@/lib/section";
import { SECTION_LOOKS, type SectionLook } from "@/lib/section-looks";
import { SlideView, assetUrl } from "./SlideView";

/**
 * The import wizard (a store's Menus → Import their current menu): bring the menu in, check it, pick a look, save.
 *  1. Bring: the files from the store's TV (pictures, PDF pages, videos, or photos of the TV), a menu list or an HTML
 *     design from the agent's own AI (with the prompts to ask it), or the point of sale's items.
 *  2. Check: each screen beside its rebuild; every section, item and price editable, anything unreadable in red.
 *  3. Look: their own colours or any Suggested Look; one menu per screen or one menu that takes turns.
 *  4. Done: the menus, then the next steps (prices and point of sale, which TV shows what, the editor).
 * The AI reading runs through /api/import/read on the store's AI credit; everything else happens in the browser
 * until Save, which uploads the pictures it uses and creates ordinary menus.
 */

type Source = "picture" | "video" | "text" | "pos" | "html";
interface Screen {
  key: string;
  name: string;
  source: Source;
  status: "waiting" | "reading" | "straightening" | "ready" | "error";
  error?: string;
  /** their screen as it was (a picture, a PDF page or a frame of the video), for the side-by-side */
  thumb?: string;
  read?: MenuRead;
  mode: LayoutMode;
  portrait?: boolean;
  /** a video: kept as a video slide unless it's a still menu to read */
  video?: { file: File; seconds: number; keep: boolean };
  html?: HtmlImport;
  /** pictures an HTML design names, as files given for them */
  htmlFiles?: Record<string, File>;
  include: boolean;
  /** the name was typed in, so a finished read doesn't replace it */
  named?: boolean;
}
/** a screen's name from what's on it ("Pizzas, Sides & Drinks"), better than the file's "IMG_4512" */
function readName(r: MenuRead): string {
  const nice = (t: string) => (t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s/&-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : t).trim();
  const titles = [...new Set(r.sections.map((x) => nice(x.title)).filter(Boolean))];
  if (!titles.length) return "";
  const few = titles.slice(0, 3);
  const name = titles.length > 3 ? `${few.join(", ")} & more` : few.length === 1 ? few[0] : `${few.slice(0, -1).join(", ")} & ${few[few.length - 1]}`;
  return name.slice(0, 80);
}
type Step = "bring" | "check" | "look" | "done";
type Bring = "files" | "text" | "html" | "pos";

export function ImportWizard({ store, pos, screens: tvs, aiReady, start, from }: {
  /** brand: the franchise's name, the one on its boards */
  store: { id: string; name: string; brand: string; orgId: string; defaultMenuId: string | null };
  pos: { id: string; name: string; dishes: Dish[] } | null;
  screens: { id: string; name: string; menu_id: string | null }[];
  aiReady: boolean;
  /** a picture already in Boardly to rebuild (the editor's "Rebuild as an editable menu"): read it straight away */
  start?: { assetId: string; name: string } | null;
  /** came to do just this: start from the register's items, or bring an HTML design */
  from?: "pos" | "html" | null;
}) {
  const [step, setStep] = useState<Step>("bring");
  const [bring, setBring] = useState<Bring>(from ?? "files");
  const [screens, setScreens] = useState<Screen[]>([]);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: string; name: string }[]>([]);
  const pictures = useRef(new Map<string, Picture>());
  const crops = useRef(new Map<string, Blob>());
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const patch = (key: string, p: Partial<Screen> | ((s: Screen) => Partial<Screen>)) =>
    setScreens((xs) => xs.map((s) => (s.key === key ? { ...s, ...(typeof p === "function" ? p(s) : p) } : s)));

  /** read one picture screen: straighten a photo of a TV first, then cut out its food photos */
  async function readPicture(key: string, note: string, signal: AbortSignal) {
    let pic = pictures.current.get(key)!;
    patch(key, { status: "reading", error: undefined });
    try {
      let read = await readScreen(store.id, pic, note, signal);
      if (read.screen?.photo && worthStraightening(read.screen.corners)) {
        patch(key, { status: "straightening" });
        pic = straighten(pic, read.screen.corners);
        pictures.current.set(key, pic);
        patch(key, { thumb: thumbUrl(pic) });
        read = await readScreen(store.id, pic, note, signal);
      }
      for (const ph of read.photos) {
        const blob = await cropBox(pic, ph.box);
        const id = `import-${uid()}`;
        crops.current.set(id, blob);
        setLocalUrl(id, URL.createObjectURL(blob));
        ph.assetId = id;
      }
      patch(key, (s) => ({ status: "ready", read, name: s.named ? s.name : readName(read) || s.name,
        mode: hasLayout(read) ? "original" : "columns", portrait: pic.height > pic.width * 1.15 }));
    } catch (e: any) {
      if (signal.aborted) return;
      patch(key, { status: "error", error: e.message });
    }
  }

  async function readAll(list: Screen[], note: string) {
    stop.current?.abort();
    const ctl = new AbortController();
    stop.current = ctl;
    // two at a time: quicker than one by one, gentle on the AI's per-minute limits
    const queue = list.filter((s) => s.source === "picture" || (s.source === "video" && !s.video?.keep));
    const worker = async () => { for (let s = queue.shift(); s; s = queue.shift()) if (!ctl.signal.aborted) await readPicture(s.key, note, ctl.signal); };
    await Promise.all([worker(), worker()]);
  }

  /** files in: each picture, PDF page or video becomes a screen to check; pictures are read right away */
  async function bringFiles(files: File[], note: string) {
    const list: Screen[] = [];
    for (const f of files) {
      const base = f.name.replace(/\.[^.]+$/, "");
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const pages = await pdfPages(f);
        pages.forEach((p, i) => {
          const key = uid();
          pictures.current.set(key, p);
          list.push({ key, name: pages.length > 1 ? `${base} page ${i + 1}` : base, source: "picture", status: "waiting", thumb: thumbUrl(p), mode: "original", include: true });
        });
      } else if (mediaKind(f) === "video") {
        const fr = await videoFrame(f);
        const key = uid();
        pictures.current.set(key, fr.picture);
        list.push({ key, name: base, source: "video", status: "ready", thumb: thumbUrl(fr.picture), mode: "original", include: true, video: { file: f, seconds: fr.seconds, keep: true }, portrait: fr.h > fr.w * 1.15 });
      } else {
        const p = await loadPicture(f);
        const key = uid();
        pictures.current.set(key, p);
        list.push({ key, name: base, source: "picture", status: "waiting", thumb: thumbUrl(p), mode: "original", include: true });
      }
    }
    setScreens(list); setStep("check");
    readAll(list, note);
  }

  // a picture handed over from the editor: fetch it and start reading, as if it had been chosen here
  const started = useRef(false);
  useEffect(() => {
    if (!start || !aiReady || started.current) return;
    started.current = true;
    (async () => {
      try {
        const r = await fetch(`/api/assets/${start.assetId}`);
        if (!r.ok) throw new Error("Boardly couldn't open that picture. Choose the file again below.");
        const blob = await r.blob();
        await bringFiles([new File([blob], start.name || "menu", { type: blob.type })], "");
      } catch (e: any) { setError(e.message); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = screens.filter((s) => s.include && s.read && (s.source !== "video" || !s.video?.keep)).map((s) => readCounts(s.read!));
  const toCheck = counts.reduce((n, c) => n + c.toCheck, 0);
  const busy = screens.some((s) => s.include && (s.status === "reading" || s.status === "straightening" || s.status === "waiting"));
  const failed = screens.filter((s) => s.include && s.status === "error").length;
  const htmlToCheck = screens.filter((s) => s.include && s.html).reduce((n, s) => n + s.html!.prices.filter((p) => unreadable(p.price) || !p.name.trim()).length, 0);

  return (
    <div className="imp">
      <ol className="imp-steps" aria-label="Steps">
        {(["bring", "check", "look", "done"] as Step[]).map((s, i) => (
          <li key={s} className={s === step ? "on" : ["bring", "check", "look", "done"].indexOf(step) > i ? "past" : ""}>
            <span className="imp-num">{i + 1}</span>{{ bring: from === "pos" ? "Pick the items" : from === "html" ? "Paste the design" : "Bring in the menu", check: "Check it", look: from === "html" ? "Save it" : "Pick a look", done: "Put it on the TVs" }[s]}
          </li>
        ))}
      </ol>

      {step === "bring" && (
        <BringStep only={!!from} store={store} aiReady={aiReady} bring={bring} setBring={setBring} pos={pos} error={error} setError={setError}
          onFiles={bringFiles}
          onText={(text) => {
            const read = parseMenuText(text);
            if (!read) throw new Error("Boardly couldn't find a menu in that. Use the format below: “# SECTION” lines, then “Item | price” lines.");
            setScreens([{ key: uid(), name: read.texts.find((t) => t.role === "brand")?.text || "Imported menu", source: "text", status: "ready", read, mode: "columns", include: true }]);
            setStep("check");
          }}
          onHtml={(html) => {
            const h = importHtml(html);
            if (!h.html.trim()) throw new Error("That HTML is empty.");
            setScreens([{ key: uid(), name: "Imported design", source: "html", status: "ready", html: h, htmlFiles: {}, mode: "original", include: true }]);
            setStep("check");
          }}
          onPos={(categories, takes) => {
            const read = fromDishes(pos!.dishes, { brand: store.brand, categories, takes });
            if (!read.sections.length) throw new Error(`None of those ${pos!.name} categories has priced items.`);
            setScreens([{ key: uid(), name: `${store.brand} menu`, source: "pos", status: "ready", read, mode: "columns", include: true }]);
            setStep("check");
          }}
        />
      )}

      {step === "check" && (
        <>
          <div className="imp-bar">
            <div>
              <b>{busy ? "Reading their menu…" : toCheck + htmlToCheck ? `${toCheck + htmlToCheck} thing${toCheck + htmlToCheck === 1 ? "" : "s"} to check` : "Everything is read"}</b>
              <span className="muted"> {busy ? "This takes about a minute a screen. Check the ones that are ready meanwhile." : toCheck + htmlToCheck ? `Fix what's in red: Boardly couldn't read it for sure (it shows as “${UNREADABLE}”).` : "Compare each screen with theirs, fix anything that's off, then pick a look."}</span>
            </div>
            <div className="imp-bar-act">
              <button type="button" className="secondary" onClick={() => { stop.current?.abort(); setScreens([]); setStep("bring"); }}>Start again</button>
              <button type="button" className="primary" disabled={busy || !!(toCheck + htmlToCheck) || !screens.some((s) => s.include && s.status === "ready")}
                onClick={() => setStep("look")}>{from === "html" ? "Next: save it" : "Next: pick a look"}</button>
            </div>
          </div>
          {failed > 0 && !busy && <div className="notice">{failed} screen{failed === 1 ? "" : "s"} couldn&apos;t be read. Try again, leave {failed === 1 ? "it" : "them"} out, or paste the menu as a list instead.</div>}
          {screens.map((s) => (
            <ScreenCard key={s.key} s={s} patch={(p) => patch(s.key, p)}
              onRetry={() => { const ctl = new AbortController(); stop.current = ctl; readPicture(s.key, "", ctl.signal); }}
              onReadVideo={() => { patch(s.key, { video: { ...s.video!, keep: false }, status: "waiting" }); const ctl = new AbortController(); stop.current = ctl; readPicture(s.key, "", ctl.signal); }} />
          ))}
        </>
      )}

      {step === "look" && (
        <LookStep store={store} screens={screens.filter((s) => s.include && s.status === "ready")} crops={crops.current}
          onBack={() => setStep("check")} onDone={(made) => { setCreated(made); setStep("done"); }} />
      )}

      {step === "done" && <DoneStep store={store} pos={pos} tvs={tvs} made={created} />}
    </div>
  );
}


// ---------------------------------------------------------------- 1. bring

function BringStep({ only, store, aiReady, bring, setBring, pos, error, setError, onFiles, onText, onHtml, onPos }: {
  only: boolean; store: { id: string; name: string }; aiReady: boolean;
  bring: Bring; setBring: (b: Bring) => void; pos: { id: string; name: string; dishes: Dish[] } | null;
  error: string; setError: (e: string) => void;
  onFiles: (files: File[], note: string) => Promise<void>; onText: (t: string) => void; onHtml: (h: string) => void; onPos: (cats: string[], takes: boolean) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const [html, setHtml] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of pos?.dishes ?? []) { const c = d.category.trim() || MENU; if (d.cells.some((x) => x.cents)) m.set(c, (m.get(c) ?? 0) + 1); }
    return [...m.entries()];
  }, [pos]);
  const [picked, setPicked] = useState<string[]>([]);
  const [takes, setTakes] = useState(true);
  // in the register's order, whatever order they were ticked in
  const chosen = cats.map(([c]) => c).filter((c) => picked.includes(c)), count = cats.reduce((n, [c, k]) => n + (picked.includes(c) ? k : 0), 0);
  const accept = `${MEDIA_ACCEPT},application/pdf,.pdf`;
  const ok = (f: File) => mediaKind(f) || /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
  const go = async (fn: () => unknown) => { setBusy(true); setError(""); try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };

  return (
    <div className="imp-card">
      {!only && <div className="seg imp-seg" role="tablist">
        <button type="button" className={bring === "files" ? "on" : ""} onClick={() => setBring("files")}>Files or photos of their TV</button>
        <button type="button" className={bring === "text" ? "on" : ""} onClick={() => setBring("text")}>Paste a menu list</button>
        <button type="button" className={bring === "html" ? "on" : ""} onClick={() => setBring("html")}>Paste a design (HTML)</button>
        {pos && <button type="button" className={bring === "pos" ? "on" : ""} onClick={() => setBring("pos")}>From {pos.name}</button>}
      </div>}

      {bring === "files" && (
        <>
          <p className="imp-lead">Copy the files off the store&apos;s USB stick, or take a photo of each TV with your phone. Pictures, PDFs and videos all work; Boardly reads every screen and rebuilds it.</p>
          {!aiReady && (
            <div className="notice imp-noai">
              <b>Reading pictures needs AI, and {store.name} doesn&apos;t have it set up yet.</b>{" "}
              Add a key under the store&apos;s <a href={`/admin/locations/${store.id}/ai`}>Settings › AI assistant</a>, or bring the menu in another way:
              paste a menu list, paste a design{pos ? `, or build it from ${pos.name}` : ""}. Those don&apos;t need AI.
            </div>
          )}
          <label className={`imp-drop${drag ? " on" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); setFiles((x) => [...x, ...Array.from(e.dataTransfer.files).filter(ok)]); }}>
            <input type="file" multiple hidden accept={accept} onChange={(e) => { setFiles((x) => [...x, ...Array.from(e.target.files ?? []).filter(ok)]); e.target.value = ""; }} />
            <b>Drop their menu files here</b>
            <span className="muted">or click to choose · JPG, PNG, WebP, PDF, MP4, MOV · one file per screen</span>
          </label>
          {files.length > 0 && (
            <ol className="imp-files">
              {files.map((f, i) => (
                <li key={i}><span className="pill">{/pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? "PDF" : mediaKind(f) === "video" ? "Video" : "Picture"}</span>
                  <span className="imp-fname">{f.name}</span><small className="muted">{(f.size / 1048576).toFixed(1)} MB</small>
                  <button type="button" className="linkbtn" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>Remove</button></li>
              ))}
            </ol>
          )}
          <label className="imp-note">Anything Boardly should know? <span className="muted">(optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} placeholder="e.g. Leave out the Daily Special banner. Prices are in dollars." /></label>
          {error && <div className="err">{error}</div>}
          <div className="imp-foot">
            <span className="muted">Reading uses the store&apos;s AI credit: a few cents a screen.</span>
            <button type="button" className="primary" disabled={!files.length || busy || !aiReady} onClick={() => go(() => onFiles(files, note))}>
              {busy ? "Opening the files…" : `Read ${files.length > 1 ? `${files.length} files` : "the menu"}`}</button>
          </div>
        </>
      )}

      {bring === "text" && (
        <>
          <p className="imp-lead">Have your own AI (ChatGPT, Claude, Gemini…) read their menu, or type it. Paste the list here and Boardly designs the board, with every feature: Suggested Looks, the editor, and prices that follow the point of sale.</p>
          <PromptKit prompt={MENU_LIST_PROMPT} what="menu list" />
          <textarea className="imp-text mono" rows={14} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={"! Tony's Pizzeria\n# PIZZAS | Small | Medium | Large\nCheese | 11.99 | 14.99 | 17.99\nPepperoni | 12.99 | 15.99 | 18.99\n- Cup-and-char pepperoni\n# SIDES\nGarlic Knots | 6.50"} />
          {error && <div className="err">{error}</div>}
          <div className="imp-foot"><span className="muted">“# SECTION | Size | Size”, then “Item | price | price”. Notes start with “-”.</span>
            <button type="button" className="primary" disabled={!text.trim() || busy} onClick={() => go(() => onText(text))}>Use this menu</button></div>
        </>
      )}

      {bring === "html" && (
        <>
          <p className="imp-lead">A finished design from your own AI or a designer. Boardly keeps it exactly as it is and turns every price into a live price, so it shows on the Prices pages and follows the point of sale. {!only && "(Suggested Looks can't restyle a hand-made design; use “Paste a menu list” for that.)"}</p>
          <PromptKit prompt={HTML_PROMPT} what="design" />
          <textarea className="imp-text mono" rows={14} value={html} onChange={(e) => setHtml(e.target.value)} placeholder={"<div style=\"width:1920px;height:1080px\">…</div>"} />
          <div className="imp-foot">
            <label className="btn secondary">Open an .html file
              <input type="file" hidden accept=".html,.htm,text/html" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setHtml(await f.text()); e.target.value = ""; }} />
            </label>
            <button type="button" className="primary" disabled={!html.trim() || busy} onClick={() => go(() => onHtml(html))}>Use this design</button>
          </div>
          {error && <div className="err">{error}</div>}
        </>
      )}

      {bring === "pos" && pos && (
        <>
          <p className="imp-lead">Pick what belongs on this menu. Each category becomes a section, and every price follows {pos.name} from the start.</p>
          {cats.length ? (
            <>
              <div className="imp-cats-head"><b>{count ? `${count} item${count === 1 ? "" : "s"}` : "Categories"}</b>
                <button type="button" className="linkbtn" onClick={() => setPicked(chosen.length === cats.length ? [] : cats.map(([c]) => c))}>{chosen.length === cats.length ? "Select none" : "Select all"}</button></div>
              <div className="imp-cats">
                {cats.map(([c, n]) => (
                  <label key={c} className="check"><input type="checkbox" checked={picked.includes(c)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, c] : picked.filter((x) => x !== c))} /> {c === MENU ? "Not in a category" : c} <small className="muted">{n} item{n === 1 ? "" : "s"}</small></label>
                ))}
              </div>
              <label className="check imp-takes"><input type="checkbox" checked={takes} onChange={(e) => setTakes(e.target.checked)} /> Items added to these categories later join the menu by themselves</label>
            </>
          ) : <p className="muted">Boardly hasn&apos;t read any priced items from {pos.name} yet. Open Point of sale and choose Sync now.</p>}
          {error && <div className="err">{error}</div>}
          <div className="imp-foot"><span className="muted">{count > 90 ? "That's a lot for one TV: it takes several slides. Two menus may read better." : "You can take out single items in the next step."}</span>
            <button type="button" className="primary" disabled={!chosen.length || busy} onClick={() => go(() => onPos(chosen, takes))}>Build the menu</button></div>
        </>
      )}
    </div>
  );
}

function PromptKit({ prompt, what }: { prompt: string; what: string }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div className="imp-kit">
      <div>
        <b>Using your own AI?</b>
        <span className="muted"> Copy this prompt, paste it into ChatGPT, Claude or Gemini with photos or files of their menu, then paste its {what} below.</span>
      </div>
      <div className="imp-kit-act">
        <button type="button" className="secondary sm" onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "See"} the prompt</button>
        <button type="button" className="secondary sm" onClick={async () => { await navigator.clipboard.writeText(prompt).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? "Copied" : "Copy the prompt"}</button>
      </div>
      {open && <pre className="imp-kit-text">{prompt}</pre>}
    </div>
  );
}

// ---------------------------------------------------------------- 2. check

const PREVIEW_W = 560;

/** how wide an element is, kept up to date (the preview shrinks to fit a phone) */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setW(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function ScreenCard({ s, patch, onRetry, onReadVideo }: { s: Screen; patch: (p: Partial<Screen>) => void; onRetry: () => void; onReadVideo: () => void }) {
  const canvas = canvasOf({ screen: s.portrait ? { orientation: "portrait" } : {} });
  const slides = useMemo(() => (s.read && !(s.video?.keep) ? readToSlides(s.read, s.mode, { w: canvas.w, h: canvas.h }) : []), [s.read, s.mode, s.video?.keep, canvas.w, canvas.h]);
  const [at, setAt] = useState(0);
  const slide = slides[Math.min(at, slides.length - 1)];
  const [boxRef, boxW] = useWidth<HTMLElement>(PREVIEW_W);
  const w = Math.min(PREVIEW_W, boxW);
  const scale = Math.min(w / canvas.w, (w * 9 / 16) / canvas.h);
  const setRead = (fn: (r: MenuRead) => void) => { const r = structuredClone(s.read!); fn(r); patch({ read: r }); };
  const c = s.read ? readCounts(s.read) : null;
  const htmlSlide: Slide | null = s.html ? { id: "h", duration: 15, background: "#000000", elements: [htmlEl(s.html, s.html.html)] } : null;

  return (
    <section className={`imp-screen${s.include ? "" : " off"}`}>
      <div className="imp-screen-head">
        <input className="imp-name" value={s.name} onChange={(e) => patch({ name: e.target.value, named: true })} aria-label="Screen name" maxLength={80} />
        <span className="imp-state">
          {s.status === "waiting" && <span className="pill">Waiting</span>}
          {s.status === "reading" && <span className="pill wait"><span className="spin" /> Reading…</span>}
          {s.status === "straightening" && <span className="pill wait"><span className="spin" /> Straightening the photo…</span>}
          {s.status === "error" && <span className="pill bad">Couldn&apos;t read it</span>}
          {s.status === "ready" && c && !s.video?.keep && <span className={`pill ${c.toCheck ? "bad" : "on"}`}>{c.items} items · {c.prices} prices{c.toCheck ? ` · ${c.toCheck} to check` : ""}</span>}
          {s.video?.keep && <span className="pill on">Video · {Math.round(s.video.seconds)} s</span>}
          {s.html && <span className="pill on">{s.html.prices.length} prices found</span>}
        </span>
        <label className="check imp-include"><input type="checkbox" checked={s.include} onChange={(e) => patch({ include: e.target.checked })} /> Include</label>
      </div>
      {s.include && (
        <>
          <div className="imp-pair">
            {s.thumb && (
              <figure><figcaption>Theirs</figcaption><img src={s.thumb} alt={`${s.name} as it is now`} /></figure>
            )}
            <figure ref={boxRef}><figcaption>On Boardly</figcaption>
              {s.video?.keep ? <div className="imp-note-box">Kept as a video slide that plays to the end, then the next slide. <button type="button" className="linkbtn" onClick={onReadVideo}>It&apos;s a still menu: read it instead</button></div>
                : htmlSlide ? <SlideView slide={htmlSlide} scale={scale} canvas={canvas} playVideo={false} />
                : slide ? <SlideView slide={slide} scale={scale} canvas={canvas} playVideo={false} />
                : s.status === "error" ? <div className="imp-note-box"><span className="err-text">{s.error}</span> <button type="button" className="secondary sm" onClick={onRetry}>Try again</button></div>
                : <div className="imp-note-box muted">{s.status === "straightening" ? "It's a photo of the TV: Boardly is straightening it, then reads it again." : "Reading the menu…"}</div>}
              {slides.length > 1 && (
                <div className="imp-dots">{slides.map((_, i) => <button type="button" key={i} className={i === at ? "on" : ""} onClick={() => setAt(i)}>Slide {i + 1}</button>)}
                  <span className="muted">Too much for one screen at a readable size: it takes {slides.length} slides.</span></div>
              )}
              {s.read && !s.video?.keep && hasLayout(s.read) && (
                <div className="seg imp-mode">
                  <button type="button" className={s.mode === "original" ? "on" : ""} onClick={() => patch({ mode: "original" })}>Laid out like theirs</button>
                  <button type="button" className={s.mode === "columns" ? "on" : ""} onClick={() => patch({ mode: "columns" })}>Clean columns</button>
                </div>
              )}
            </figure>
          </div>
          {s.read && !s.video?.keep && s.status === "ready" && (
            <>
              {s.read.unclear.length > 0 && <div className="notice"><b>Boardly wasn&apos;t sure about:</b> {s.read.unclear.join(" · ")}</div>}
              <ReadEditor read={s.read} setRead={setRead} />
            </>
          )}
          {s.html && <HtmlEditor s={s} patch={patch} />}
        </>
      )}
    </section>
  );
}

const htmlEl = (h: HtmlImport, html: string): HtmlEl => ({ id: uid(), type: "html", x: 0, y: 0, w: 1920, h: 1080, html, prices: h.prices });

function ReadEditor({ read, setRead }: { read: MenuRead; setRead: (fn: (r: MenuRead) => void) => void }) {
  const bad = (v: string) => (unreadable(v) ? " bad" : "");
  const emptyItem = (sec: ReadSection): ReadItem => ({ name: "", note: "", prices: sec.columns.map(() => "") });
  return (
    <div className="imp-edit">
      {read.sections.map((sec, si) => (
        <div key={si} className="imp-sec">
          <div className="imp-sec-head">
            <input className={`imp-title${bad(sec.title)}`} value={sec.title} placeholder="Section title" aria-label="Section title"
              onChange={(e) => setRead((r) => { r.sections[si].title = e.target.value; })} />
            {sec.columns.length > 1 || sec.columns[0]?.label ? sec.columns.map((col, ci) => (
              <input key={ci} className="imp-col" value={col.label} placeholder={`Size ${ci + 1}`} aria-label={`Column ${ci + 1}`}
                onChange={(e) => setRead((r) => { r.sections[si].columns[ci].label = e.target.value; })} />
            )) : <span className="imp-col muted">Price</span>}
            <button type="button" className="linkbtn" title="Add a size column" onClick={() => setRead((r) => {
              const x = r.sections[si]; x.columns.push({ label: "", group: "" }); x.items.forEach((it) => it.prices.push(""));
            })}>+ Size</button>
            <button type="button" className="linkbtn danger" onClick={() => setRead((r) => { r.sections.splice(si, 1); })}>Remove section</button>
          </div>
          {sec.items.map((it, ii) => (
            <div key={ii} className="imp-row">
              <div className="imp-item">
                <input className={`imp-iname${bad(it.name)}`} value={it.name} placeholder="Item" aria-label="Item name"
                  onChange={(e) => setRead((r) => { r.sections[si].items[ii].name = e.target.value; })} />
                <input className="imp-inote" value={it.note} placeholder="Description (optional)" aria-label="Description"
                  onChange={(e) => setRead((r) => { r.sections[si].items[ii].note = e.target.value; })} />
              </div>
              {it.prices.map((p, pi) => (
                <input key={pi} className={`imp-price${bad(p)}`} value={p} aria-label={`${it.name || "Item"} ${sec.columns[pi]?.label || "price"}`}
                  onChange={(e) => setRead((r) => { r.sections[si].items[ii].prices[pi] = e.target.value; })} />
              ))}
              <button type="button" className="linkbtn" aria-label={`Remove ${it.name || "this item"}`} onClick={() => setRead((r) => { r.sections[si].items.splice(ii, 1); })}>✕</button>
            </div>
          ))}
          <button type="button" className="linkbtn" onClick={() => setRead((r) => { r.sections[si].items.push(emptyItem(r.sections[si])); })}>+ Add item</button>
        </div>
      ))}
      <div className="imp-edit-foot">
        <button type="button" className="secondary sm" onClick={() => setRead((r) => { r.sections.push({ title: "New section", note: "", columns: [{ label: "", group: "" }], items: [{ name: "", note: "", prices: [""] }], box: null }); })}>+ Add a section</button>
        {read.photos.some((p) => p.assetId) && (
          <div className="imp-photos"><span className="muted">Pictures from their screen:</span>
            {read.photos.map((p, i) => p.assetId && (
              <span key={i} className="imp-photo"><img src={assetUrl(p.assetId)} alt={p.what} title={p.what} />
                <button type="button" aria-label={`Leave out ${p.what || "this picture"}`} onClick={() => setRead((r) => { r.photos.splice(i, 1); })}>✕</button></span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function HtmlEditor({ s, patch }: { s: Screen; patch: (p: Partial<Screen>) => void }) {
  const h = s.html!;
  const set = (i: number, k: "category" | "name" | "size" | "price", v: string) => {
    const prices = h.prices.map((p, j) => (j === i ? { ...p, [k]: v } : p));
    patch({ html: { ...h, prices } });
  };
  return (
    <div className="imp-edit">
      {h.guessed && h.prices.length > 0 && <div className="notice">The prices weren&apos;t marked, so Boardly named them from the words beside them. Check each one&apos;s section, item and size: that&apos;s how they link to the point of sale.</div>}
      {!h.prices.length && <div className="notice">No prices found in this design. Ask the AI to mark them as the prompt says, or paste the menu as a list instead.</div>}
      {h.removed.length > 0 && <p className="muted small">Taken out (not allowed on a TV board): {h.removed.join(", ")}.</p>}
      {h.prices.length > 0 && (
        <table className="imp-slots">
          <thead><tr><th>Section</th><th>Item</th><th>Size</th><th>Price</th></tr></thead>
          <tbody>{h.prices.map((p, i) => (
            <tr key={p.id}>
              <td><input value={p.category} onChange={(e) => set(i, "category", e.target.value)} aria-label="Section" /></td>
              <td><input className={!p.name.trim() || unreadable(p.name) ? "bad" : ""} value={p.name} onChange={(e) => set(i, "name", e.target.value)} aria-label="Item" /></td>
              <td><input value={p.size ?? ""} onChange={(e) => set(i, "size", e.target.value)} aria-label="Size" /></td>
              <td><input className={unreadable(p.price) ? "bad" : ""} value={p.price} onChange={(e) => set(i, "price", e.target.value)} aria-label="Price" /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {h.pictures.length > 0 && (
        <div className="imp-pics">
          <b>Pictures this design uses</b> <span className="muted">Add each file (it's uploaded when you save). Without it, that picture is left blank.</span>
          {h.pictures.map((name) => (
            <div key={name} className="imp-pic-row"><span className="mono">{name}</span>
              {s.htmlFiles?.[name] ? <span className="pill on">{s.htmlFiles[name].name}</span> : <span className="pill">Missing</span>}
              <label className="btn secondary sm">Choose file<input type="file" hidden accept="image/*"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) patch({ htmlFiles: { ...s.htmlFiles, [name]: f } }); e.target.value = ""; }} /></label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 3. look and save

function slidesOf(s: Screen): Slide[] {
  const canvas = canvasOf({ screen: s.portrait ? { orientation: "portrait" } : {} });
  return s.read && !s.video?.keep ? readToSlides(s.read, s.mode, { w: canvas.w, h: canvas.h }) : [];
}

function LookStep({ store, screens, crops, onBack, onDone }: {
  store: { id: string; name: string; orgId: string; defaultMenuId: string | null };
  screens: Screen[]; crops: Map<string, Blob>;
  onBack: () => void; onDone: (made: { id: string; name: string }[]) => void;
}) {
  const [look, setLook] = useState<Look | null>(null);
  const [letters, setLetters] = useState<SectionLook | null>(null);
  const [together, setTogether] = useState(false);
  const [makeDefault, setMakeDefault] = useState(!store.defaultMenuId);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const sample = screens.find((s) => s.read && !s.video?.keep);
  const sampleSlide = useMemo(() => (sample ? slidesOf(sample)[0] : null), [sample]);
  const groups = useMemo(() => suggestedLooks(), []);
  // made from the register or a list: there was no design to keep
  const fresh = screens.every((s) => s.source === "pos" || s.source === "text");
  const lookable = screens.some((s) => s.read && !s.video?.keep);
  const THUMB = 236;
  const scale = THUMB / 1920;

  async function save() {
    setError("");
    try {
      // the cut-out pictures and videos these screens use, uploaded once each
      const ids = new Map<string, string>();
      const up = async (tmp: string, label: string) => {
        if (ids.has(tmp)) return ids.get(tmp)!;
        const blob = crops.get(tmp);
        if (!blob) return tmp;
        setBusy(`Uploading ${label}…`);
        const j = await uploadFile(new File([blob], `${label}.jpg`, { type: "image/jpeg" }), store.orgId, undefined, store.id);
        ids.set(tmp, j.id); return j.id;
      };
      const built: { name: string; slides: Slide[]; screen: ScreenFormat }[] = [];
      for (const s of screens) {
        const screen: ScreenFormat = s.portrait ? { orientation: "portrait" } : {};
        let slides: Slide[] = [];
        if (s.video?.keep) {
          setBusy(`Uploading ${s.name}…`);
          const j = await uploadFile(s.video.file, store.orgId, (p, step) => setBusy(`Uploading ${s.name} · ${step ? "converting for TVs " : ""}${p}%`), store.id);
          slides = [mediaSlide(j.id, { seconds: s.video.seconds }, canvasOf({ screen }))];
        } else if (s.html) {
          const pics: Record<string, string> = {};
          for (const [name, f] of Object.entries(s.htmlFiles ?? {})) { setBusy(`Uploading ${f.name}…`); pics[name] = (await uploadFile(f, store.orgId, undefined, store.id)).id; }
          slides = [{ id: uid(), duration: 15, background: "#000000", elements: [htmlEl(s.html, pointPictures(s.html.html, pics))] }];
        } else if (s.read) {
          const read = structuredClone(s.read);
          for (const [i, p] of read.photos.entries()) if (p.assetId) p.assetId = await up(p.assetId, `${s.name} picture ${i + 1}`);
          read.photos = read.photos.filter((p) => p.assetId && !p.assetId.startsWith("import-"));
          slides = readToSlides(read, s.mode, canvasOf({ screen }));
          if (look) slides = slides.map((sl) => applyLookToSlide(sl, look));
          if (letters) slides = letterSlides(slides, letters);
        }
        built.push({ name: s.name.trim() || "Imported menu", slides, screen });
      }
      const menus = together && built.length > 1
        ? [{ name: built[0].name, slides: built.flatMap((b) => b.slides), screen: built[0].screen }]
        : built;
      const made: { id: string; name: string }[] = [];
      for (const m of menus) {
        setBusy(`Saving ${m.name}…`);
        const created = await api("POST", "/api/menus", { name: m.name, template: "blank", orgId: store.orgId, locationId: store.id, format: m.screen.orientation === "portrait" ? "portrait" : "landscape" });
        const design: Design = { slides: m.slides, ...(m.screen.orientation ? { screen: m.screen } : {}), transition: { style: "fade", seconds: 0.8 } };
        await api("PUT", `/api/menus/${created.id}`, { version: created.version ?? 1, design });
        made.push({ id: created.id, name: m.name });
      }
      if (makeDefault && made[0]) await api("PATCH", `/api/locations/${store.id}`, { defaultMenuId: made[0].id });
      onDone(made);
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(""); }
  }

  const dressed = (l: Look | null, k: SectionLook | null) => { const a = l ? applyLookToSlide(sampleSlide!, l) : sampleSlide!; return k ? letterSlides([a], k)[0] : a; };
  const letterOption = (k: SectionLook | null, name: string, note: string) => (
    <button type="button" key={k?.id ?? "plain"} className={`imp-look${letters?.id === k?.id ? " on" : ""}`} aria-pressed={letters?.id === k?.id} onClick={() => setLetters(k)}>
      <span className="imp-look-pic">{sampleSlide && <SlideView slide={dressed(look, k)} scale={scale} playVideo={false} />}</span>
      <b>{name}</b><small className="muted">{note}</small>
    </button>
  );
  const option = (l: Look | null, name: string, note: string) => (
    <button type="button" key={l?.id ?? "theirs"} className={`imp-look${look?.id === l?.id ? " on" : ""}`} onClick={() => setLook(l)}>
      <span className="imp-look-pic">{sampleSlide && <SlideView slide={dressed(l, letters)} scale={scale} playVideo={false} />}</span>
      <b>{name}</b><small className="muted">{note}</small>
    </button>
  );

  return (
    <div className="imp-card">
      {lookable ? (
        <>
          <h2 className="imp-h">Pick a look</h2>
          <p className="imp-lead">{fresh ? "Colours first, then the lettering. You can change both any time in the editor." : "Keep their colours, or give the board a fresh one. You can change it any time in the editor."}</p>
          <div className="imp-looks">{option(null, fresh ? "Plain dark" : "Their look", fresh ? "Black, white and gold" : "The colours and type of their menu")}</div>
          {groups.map((g) => (
            <div key={g.title}>
              <h3 className="imp-sub">{g.title}</h3>
              <div className="imp-looks">{g.looks.map((l) => option(l, l.name, l.note))}</div>
            </div>
          ))}
          <h2 className="imp-h">Pick the lettering</h2>
          {/* the ones with a box need room around them: they're for single sections, in the editor */}
          <div className="imp-looks">{letterOption(null, fresh ? "Plain" : "Their lettering", "As it is now")}{SECTION_LOOKS.filter((k) => !k.boxed && !(fresh && k.id === "clean")).map((k) => letterOption(k, k.name, k.note))}</div>
        </>
      ) : <p className="imp-lead">These screens keep their own design: a video or an HTML design isn&apos;t restyled by a look.</p>}

      <h2 className="imp-h">Save</h2>
      {screens.length > 1 && (
        <div className="radio-list">
          <label className="radio-row"><input type="radio" checked={!together} onChange={() => setTogether(false)} />
            <span><b>One menu per screen</b><span className="radio-sub">Each of their TVs had its own screen: {screens.length} menus.</span></span></label>
          <label className="radio-row"><input type="radio" checked={together} onChange={() => setTogether(true)} />
            <span><b>One menu that takes turns</b><span className="radio-sub">These rotated on one TV: one menu, {screens.length} slides.</span></span></label>
        </div>
      )}
      <label className="check"><input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} /> Make {together || screens.length === 1 ? "it" : "the first one"} {store.name}&apos;s default menu <span className="muted">(what its TVs show unless told otherwise)</span></label>
      {error && <div className="err">{error}</div>}
      <div className="imp-foot">
        <button type="button" className="secondary" onClick={onBack} disabled={!!busy}>Back</button>
        <button type="button" className="primary" onClick={save} disabled={!!busy}>{busy || `Create ${together || screens.length === 1 ? "the menu" : `${screens.length} menus`}`}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4. done

function DoneStep({ store, pos, tvs, made }: {
  store: { id: string; name: string }; pos: { id: string; name: string } | null;
  tvs: { id: string; name: string; menu_id: string | null }[]; made: { id: string; name: string }[];
}) {
  const [shown, setShown] = useState<Record<string, string>>(() => Object.fromEntries(tvs.map((t, i) => [t.id, made[Math.min(i, made.length - 1)]?.id ?? ""])));
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [match, setMatch] = useState<{ linked: number; total: number; suggested: number } | null>(null);
  useEffect(() => {
    if (!pos) return;
    api("GET", `/api/pos/${pos.id}/links?store=${store.id}`).then((r) => setMatch(r.counts)).catch(() => {});
  }, [pos, store.id]);
  const back = `/admin/locations/${store.id}/menus`;
  return (
    <div className="imp-card">
      <h2 className="imp-h">{made.length === 1 ? `“${made[0].name}” is ready` : `${made.length} menus are ready`}</h2>
      <div className="imp-made">
        {made.map((m) => <Link key={m.id} className="btn secondary" href={`/editor/${m.id}?from=${encodeURIComponent(back)}`}>Open {m.name} in the editor</Link>)}
      </div>
      <p className="imp-lead">In the editor you can change anything: drag, type, add slides, or ask the AI tab (“make the pizzas bigger, add a lunch special slide”).</p>

      <h3 className="imp-sub">Next: prices and the point of sale</h3>
      {pos ? (
        <p>{match ? <>{match.linked} of {match.total} prices are linked to {pos.name}{match.suggested ? `, and ${match.suggested} more have a suggested match to confirm` : ""}. </> : null}
          <Link href={`/admin/locations/${store.id}/pos`}>Check the links</Link> so every price follows {pos.name}.</p>
      ) : (
        <p>Connect the store&apos;s Clover or Square so prices change on the TVs when they change at the register. <Link href={`/admin/locations/${store.id}/pos`}>Connect the point of sale</Link></p>
      )}

      <h3 className="imp-sub">Next: which TV shows what</h3>
      {tvs.length ? (
        <>
          <div className="imp-tvs">
            {tvs.map((t) => (
              <label key={t.id} className="imp-tv"><span>{t.name}</span>
                <select value={shown[t.id] ?? ""} onChange={(e) => setShown({ ...shown, [t.id]: e.target.value })}>
                  <option value="">Keep what it shows now</option>
                  {made.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select></label>
            ))}
          </div>
          {error && <div className="err">{error}</div>}
          <button type="button" className="primary" onClick={async () => {
            setError(""); setSaved("");
            try {
              for (const t of tvs) if (shown[t.id]) await api("PATCH", `/api/screens/${t.id}`, { menuId: shown[t.id] });
              setSaved("Saved. The TVs change within 30 seconds.");
            } catch (e: any) { setError(e.message); }
          }}>Put them on the TVs</button> {saved && <span className="ok-note">{saved}</span>}
        </>
      ) : (
        <p>{store.name} has no TVs yet. <Link href={`/admin/locations/${store.id}`}>Add a TV</Link>: it shows the store&apos;s default menu as soon as it&apos;s paired.</p>
      )}
    </div>
  );
}
