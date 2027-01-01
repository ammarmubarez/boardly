"use client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fitDesign } from "@/lib/fit";
import { staggerStart, dropCoveredVideos, fillsCanvas, movieKey, movieOf, sceneIndex, withoutFile, FORMATS, TRANSITIONS, DEFAULT_TRANSITION, type TransitionStyle, mediaSlide, canvasOf, formatKey, type Canvas, DEFAULT_SHINE, EFFECTS, EFFECT_NAMES, type EffectType, shineTiming, FONTS, blankSlide, tableHeight, uid, type Design, type El, type HtmlEl, type ImageEl, type MenuEl, type Slide, type TableEl, type TextEl, type VideoEl, videoPlan } from "@/lib/design";
import { SlideView, assetUrl } from "@/components/SlideView";
import { MediaThumb } from "@/components/MediaThumb";
import { MAX_UPLOAD, MEDIA_ACCEPT, MEDIA_NAMES, cantPlay, mediaKind, videoInfo, uploadFile } from "@/lib/media";
import { Slideshow } from "@/components/Slideshow";
import { EditableMenu, EditableTable, EditableText } from "@/components/InlineEdit";
import { Assistant } from "./Assistant";
import { VideoEditor } from "./VideoEditor";
import { SECTION_LOOKS } from "@/lib/section-looks";
import { applyLook, applyLookToSlide, currentLook, isBackgroundArt, suggestedLooks, syncStyle, type Look } from "@/lib/looks";
import type { Upload } from "@/lib/logo-screen";
import type { Draft } from "@/lib/drafts";
import { isInstalled } from "@/lib/app";
import { api } from "@/lib/client";
import { Modal } from "@/components/ui";
import { withIds, withoutPicks } from "@/lib/row-ids";
import { addSection, resizeSection, restyleSection, spaceRows } from "@/lib/section";
import type { Kept } from "@/lib/menu-save";
import { FollowsRegister, RegisterTab, useRegister, type RegisterState } from "./Register";
import { SectionDesigns, useTone } from "./SectionDesigns";
import { BezelOverlay, CanvasContextMenu, EditorPowerBar, RowBadgePicker } from "./EditorTools";
import { AlignButtons, Nudge, SnapLines, StageTools, useSnapSettings } from "./Arrange";
import { alignBoxes, boundsOf, snapEdge, snapMove, stepTo, type AlignTo, type Box, type Guide } from "@/lib/snap";

type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: { h: Handle; x: number; y: number; cursor: string }[] = [
  { h: "nw", x: 0, y: 0, cursor: "nwse-resize" }, { h: "n", x: 0.5, y: 0, cursor: "ns-resize" }, { h: "ne", x: 1, y: 0, cursor: "nesw-resize" },
  { h: "w", x: 0, y: 0.5, cursor: "ew-resize" }, { h: "e", x: 1, y: 0.5, cursor: "ew-resize" },
  { h: "sw", x: 0, y: 1, cursor: "nesw-resize" }, { h: "s", x: 0.5, y: 1, cursor: "ns-resize" }, { h: "se", x: 1, y: 1, cursor: "nwse-resize" },
];

/** The handles there's room for with a finger, on an element this big on the screen: they mustn't overlap. */
const fingerHandles = (w: number, h: number): Handle[] =>
  w < 60 && h < 60 ? ["se"] : h < 60 ? (w > 110 ? ["w", "s", "e"] : ["w", "e"]) : w < 60 ? ["n", "s"]
    : ["nw", "ne", "sw", "se", ...(w > 130 ? ["n", "s"] as Handle[] : []), ...(h > 130 ? ["w", "e"] as Handle[] : [])];

/** Native structuredClone (#6) avoids JSON string allocation on copies and inserts. */
const clone = <T,>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/** Memoized slide thumbnail (#3) with drag-to-reorder (#17). */
const SlideThumb = memo(function SlideThumb({
  slide, index, selected, cv, onSelect, onReorder,
}: {
  slide: Slide; index: number; selected: boolean; cv: Canvas;
  onSelect: (idx: number) => void; onReorder: (from: number, to: number) => void;
}) {
  return (
    <button
      draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/x-boardly-slide", String(index)); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/x-boardly-slide")) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData("text/x-boardly-slide");
        if (raw === "") return;
        e.preventDefault();
        const from = Number(raw);
        if (Number.isInteger(from) && from !== index) onReorder(from, index);
      }}
      className={`thumb ${selected ? "sel" : ""}`}
      onClick={() => onSelect(index)}
      aria-label={`Slide ${index + 1}`}
      title="Click to edit, drag to reorder slides"
    >
      <span className="n">{index + 1} · {slide.duration}s{sceneIndex(slide, cv.w, cv.h) >= 0 ? " · scene" : ""}</span>
      <SlideView slide={slide} scale={Math.min(150 / cv.w, 84 / cv.h)} playVideo={false} canvas={cv} />
    </button>
  );
});

interface Props {
  /** unfinished work saved earlier: the editor opens on it, not on what the TVs show */
  draft?: Draft | null;
  menu: { id: string; name: string; version: number; design: Design; orgId: string; locationId?: string | null };
  /** the store's Files tab (to delete files), for whoever manages them */
  filesHref?: string | null;
  /** the stores whose Import can rebuild a picture of a menu as an editable one */
  importStores?: { id: string; name: string }[];
  scopeLabel: string;
  /** a shared menu opened from a store, while other stores' TVs show it too: Save asks which of them it's for */
  share?: { id: string; name: string; others: number; from: string } | null;
  back: { href: string; label: string };
  /** name of the AI service this franchise uses, or null when none is set up */
  ai: string | null;
  /** where to set up the AI key for this menu (null if this user can't), and whose key it is */
  aiSetup: { href: string | null; scope: string; store: boolean };
  /** open on this tab (the Suggested looks link opens on Looks) */
  startTab?: "looks" | "register";
  /** the register of a store this menu is for ("Clover"), and the store whose items come first; null when none is connected */
  register?: { provider: string; store: string } | null;
  /** the TVs showing this menu, by store in the order of their names, for "Out of sync" */
  tvs?: Tv[];
}
interface Tv { id: string; name: string; storeId: string; store: string }

/**
 * "Match another menu": copies another menu's style (background, sparkles, table type and colours, title letters,
 * divider lines, shines) onto this one, e.g. screen 2 dressed like screen 1. One undoable change; Save keeps it.
 */
function SyncStyle({ menuId, orgId, onSync }: { menuId: string; orgId: string; onSync: (source: Design, name: string) => void }) {
  const [menus, setMenus] = useState<{ id: string; name: string }[] | null>(null);
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/menus").then((r) => r.json()).then((all: { id: string; name: string; org_id: string }[]) => {
      const others = all.filter((m) => m.org_id === orgId && m.id !== menuId);
      setMenus(others);
      // a "Screen 2" board suggests "Screen 1" to match
      setFrom((f) => f || (others.find((m) => /screen\s*1\b|\btv\s*1\b|drink/i.test(m.name)) ?? others[0])?.id || "");
    }).catch(() => setMenus([]));
  }, [menuId, orgId]);
  async function sync() {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/menus/${from}`);
      const m = await r.json();
      if (!r.ok) throw new Error(m.error || "Couldn't open that menu");
      onSync(m.design, m.name);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  if (menus && !menus.length) return null;
  return (
    <div className="sync">
      <h3>Match another menu</h3>
      <p className="hint">Copy another menu&apos;s style onto this one: background and background artwork (like a faded sketch), sparkles, fonts and colours, title letters, divider lines and shines. Layout, photos and prices stay.</p>
      <div className="sync-row">
        <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Menu to copy the style from" disabled={!menus}>
          {(menus ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className="primary sm" onClick={sync} disabled={!from || busy}>{busy ? "Syncing…" : "Sync style"}</button>
      </div>
      {error && <p className="hint err-text">{error}</p>}
    </div>
  );
}

/** The Looks drawer: every look shown on the slide being edited; clicking one restyles the whole menu. */
function Looks({ slide, onPick, cv }: { slide: Slide; onPick: (l: Look) => void; cv: Canvas }) {
  const W = 258, scale = Math.min(W / cv.w, (W * 9 / 16) / cv.h);
  const now = currentLook(slide);
  const groups = useMemo(() => suggestedLooks().map((g) => ({ title: g.title, previews: g.looks.map((l) => ({ look: l, slide: applyLookToSlide(slide, l) })) })), [slide]);
  return (
    <>
      <h3>Looks</h3>
      <p className="hint">Each look is shown on this board. Click one to restyle every slide — colours only; your layout, photos and prices stay. <b>Undo</b> takes it back.</p>
      {groups.map((g) => (
        <div key={g.title}>
          <h4 className="looks-group">{g.title}</h4>
          <div className="looks">
            {g.previews.map(({ look, slide: s }) => (
              <button key={look.id} className={`look${now?.id === look.id ? " on" : ""}`} onClick={() => onPick(look)} title={look.note}>
                <span className="look-thumb"><SlideView slide={s} scale={scale} playVideo={false} canvas={cv} /></span>
                <b>{look.name}{now?.id === look.id && <em>In use</em>}</b>
                <span>{look.note}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

export default function MenuEditor({ menu, scopeLabel, back, ai, aiSetup, startTab, filesHref, importStores = [], tvs = [], share, draft: opened, register = null }: Props) {
  const router = useRouter();
  // videos stacked under a full-screen one (TVs can't play them all) are taken off when the menu opens
  const [design, setDesign] = useState<Design>(() => dropCoveredVideos(opened?.design ?? menu.design));
  const designRef = useRef(design);
  /** the live menu: what the TVs show */
  const saved = useRef({ design: menu.design, name: menu.name });
  /** what was saved last, live or as a draft, so undoing back to it counts as no change */
  const kept = useRef(opened ? { design, name: opened.name } : saved.current);
  const [draft, setDraft] = useState<Omit<Draft, "name" | "design"> | null>(opened ?? null);
  // the window about the draft; opens by itself when the live menu has changed under it
  const [aboutDraft, setAboutDraft] = useState(!!opened?.behind);
  // Back pressed with changes not saved
  const [asksLeave, setAsksLeave] = useState(false);
  const [name, setName] = useState(opened?.name ?? menu.name);
  const [version, setVersion] = useState(menu.version);
  const [slideIdx, setSlideIdx] = useState(0);
  // what's picked: one thing (its own toolbar and settings), or several, to line up and move together
  const [picked, setPicked] = useState<string[]>([]);
  const selectedId = picked.length === 1 ? picked[0] : null;
  const setSelectedId = useCallback((id: string | null) => setPicked(id ? [id] : []), []);
  // "Select several": each tap adds one
  const [several, setSeveral] = useState(false);
  const [snap, setSnap] = useSnapSettings();
  // while dragging: the lines it lines up with, and the box drawn around things to pick them
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [moving, setMoving] = useState(false);
  // also when it's a video menu without its one video yet (restored from History, changed on a TV): Save makes it
  const [dirty, setDirty] = useState(() => { if (opened) return false; const d = dropCoveredVideos(menu.design); return d !== menu.design || (!!movieKey(d) && !movieOf(d)); });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [conflict, setConflict] = useState(false);
  // "only this store, or every store?": asked at the first Save of a shared menu, then remembered while it's open
  const [asking, setAsking] = useState(false);
  const everywhere = useRef(!share);
  // the slide Preview starts from (false: closed)
  const [preview, setPreview] = useState<number | false>(false);
  // a transition being shown on the canvas (replayed whenever one is picked)
  const [demo, setDemo] = useState<{ key: number; style: TransitionStyle; seconds: number } | null>(null);
  const demoSeq = useRef(0);
  // an upload under way: "Uploading promo.mov · 42%"
  const [progress, setProgress] = useState("");
  // the franchise's pictures and videos (Uploads tab); null until first opened
  const [library, setLibrary] = useState<Upload[] | null>(null);
  const [libKind, setLibKind] = useState<"all" | "image" | "video">("all");
  // an upload being deleted from the library (the confirm dialog)
  const [delFile, setDelFile] = useState<Upload | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [delErr, setDelErr] = useState("");
  const [fitScale, setFitScale] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [bezels, setBezels] = useState(false);
  const scale = fitScale * zoom;
  // worked with a finger (iPad): bigger handles
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(matchMedia("(pointer: coarse)").matches), []);
  // already asked about unsaved changes: the browser needn't ask again
  const leaving = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // the video being edited in the video editor (its element id)
  const [videoEditId, setVideoEditId] = useState<string | null>(null);
  const [tab, setTab] = useState<"assistant" | "looks" | "elements" | "register" | "uploads" | "canva">(startTab ?? (ai ? "assistant" : "elements"));
  const [drawerOpen, setDrawerOpen] = useState<boolean>(!!startTab);
  const [panelOpen, setPanelOpen] = useState<boolean>(false);
  useEffect(() => {
    if (window.innerWidth >= 1280) setPanelOpen(true);
  }, []);
  useEffect(() => {
    if (selectedId || picked.length > 1) setPanelOpen(true);
  }, [selectedId, picked.length]);
  const openTab = (k: typeof tab) => {
    if (drawerOpen && tab === k) setDrawerOpen(false);
    else { setTab(k); setDrawerOpen(true); }
  };
  const [dropping, setDropping] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ ids: Set<string>; dx: number; dy: number } | null>(null);
  const [spacePan, setSpacePan] = useState(false);
  const [panning, setPanning] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; elId: string | null } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [asksRevert, setAsksRevert] = useState(false);
  const [recovery, setRecovery] = useState<{ design: Design; name: string; at: number } | null>(null);
  const [autosavedAt, setAutosavedAt] = useState<number | null>(null);
  const copiedStyleRef = useRef<Record<string, unknown> | null>(null);
  const frozenSlidesRef = useRef<Slide[]>(design.slides);
  if (!moving) frozenSlidesRef.current = design.slides;
  const reg = useRegister(menu.id, register?.store ?? null);

  const stageRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const undo = useRef<Design[]>([]);
  const redo = useRef<Design[]>([]);
  const lastKey = useRef<{ key: string; t: number } | null>(null);

  const slide: Slide = design.slides[Math.min(slideIdx, design.slides.length - 1)];
  const cv = canvasOf(design); // portrait, or several TVs wide
  const selected = slide.elements.find((e) => e.id === selectedId) ?? null;
  const editing = selected && editingId === selected.id ? selected : null;
  const tone = useTone(slide, cv);
  const many = picked.length > 1 ? picked.filter((id) => slide.elements.some((e) => e.id === id)) : [];

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = useCallback((m: string) => { setToast(m); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(""), m.length > 80 ? 7000 : 2600); }, []);

  /** Play a transition on the canvas, so you see it as you pick it. */
  const showTransition = useCallback((style: TransitionStyle, seconds: number) => {
    if (style === "cut") return;
    const key = ++demoSeq.current;
    setDemo({ key, style, seconds });
    setTimeout(() => setDemo((d) => (d?.key === key ? null : d)), seconds * 1000 + 150);
  }, []);

  // ---------- state changes with undo ----------
  const change = useCallback((fn: (d: Design) => Design, key?: string) => {
    const prev = designRef.current;
    let next = fn(prev);
    if (next === prev) return;
    // most changes rebuild { slides }: keep the menu's screen shape (portrait, several TVs) unless they set it
    if (prev.screen && !("screen" in next)) next = { ...next, screen: prev.screen };
    // …and how its slides change (plus staggered playback, per-TV starts, and rendered movie)
    if (prev.transition && !("transition" in next)) next = { ...next, transition: prev.transition };
    if (prev.motion && !("motion" in next)) next = { ...next, motion: prev.motion };
    if (prev.playback && !("playback" in next)) next = { ...next, playback: prev.playback };
    if (prev.starts && !("starts" in next)) next = { ...next, starts: prev.starts };
    if (prev.movie && !("movie" in next)) next = { ...next, movie: prev.movie };
    const now = Date.now();
    const coalesce = key && lastKey.current?.key === key && now - lastKey.current.t < 1000;
    if (!coalesce) { undo.current.push(prev); if (undo.current.length > 100) undo.current.shift(); }
    lastKey.current = key ? { key, t: now } : null;
    redo.current = [];
    designRef.current = next;
    setDesign(next);
    setDirty(true);
  }, []);

  const patchSlide = useCallback((p: Partial<Slide>, key?: string) => {
    change((d) => ({ slides: d.slides.map((s, i) => (i === slideIdx ? { ...s, ...p } : s)) }), key);
  }, [change, slideIdx]);

  const patchEl = useCallback((id: string, p: Record<string, unknown>, key?: string) => {
    change((d) => ({
      slides: d.slides.map((s, i) => i !== slideIdx ? s : { ...s, elements: s.elements.map((e) => (e.id === id ? ({ ...e, ...p } as El) : e)) }),
    }), key);
  }, [change, slideIdx]);

  /** The other parts of the section an element belongs to. */
  const matesOf = (el: El) => (sectionOf(el) ? designRef.current.slides[slideIdx].elements.filter((e) => e.id !== el.id && !e.locked && sectionOf(e) === sectionOf(el)) : []);
  const putEls = (list: El[], key?: string) => change((d) => ({ slides: d.slides.map((s, i) => (i !== slideIdx ? s : { ...s, elements: s.elements.map((e) => list.find((x) => x.id === e.id) ?? e) })) }), key);

  /** The video editor's changes: the video, and the slide's length when the video is the slide (one undo step). */
  const applyVideo = (id: string, p: Partial<VideoEl>, seconds?: number) => {
    change((d) => ({
      slides: d.slides.map((s, i) => i !== slideIdx ? s : {
        ...s, ...(seconds ? { duration: Math.max(1, Math.min(3600, seconds)) } : null),
        elements: s.elements.map((e) => (e.id === id ? ({ ...e, ...p } as El) : e)),
      }),
    }));
  };

  const addEl = (el: El) => {
    change((d) => ({ slides: d.slides.map((s, i) => (i === slideIdx ? { ...s, elements: [...s.elements, el] } : s)) }));
    setSelectedId(el.id);
  };
  /** An element with the other parts of its section, in their order on the slide. */
  const whole = (id: string): El[] => { const el = slide.elements.find((e) => e.id === id); if (!el) return []; const all = [el, ...matesOf(el)]; return slide.elements.filter((e) => all.some((x) => x.id === e.id)); };
  /** What's picked, as the things that move as one: a section with all its parts, or a single element. */
  const unitsOf = (ids: string[]): El[][] => {
    const units: El[][] = [];
    for (const id of ids) if (!units.some((u) => u.some((e) => e.id === id))) { const u = whole(id); if (u.length) units.push(u); }
    return units;
  };
  /** The picture behind everything: it only moves once it's picked, so it doesn't come along by accident. */
  const isBack = (e: El) => fillsCanvas(e, cv.w, cv.h) || (isBackgroundArt(e) && e.w * e.h >= cv.w * cv.h * 0.25);
  const pickMany = (ids: string[]) => setPicked(unitsOf(ids.filter((id) => { const e = slide.elements.find((x) => x.id === id); return e && !e.locked; })).map((u) => u[0].id));
  /** Add one to what's picked, or take it out. */
  const togglePick = (el: El) => {
    const on = unitsOf(picked).some((u) => u.some((e) => e.id === el.id)), part = whole(el.id).map((e) => e.id);
    if (on) setPicked(picked.filter((id) => !part.includes(id))); else pickMany([...picked, el.id]);
  };
  const align = (how: AlignTo) => {
    const units = unitsOf(picked).filter((u) => !u.some((e) => e.locked));
    const by = alignBoxes(units.map(boundsOf), how, cv);
    putEls(units.flatMap((u, i) => u.map((e) => ({ ...e, x: e.x + by[i].dx, y: e.y + by[i].dy }))));
  };
  /** One step with the arrows: a pixel (ten with Shift), or to the grid's next line. */
  const nudge = (dx: -1 | 0 | 1, dy: -1 | 0 | 1, big = false) => {
    const all = unitsOf(picked).flat().filter((e) => !e.locked);
    if (!all.length) return;
    const b = boundsOf(all), g = snap.grid ? snap.step : 0;
    const mx = dx ? stepTo(b.x, dx, g, big) - b.x : 0, my = dy ? stepTo(b.y, dy, g, big) - b.y : 0;
    putEls(all.map((e) => ({ ...e, x: Math.round(e.x + mx), y: Math.round(e.y + my) })), "nudge");
  };
  const removeMany = () => { const gone = unitsOf(picked).flat().filter((e) => !e.locked); patchSlide({ elements: slide.elements.filter((e) => !gone.some((g) => g.id === e.id)) }); setSelectedId(null); };
  const duplicateMany = () => {
    const sets = unitsOf(picked).map((u) => { const group = uid(); return u.map((e) => ({ ...clone(e), id: uid(), x: e.x + 30, y: e.y + 30, ...(sectionOf(e) ? { group } : null) }) as El); });
    patchSlide({ elements: [...slide.elements, ...sets.flat()] });
    setPicked(sets.map((u) => u[0].id));
  };
  const removeEl = (id: string) => { const gone = whole(id); patchSlide({ elements: slide.elements.filter((e) => !gone.some((g) => g.id === e.id)) }); setSelectedId(null); };
  const duplicateEl = (id: string) => {
    const group = uid(), copies = whole(id).map((e): [string, El] => [e.id, { ...clone(e), id: uid(), x: e.x + 30, y: e.y + 30, ...(sectionOf(e) ? { group } : null) } as El]);
    if (!copies.length) return;
    patchSlide({ elements: [...slide.elements, ...copies.map(([, e]) => e)] });
    setSelectedId(copies.find(([from]) => from === id)![1].id);
  };
  const reorder = (id: string, dir: "front" | "back") => {
    const me = whole(id), els = slide.elements.filter((e) => !me.some((x) => x.id === e.id));
    patchSlide({ elements: dir === "front" ? [...els, ...me] : [...me, ...els] });
  };

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(designRef.current);
    designRef.current = prev; setDesign(prev); setDirty(prev !== kept.current.design || name !== kept.current.name); lastKey.current = null;
    if (slideIdx >= prev.slides.length) setSlideIdx(prev.slides.length - 1);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(designRef.current);
    designRef.current = next; setDesign(next); setDirty(next !== kept.current.design || name !== kept.current.name); lastKey.current = null;
  };

  const fitAll = () => {
    const r = fitDesign(designRef.current);
    if (r.design === designRef.current) { flash("Everything already fits the screen"); return; }
    change(() => r.design);
    flash(`Fitted: ${r.changes.slice(0, 2).join("; ")}${r.changes.length > 2 ? ` and ${r.changes.length - 2} more` : ""} — Undo to go back`);
  };

  // ---------- slides ----------
  const addSlide = () => {
    change((d) => ({ slides: [...d.slides, blankSlide(slide.background)] }));
    setSlideIdx(design.slides.length); setSelectedId(null);
  };
  const duplicateSlide = () => {
    const copy: Slide = { ...clone(slide), id: uid(), elements: slide.elements.map((e) => ({ ...clone(e), id: uid() })) };
    change((d) => ({ slides: [...d.slides.slice(0, slideIdx + 1), copy, ...d.slides.slice(slideIdx + 1)] }));
    setSlideIdx(slideIdx + 1); setSelectedId(null);
  };
  const deleteSlide = () => {
    if (design.slides.length < 2) return flash("A menu needs at least one slide");
    if (!confirm("Delete this slide?")) return;
    change((d) => ({ slides: d.slides.filter((_, i) => i !== slideIdx) }));
    setSlideIdx(Math.max(0, slideIdx - 1)); setSelectedId(null);
  };
  const moveSlide = (dir: -1 | 1) => {
    const j = slideIdx + dir;
    if (j < 0 || j >= design.slides.length) return;
    change((d) => { const s = [...d.slides]; [s[slideIdx], s[j]] = [s[j], s[slideIdx]]; return { slides: s }; });
    setSlideIdx(j);
  };

  // ---------- save ----------
  const save = useCallback(async (to?: "store" | "all") => {
    if (saving) return;
    if (to === "all") everywhere.current = true;
    if (!everywhere.current && to !== "store") return setAsking(true);
    setAsking(false); setSaving(true);
    let d = dropCoveredVideos(designRef.current);
    // A video menu is saved as one video: its scenes joined into one file, which is all TVs play and download
    // (src/lib/movie.ts). Made again only when the scenes changed.
    const key = movieKey(d);
    const before = saved.current.design.movie?.assetId ?? null;
    let note = "";
    if (key && d.movie?.key !== key) {
      try {
        const { makeMovie } = await import("@/lib/movie");
        setProgress("Making the menu into one video · 0%");
        const m = await makeMovie(d, name, (pct) => setProgress(`Making the menu into one video · ${pct}%`));
        const a = await uploadFile(m.file, menu.orgId, (pct) => setProgress(`Saving the video · ${pct}%`), menu.locationId);
        d = { ...d, movie: { assetId: a.id, seconds: m.seconds, key: m.key } };
      } catch (e: any) {
        const { movie: _gone, ...rest } = d; d = rest; // TVs play the scenes one by one until it can be made
        note = `Saved, but the one video couldn't be made (${e?.message || "error"}). TVs play the scenes one by one meanwhile.`;
      } finally { setProgress(""); }
    } else if (!key && d.movie) {
      const { movie: _gone, ...rest } = d; d = rest; // not a video menu any more
    }
    const sent = { design: d, name };
    if (sent.design !== designRef.current) { designRef.current = sent.design; setDesign(sent.design); }
    if (to === "store" && share) {
      try {
        const res = await fetch(`/api/menus/${menu.id}/copy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storeId: share.id, swap: true, version, draft: draft?.rev, ...sent }) });
        const c = await res.json();
        if (res.status === 409) { setConflict(true); setSaving(false); return; }
        if (!res.ok) throw new Error(c.error || "Save failed");
        leaving.current = true;
        window.location.replace(`/editor/${c.id}?from=${encodeURIComponent(share.from)}`); // the copy is what's edited from here on
      } catch (e: any) { flash(e.message || "Save failed"); setSaving(false); }
      return;
    }
    try {
      const res = await fetch(`/api/menus/${menu.id}`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ version, draft: draft?.rev, ...sent }),
      });
      const data = await res.json();
      if (res.status === 409) { setConflict(true); return; }
      if (!res.ok) throw new Error(data.error || "Save failed");
      // the register's items are linked now: the marks that said which have done their work
      const plain = { ...sent, design: withoutPicks(sent.design) };
      if (designRef.current === sent.design) { designRef.current = plain.design; setDesign(plain.design); sent.design = plain.design; }
      saved.current = kept.current = plain;
      const follow = (data.kept as Kept[] | undefined) ?? [];
      if (register && reg.data) reg.load(reg.data.store.id);
      setDraft(null); setAboutDraft(false);
      setVersion(data.version); setDirty(designRef.current !== sent.design);
      flash(note || (follow.length ? `Saved. ${follow.slice(0, 2).map((k) => `“${k.name}” still follows “${k.follows}”`).join(" and ")}${follow.length > 2 ? `, and ${follow.length - 2} more keep their items,` : ""} in ${register?.provider ?? "the register"}.` : sent.design.movie && sent.design.movie.assetId !== before ? "Saved as one video — screens update within a minute" : "Saved — screens update within a minute"));
      // the video it replaced isn't needed any more (nor by undo: going back to it makes a new one on the next save)
      const old = before && before !== sent.design.movie?.assetId ? before : null;
      if (old) {
        undo.current = undo.current.map((x) => withoutFile(x, old)); redo.current = redo.current.map((x) => withoutFile(x, old));
        fetch(`/api/assets/${old}?unused=1`, { method: "DELETE" }).then(() => setLibrary((l) => l && l.filter((x) => x.id !== old))).catch(() => {});
      }
    } catch (e: any) { flash(e.message || "Save failed"); } finally { setSaving(false); }
  }, [saving, menu.id, version, name, flash, share, draft?.rev, reg, register]);

  /** Keeps the work without it going live. The menu's one video isn't made: that's for when it's published. */
  const saveDraft = async () => {
    if (saving) return false;
    setSaving(true);
    const sent = { design: designRef.current, name };
    try {
      const r = await api<{ rev: number; at: string; by: string }>("PUT", `/api/menus/${menu.id}/draft`, { ...sent, rev: draft?.rev ?? 0, version, base: saved.current.design });
      kept.current = sent;
      setDraft({ ...r, prices: 0, behind: draft?.behind ?? false }); setDirty(designRef.current !== sent.design);
      flash("Draft saved. The TVs still show the menu as it was.");
      return true;
    } catch (e: any) { flash(e.message || "The draft wasn't saved"); return false; } finally { setSaving(false); }
  };
  const discardDraft = async () => {
    try { await api("DELETE", `/api/menus/${menu.id}/draft`); } catch (e: any) { return flash(e.message || "The draft wasn't discarded"); }
    try { localStorage.removeItem(`boardly.recovery.${menu.id}`); } catch {}
    leaving.current = true; window.location.reload(); // opens on the live menu
  };

  /** Revert all unsaved edits AND any cloud draft back to what is currently live on the TVs (#24 Revert). */
  const revertToLive = async () => {
    setAsksRevert(false);
    if (draft) {
      try { await api("DELETE", `/api/menus/${menu.id}/draft`); } catch (e: any) { return flash(e.message || "Could not discard draft"); }
    }
    const live = clone(saved.current.design);
    undo.current.push(designRef.current);
    redo.current = [];
    designRef.current = live;
    setDesign(live);
    setName(saved.current.name);
    setSlideIdx((i) => Math.min(i, live.slides.length - 1));
    setSelectedId(null);
    setEditingId(null);
    setDraft(null);
    setDirty(false);
    setAutosavedAt(null);
    kept.current = { design: live, name: saved.current.name };
    try { localStorage.removeItem(`boardly.recovery.${menu.id}`); } catch {}
    flash("Reverted to live menu");
  };

  // Local crash recovery (#24): check for newer unsaved edits on mount, persist while dirty
  const recoveryKey = `boardly.recovery.${menu.id}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(recoveryKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { design?: Design; name?: string; at?: number };
      if (parsed?.design?.slides?.length && parsed.at && Date.now() - parsed.at < 7 * 86_400_000) {
        if (JSON.stringify(parsed.design) !== JSON.stringify(designRef.current)) {
          setRecovery({ design: parsed.design, name: parsed.name || name, at: parsed.at });
        }
      }
    } catch {}
  }, [recoveryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) {
      try { localStorage.removeItem(recoveryKey); } catch {}
      return;
    }
    const t = setTimeout(() => {
      try { localStorage.setItem(recoveryKey, JSON.stringify({ design: designRef.current, name, at: Date.now() })); } catch {}
    }, 1500);
    return () => clearTimeout(t);
  }, [dirty, design, name, recoveryKey]);

  // Autosave cloud draft every 15s while dirty & idle (#24)
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;
  useEffect(() => {
    if (!dirty || moving || saving) return;
    const t = setTimeout(async () => {
      const ok = await saveDraftRef.current();
      if (ok) setAutosavedAt(Date.now());
    }, 15_000);
    return () => clearTimeout(t);
  }, [dirty, moving, saving, design, name]);

  // Copy / Paste across slides & menus (#12)
  const CLIP_KEY = "boardly.clipboard.v1";
  const copySelected = useCallback(() => {
    const list = many.length > 0 ? unitsOf(many).flat() : selected ? whole(selected.id) : [];
    if (!list.length) return;
    try { localStorage.setItem(CLIP_KEY, JSON.stringify(list)); } catch {}
    flash(`Copied ${list.length} item${list.length === 1 ? "" : "s"}`);
  }, [many, selected, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  const pasteClipboard = useCallback(() => {
    try {
      const raw = localStorage.getItem(CLIP_KEY);
      if (!raw) return;
      const items = JSON.parse(raw) as El[];
      if (!Array.isArray(items) || !items.length) return;
      const groupMap = new Map<string, string>();
      const fresh = items.map((el) => {
        const copy = clone(el);
        copy.id = uid();
        copy.x = Math.min(cv.w - 40, Math.max(0, (copy.x ?? 40) + 28));
        copy.y = Math.min(cv.h - 40, Math.max(0, (copy.y ?? 40) + 28));
        if (copy.groupId) {
          if (!groupMap.has(copy.groupId)) groupMap.set(copy.groupId, uid());
          copy.groupId = groupMap.get(copy.groupId);
        }
        return copy;
      });
      change((d) => ({ slides: d.slides.map((s, i) => (i === slideIdx ? { ...s, elements: [...s.elements, ...fresh] } : s)) }), "paste");
      if (fresh.length === 1) setSelectedId(fresh[0].id);
      else pickMany(fresh.map((f) => f.id));
      flash(`Pasted ${fresh.length} item${fresh.length === 1 ? "" : "s"}`);
    } catch {}
  }, [cv.w, cv.h, slideIdx, change, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  // Copy Style / Paste Style (#13)
  const copyStyle = useCallback(() => {
    if (!selected) return;
    const style: Record<string, unknown> = {};
    for (const k of ["fontFamily", "fontSize", "fontWeight", "color", "align", "titleSize", "itemSize", "titleColor", "headerColor", "priceColor", "colWidth", "uppercase", "titleGlow", "titleFont", "panel", "rowLine", "fill", "radius", "opacity", "dim"] as const) {
      if (k in selected && (selected as any)[k] !== undefined) style[k] = clone((selected as any)[k]);
    }
    copiedStyleRef.current = style;
    flash("Style copied (Ctrl+Alt+V to paste)");
  }, [selected, flash]);

  const pasteStyle = useCallback(() => {
    const style = copiedStyleRef.current;
    if (!style) return;
    const targets = many.length > 0 ? unitsOf(many).flat() : selected ? [selected] : [];
    if (!targets.length) return;
    const updated = targets.map((t) => {
      const next: any = { ...t };
      for (const [k, v] of Object.entries(style)) {
        if (k in t || (t.type === "table" || t.type === "menu") && ["titleFont", "panel", "rowLine", "titleGlow"].includes(k)) {
          next[k] = clone(v);
        }
      }
      if (next.type === "table") next.h = tableHeight(next);
      return next as El;
    });
    putEls(updated, "paste-style");
    flash("Style applied");
  }, [many, selected, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  // Group / Ungroup (#15)
  const groupSelected = useCallback(() => {
    const targets = unitsOf(picked).flat().filter((e) => !e.locked);
    if (targets.length < 2) return;
    const gid = uid();
    putEls(targets.map((e) => ({ ...e, groupId: gid })), "group");
    setSelectedId(targets[0].id);
    flash(`Grouped ${targets.length} elements`);
  }, [picked, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  const ungroupSelected = useCallback(() => {
    const targets = many.length > 0 ? unitsOf(many).flat() : selected ? whole(selected.id) : [];
    const grouped = targets.filter((e) => e.groupId);
    if (!grouped.length) return;
    putEls(grouped.map((e) => { const c = { ...e }; delete c.groupId; return c; }), "ungroup");
    flash("Ungrouped");
  }, [many, selected, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  // Equalize all tables/menus on the current slide (#16)
  const equalizeTables = useCallback(() => {
    const src = (selected && (selected.type === "table" || selected.type === "menu") ? selected : slide.elements.find((e) => e.type === "table" || e.type === "menu")) as TableEl | MenuEl | undefined;
    if (!src) return;
    const updated = slide.elements
      .filter((e): e is TableEl | MenuEl => e.type === "table" || e.type === "menu")
      .map((e) => {
        const base: any = {
          ...e,
          fontFamily: src.fontFamily,
          titleSize: src.titleSize,
          itemSize: src.itemSize,
          titleColor: src.titleColor,
          color: src.color,
          priceColor: src.priceColor,
          ...(src.titleFont ? { titleFont: src.titleFont } : {}),
          ...(src.panel ? { panel: clone(src.panel) } : {}),
          ...(src.rowLine ? { rowLine: src.rowLine } : {}),
        };
        if (e.type === "table" && src.type === "table") {
          base.headerColor = src.headerColor;
          base.colWidth = src.colWidth;
          base.uppercase = src.uppercase;
          base.titleGlow = src.titleGlow;
          base.h = tableHeight(base);
        }
        return base as El;
      });
    putEls(updated, "equalize");
    flash(`Matched style across ${updated.length} tables`);
  }, [selected, slide.elements, flash]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag-to-reorder slides (#17)
  const reorderSlide = useCallback((from: number, to: number) => {
    change((d) => {
      const next = [...d.slides];
      const [moved] = next.splice(from, 1);
      if (!moved) return d;
      next.splice(to, 0, moved);
      return { slides: next };
    }, "reorder-slide");
    setSlideIdx(to);
  }, [change]);

  // Find & Replace across all slides (#18)
  const replaceAllText = useCallback((find: string, rep: string, matchCase: boolean): number => {
    const q = find.trim();
    if (!q) return 0;
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(esc, matchCase ? "g" : "gi");
    let count = 0;
    const sub = (s: string) => s.replace(re, () => { count++; return rep; });
    change((d) => ({
      slides: d.slides.map((sl) => ({
        ...sl,
        elements: sl.elements.map((el) => {
          if (el.type === "text") return { ...el, text: sub(el.text) };
          if (el.type === "table") {
            const next: TableEl = {
              ...el,
              title: sub(el.title),
              columns: el.columns.map((c) => ({ ...c, label: sub(c.label), ...(c.group ? { group: sub(c.group) } : {}) })),
              rows: el.rows.map((r) => ({ ...r, name: sub(r.name), ...(r.note ? { note: sub(r.note) } : {}), prices: r.prices.map(sub) })),
            };
            return { ...next, h: tableHeight(next) };
          }
          if (el.type === "menu") {
            return {
              ...el,
              title: sub(el.title),
              items: el.items.map((it) => ({ ...it, name: sub(it.name), price: sub(it.price), ...(it.description ? { description: sub(it.description) } : {}) })),
            };
          }
          return el;
        }),
      })),
    }), "find-replace");
    return count;
  }, [change]);
  useEffect(() => {
    if (opened && !opened.behind) flash(`This is a draft. The TVs still show the menu as it was.${opened.prices ? ` ${opened.prices === 1 ? "1 price" : `${opened.prices} prices`} changed since, and ${opened.prices === 1 ? "is" : "are"} updated here.` : ""}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- upload (images/videos, e.g. exported from Canva) ----------
  async function uploadAsset(file: File): Promise<{ id: string; url: string } | null> {
    const label = file.name.length > 34 ? file.name.slice(0, 31) + "…" : file.name;
    setProgress(`Uploading ${label}…`);
    try {
      const a = await uploadFile(file, menu.orgId, (pct, step) => setProgress(step ? `Converting ${label} for TVs · ${pct}%` : `Uploading ${label} · ${pct}%`), menu.locationId);
      setLibrary((l) => (l ? [{ id: a.id, filename: a.filename, mime: a.mime }, ...l] : l));
      return a;
    } catch (e: any) {
      flash(e.message || `Upload failed (${file.name})`);
      return null;
    } finally { setProgress(""); }
  }

  /** A file already uploaded -> an element on the current slide (a picture keeps its shape; a video fills the slide). */
  async function addUpload(a: { id: string; url: string }, video: { seconds: number } | null) {
    if (video) {
      // on an empty slide the video is the slide: it plays once, and the slide lasts as long as it
      const alone = slide.elements.length === 0;
      addEl({ id: uid(), type: "video", x: 0, y: 0, w: cv.w, h: cv.h, assetId: a.id, fit: "contain", seconds: video.seconds, ...(alone ? { once: true } : null) });
      if (alone) patchSlide({ duration: Math.max(1, Math.min(3600, Math.ceil(video.seconds))) });
    } else {
      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: cv.w, h: cv.h });
        img.src = assetUrl(a.id);
      });
      const k = Math.min(cv.w / dims.w, cv.h / dims.h);
      const w = Math.round(dims.w * k), h = Math.round(dims.h * k);
      addEl({ id: uid(), type: "image", x: Math.round((cv.w - w) / 2), y: Math.round((cv.h - h) / 2), w, h, assetId: a.id, fit: "contain", radius: 0 });
    }
  }

  /** One file -> an element on the current slide. */
  async function upload(file: File) {
    const video = mediaKind(file) === "video" ? await videoInfo(file) : null;
    if (mediaKind(file) === "video" && !video) return flash(cantPlay(file.name));
    const a = await uploadAsset(file);
    if (!a) return;
    if (video && slideIsFull()) return newMediaSlide(a.id, video, true);
    await addUpload(a, video);
    flash("Added to slide");
  }

  /**
   * A full-screen picture or video already fills this slide: a video added to it gets a slide of its own, since
   * stacked full-screen videos can't be seen and TVs can't play several at once.
   */
  const slideIsFull = () => (designRef.current.slides[slideIdx]?.elements ?? []).some((e) => fillsCanvas(e, cv.w, cv.h));
  function newMediaSlide(id: string, video: { seconds: number } | null, full = false) {
    // right after the slide you're on: the next scene
    const at = Math.min(slideIdx + 1, designRef.current.slides.length);
    change((d) => ({ slides: [...d.slides.slice(0, at), mediaSlide(id, video, cv), ...d.slides.slice(at)] }));
    setSlideIdx(at); setSelectedId(null);
    flash(full ? `Added as the next scene (slide ${at + 1}): this slide already has a full-screen video` : `Added as slide ${at + 1}`);
  }

  /** From the Uploads library: onto this slide, or as a new full-screen slide of its own. */
  async function placeUpload(u: Upload, asSlide: boolean) {
    const video = u.mime.startsWith("video/") ? await videoInfo(assetUrl(u.id)) : null;
    if (u.mime.startsWith("video/") && !video) return flash(cantPlay(u.filename));
    const full = !asSlide && !!video && slideIsFull();
    if (!asSlide && !full) { await addUpload({ id: u.id, url: `/api/assets/${u.id}` }, video); return flash("Added to slide"); }
    newMediaSlide(u.id, video, full);
  }

  useEffect(() => {
    if (tab !== "uploads" || library) return;
    api<Upload[]>("GET", `/api/assets?orgId=${menu.orgId}`).then(setLibrary).catch(() => setLibrary([]));
  }, [tab, library, menu.orgId]);

  /**
   * Delete an upload for good. Boardly takes it off every menu that shows it; this menu drops it here too (and from
   * undo, so it can't come back), and keeps the version the server saved, so the next Save isn't seen as a clash.
   */
  async function deleteUpload(u: Upload) {
    setDeleting(true); setDelErr("");
    try {
      const r = await api<{ versions?: Record<string, number> }>("DELETE", `/api/assets/${u.id}`);
      const v = r.versions?.[menu.id];
      const prev = designRef.current, next = withoutFile(prev, u.id);
      // what the server now holds: the same as here when nothing was changed since the last Save
      const same = prev === kept.current.design;
      if (v) { setVersion(v); saved.current = { ...saved.current, design: prev === saved.current.design ? next : withoutFile(saved.current.design, u.id) }; }
      if (next !== prev) {
        designRef.current = next; setDesign(next);
        if (slideIdx >= next.slides.length) setSlideIdx(next.slides.length - 1);
        setSelectedId(null);
      }
      kept.current = { ...kept.current, design: same ? next : withoutFile(kept.current.design, u.id) };
      undo.current = undo.current.map((d) => withoutFile(d, u.id)); redo.current = redo.current.map((d) => withoutFile(d, u.id));
      setDirty(designRef.current !== kept.current.design || name !== kept.current.name);
      setLibrary((l) => l && l.filter((x) => x.id !== u.id));
      setDelFile(null);
      flash(`Deleted “${u.filename}”`);
    } catch (e) {
      setDelErr(e instanceof Error ? e.message : "Couldn't delete it");
    } finally { setDeleting(false); }
  }

  /** Several files (e.g. every page of a Canva download) -> one full-screen slide each. */
  async function importAsSlides(files: File[], background = false) {
    flash(`Importing ${files.length} file${files.length > 1 ? "s" : ""}…`);
    const slides: Slide[] = [];
    for (const f of files) {
      const video = mediaKind(f) === "video" ? await videoInfo(f) : null;
      if (mediaKind(f) === "video" && !video) { flash(cantPlay(f.name)); continue; }
      const a = await uploadAsset(f);
      if (!a) continue;
      const s = mediaSlide(a.id, video, cv);
      // a design to put prices on: it stays put while they're moved about on top
      slides.push(background ? { ...s, elements: s.elements.map((e) => ({ ...e, locked: true })) } : s);
    }
    if (!slides.length) return;
    const at = designRef.current.slides.length;
    change((d) => ({ slides: [...d.slides, ...slides] }));
    setSlideIdx(at); setSelectedId(null);
    if (background) { setTab(register ? "register" : "elements"); flash(register ? `Your design is the background. Now add your items from ${register.provider}.` : "Your design is the background. Now add a price list on top."); }
    else flash(`Added ${slides.length} slide${slides.length > 1 ? "s" : ""}`);
  }

  function handleFiles(list: FileList | File[], asSlides: boolean) {
    const files = Array.from(list).filter((f) => mediaKind(f));
    if (!files.length) return flash(`Use ${MEDIA_NAMES} files`);
    if (asSlides || files.length > 1) importAsSlides(files);
    else upload(files[0]);
  }

  // ---------- stage sizing ----------
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => setFitScale(Math.max(0.1, Math.min((el.clientWidth - 48) / cv.w, (el.clientHeight - 132) / cv.h)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.max(0.5, Math.min(3.5, Math.round((z + delta) * 100) / 100)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("wheel", onWheel); };
    // again when the canvas size changes ("Made for": portrait, several TVs)
  }, [cv.w, cv.h]);

  // ---------- drag / resize ----------
  // the last element tapped with a finger, and when: a second quick tap opens its text, as a mouse's double-click does
  const lastTap = useRef({ id: "", at: 0 });
  const pointAt = (e: { clientX: number; clientY: number }) => { const b = innerRef.current!.getBoundingClientRect(); return { x: (e.clientX - b.left) / scale, y: (e.clientY - b.top) / scale }; };
  /** What a press is meant for: usually what's on top there, `top`. */
  function meant(e: { clientX: number; clientY: number; pointerType?: string }, top: El | null): El | null {
    const p = pointAt(e), away = (b: Box) => Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h));
    // what's picked can be moved from under something bigger
    const mine = slide.elements.find((x) => picked.includes(x.id) && !x.locked && !isBack(x) && away(x) === 0);
    if (mine && top && mine.w * mine.h <= top.w * top.h) return mine;
    // a finger just beside something small means that, not the picture behind it
    if (e.pointerType === "touch" && (!top || top.locked || isBack(top))) {
      const near = slide.elements.filter((x) => !x.locked && !isBack(x)).map((x) => ({ x, d: away(x) })).filter((n) => n.d <= 12 / scale).sort((a, b) => a.d - b.d)[0];
      if (near) return near.x;
    }
    return top;
  }
  /** Pan the zoomed canvas by dragging with Space held or middle mouse button (#11). */
  function startPan(e: React.PointerEvent) {
    const el = stageRef.current;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, sl = el.scrollLeft, st = el.scrollTop, pointer = e.pointerId;
    setPanning(true);
    let raf = 0, lastEv: PointerEvent | null = null;
    const flush = () => {
      raf = 0;
      if (!lastEv) return;
      el.scrollLeft = sl - (lastEv.clientX - sx);
      el.scrollTop = st - (lastEv.clientY - sy);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      lastEv = ev;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setPanning(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
  /** A press on the slide: on something, on the picture behind it, or on nothing. */
  function press(e: React.PointerEvent, top: El | null) {
    if (!e.isPrimary) return; // a second finger
    if (spacePan || e.button === 1) return startPan(e);
    if (e.button > 0) return;
    const el = meant(e, top);
    if (el?.id !== editingId) setEditingId(null);
    const adds = several || e.shiftKey || e.metaKey || e.ctrlKey;
    if (el && !el.locked && (!isBack(el) || selectedId === el.id)) {
      const on = unitsOf(picked).some((u) => u.some((x) => x.id === el.id));
      if (adds || (on && picked.length > 1)) return dragMany(e, el, adds, on);
      return startDrag(e, el, "move");
    }
    pickAround(e, el, adds);
  }
  /** Follow this finger (or the mouse) until it lets go, coalescing pointer moves to animation frames (#5). */
  function follow(e: React.PointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent) => void, onEnd: (dragged: boolean, ev: PointerEvent) => void) {
    e.preventDefault(); e.stopPropagation();
    // preventDefault keeps the focus where it was: leave a field in the panel, so Delete and the arrow keys act on the element
    const active = document.activeElement as HTMLElement | null;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) active.blur();
    const sx = e.clientX, sy = e.clientY, pointer = e.pointerId;
    // a hand always wobbles a little: a tap must not nudge what it picks
    const slack = e.pointerType === "touch" ? 6 : 3;
    let dragged = false, raf = 0, pending: PointerEvent | null = null;
    const flush = () => {
      raf = 0;
      const ev = pending;
      if (!ev) return;
      pending = null;
      onMove((ev.clientX - sx) / scale, (ev.clientY - sy) / scale, ev);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < slack) return;
      dragged = true;
      pending = ev;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (pending) { flush(); }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      setGuides([]); setMarquee(null); setMoving(false);
      onEnd(dragged, ev);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up); // the iPad took the finger over (a system swipe)
  }
  /** From the slide itself: drag a box around things to pick them; a tap picks the picture behind, or nothing. */
  function pickAround(e: React.PointerEvent, back: El | null, adds: boolean) {
    const from = pointAt(e), had = adds ? picked : [];
    let hit: string[] = [];
    if (!adds) setPicked([]);
    follow(e, (dx, dy) => {
      const box = { x: Math.min(from.x, from.x + dx), y: Math.min(from.y, from.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
      hit = slide.elements.filter((x) => !x.locked && !isBack(x) && x.x < box.x + box.w && x.x + x.w > box.x && x.y < box.y + box.h && x.y + x.h > box.y).map((x) => x.id);
      setMarquee(box); pickMany([...had, ...hit]);
    }, (dragged) => { if (!dragged && !adds) setSelectedId(back?.id ?? null); });
  }
  /** The other things on the slide, for lining up with: a section counts as one. */
  const around = (ids: string[]): Box[] => {
    const rest = slide.elements.filter((x) => !ids.includes(x.id) && !isBack(x)), groups = new Map<string, El[]>();
    for (const x of rest) { const k = sectionOf(x) ?? x.id; groups.set(k, [...(groups.get(k) ?? []), x]); }
    return [...groups.values()].map(boundsOf);
  };
  const snapNow = (e: { pointerType: string }, ev: PointerEvent) => {
    const free = ev.ctrlKey || ev.metaKey;
    return { grid: snap.grid && !free ? snap.step : 0, guides: snap.guides && !free, within: (e.pointerType === "touch" ? 10 : 6) / scale, tvW: cv.tvW };
  };
  // one drag is one step of Undo, however long it's held still
  const dragPut = (list: El[]) => { if (lastKey.current?.key === "drag") lastKey.current.t = Date.now(); putEls(list, "drag"); };
  /** Drags what was given together using GPU translate3d (#1), committing once on release. */
  function dragAll(e: React.PointerEvent, all: El[], onTap: (ev: PointerEvent) => void) {
    const o = boundsOf(all), ids = new Set(all.map((x) => x.id)), others = around([...ids]), type = { pointerType: e.pointerType };
    let lastDx = 0, lastDy = 0;
    lastKey.current = null;
    follow(e, (dx, dy, ev) => {
      const to = snapMove({ ...o, x: o.x + dx, y: o.y + dy }, others, cv, snapNow(type, ev));
      lastDx = Math.round(to.x - o.x);
      lastDy = Math.round(to.y - o.y);
      setMoving(true); setGuides(to.guides);
      setDragOffset({ ids, dx: lastDx, dy: lastDy });
    }, (dragged, ev) => {
      setDragOffset(null);
      lastKey.current = null;
      if (dragged && (lastDx || lastDy)) {
        putEls(all.map((q) => ({ ...q, x: Math.round(q.x + lastDx), y: Math.round(q.y + lastDy) })), "drag");
      } else if (!dragged) {
        onTap(ev);
      }
    });
  }
  function dragMany(e: React.PointerEvent, el: El, adds: boolean, on: boolean) {
    // pressing one that isn't picked yet adds it at once, so it comes along when dragged
    const ids = on ? picked : [...picked, el.id];
    if (!on) pickMany(ids);
    dragAll(e, unitsOf(ids).flat().filter((x) => !x.locked), () => { if (on) { if (adds) togglePick(el); else setSelectedId(el.id); } });
  }
  function startDrag(e: React.PointerEvent, el: El, mode: Handle) {
    if (!e.isPrimary) return; // a second finger
    setSelectedId(el.id);
    const mates = matesOf(el), all = [el, ...mates];
    const finger = e.pointerType === "touch";
    if (mode === "move") return dragAll(e, all, (ev) => {
      if (!finger || ev.type !== "pointerup") { lastTap.current.id = ""; return; }
      const twice = lastTap.current.id === el.id && ev.timeStamp - lastTap.current.at < 400;
      lastTap.current = { id: twice ? "" : el.id, at: ev.timeStamp };
      if (twice) enterEdit(el);
    });
    lastTap.current.id = "";
    const o = { x: el.x, y: el.y, w: el.w, h: el.h }, others = around(all.map((x) => x.id)), type = { pointerType: e.pointerType };
    const west = mode.includes("w"), north = mode.includes("n"), wide = west || mode.includes("e"), high = north || mode.includes("s"), MIN = 24;
    lastKey.current = null;
    follow(e, (dx, dy, ev) => {
      const opt = snapNow(type, ev), found: Guide[] = [];
      setMoving(true);
      if (mode.length === 2 && textual(el)) {
        // from a corner, words grow and shrink with their box; the opposite corner stays where it is
        const b = boundsOf(all), ax = west ? b.x + b.w : b.x, ay = north ? b.y + b.h : b.y;
        const vx = (west ? o.x : o.x + o.w) - ax, vy = (north ? o.y : o.y + o.h) - ay;
        const size = (k: number) => Math.max(0.25, Math.min(6, k));
        let k2 = size(((vx + dx) * vx + (vy + dy) * vy) / (vx * vx + vy * vy || 1));
        const box = { x: west ? ax - b.w * k2 : ax, y: north ? ay - b.h * k2 : ay, w: b.w * k2, h: b.h * k2 };
        // its side goes to a line; failing that, its top or bottom
        const sx = snapEdge("x", ax + (west ? -1 : 1) * b.w * k2, box, others, cv, opt);
        const sy = sx.hit ? null : snapEdge("y", ay + (north ? -1 : 1) * b.h * k2, box, others, cv, opt);
        if (sx.hit && Math.abs(sx.at - ax) > MIN) { k2 = size(Math.abs(sx.at - ax) / b.w); found.push(...sx.guides); }
        else if (sy?.hit && Math.abs(sy.at - ay) > MIN) { k2 = size(Math.abs(sy.at - ay) / b.h); found.push(...sy.guides); }
        setGuides(found);
        return dragPut(all.map((x) => {
          const big = x.type === "text" ? { ...x, fontSize: Math.max(8, Math.round(x.fontSize * k2)), w: Math.round(x.w * k2), h: Math.round(x.h * k2) } : resizeSection(x, k2);
          return { ...big, x: Math.round(west ? ax + (x.x + x.w - ax) * k2 - big.w : ax + (x.x - ax) * k2), y: Math.round(north ? ay + (x.y + x.h - ay) * k2 - big.h : ay + (x.y - ay) * k2) };
        }));
      }
      let left = o.x, top = o.y, right = o.x + o.w, bottom = o.y + o.h;
      const now = { x: Math.min(left, left + (west ? dx : 0)), y: Math.min(top, top + (north ? dy : 0)), w: o.w + Math.abs(dx), h: o.h + Math.abs(dy) };
      if (wide) {
        const s = snapEdge("x", (west ? left : right) + dx, high ? now : o, others, cv, opt); found.push(...s.guides);
        if (west) left = Math.min(s.at, right - MIN); else right = Math.max(s.at, left + MIN);
      }
      if (high) {
        const s = snapEdge("y", (north ? top : bottom) + dy, wide ? now : o, others, cv, opt); found.push(...s.guides);
        if (north) top = Math.min(s.at, bottom - MIN); else bottom = Math.max(s.at, top + MIN);
      }
      setGuides(found);
      const w = right - left, h = bottom - top;
      if (el.type === "table") {
        // the sides make it wider; the top and bottom space its lines
        const t = wide ? { ...el, w: Math.round(Math.max(w, el.columns.length * el.colWidth + el.itemSize * 3)) } : spaceRows(el, h);
        const x = Math.round(west ? o.x + o.w - t.w : o.x);
        return dragPut([{ ...t, x, y: Math.round(north ? o.y + o.h - t.h : o.y) },
          // the parts above and below it stay as wide
          ...(wide ? mates.filter((m) => m.x === o.x && m.w === o.w).map((m) => ({ ...m, x, w: t.w })) : [])]);
      }
      dragPut([{ ...el, x: Math.round(left), y: Math.round(top), w: Math.round(w), h: Math.round(h) }]);
    }, () => { lastKey.current = null; });
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") { setPreview(false); setEditingId(null); setCtxMenu(null); setFindOpen(false); if (many.length) setPicked([]); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom((z) => Math.min(3.5, Math.round((z + 0.25) * 100) / 100)); return; }
      if (mod && e.key === "-") { e.preventDefault(); setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100)); return; }
      if (mod && e.key === "0") { e.preventDefault(); setZoom(1); return; }
      if (typing) return;
      if (e.code === "Space" && !e.repeat) { e.preventDefault(); setSpacePan(true); return; }
      if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); setFindOpen(true); return; }
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); pickMany(slide.elements.filter((x) => !isBack(x)).map((x) => x.id)); return; }
      if (mod && e.altKey && e.key.toLowerCase() === "c") { e.preventDefault(); copyStyle(); return; }
      if (mod && e.altKey && e.key.toLowerCase() === "v") { e.preventDefault(); pasteStyle(); return; }
      if (mod && !e.altKey && e.key.toLowerCase() === "c") { e.preventDefault(); copySelected(); return; }
      if (mod && !e.altKey && e.key.toLowerCase() === "v") { e.preventDefault(); pasteClipboard(); return; }
      if (mod && e.key.toLowerCase() === "g") { e.preventDefault(); if (e.shiftKey) ungroupSelected(); else groupSelected(); return; }
      const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const)[e.key as "ArrowLeft"];
      if (many.length) {
        if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateMany(); }
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeMany(); }
        else if (arrow) { e.preventDefault(); nudge(arrow[0], arrow[1], e.shiftKey); }
        return;
      }
      if (mod && e.key.toLowerCase() === "d" && selectedId) { e.preventDefault(); duplicateEl(selectedId); return; }
      if (!selectedId) return;
      if (e.key === "Enter") { const t2 = slide.elements.find((x) => x.id === selectedId); if (t2 && textual(t2)) { e.preventDefault(); setEditingId(t2.id); return; } }
      if (slide.elements.find((x) => x.id === selectedId)?.locked) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeEl(selectedId); return; }
      if (arrow) { e.preventDefault(); nudge(arrow[0], arrow[1], e.shiftKey); }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === "Space") setSpacePan(false); };
    const onBlur = () => setSpacePan(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  });

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { if (!leaving.current) e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // ---------- element factories ----------
  const addText = (preset: "heading" | "sub" | "body" = "heading") => {
    const p = { heading: { text: "Add a heading", fontSize: 96, fontWeight: 900 as const }, sub: { text: "Add a subheading", fontSize: 60, fontWeight: 700 as const }, body: { text: "Add a little bit of body text", fontSize: 36, fontWeight: 400 as const } }[preset];
    addEl({ id: uid(), type: "text", x: 200, y: 200, w: 900, h: Math.round(p.fontSize * 1.3), ...p, fontFamily: FONTS[0].value, color: "#ffffff", align: "left" });
  };
  const addShape = () => addEl({ id: uid(), type: "shape", x: 300, y: 300, w: 600, h: 300, fill: "#e8590c", radius: 0, opacity: 1 });
  const addMenu = () => addEl({
    id: uid(), type: "menu", x: 120, y: 160, w: 800, h: 700, title: "Section title", fontFamily: FONTS[0].value,
    titleSize: 56, itemSize: 38, titleColor: "#ffd166", color: "#ffffff", priceColor: "#ffd166",
    items: [{ name: "Item name", price: "$0.00", description: "" }, { name: "Another item", price: "$0.00" }],
  });

  const addTable = () => {
    const base = {
      title: "Hot drinks", columns: [{ label: "12 oz" }, { label: "16 oz" }],
      rows: [{ name: "Drip coffee", prices: ["4", "5"] }, { name: "Latte", prices: ["6", "7"] }, { name: "Mocha", prices: ["6.5", "7.5"] }],
      titleSize: 32, itemSize: 26,
    };
    addEl({
      id: uid(), type: "table", x: 120, y: 160, w: 700, h: tableHeight(base), ...base, colWidth: 90, uppercase: false,
      fontFamily: FONTS[0].value, titleColor: "#ffd166", titleGlow: "", headerColor: "#c0c5ce", color: "#ffffff", priceColor: "#ffffff",
    });
  };


  const addHtml = () => addEl({
    id: uid(), type: "html", x: 0, y: 0, w: cv.w, h: cv.h,
    prices: [{ id: "p1", category: "Coffee", name: "Latte", size: "12 oz", price: "4.50" }, { id: "p2", category: "Coffee", name: "Latte", size: "16 oz", price: "5.25" }],
    html: `<style>
  .board { height: 100%; display: grid; place-content: center; gap: 24px; background: radial-gradient(circle at 30% 20%, #2b4d33, #0d1a12); color: #f4f1e6; font-family: Georgia, serif; text-align: center; }
  h1 { font-size: 120px; margin: 0; letter-spacing: .04em; }
  .row { font: 600 56px Helvetica, Arial, sans-serif; display: flex; gap: 60px; justify-content: center; }
  .row b { color: #e9c46a; }
</style>
<div class="board">
  <h1>Latte</h1>
  <div class="row"><span>12 oz <b>{{price:p1}}</b></span><span>16 oz <b>{{price:p2}}</b></span></div>
</div>`,
  } as HtmlEl);

  const enterEdit = (el: El) => { if (textual(el)) { setSelectedId(el.id); setEditingId(el.id); } };
  const videoEditing = videoEditId ? (slide.elements.find((e): e is VideoEl => e.id === videoEditId && e.type === "video") ?? null) : null;
  const patchSel = (p: Record<string, unknown>, k?: string) => selected && patchEl(selected.id, p, k ?? `f:${selected.id}:${Object.keys(p)[0]}`);
  // table edits re-fit the element's height to its content
  const commitTable = (t: TableEl) => (p: Partial<TableEl>, key: string) => patchEl(t.id, { ...p, h: tableHeight({ ...t, ...p }) }, key);
  const commitAny = (id: string) => (p: Record<string, unknown>, key: string) => patchEl(id, p, key);
  const leaveEdit = (e: React.FocusEvent) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.("[data-tb]")) setEditingId(null); };

  return (
    <div className={`editor${drawerOpen ? "" : " drawer-closed"}${panelOpen ? "" : " panel-closed"}`}>
      <div className="bar">
        <div className="bar-pill">
          <Link href={back.href} className="btn secondary sm" aria-label={`Back to ${back.label}`} onClick={(e) => { if (dirty && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setAsksLeave(true); } }}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
            <span className="back-label">{back.label}</span>
          </Link>
          <span className="sep" />
          <input className="title" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} aria-label="Menu name" />
          <span className="scope">Slide {slideIdx + 1} / {design.slides.length}{scopeLabel ? ` · ${scopeLabel}` : ""}</span>
          {draft && <button className="pill warn draft-pill" onClick={() => setAboutDraft(true)} title="The TVs still show the menu as it was">Draft</button>}
          <span className="sep" />
          <button className="icon" onClick={doUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
          </button>
          <button className="icon" onClick={doRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 14 5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></svg>
          </button>
        </div>
        <span className="sp" />
        <div className="bar-pill">
          <button className="secondary sm" onClick={fitAll} title="Fix line breaks, match table heights and bring anything that runs off a slide back onto it. Long names and notes are always squeezed to fit on the TV.">Fit</button>
          <button className="secondary sm" onClick={() => { setTab("looks"); setDrawerOpen(true); }} title="Copy another menu's style (background art, colours, fonts, shines) onto this one">Style</button>
          <button className="secondary sm" onClick={() => setPreview(slideIdx)} title="Play the menu as TVs show it, from this slide">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden><path d="M7 4v16l13-8z" /></svg>
            Preview
          </button>
          <button className={panelOpen ? "secondary sm on" : "secondary sm"} onClick={() => setPanelOpen((o) => !o)} title="Show or hide the right properties panel" aria-pressed={panelOpen}>Panel</button>
          {(dirty || draft) && (
            <button className="secondary sm" onClick={() => setAsksRevert(true)} disabled={saving} title="Discard all unsaved edits and draft changes, restoring what TVs currently show">Revert</button>
          )}
          {autosavedAt && !dirty && <span className="muted" style={{ fontSize: 11.5, padding: "0 4px" }} title="Draft automatically saved">Autosaved</span>}
          <button className="secondary sm" onClick={saveDraft} disabled={saving || !dirty} title="Keep your work without changing the TVs">Draft</button>
          <button className="primary sm" onClick={() => save()} disabled={saving || (!dirty && !draft)} title={draft ? "Show this on the TVs" : undefined}>{saving ? "Saving…" : draft ? "Publish" : dirty ? "Save" : "Saved"}</button>
        </div>
      </div>

      {asksRevert && (
        <Modal open onClose={() => setAsksRevert(false)} title="Revert to the live menu?" width={460}
          footer={<>
            <button type="button" className="secondary" onClick={() => setAsksRevert(false)}>Keep editing</button>
            <span className="sp" />
            <button type="button" className="danger" onClick={revertToLive}>Revert to live</button>
          </>}>
          <p className="dialog-lead" style={{ margin: 0 }}>
            This discards {draft ? "your draft and " : ""}all unsaved changes in the editor and restores the exact version currently showing on your TVs. (You can still press Undo if you change your mind.)
          </p>
        </Modal>
      )}

      {asksLeave && (
        <Modal open onClose={() => setAsksLeave(false)} title="Your changes aren't saved" width={460}
          footer={<>
            <button type="button" className="secondary" onClick={() => router.push(back.href)}>Leave without saving</button>
            <span className="sp" />
            <button type="button" className="primary" disabled={saving} onClick={async () => { if (await saveDraft()) router.push(back.href); else setAsksLeave(false); }}>Save as a draft</button>
          </>}>
          <p className="dialog-lead" style={{ margin: 0 }}>A draft keeps them for later. The TVs don&apos;t change until you publish it.</p>
        </Modal>
      )}
      {aboutDraft && draft && (
        <Modal open onClose={() => setAboutDraft(false)} title={draft.behind ? "The live menu has changed since this draft" : "This is a draft"} width={480}
          footer={<>
            <button type="button" className="secondary" onClick={() => { if (confirm("Discard this draft? The menu stays as it is on the TVs.")) discardDraft(); }}>Discard draft</button>
            <span className="sp" />
            <button type="button" className="primary" onClick={() => setAboutDraft(false)}>Keep editing</button>
          </>}>
          <p className="dialog-lead">{draft.behind ? "Someone changed the menu on the TVs after this draft was started. Publishing the draft replaces those changes with what you see here." : "The TVs still show the menu as it was. They change when you press Publish."}</p>
          <p className="dialog-lead" style={{ margin: 0 }}>Saved by {draft.by} {new Date(draft.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.{draft.prices > 0 && ` ${draft.prices === 1 ? "1 price that changed since is" : `${draft.prices} prices that changed since are`} updated here.`}</p>
        </Modal>
      )}

      {asking && share && (
        <Modal open onClose={() => setAsking(false)} title="Where should this change show?">
          <p className="dialog-lead">This menu is shared: TVs at {share.others} other store{share.others === 1 ? "" : "s"} show it too.</p>
          <div className="where">
            <button type="button" onClick={() => save("store")}><b>Only at {share.name}</b><span>It gets its own copy of this menu. Other stores don&apos;t change.</span></button>
            <button type="button" onClick={() => save("all")}><b>At all {share.others + 1} stores</b><span>Every TV showing this menu changes.</span></button>
          </div>
        </Modal>
      )}

      {/* tool rail + collapsible drawer */}
      <div className="rail">
        {([["assistant", "AI", "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"], ["looks", "Looks", "M12 3a9 9 0 0 0 0 18c1.1 0 1.7-.8 1.7-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1.1 0-.9.7-1.6 1.6-1.6H16.5A4.5 4.5 0 0 0 21 11c0-4.4-4-8-9-8zM7 12.5h.01M9.5 8h.01M14.5 8h.01M17 12h.01"], ["elements", "Add", "M12 5v14M5 12h14"], ...(register ? [["register", register.provider, "M4 9l1.2-4h13.6L20 9M4 9v10h16V9M4 9h16M9 19v-5h6v5"] as const] : []), ["uploads", "Uploads", "M12 16V4M7 9l5-5 5 5M4 20h16"], ["canva", "Canva", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12a3.5 3.5 0 0 1 6.2-2.2M15.5 12a3.5 3.5 0 0 1-6.2 2.2"]] as const).map(([k, label, d]) => (
          <button key={k} className={drawerOpen && tab === k ? "on" : ""} onClick={() => openTab(k)} aria-pressed={drawerOpen && tab === k}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
            {label}
          </button>
        ))}
      </div>
      <div className="drawer" hidden={!drawerOpen}>
        {/* kept mounted while other tabs are open, so the chat and a running request survive a tab switch */}
        <div hidden={tab !== "assistant"} style={{ height: "100%" }}>
          <Assistant menuId={menu.id} service={ai} setup={aiSetup} getDesign={() => designRef.current}
            tones={tone && { [slide.id]: tone }} store={reg.data?.store.id ?? register?.store} apply={(d) => {
              change(() => withIds(d));
              setSelectedId(null); setEditingId(null);
              setSlideIdx((i) => Math.min(i, d.slides.length - 1));
              flash("Assistant's changes applied — Undo to take them back");
            }} />
        </div>
        {tab === "looks" && (<>
          <SyncStyle menuId={menu.id} orgId={menu.orgId} onSync={(source, from) => {
            change((d) => syncStyle(d, source));
            flash(`Style synced from “${from}” — Undo to go back, Save to keep it`);
          }} />
          <Looks slide={slide} cv={cv} onPick={(l) => {
            change((d) => applyLook(d, l));
            flash(`“${l.name}” applied to every slide — Undo to go back`);
          }} />
        </>)}
        {tab === "register" && register && (
          <RegisterTab provider={register.provider} reg={reg} design={design} at={Math.min(slideIdx, design.slides.length - 1)} cv={cv} onAdd={(els) => {
            const put = addSection(designRef.current, slideIdx, els);
            change(() => put.design);
            setSlideIdx(put.slide); setSelectedId(put.id); setEditingId(null);
            flash(put.how === "slide" ? `This slide has no room left, so it's on a new one, slide ${put.slide + 1}` : put.how === "smaller" ? "Added a little smaller, to fit the free space. Drag a corner to resize it." : "Added. Drag it where you want it; a corner makes it bigger or smaller.");
          }} />
        )}
        {tab === "elements" && (
          <>
            <h3>Menu items</h3>
            {register && (
              <button className="tile pic" onClick={() => setTab("register")}>
                <i className="tp tp-reg" aria-hidden><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6" /></svg></i>
                <span className="tt"><b>From {register.provider}</b><small>Your own items. Their prices stay up to date.</small></span>
              </button>
            )}
            <button className="tile pic" onClick={addMenu}>
              <i className="tp" aria-hidden><em>Croissant<u>4.50</u></em><em>Muffin<u>3.75</u></em><em>Bagel<u>3.25</u></em></i>
              <span className="tt"><b>Price list</b><small>One price for each item. You type them in.</small></span>
            </button>
            <button className="tile pic" onClick={addTable}>
              <i className="tp" aria-hidden><em className="h"><u>12oz</u><u>16oz</u></em><em>Latte<u>6</u><u>7</u></em><em>Mocha<u>6.5</u><u>7.5</u></em></i>
              <span className="tt"><b>Price list with sizes</b><small>A price for each size. You type them in.</small></span>
            </button>
            <h3>Text</h3>
            <button className="tile" onClick={() => addText("heading")}><b style={{ fontSize: 22 }}>Heading</b></button>
            <button className="tile" onClick={() => addText("sub")}><b style={{ fontSize: 16 }}>Subheading</b></button>
            <button className="tile" onClick={() => addText("body")}>Small text</button>
            <h3>Pictures and shapes</h3>
            <div className="tiles3">
              <button className="tile shape" onClick={() => setTab("uploads")}><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 5M15.5 9h.01" /></svg><small>Picture or video</small></button>
              <button className="tile shape" onClick={addShape}><i style={{ borderRadius: 2 }} aria-hidden /><small>Box</small></button>
              <button className="tile shape" onClick={() => addEl({ id: uid(), type: "shape", x: 300, y: 300, w: 600, h: 300, fill: "#e8590c", radius: 60, opacity: 1 })}><i style={{ borderRadius: 9 }} aria-hidden /><small>Round box</small></button>
            </div>
            <details className="grp add-more">
              <summary><b>For designers</b></summary>
              <div><button className="tile" onClick={addHtml}><b>Custom design (HTML)</b><span>Write or paste your own code</span></button></div>
            </details>
          </>
        )}
        {tab === "uploads" && (
          <>
            <h3>Uploads</h3>
            <button className="tile accent" onClick={() => fileRef.current?.click()} disabled={!!progress}>
              <b>{progress ? progress : "⬆ Upload image or video"}</b><span>{MEDIA_NAMES} · up to {MAX_UPLOAD / 1048576} MB</span></button>
            <p className="hint">Or drag files onto the slide. Uploads are kept below for every menu.</p>
            <div className="lib-head">
              <h3>Your files</h3>
              {filesHref && <a className="lib-manage" href={filesHref} target="_blank" rel="noreferrer" onClick={(e) => {
                // the Home Screen app has no tabs: it goes there in the same window
                if (!isInstalled()) return;
                e.preventDefault();
                if (!dirty || confirm("Leave without saving this menu?")) { leaving.current = true; window.location.href = filesHref; }
              }}>Manage</a>}
            </div>
            {library && library.length > 0 && (
              <div className="seg lib-seg" role="group" aria-label="Show">
                {([["all", "All"], ["image", "Pictures"], ["video", "Videos"]] as const).map(([k, l]) => (
                  <button key={k} type="button" className={libKind === k ? "on" : ""} onClick={() => setLibKind(k)}>{l}</button>
                ))}
              </div>
            )}
            {library === null ? <div className="lib">{[0, 1, 2, 3].map((i) => <div key={i} className="lib-card"><span className="mthumb"><span className="mthumb-wait" /></span></div>)}</div>
              : library.length === 0 ? <p className="hint">Nothing uploaded yet. Upload a picture or video and it stays here for every menu.</p> : (
              <div className="lib">
                {library.filter((u) => libKind === "all" || u.mime.startsWith(libKind)).map((u) => (
                  <div key={u.id} className="lib-card">
                    <button type="button" className="lib-pic" onClick={() => placeUpload(u, false)} title={`Add “${u.filename}” to this slide`}>
                      <MediaThumb id={u.id} mime={u.mime} />
                      <span className="lib-hover" aria-hidden>Add to slide</span>
                    </button>
                    <button type="button" className="lib-newslide" onClick={() => placeUpload(u, true)} title="Add as a new slide" aria-label={`Add “${u.filename}” as a new slide`}>
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 9v6M9 12h6" /></svg>
                    </button>
                    {u.canDelete && (
                      <button type="button" className="lib-del" onClick={() => { setDelErr(""); setDelFile(u); }} title="Delete" aria-label={`Delete “${u.filename}”`}>
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
                      </button>
                    )}
                    <span className="lib-name" title={u.filename}>{u.filename.replace(/\.[^.]+$/, "")}</span>
                  </div>
                ))}
              </div>
            )}
            {library && library.length > 0 && <p className="hint">Click to add to this slide; <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" style={{ verticalAlign: "-2px" }} aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 9v6M9 12h6" /></svg> makes it a slide of its own.</p>}
          </>
        )}
        {tab === "canva" && (
          <CanvaTab cv={cv} provider={register?.provider ?? null} stores={importStores} busy={progress} onFiles={(files, background) => importAsSlides(files, background)} />
        )}
        <input ref={fileRef} type="file" hidden accept={MEDIA_ACCEPT}
          onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files, false); e.target.value = ""; }} />
      </div>

      {/* canvas */}
      <div className={`stage${dropping ? " drop" : ""}`} ref={stageRef}
        style={{ cursor: panning ? "grabbing" : spacePan ? "grab" : undefined }}
        onPointerDown={(e) => {
          if (spacePan || e.button === 1) return startPan(e);
          const t = e.target as HTMLElement;
          if (t === e.currentTarget && e.pointerType === "mouse") press(e, null);
          else if (!t.closest("[data-el]") && !t.closest("[data-tb]")) { setSelectedId(null); setEditingId(null); }
        }}
        onContextMenu={(e) => {
          const t = e.target as HTMLElement;
          if (t.closest("[data-tb]") || editing) return;
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY, elId: null });
        }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => { e.preventDefault(); setDropping(false); if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files, false); }}>
        {recovery && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", marginBottom: 10, borderRadius: 10, background: "var(--surface)", border: "1px solid var(--brand, #006aff)", boxShadow: "0 4px 16px rgba(0,0,0,0.14)", fontSize: 13 }}>
            <span>Recovered unsaved edits from {new Date(recovery.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.</span>
            <button type="button" className="primary sm" onClick={() => {
              change(() => withIds(recovery.design), "recover");
              setName(recovery.name);
              setSlideIdx((i) => Math.min(i, recovery.design.slides.length - 1));
              setRecovery(null);
              flash("Restored recovered edits");
            }}>Restore</button>
            <button type="button" className="secondary sm" onClick={() => {
              try { localStorage.removeItem(recoveryKey); } catch {}
              setRecovery(null);
            }}>Dismiss</button>
          </div>
        )}
        {(() => {
          // a slide that is only one big picture: its words and prices are pixels, so offer to rebuild it
          const pic = slide.elements.length === 1 && slide.elements[0].type === "image" ? slide.elements[0] : null;
          if (!pic || !importStores.length || (pic.w < cv.w * 0.6 && pic.h < cv.h * 0.6)) return null;
          if (pic.locked) return null;
          return <RebuildNote assetId={pic.assetId} stores={importStores} provider={register?.provider ?? null}
            onOnTop={() => { patchEl(pic.id, { locked: true, x: 0, y: 0, w: cv.w, h: cv.h }); setSelectedId(null); setTab(register ? "register" : "elements"); }} />;
        })()}
        <div className="stage-inner" ref={innerRef}>
          {/* keyed by the last transition shown, so picking one replays it (and nothing restarts when it ends) */}
          <div key={demoSeq.current} className={demo ? `tr-layer tr-in tr-${demo.style}` : undefined}
            style={demo ? ({ "--tr": `${demo.seconds}s` } as React.CSSProperties) : undefined}>
          <SlideView slide={slide} scale={scale} hideId={editing?.id} effects canvas={cv} dragOffset={dragOffset}>
            {/* where one TV ends and the next begins, on a menu spread over several TVs */}
            {Array.from({ length: cv.across - 1 }, (_, i) => (
              <div key={`tv-${i}`} className="tv-seam" style={{ left: (i + 1) * cv.tvW, borderLeftWidth: 2 / scale }} />
            ))}
            {/* the slide itself: drag here to pick what's inside the box you draw */}
            <div data-el style={{ position: "absolute", inset: 0 }} onPointerDown={(e) => press(e, null)} />
            {slide.elements.map((el) => el.id === editing?.id ? null : (
              <div key={el.id} data-el style={{
                position: "absolute", left: el.x, top: el.y, width: el.w, height: el.h,
                cursor: panning ? "grabbing" : spacePan ? "grab" : el.locked || (isBack(el) && selectedId !== el.id) ? "default" : "move",
                transform: dragOffset && dragOffset.ids.has(el.id) ? `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)` : undefined,
              }}
                onPointerDown={(e) => press(e, el)}
                onDoubleClick={(e) => { const it = meant(e, el); if (it && !several) enterEdit(it); }}
                onContextMenu={(e) => {
                  e.preventDefault(); e.stopPropagation();
                  const it = meant(e, el);
                  if (it && !picked.includes(it.id)) setSelectedId(it.id);
                  setCtxMenu({ x: e.clientX, y: e.clientY, elId: it?.id ?? null });
                }} />
            ))}
            {editing && (
              <div data-el onPointerDown={(e) => e.stopPropagation()}
                style={{ position: "absolute", left: editing.x, top: editing.y, width: editing.w, height: editing.h }}>
                {editing.type === "text" && <EditableText el={editing} commit={commitAny(editing.id)} onBlur={leaveEdit} />}
                {editing.type === "table" && <EditableTable el={editing} commit={commitTable(editing)} />}
                {editing.type === "menu" && <EditableMenu el={editing} commit={commitAny(editing.id)} />}
              </div>
            )}
            {many.length > 0 && unitsOf(many).map((u) => {
              const b = boundsOf(u);
              const shift = dragOffset && u.some((x) => dragOffset.ids.has(x.id)) ? `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)` : undefined;
              return <div key={u[0].id} style={{ position: "absolute", left: b.x, top: b.y, width: b.w, height: b.h, outline: `${2 / scale}px solid #006aff`, pointerEvents: "none", transform: shift }} />;
            })}
            {selected && (
              <div style={{
                position: "absolute", left: selected.x, top: selected.y, width: selected.w, height: selected.h,
                outline: `${2 / scale}px solid #006aff`, pointerEvents: "none",
                transform: dragOffset && dragOffset.ids.has(selected.id) ? `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)` : undefined,
              }}>
                {!editing && !selected.locked && HANDLES.map((hd) => {
                  // for a finger: a bigger area around each dot, pushed outwards so small elements can still be moved
                  if (touch) {
                    if (!fingerHandles(selected.w * scale, selected.h * scale).includes(hd.h)) return null;
                    const s = 40 / scale, dot = 18 / scale, out = 8 / scale;
                    return (
                      <div key={hd.h} data-el onPointerDown={(e) => startDrag(e, selected, hd.h)}
                        style={{ position: "absolute", left: `calc(${hd.x * 100}% + ${(hd.x * 2 - 1) * out - s / 2}px)`, top: `calc(${hd.y * 100}% + ${(hd.y * 2 - 1) * out - s / 2}px)`,
                          width: s, height: s, display: "grid", placeItems: "center", pointerEvents: "auto" }}>
                        <i style={{ width: dot, height: dot, background: "#fff", border: `${2 / scale}px solid #006aff`, borderRadius: "50%", boxSizing: "border-box",
                          transform: `translate(${(1 - hd.x * 2) * out}px, ${(1 - hd.y * 2) * out}px)` }} />
                      </div>
                    );
                  }
                  const s = 14 / scale;
                  return (
                    <div key={hd.h} data-el onPointerDown={(e) => startDrag(e, selected, hd.h)}
                      style={{ position: "absolute", left: `calc(${hd.x * 100}% - ${s / 2}px)`, top: `calc(${hd.y * 100}% - ${s / 2}px)`, width: s, height: s,
                        background: "#fff", border: `${2 / scale}px solid #006aff`, borderRadius: "50%", cursor: hd.cursor, pointerEvents: "auto" }} />
                  );
                })}
              </div>
            )}
          </SlideView>
          </div>
          <SnapLines cv={cv} scale={scale} step={snap.grid ? snap.step : 0} guides={guides} marquee={marquee} />
          {bezels && <BezelOverlay cv={cv} scale={scale} across={design.screen?.across ?? 1} />}
          {many.length > 0 && !moving && !marquee && (() => {
            const b = boundsOf(unitsOf(many).flat());
            return (
              <div className="fbar" data-tb style={{ left: Math.max(0, Math.min(b.x * scale, cv.w * scale - (touch ? 462 : 362))), top: touch ? Math.max(-62, b.y * scale - 62) : b.y * scale - 54 }} onPointerDown={(e) => e.stopPropagation()}>
                <AlignButtons count={unitsOf(many).length} onAlign={align} />
                <span className="sepv" />
                <button onClick={groupSelected} title="Group (Ctrl+G)" aria-label="Group">⊞</button>
                <button onClick={duplicateMany} title="Duplicate (Ctrl+D)" aria-label="Duplicate">⧉</button>
                <button onClick={removeMany} title="Delete" aria-label="Delete">🗑</button>
              </div>
            );
          })()}
          {selected && !moving && (
            <FloatingBar el={selected} cv={cv} scale={scale} touch={touch} editing={!!editing} patch={patchSel} onVideo={() => setVideoEditId(selected.id)}
              onEdit={() => enterEdit(selected)} onDone={() => setEditingId(null)}
              onDuplicate={() => duplicateEl(selected.id)} onDelete={() => removeEl(selected.id)} onFront={() => reorder(selected.id, "front")} />
          )}
          {!selected && slide.elements.length === 0 && (
            <div className="empty-hint">Add something from the left, or drop an image here</div>
          )}
        </div>
        <StageTools snap={snap} onSnap={setSnap} several={several} onSeveral={(on) => { setSeveral(on); setEditingId(null); if (!on && many.length) setPicked([]); }} />
        <EditorPowerBar
          orgId={menu.orgId}
          slide={slide}
          screen={design.screen}
          liveDesign={saved.current.design}
          currentDesign={design}
          selected={selected}
          moving={moving}
          zoom={zoom}
          onZoom={setZoom}
          bezels={bezels}
          onBezels={setBezels}
          onSelect={(id) => { setSelectedId(id); setEditingId(null); }}
          onReorder={reorder}
          onToggleLock={(id) => {
            const target = slide.elements.find((x) => x.id === id);
            if (target) patchEl(id, { locked: !target.locked });
          }}
          onReflow={(id, replacement) => {
            change((d) => ({
              slides: d.slides.map((s, i) => i !== slideIdx ? s : {
                ...s,
                elements: s.elements.flatMap((e) => (e.id === id ? replacement : [e])),
              }),
            }), "reflow");
            flash(replacement.length > 1 ? "Split into 2 balanced columns" : "Auto-reflowed to fit TV");
          }}
          onInsertElement={(raw) => {
            const copy = { ...clone(raw), id: uid(), x: Math.min(cv.w - 200, (raw.x ?? 80) + 24), y: Math.min(cv.h - 120, (raw.y ?? 80) + 24) };
            change((d) => ({ slides: d.slides.map((s, i) => i !== slideIdx ? s : { ...s, elements: [...s.elements, copy] }) }), "lib-insert");
            setSelectedId(copy.id);
          }}
          onApplyColor={(hex) => {
            if (!selected) return;
            if (selected.type === "shape") patchEl(selected.id, { fill: hex });
            else if (selected.type === "text") patchEl(selected.id, { color: hex });
            else if (selected.type === "table" || selected.type === "menu") patchEl(selected.id, { titleColor: hex });
          }}
          onEqualizeTables={equalizeTables}
          findOpen={findOpen}
          onFindOpen={setFindOpen}
          onReplaceAll={replaceAllText}
        />
      </div>

      {ctxMenu && (() => {
        const target = ctxMenu.elId ? slide.elements.find((x) => x.id === ctxMenu.elId) ?? selected : selected;
        const hasTarget = many.length > 0 || !!target;
        const targets = many.length > 0 ? unitsOf(many).flat() : target ? whole(target.id) : [];
        let hasClip = false;
        try { hasClip = !!localStorage.getItem(CLIP_KEY); } catch {}
        return (
          <CanvasContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            hasTarget={hasTarget}
            canPaste={hasClip}
            canPasteStyle={!!copiedStyleRef.current}
            canGroup={many.length > 1}
            canUngroup={targets.some((t) => !!t.groupId)}
            isLocked={!!target?.locked}
            onClose={() => setCtxMenu(null)}
            onCopy={copySelected}
            onPaste={pasteClipboard}
            onDuplicate={() => (many.length > 0 ? duplicateMany() : target && duplicateEl(target.id))}
            onCopyStyle={copyStyle}
            onPasteStyle={pasteStyle}
            onGroup={groupSelected}
            onUngroup={ungroupSelected}
            onToggleLock={() => target && patchEl(target.id, { locked: !target.locked || undefined })}
            onFront={() => target && reorder(target.id, "front")}
            onBack={() => target && reorder(target.id, "back")}
            onDelete={() => (many.length > 0 ? removeMany() : target && removeEl(target.id))}
          />
        );
      })()}

      {/* slides strip */}
      <div className="slides">
        {frozenSlidesRef.current.map((s, i) => (
          <SlideThumb
            key={s.id}
            slide={s}
            index={i}
            selected={i === slideIdx}
            cv={cv}
            onSelect={(idx) => { setSlideIdx(idx); setSelectedId(null); }}
            onReorder={reorderSlide}
          />
        ))}
        <button className="addslide" onClick={addSlide} aria-label="Add slide">+</button>
      </div>

      {/* properties */}
      <div className="panel" hidden={!panelOpen}>
        {many.length > 0 ? (
          <>
            <h3>{unitsOf(many).length} selected</h3>
            <p className="hint">Drag any of them to move them all. {several ? "Tap one again to leave it out." : "Shift-click adds or leaves one out."}</p>
            <div className="arrange"><label>Line them up</label><div><AlignButtons count={unitsOf(many).length} onAlign={align} /></div></div>
            <div className="arrange"><label>Move a little</label><div><Nudge onNudge={nudge} /></div></div>
            <div className="btnrow"><button onClick={groupSelected}>Group</button><button onClick={duplicateMany}>Duplicate</button><button onClick={removeMany}>Delete</button><button onClick={() => { setPicked([]); setSeveral(false); }}>Done</button></div>
          </>
        ) : selected ? (
          <ElementPanel onAlign={align} onNudge={nudge} el={selected} cv={cv} design={design} at={Math.min(slideIdx, design.slides.length - 1)} tone={tone} register={register?.provider ?? null} reg={reg}
            onDesign={(s) => putEls([selected, ...matesOf(selected)].flatMap((e) => (e.type === "table" || e.type === "menu" ? [restyleSection(designRef.current, slideIdx, e, s, tone)] : [])))} patch={(p, k) => patchEl(selected.id, p, k ?? `f:${selected.id}:${Object.keys(p)[0]}`)}
            onDelete={() => removeEl(selected.id)} onDuplicate={() => duplicateEl(selected.id)}
            onFront={() => reorder(selected.id, "front")} onBack={() => reorder(selected.id, "back")}
            onReplace={() => fileRef.current?.click()} onVideo={() => setVideoEditId(selected.id)} />
        ) : (
          <>
            <div className="panel-head">
              <b>Design</b>
              <span className="muted" style={{ marginLeft: "auto", marginRight: 8 }}>{Math.round(zoom * 100)}%</span>
              <button type="button" className="icon" onClick={() => setPanelOpen(false)} aria-label="Hide panel" title="Hide panel" style={{ width: 24, height: 24, padding: 0 }}>×</button>
            </div>
            <div className="panel-empty">
              <div className="panel-empty-ic" aria-hidden>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 3" /></svg>
              </div>
              <b>No element selected</b>
              <p className="hint" style={{ margin: 0 }}>Click any block on the canvas to edit its font, colors, or badges.</p>
            </div>
            <Group title={`Slide ${slideIdx + 1} settings`}>
            <div className="two">
              <div><label>Background</label><input type="color" value={/#[0-9a-f]{6}/i.exec(slide.background)?.[0] ?? "#000000"} onChange={(e) => patchSlide({ background: e.target.value }, "bg")} /></div>
              <div><label>Seconds on screen</label><input type="number" min={1} max={3600} value={slide.duration} onChange={(e) => patchSlide({ duration: Math.max(1, Math.min(3600, +e.target.value || 1)) }, "dur")} /></div>
            </div>
            <VideoLength slide={slide} onSeconds={(n) => patchSlide({ duration: n })} />
            <div className="stack"><label>Moving backdrop</label>
              <select value={slide.effect?.type ?? ""} aria-label="Moving backdrop"
                onChange={(e) => patchSlide({ effect: e.target.value ? { color: "#2f8f52", highlight: "#bfe8c9", strength: 0.6, ...slide.effect, type: e.target.value as EffectType } : undefined })}>
                <option value="">None</option>
                {EFFECTS.map((t) => <option key={t} value={t}>{EFFECT_NAMES[t]}</option>)}
              </select></div>
            {slide.effect && (
              <>
                <div className="two">
                  <div><label>{slide.effect.type === "sparkles" ? "Sparkle color" : "Color"}</label><input type="color" value={slide.effect.color} onChange={(e) => patchSlide({ effect: { ...slide.effect!, color: e.target.value } }, "fx-c")} /></div>
                  <div><label>{slide.effect.type === "sparkles" ? "Twinkle color" : "Second color"}</label><input type="color" value={slide.effect.highlight ?? "#ffffff"} onChange={(e) => patchSlide({ effect: { ...slide.effect!, highlight: e.target.value } }, "fx-h")} /></div>
                </div>
                <div className="stack"><label>Strength</label>
                  <input type="range" min={0.1} max={1} step={0.05} value={slide.effect.strength ?? 0.7} onChange={(e) => patchSlide({ effect: { ...slide.effect!, strength: +e.target.value } }, "fx-s")} /></div>
              </>
            )}
            <div className="stack"><label>Slide {slideIdx + 1} comes in with</label>
              <select value={slide.transition?.style ?? ""} aria-label="This slide's transition"
                onChange={(e) => {
                  const into = e.target.value ? { style: e.target.value as TransitionStyle, seconds: (design.transition ?? DEFAULT_TRANSITION).seconds } : undefined;
                  patchSlide({ transition: into });
                  const t = into ?? design.transition ?? DEFAULT_TRANSITION;
                  showTransition(t.style, t.seconds ?? 0.8);
                }}>
                <option value="">The menu&apos;s transition</option>
                {TRANSITIONS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select></div>
            <div className="btnrow">
              <button onClick={duplicateSlide}>Duplicate</button>
              <button onClick={() => moveSlide(-1)} disabled={slideIdx === 0}>← Move earlier</button>
              <button onClick={() => moveSlide(1)} disabled={slideIdx === design.slides.length - 1}>Move later →</button>
              <button onClick={deleteSlide}>Delete slide</button>
            </div>
            </Group>
            <Group title="Between slides" now={TRANSITIONS.find((t) => t.key === (design.transition ?? DEFAULT_TRANSITION).style)?.label}>
            <div className="two">
              <div><label>Transition</label>
                <select value={(design.transition ?? DEFAULT_TRANSITION).style} aria-label="Transition"
                  title={TRANSITIONS.find((t) => t.key === (design.transition ?? DEFAULT_TRANSITION).style)?.hint}
                  onChange={(e) => { const style = e.target.value as TransitionStyle; change((d) => ({ ...d, transition: { ...(d.transition ?? DEFAULT_TRANSITION), style } })); showTransition(style, (design.transition ?? DEFAULT_TRANSITION).seconds ?? 0.8); }}>
                  {TRANSITIONS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select></div>
              <div><label>Speed</label>
                <select value={String((design.transition ?? DEFAULT_TRANSITION).seconds ?? 0.8)} aria-label="Transition speed"
                  disabled={(design.transition ?? DEFAULT_TRANSITION).style === "cut"}
                  onChange={(e) => { const seconds = +e.target.value; change((d) => ({ ...d, transition: { ...(d.transition ?? DEFAULT_TRANSITION), seconds } })); showTransition((design.transition ?? DEFAULT_TRANSITION).style, seconds); }}>
                  {[["0.5", "Quick"], ["0.8", "Smooth"], ["1.5", "Slow"], ["2.5", "Very slow"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
            </div>
            <label className="check"><input type="checkbox" checked={design.motion === "slow-zoom"}
              onChange={(e) => change((d) => { const { motion: _m, ...rest } = d; return e.target.checked ? { ...rest, motion: "slow-zoom" } : rest; })} /> Slow zoom on pictures</label>
            <div className="btnrow"><button type="button" onClick={() => setPreview(slideIdx)}>▶ Play from slide {slideIdx + 1}</button></div>
            </Group>
            {canvasOf(design).across === 1 && (
              <Group title="TVs showing this menu" now={design.playback === "staggered" ? "Out of sync" : "In sync"}>
                <div className="seg" role="group" aria-label="TVs showing this menu">
                  <button type="button" className={design.playback !== "staggered" ? "on" : ""} aria-pressed={design.playback !== "staggered"}
                    onClick={() => change((d) => { const { playback: _p, ...rest } = d; return rest; })}>In sync</button>
                  <button type="button" className={design.playback === "staggered" ? "on" : ""} aria-pressed={design.playback === "staggered"}
                    onClick={() => change((d) => ({ ...d, playback: "staggered" }))}>Out of sync</button>
                </div>
                <p className="hint">{design.playback === "staggered"
                  ? "TVs next to each other never show the same scene. Choose where each one starts."
                  : "Every TV shows the same scene at the same moment."}</p>
                {design.playback === "staggered" && (
                  <StartScenes design={design} tvs={tvs}
                    onPick={(tvId, slideId) => change((d) => {
                      const starts = { ...(d.starts ?? {}) };
                      if (slideId) starts[tvId] = slideId; else delete starts[tvId];
                      const { starts: _s, ...rest } = d;
                      return Object.keys(starts).length ? { ...rest, starts } : rest;
                    })}
                    onShow={(i) => { setSlideIdx(i); setSelectedId(null); }} />
                )}
              </Group>
            )}
            {movieKey(design) && (
              <Group title="One video">
                <p className="hint">{movieOf(design)
                  ? `TVs play this menu as one ${Math.round(movieOf(design)!.seconds)}-second video, made from its ${design.slides.length} scenes when you saved. Text and prices stay live on top.`
                  : `When you save, the ${design.slides.length} scenes are joined into one video, and that's all TVs play.`}</p>
              </Group>
            )}
            <Group title="Made for" now={FORMATS.find((f) => f.key === formatKey(design))?.label}>
            <div className="stack">
              <select value={formatKey(design)} aria-label="Made for"
                onChange={(e) => { const f = FORMATS.find((x) => x.key === e.target.value); if (f) change((d) => ({ ...d, screen: f.screen })); }}>
                {FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label} — {f.hint}</option>)}
              </select>
              <p className="hint">{cv.across > 1
                ? `${cv.w} × ${cv.h}: each TV shows one part (the dashed lines). Set which part each TV shows in the TV's own window.`
                : cv.orientation === "portrait" ? "1080 × 1920. Set the TV as turned on its side in its own window." : "1920 × 1080, the usual TV."}</p>
            </div>
            </Group>
            <Group title="Tips">
            <p className="hint"><b>Double-click</b> any text or price list to type straight onto the slide — every name, price and column label is clickable. Press <b>Enter</b> on a selected item to start, <b>Esc</b> to finish.</p>
            <p className="hint">Drag to move, use the round handles to resize, arrow keys to nudge, Delete to remove.</p>
            <p className="hint">Lines show when something lines up with the rest. To line up several things, drag a box around them, or use <b>Select several</b> under the slide.</p>
            </Group>
          </>
        )}
      </div>

      {videoEditing && (
        <VideoEditor key={videoEditing.id + videoEditing.assetId} el={videoEditing} cv={cv} orgId={menu.orgId} locationId={menu.locationId ?? null}
          fileName={library?.find((u) => u.id === videoEditing.assetId)?.filename}
          sizesSlide={!!videoEditing.once && slide.elements.filter((e) => e.type === "video").length === 1}
          onApply={(p, seconds) => { applyVideo(videoEditing.id, p, seconds); setVideoEditId(null); }}
          onUploaded={(u) => setLibrary((l) => (l ? [u, ...l] : l))}
          onClose={() => setVideoEditId(null)} />
      )}
      {preview !== false && (
        <div style={{ position: "fixed", inset: 0, zIndex: 40 }}>
          <Slideshow design={design} start={Math.min(preview, design.slides.length - 1)} />
          <button className="secondary closeprev" onClick={() => setPreview(false)}>Close preview (Esc)</button>
        </div>
      )}

      <Modal open={!!delFile} onClose={() => { if (!deleting) setDelFile(null); }} title={delFile ? `Delete “${delFile.filename}”?` : ""} width={440}
        footer={<><span className="sp" />
          <button className="secondary" onClick={() => setDelFile(null)} disabled={deleting}>Cancel</button>
          <button className="danger" onClick={() => delFile && deleteUpload(delFile)} disabled={deleting}>{deleting ? "Deleting…" : "Delete file"}</button></>}>
        <p className="muted">It's deleted for good and comes off every menu that shows it. A slide that was only this file goes.</p>
        {delErr && <p className="err" role="alert">{delErr}</p>}
      </Modal>

      {conflict && (
        <div className="scrim">
          <div className="dialog" role="dialog" aria-modal="true" style={{ width: 440 }}>
            <div className="dialog-top"><h2>This menu was changed elsewhere</h2></div>
            <div className="dialog-body">
              <p className="muted">Someone else (perhaps our team helping with your menu) saved a newer version. Reload to see it — your unsaved changes here would be lost.</p>
            </div>
            <div className="dialog-foot">
              <span className="sp" />
              <button className="secondary" onClick={() => setConflict(false)}>Keep editing</button>
              <button className="primary" onClick={() => { leaving.current = true; setDirty(false); window.location.reload(); }}>Reload latest</button>
            </div>
          </div>
        </div>
      )}
      {(progress || toast) && <div className="toast" role="status">{progress || toast}</div>}
    </div>
  );
}

const sectionOf = (e: El) => e.groupId ?? (e.type === "table" || e.type === "menu" ? e.group : undefined);
const textual = (e: El) => e.type === "text" || e.type === "table" || e.type === "menu";

// ---------------------------------------------------------------- floating toolbar (above the selection, like Canva)

function AlignIcon({ kind }: { kind: "left" | "center" | "right" }) {
  const x = { left: [4, 4], center: [7, 7], right: [10, 10] }[kind];
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={`M4 6h16M${x[0]} 12h${16 - (x[0] - 4) * 2 - (kind === "center" ? 0 : 4)}M4 18h16`} />
    </svg>
  );
}

function BarIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ verticalAlign: "-2px" }}>
      <path d={d} />
    </svg>
  );
}

function FloatingBar({ el, cv, scale, touch, editing, patch, onEdit, onDone, onDuplicate, onDelete, onFront, onVideo }: {
  el: El; cv: Canvas; scale: number; touch: boolean; editing: boolean; patch: (p: Record<string, unknown>, key?: string) => void;
  onEdit: () => void; onDone: () => void; onDuplicate: () => void; onDelete: () => void; onFront: () => void; onVideo: () => void;
}) {
  // above the selection when there is headroom; flips below when near the top edge so it never clips under the sticky bar
  const headroom = touch ? 72 : 54;
  const flipBelow = el.y * scale < headroom + 10 && (el.y + el.h) * scale + headroom < cv.h * scale + 64;
  const top = flipBelow ? (el.y + el.h) * scale + 10 : touch ? Math.max(-62, el.y * scale - 72) : el.y * scale - 54;
  // over the selection, moved left as far as it takes to stay on the slide
  const bar = useRef<HTMLDivElement>(null);
  const x = Math.max(0, el.x * scale);
  const [left, setLeft] = useState(x);
  useLayoutEffect(() => { const b = bar.current; if (b) setLeft(Math.max(0, Math.min(x, cv.w * scale - b.offsetWidth))); }, [x, cv.w, scale, el.type, editing]);
  return (
    <div className="fbar" data-tb ref={bar} style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      {el.type === "text" && (
        <>
          <select value={el.fontFamily} onChange={(e) => patch({ fontFamily: e.target.value })} aria-label="Font">
            {FONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
          <button onClick={() => patch({ fontSize: Math.max(8, el.fontSize - 4) }, `fs:${el.id}`)} aria-label="Smaller">−</button>
          <input className="fb-num" type="number" value={el.fontSize} min={8} onChange={(e) => patch({ fontSize: Math.max(8, +e.target.value || 8) }, `fs:${el.id}`)} aria-label="Font size" />
          <button onClick={() => patch({ fontSize: el.fontSize + 4 }, `fs:${el.id}`)} aria-label="Bigger">+</button>
          <span className="sepv" />
          <button className={el.fontWeight >= 700 ? "on" : ""} style={{ fontWeight: 900 }} onClick={() => patch({ fontWeight: el.fontWeight >= 700 ? 400 : 700 })} aria-label="Bold">B</button>
          <input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value }, `c:${el.id}`)} aria-label="Text color" />
          {(["left", "center", "right"] as const).map((a) => (
            <button key={a} className={el.align === a ? "on" : ""} onClick={() => patch({ align: a })} aria-label={`Align ${a}`}><AlignIcon kind={a} /></button>
          ))}
          <span className="sepv" />
        </>
      )}
      {textual(el) && (editing
        ? <button className="wide" onClick={onDone}><BarIcon d="M20 6L9 17l-5-5" /> Done</button>
        : <button className="wide" onClick={onEdit}><BarIcon d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /> Edit text</button>)}
      {el.type === "video" && <button className="wide" onClick={onVideo}><BarIcon d="M6 6m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M6 18m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M20 4L8.12 15.88M14.47 14.48L20 20" /> Edit video</button>}
      {(el.type === "image" || el.type === "video") && (
        <button className="wide" onClick={() => patch({ x: 0, y: 0, w: cv.w, h: cv.h, fit: "cover" }, "fill")}>Fill slide</button>
      )}
      {(el.type === "image" || el.type === "text") && (
        <button className={`wide${el.shine ? " on" : ""}`} title="A highlight sweeps across every few seconds"
          onClick={() => patch({ shine: el.shine ? undefined : { ...DEFAULT_SHINE } })}><BarIcon d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z" /> Shine</button>
      )}
      <span className="sepv" />
      <button onClick={onFront} title="Bring to front" aria-label="Bring to front"><BarIcon d="M18 15l-6-6-6 6M5 6h14" /></button>
      <button onClick={onDuplicate} title="Duplicate (Ctrl+D)" aria-label="Duplicate"><BarIcon d="M8 8h12v12H8zM4 16V4h12" /></button>
      <button onClick={onDelete} title="Delete" aria-label="Delete"><BarIcon d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></button>
    </div>
  );
}

// ---------------------------------------------------------------- properties panel

function Num({ label, value, onChange, step = 1, min }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number }) {
  return (
    <div><label>{label}</label>
      <input type="number" step={step} min={min} value={Math.round(value * 100) / 100} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} /></div>
  );
}

/** A part of the properties panel that folds; folded, it still says what's set. */
function Group({ title, now, open, children }: { title: string; now?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="grp" open={open}>
      <summary><b>{title}</b>{now && <span>{now}</span>}</summary>
      <div>{children}</div>
    </details>
  );
}

function ElementPanel({ el, cv, design, at, tone, register, reg, onDesign, patch, onDelete, onDuplicate, onFront, onBack, onReplace, onVideo, onAlign, onNudge }: {
  onAlign: (how: AlignTo) => void; onNudge: (dx: -1 | 0 | 1, dy: -1 | 0 | 1) => void;
  el: El; cv: Canvas; design: Design; at: number; tone: "light" | "dark" | undefined; register: string | null; reg: RegisterState; onDesign: (style: string) => void;
  patch: (p: Record<string, unknown>, key?: string) => void;
  onDelete: () => void; onDuplicate: () => void; onFront: () => void; onBack: () => void; onReplace: () => void; onVideo: () => void;
}) {
  return (
    <>
      <h3>{{ text: "Text", shape: "Shape", image: "Image", video: "Video", menu: "Price list", table: el.type === "table" && el.columns.length > 1 ? "Price list with sizes" : "Price list", html: "Custom design (HTML)" }[el.type]}</h3>
      <div className="btnrow">
        <button onClick={onDuplicate}>Duplicate</button>
        <button onClick={onFront}>To front</button>
        <button onClick={onBack}>To back</button>
        <button onClick={() => patch({ locked: !el.locked || undefined })} title="A locked one can't be moved or deleted by accident">{el.locked ? "Unlock" : "Lock"}</button>
        <button onClick={onDelete} disabled={el.locked}>Delete</button>
      </div>
      {el.locked ? <p className="hint">Locked: it stays where it is while you work on top of it.</p> : (
        <>
          <div className="arrange"><label>Align on the slide</label><div><AlignButtons count={1} onAlign={onAlign} /></div></div>
          <div className="arrange"><label>Move a little</label><div><Nudge onNudge={onNudge} /></div></div>
        </>
      )}

      {el.type === "text" && <TextProps el={el} patch={patch} />}
      {el.type === "shape" && (
        <>
          <div className="two">
            <div><label>Fill</label><input type="color" value={el.fill} onChange={(e) => patch({ fill: e.target.value })} /></div>
            <Num label="Corner radius" value={el.radius} min={0} onChange={(n) => patch({ radius: n })} />
          </div>
          <div className="stack"><label>Opacity</label>
            <input type="range" min={0.05} max={1} step={0.05} value={el.opacity} onChange={(e) => patch({ opacity: +e.target.value })} /></div>
        </>
      )}
      {el.type === "video" && (
        <div className="ve-open">
          <button type="button" className="primary wide" onClick={onVideo}>✂ Edit video</button>
          <p className="hint">{videoSummary(el)}</p>
        </div>
      )}
      {(el.type === "image" || el.type === "video") && (
        <>
          <div className="two">
            <div><label>Fit</label>
              <select value={el.fit} onChange={(e) => patch({ fit: e.target.value })}>
                <option value="contain">Fit inside</option><option value="cover">Fill (crop)</option>
              </select></div>
            {el.type === "image" && <Num label="Corner radius" value={el.radius} min={0} onChange={(n) => patch({ radius: n })} />}
          </div>
          <div className="btnrow"><button onClick={() => patch({ x: 0, y: 0, w: cv.w, h: cv.h, fit: "cover" }, "fill")}>Fill whole slide</button></div>
          {el.fit === "cover" && (
            <div className="two">
              <div className="stack"><label>Focal X <b className="val">{el.focalX ?? 50}%</b></label>
                <input type="range" min={0} max={100} step={1} value={el.focalX ?? 50} onChange={(e) => patch({ focalX: +e.target.value === 50 ? undefined : +e.target.value }, `fx:${el.id}`)} /></div>
              <div className="stack"><label>Focal Y <b className="val">{el.focalY ?? 50}%</b></label>
                <input type="range" min={0} max={100} step={1} value={el.focalY ?? 50} onChange={(e) => patch({ focalY: +e.target.value === 50 ? undefined : +e.target.value }, `fy:${el.id}`)} /></div>
            </div>
          )}
          <div className="stack"><label>Background dim <b className="val">{Math.round((el.dim ?? 0) * 100)}%</b></label>
            <input type="range" min={0} max={0.85} step={0.05} value={el.dim ?? 0} onChange={(e) => patch({ dim: +e.target.value <= 0 ? undefined : +e.target.value }, `dim:${el.id}`)} /></div>
          {el.type === "image" && (
            <div className="stack"><label>Opacity</label>
              <input type="range" min={0.05} max={1} step={0.05} value={el.opacity ?? 1} onChange={(e) => patch({ opacity: +e.target.value >= 1 ? undefined : +e.target.value })} /></div>
          )}
          <div className="stack"><label>Transparent background</label>
            <select value={el.blend ?? ""} aria-label="Transparent background" onChange={(e) => patch({ blend: (e.target.value || undefined) as ImageEl["blend"] })}>
              <option value="">Off: show it as it is</option>
              <option value="screen">Remove a black background</option>
              <option value="multiply">Remove a white background</option>
            </select>
            <p className="hint">{el.blend === "screen" ? "Black parts let the slide show through (light parts stay)." : el.blend === "multiply" ? "White parts let the slide show through (dark parts stay)." : `PNG, WebP and WebM files that are already see-through stay see-through.`}</p></div>
          {el.type === "image" && <ShineProps el={el} patch={patch} hint="Works best on a logo with a transparent background." />}
          <p className="hint">To swap the file, upload a new one and delete this.</p>
          <button onClick={onReplace}>⬆ Upload another</button>
        </>
      )}
      {(el.type === "menu" || el.type === "table") && (
        <>
          <SectionDesign el={el} design={design} at={at} cv={cv} tone={tone} onPick={onDesign} />
          {register && <FollowsRegister el={el} category={categoryOf(design, el.id)} reg={reg} provider={register} patch={patch} />}
        </>
      )}
      {el.type === "menu" && <MenuProps el={el} patch={patch} />}
      {el.type === "table" && <TableProps el={el} patch={patch} />}
      {el.type === "html" && <HtmlProps el={el} patch={patch} />}

      <h3>Position &amp; size</h3>
      <div className="two">
        <Num label="X" value={el.x} onChange={(n) => patch({ x: n }, `pos:${el.id}`)} />
        <Num label="Y" value={el.y} onChange={(n) => patch({ y: n }, `pos:${el.id}`)} />
        <Num label="Width" value={el.w} min={24} onChange={(n) => patch({ w: Math.max(24, n) }, `pos:${el.id}`)} />
        <Num label="Height" value={el.h} min={24} onChange={(n) => patch({ h: Math.max(24, n) }, `pos:${el.id}`)} />
      </div>
    </>
  );
}

/** The title a section goes by: its own, or for one without, the one above it. */
function categoryOf(design: Design, id: string): string {
  for (const s of design.slides) {
    let last = "";
    for (const e of s.elements) if (e.type === "table" || e.type === "menu") { if (e.title.trim()) last = e.title.trim(); if (e.id === id) return last; }
  }
  return "";
}

/** Another design for the section, in one click. */
function SectionDesign({ el, design, at, cv, tone, onPick }: { el: TableEl | MenuEl; design: Design; at: number; cv: Canvas; tone: "light" | "dark" | undefined; onPick: (style: string) => void }) {
  const [open, setOpen] = useState(false);
  const draw = useCallback((s: string) => restyleSection(design, at, el, s, tone), [design, at, el, tone]);
  const now = SECTION_LOOKS.find((l) => l.id === el.dress)?.name;
  return (
    <details className="grp inpanel" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><b>Design</b><span>{now ?? "Your own"}</span></summary>
      <div>{open && <SectionDesigns design={design} at={at} cv={cv} width={126} draw={draw} value={el.dress ?? ""} onPick={onPick} />}</div>
    </details>
  );
}

function PanelProps({ el, patch }: { el: TableEl | MenuEl; patch: (p: Record<string, unknown>, key?: string) => void }) {
  const p = el.panel, set = (x: Partial<NonNullable<typeof p>>) => patch({ panel: { ...p!, ...x } }, `box:${el.id}:${Object.keys(x)[0]}`);
  return (
    <>
      <label className="check"><input type="checkbox" checked={!!p} onChange={(e) => patch({ panel: e.target.checked ? { fill: "#1a1a1a", pad: Math.round(el.itemSize * 0.9), radius: 16 } : undefined })} /> A box behind it</label>
      {p && (
        <div className="two">
          <div><label>Box color</label><input type="color" value={/^#[0-9a-f]{6}$/i.test(p.fill) ? p.fill : "#111111"} onChange={(e) => set({ fill: e.target.value })} /></div>
          <Num label="Space around" value={p.pad} min={0} onChange={(n) => set({ pad: Math.max(0, Math.min(200, n)) })} />
          <Num label="Round corners" value={p.radius ?? 0} min={0} onChange={(n) => set({ radius: Math.max(0, n) })} />
          <div><label>Edge</label>
            <div style={{ display: "flex", gap: 4 }}>
              <input type="color" value={p.border || "#ffffff"} onChange={(e) => set({ border: e.target.value })} aria-label="Edge color" />
              <button className="sm" onClick={() => set({ border: undefined })} disabled={!p.border}>Off</button></div></div>
        </div>
      )}
      <label className="check"><input type="checkbox" checked={!!el.rowLine} onChange={(e) => patch({ rowLine: e.target.checked ? (/^#[0-9a-f]{6}$/i.test(el.color) ? `${el.color}38` : "rgba(128,128,128,.3)") : undefined })} /> A thin line between items</label>
    </>
  );
}

function FontSelect({ value, onChange, label = "Font", same }: { value: string; onChange: (v: string) => void; label?: string; /** offers "Same as the items" */ same?: boolean }) {
  return (
    <div className="stack"><label>{label}</label>
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
        {same && <option value="">Same as the items</option>}
        {FONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
      </select></div>
  );
}

function TextProps({ el, patch }: { el: TextEl; patch: (p: Record<string, unknown>) => void }) {
  return (
    <>
      <div className="stack"><label>Text</label><textarea rows={3} value={el.text} onChange={(e) => patch({ text: e.target.value })} /></div>
      <FontSelect value={el.fontFamily} onChange={(v) => patch({ fontFamily: v })} />
      <div className="two">
        <Num label="Size" value={el.fontSize} min={8} onChange={(n) => patch({ fontSize: Math.max(8, n) })} />
        <div><label>Weight</label>
          <select value={el.fontWeight} onChange={(e) => patch({ fontWeight: +e.target.value })}>
            <option value={400}>Regular</option><option value={700}>Bold</option><option value={900}>Black</option>
          </select></div>
        <div><label>Color</label><input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value })} /></div>
        <div><label>Align</label>
          <select value={el.align} onChange={(e) => patch({ align: e.target.value })}>
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
          </select></div>
      </div>
      <ShineProps el={el} patch={patch} />
    </>
  );
}

/** On/off + colour + rhythm for the sweeping highlight. */
function ShineProps({ el, patch, hint }: { el: TextEl | ImageEl; patch: (p: Record<string, unknown>, key?: string) => void; hint?: string }) {
  const sh = el.shine;
  return (
    <>
      <h3>Shine</h3>
      <label className="check"><input type="checkbox" checked={!!sh} onChange={(e) => patch({ shine: e.target.checked ? { ...DEFAULT_SHINE } : undefined })} />
        A band of light sweeps across it, then waits and sweeps again</label>
      {sh && (() => {
        const t = shineTiming(sh);
        const set = (p: Partial<{ sweep: number; pause: number }>) => {
          const next = { ...t, ...p };
          patch({ shine: { ...sh, ...next, seconds: next.sweep + next.pause } }, `shine:${el.id}:${Object.keys(p)[0]}`);
        };
        return (
          <>
            <div className="stack"><label>Shine color</label><input type="color" value={sh.color} onChange={(e) => patch({ shine: { ...sh, color: e.target.value } }, `shine:${el.id}:c`)} /></div>
            <div className="stack"><label>Sweep lasts <b className="val">{t.sweep} s</b></label>
              <input type="range" min={0.5} max={15} step={0.5} value={t.sweep} onChange={(e) => set({ sweep: +e.target.value })} aria-label="How long the sweep lasts, in seconds" /></div>
            <div className="stack"><label>Wait between sweeps <b className="val">{t.pause} s</b></label>
              <input type="range" min={0} max={60} step={0.5} value={t.pause} onChange={(e) => set({ pause: +e.target.value })} aria-label="Seconds between sweeps" /></div>
          </>
        );
      })()}
      {sh && hint && <p className="hint">{hint}</p>}
    </>
  );
}

function MenuProps({ el, patch }: { el: MenuEl; patch: (p: Record<string, unknown>, key?: string) => void }) {
  const setItem = (i: number, p: Partial<MenuEl["items"][number]>) =>
    patch({ items: el.items.map((it, j) => (j === i ? { ...it, ...p } : it)) }, `item:${el.id}:${i}:${Object.keys(p)[0]}`);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= el.items.length) return;
    const items = [...el.items]; [items[i], items[j]] = [items[j], items[i]];
    patch({ items }, "item-move");
  };
  return (
    <>
      <div className="stack"><label>Section title</label><input value={el.title} onChange={(e) => patch({ title: e.target.value })} /></div>
      <div className="two">
        <FontSelect label="Title font" same value={el.titleFont ?? ""} onChange={(v) => patch({ titleFont: v || undefined })} />
        <FontSelect label="Item font" value={el.fontFamily} onChange={(v) => patch({ fontFamily: v })} />
        <Num label="Title size" value={el.titleSize} min={8} onChange={(n) => patch({ titleSize: Math.max(8, n) })} />
        <Num label="Item size" value={el.itemSize} min={8} onChange={(n) => patch({ itemSize: Math.max(8, n) })} />
        <div><label>Title color</label><input type="color" value={el.titleColor} onChange={(e) => patch({ titleColor: e.target.value })} /></div>
        <div><label>Item color</label><input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value })} /></div>
        <div><label>Price color</label><input type="color" value={el.priceColor} onChange={(e) => patch({ priceColor: e.target.value })} /></div>
      </div>
      <PanelProps el={el} patch={patch} />
      <h3>Items</h3>
      {el.items.map((it, i) => (
        <div key={i} style={{ marginBottom: 10 }}>
          <div className="itemrow">
            <input value={it.name} placeholder="Name" onChange={(e) => setItem(i, { name: e.target.value })} />
            <input value={it.price} placeholder="Price" onChange={(e) => setItem(i, { price: e.target.value })} />
            <button className="sm" title="Remove" style={{ padding: 0 }} onClick={() => patch({ items: el.items.filter((_, j) => j !== i) }, "item-del")}>✕</button>
            <input className="desc" value={it.description ?? ""} placeholder="Description (optional)" onChange={(e) => setItem(i, { description: e.target.value })} />
          </div>
          <RowBadgePicker badges={it.badges} onChange={(badges) => setItem(i, { badges })} />
          <div className="btnrow" style={{ marginBottom: 0, marginTop: 4 }}>
            <button className="sm" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
            <button className="sm" onClick={() => move(i, 1)} disabled={i === el.items.length - 1}>↓</button>
          </div>
        </div>
      ))}
      <button onClick={() => patch({ items: [...el.items, { id: uid(), name: "New item", price: "$0.00", description: "" }] }, "item-add")}>+ Add item</button>
    </>
  );
}

function TableProps({ el, patch }: { el: TableEl; patch: (p: Record<string, unknown>, key?: string) => void }) {
  // any change that affects layout also re-fits the element's height to its content
  const upd = (p: Partial<TableEl>, key?: string) => patch({ ...p, h: tableHeight({ ...el, ...p }) }, key);
  const setCol = (i: number, p: Partial<TableEl["columns"][number]>) =>
    upd({ columns: el.columns.map((c, j) => (j === i ? { ...c, ...p } : c)) }, `col:${el.id}:${i}:${Object.keys(p)[0]}`);
  const setRow = (i: number, p: Partial<TableEl["rows"][number]>) =>
    upd({ rows: el.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) }, `row:${el.id}:${i}:${Object.keys(p)[0]}`);
  const setPrice = (ri: number, ci: number, v: string) => {
    const prices = [...el.rows[ri].prices]; while (prices.length < el.columns.length) prices.push("");
    prices[ci] = v; setRow(ri, { prices });
  };
  const moveRow = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= el.rows.length) return;
    const rows = [...el.rows]; [rows[i], rows[j]] = [rows[j], rows[i]]; upd({ rows }, "row-move");
  };
  return (
    <>
      <div className="stack"><label>Section title</label><input value={el.title} onChange={(e) => upd({ title: e.target.value }, `t:${el.id}`)} /></div>
      <div className="two">
        <FontSelect label="Title font" same value={el.titleFont ?? ""} onChange={(v) => patch({ titleFont: v || undefined })} />
        <FontSelect label="Item font" value={el.fontFamily} onChange={(v) => patch({ fontFamily: v })} />
        <Num label="Title size" value={el.titleSize} min={8} onChange={(n) => upd({ titleSize: Math.max(8, n) }, `ts:${el.id}`)} />
        <Num label="Item size" value={el.itemSize} min={8} onChange={(n) => upd({ itemSize: Math.max(8, n) }, `is:${el.id}`)} />
        <Num label="Price column width" value={el.colWidth} min={20} onChange={(n) => patch({ colWidth: Math.max(20, n) })} />
        <Num label="Row height" value={el.rowHeight ?? Math.round(el.itemSize * 1.3)} min={8} onChange={(n) => upd({ rowHeight: Math.max(8, n) }, `rh:${el.id}`)} />
        <Num label="Note size" value={el.noteSize ?? Math.round(el.itemSize * 0.62)} min={6} onChange={(n) => upd({ noteSize: Math.max(6, n) }, `ns:${el.id}`)} />
        <div><label>ALL CAPS</label>
          <select value={el.uppercase ? "1" : "0"} onChange={(e) => patch({ uppercase: e.target.value === "1" })}><option value="0">Off</option><option value="1">On</option></select></div>
        <div><label>Title color</label><input type="color" value={el.titleColor} onChange={(e) => patch({ titleColor: e.target.value })} /></div>
        <div><label>Title letters</label>
          <select value={el.titleLetters ?? ""} onChange={(e) => patch({ titleLetters: (e.target.value || undefined) as TableEl["titleLetters"] })}>
            <option value="">Solid</option><option value="outline">Outline</option><option value="engraved">Engraved (outline + lines)</option>
          </select></div>
        <div><label>Title badge</label>
          <div style={{ display: "flex", gap: 4 }}>
            <input type="color" value={el.titleBg || "#1f5a33"} onChange={(e) => patch({ titleBg: e.target.value })} />
            <button className="sm" onClick={() => patch({ titleBg: "" })} disabled={!el.titleBg}>Off</button></div></div>
        <div><label>Title glow (soft)</label>
          <div style={{ display: "flex", gap: 4 }}>
            <input type="color" value={el.titleGlow || "#3b5bdb"} onChange={(e) => patch({ titleGlow: e.target.value })} />
            <button className="sm" onClick={() => patch({ titleGlow: "" })} disabled={!el.titleGlow}>Off</button></div></div>
        <div><label>Column label color</label><input type="color" value={el.headerColor} onChange={(e) => patch({ headerColor: e.target.value })} /></div>
        <div><label>Name color</label><input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value })} /></div>
        <div><label>Price color</label><input type="color" value={el.priceColor} onChange={(e) => patch({ priceColor: e.target.value })} /></div>
      </div>
      <PanelProps el={el} patch={patch} />

      <h3>Columns</h3>
      {el.columns.map((c, i) => (
        <div key={i} className="itemrow" style={{ gridTemplateColumns: "1fr 1fr 24px" }}>
          <input value={c.label} placeholder="Label (12 oz)" onChange={(e) => setCol(i, { label: e.target.value })} />
          <input value={c.group ?? ""} placeholder="Group (HOT)" onChange={(e) => setCol(i, { group: e.target.value })} />
          <button className="sm" style={{ padding: 0 }} title="Remove column"
            onClick={() => upd({ columns: el.columns.filter((_, j) => j !== i), rows: el.rows.map((r) => ({ ...r, prices: r.prices.filter((_, j) => j !== i), ...(r.pos ? { pos: r.pos.filter((_, j) => j !== i) } : null) })) }, "col-del")}>✕</button>
        </div>
      ))}
      <button onClick={() => upd({ columns: [...el.columns, { id: uid(), label: "" }], rows: el.rows.map((r) => ({ ...r, prices: [...r.prices, ""] })) }, "col-add")}>+ Add column</button>

      <h3>Items</h3>
      {el.rows.map((r, ri) => (
        <div key={ri} style={{ marginBottom: 12 }}>
          <div className="itemrow" style={{ gridTemplateColumns: "1fr 24px" }}>
            <input value={r.name} placeholder="Item name" onChange={(e) => setRow(ri, { name: e.target.value })} />
            <button className="sm" style={{ padding: 0 }} title="Remove item" onClick={() => upd({ rows: el.rows.filter((_, j) => j !== ri) }, "row-del")}>✕</button>
          </div>
          <RowBadgePicker badges={r.badges} onChange={(badges) => setRow(ri, { badges })} />
          {el.columns.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(el.columns.length, 4)}, 1fr)`, gap: 4, marginBottom: 4 }}>
              {el.columns.map((c, ci) => (
                <input key={ci} value={r.prices[ci] ?? ""} placeholder={[c.group, c.label].filter(Boolean).join(" ") || "Price"} onChange={(e) => setPrice(ri, ci, e.target.value)} />
              ))}
            </div>
          )}
          <textarea rows={1} value={r.note ?? ""} placeholder="Small text under the name (optional)" onChange={(e) => setRow(ri, { note: e.target.value })} />
          <div className="btnrow" style={{ marginBottom: 0, marginTop: 4 }}>
            <button className="sm" onClick={() => moveRow(ri, -1)} disabled={ri === 0}>↑</button>
            <button className="sm" onClick={() => moveRow(ri, 1)} disabled={ri === el.rows.length - 1}>↓</button>
          </div>
        </div>
      ))}
      <button onClick={() => upd({ rows: [...el.rows, { id: uid(), name: "New item", prices: el.columns.map(() => "") }] }, "row-add")}>+ Add item</button>
    </>
  );
}

function HtmlProps({ el, patch }: { el: HtmlEl; patch: (p: Record<string, unknown>, key?: string) => void }) {
  const setSlot = (i: number, p: Partial<HtmlEl["prices"][number]>) =>
    patch({ prices: el.prices.map((s, j) => (j === i ? { ...s, ...p } : s)) }, `slot:${el.id}:${i}:${Object.keys(p)[0]}`);
  const nextId = () => { let n = el.prices.length + 1; while (el.prices.some((p) => p.id === `p${n}`)) n++; return `p${n}`; };
  return (
    <>
      <h3>Prices on this board</h3>
      <p className="hint">Each price shows where the code says <code className="mono">{"{{price:ID}}"}</code>. Change them here, on the Prices page, or per store.</p>
      <div className="slots">
        {el.prices.map((p, i) => (
          <div key={i} className="slot">
            <code className="mono" title="Use {{price:ID}} in the code">{p.id}</code>
            <input value={p.name} onChange={(e) => setSlot(i, { name: e.target.value })} placeholder="Item" aria-label="Item" />
            <input value={p.size ?? ""} onChange={(e) => setSlot(i, { size: e.target.value })} placeholder="Size" aria-label="Size" />
            <input value={p.price} onChange={(e) => setSlot(i, { price: e.target.value })} placeholder="Price" aria-label="Price" className="pr" />
            <button className="sm" onClick={() => patch({ prices: el.prices.filter((_, j) => j !== i) }, "slot-del")} aria-label="Remove price">×</button>
          </div>
        ))}
      </div>
      <button className="sm" onClick={() => patch({ prices: [...el.prices, { id: nextId(), category: el.prices.at(-1)?.category ?? "", name: "", price: "" }] }, "slot-add")}>+ Add a price</button>
      <h3>HTML &amp; CSS</h3>
      <textarea className="html-code" value={el.html} spellCheck={false} rows={16} onChange={(e) => patch({ html: e.target.value }, `html:${el.id}`)} aria-label="HTML" />
      <p className="hint">Scripts don&apos;t run on TVs; CSS animations do. Use <code className="mono">{"{{asset:ID}}"}</code> for an uploaded image.</p>
    </>
  );
}

/** Seconds a video slide should last: the length of its video, read from the file. */
function VideoLength({ slide, onSeconds }: { slide: Slide; onSeconds: (n: number) => void }) {
  const video = slide.elements.find((e): e is Extract<El, { type: "video" }> => e.type === "video");
  const [full, setSecs] = useState<number | null>(video?.seconds ?? null);
  // what it plays: its trimmed part at its speed (the video editor)
  const secs = video && full ? videoPlan(video, full).seconds : null;
  useEffect(() => {
    setSecs(video?.seconds ?? null);
    if (!video || video.seconds) return;
    const v = document.createElement("video");
    v.preload = "metadata"; v.muted = true;
    v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) setSecs(v.duration); };
    v.src = `/api/assets/${video.assetId}`;
    return () => { v.removeAttribute("src"); v.load(); };
  }, [video?.assetId, video?.seconds]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!video || !secs) return null;
  const n = Math.max(1, Math.ceil(secs));
  if (n === slide.duration) return <p className="hint">Lasts as long as its video ({n}s{video.start || video.end || (video.speed ?? 1) !== 1 ? ", as edited" : ""}).</p>;
  return <p className="hint">Its video is {n}s long. <button type="button" className="linkbtn" onClick={() => onSeconds(n)}>Match the video</button></p>;
}

/** What the video editor changed, in a line ("Trimmed to 0:02.0 – 0:09.5 · 1.5× · cover set"). */
function videoSummary(el: VideoEl): string {
  const bits: string[] = [];
  if (el.start || el.end) bits.push(`Plays ${fmtSecs(el.start ?? 0)} – ${el.end != null ? fmtSecs(el.end) : "the end"}`);
  if (el.speed && el.speed !== 1) bits.push(`${el.speed}× speed`);
  if ((el.brightness ?? 1) !== 1 || (el.contrast ?? 1) !== 1 || (el.saturate ?? 1) !== 1) bits.push("colour changed");
  if (el.opacity !== undefined && el.opacity < 1) bits.push(`${Math.round(el.opacity * 100)}% opacity`);
  if (el.poster) bits.push("cover set");
  bits.push(el.once ? "plays once" : "loops");
  return bits.join(" · ") + ". Trim, colour, speed, cover, crop and a lighter copy are in the video editor.";
}
const fmtSecs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}${s % 1 ? `.${Math.round((s % 1) * 10)}` : ""}`;

/** A design made somewhere else (Canva, an AI, a designer): the ways to bring it in, and what each one gives you. */
function CanvaTab({ cv, provider, stores, busy, onFiles }: { cv: Canvas; provider: string | null; stores: { id: string; name: string }[]; busy: string; onFiles: (files: File[], background: boolean) => void }) {
  const [store, setStore] = useState(stores[0]?.id ?? "");
  const input = useRef<HTMLInputElement>(null), behind = useRef(true);
  const pick = (background: boolean) => { behind.current = background; input.current?.click(); };
  return (
    <>
      <h3>Use a design from Canva</h3>
      <p className="hint">Canva gives you a picture, so the prices drawn in it can&apos;t change by themselves. Choose how you want to use it.</p>
      <div className="where ways">
        <button type="button" onClick={() => pick(true)} disabled={!!busy}>
          <em>Recommended</em><b>Keep the design, live prices on top</b>
          <span>It becomes a locked background. You add sections {provider ? `from ${provider}` : "with your items"} on top, and those prices {provider ? "stay up to date" : "can be changed any time"}. Leave their place empty in Canva.</span></button>
        {store && <a href={`/admin/locations/${store}/import`}><b>Rebuild it as an editable menu</b>
          <span>AI reads the picture and makes it again with real text and prices. You check it before it&apos;s used.</span></a>}
        {store && <a href={`/admin/locations/${store}/import?from=html`}><b>Bring an HTML design</b>
          <span>From an AI or a web designer. It keeps its exact look, and each price in it becomes one you can change{provider ? ` and link to ${provider}` : ""}.</span></a>}
        <button type="button" onClick={() => pick(false)} disabled={!!busy}><b>Just show it</b><span>Every page or video becomes a slide, exactly as it is.</span></button>
      </div>
      {stores.length > 1 && <div className="stack ways-store"><label htmlFor="ways-store">Rebuild or bring HTML for</label><select id="ways-store" value={store} onChange={(e) => setStore(e.target.value)}>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
      <input ref={input} id="canva-files" type="file" multiple hidden accept={MEDIA_ACCEPT}
        onChange={(e) => { const files = Array.from(e.target.files ?? []).filter((f) => mediaKind(f)); if (files.length) onFiles(files, behind.current); e.target.value = ""; }} />
      <h3>Getting it out of Canva</h3>
      <ol className="steps">
        <li>Make the design <b>{cv.w} × {cv.h}</b> (<i>Custom size</i>).</li>
        <li>Share, then Download as PNG, or MP4 if it moves. Tick <i>Select pages</i> for all pages.</li>
      </ol>
    </>
  );
}

/**
 * Over a slide that is just a picture (a photo or export of a menu): it shows exactly as it is, so nothing on it
 * can be edited or follow the point of sale. Import reads it and rebuilds it as a real menu.
 */
function RebuildNote({ assetId, stores, provider, onOnTop }: { assetId: string; stores: { id: string; name: string }[]; provider: string | null; onOnTop: () => void }) {
  const [store, setStore] = useState(stores[0].id);
  const [shut, setShut] = useState(false);
  if (shut) return null;
  return (
    <div className="rebuild-note" data-tb role="note">
      <span><b>This slide is a picture,</b> so the prices drawn on it can&apos;t change. Put live prices on top, or have AI rebuild it as a menu you can edit.</span>
      <button type="button" className="primary sm" onClick={onOnTop}>{provider ? `Add ${provider} items on top` : "Add prices on top"}</button>
      {stores.length > 1 && (
        <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store to rebuild it for">
          {stores.map((s) => <option key={s.id} value={s.id}>For {s.name}</option>)}
        </select>
      )}
      <a className="btn secondary sm" href={`/admin/locations/${store}/import?asset=${assetId}`}>Rebuild as an editable menu</a>
      <button type="button" className="linkbtn" onClick={() => setShut(true)} aria-label="Hide this note">Keep it as a picture</button>
    </div>
  );
}

/**
 * "Out of sync": which scene each TV showing this menu starts with, by store. A TV left on Automatic is spread evenly
 * over the scenes (staggerStart, as the TVs themselves work it out). Two TVs of a store on the same scene are flagged.
 */
function StartScenes({ design, tvs, onPick, onShow }: {
  design: Design; tvs: Tv[]; onPick: (tvId: string, slideId: string | null) => void; onShow: (slideIndex: number) => void;
}) {
  const stores = useMemo(() => {
    const m = new Map<string, { name: string; tvs: Tv[] }>();
    for (const t of tvs) { const g = m.get(t.storeId) ?? { name: t.store, tvs: [] }; g.tvs.push(t); m.set(t.storeId, g); }
    return [...m.entries()].map(([id, g]) => ({ id, ...g }));
  }, [tvs]);
  const slides = design.slides;
  if (tvs.length === 0) return <p className="hint">No TV shows this menu yet. Once a store&apos;s TVs show it, choose here which scene each starts with.</p>;
  if (slides.length < 2) return <p className="hint">Add a second scene: with one, every TV shows the same thing.</p>;
  const label = (i: number) => `Scene ${i + 1} · ${slides[i].duration}s`;
  return (
    <div className="starts">
      {stores.map((st) => {
        const peers = st.tvs.map((t) => t.id);
        const at = st.tvs.map((t) => staggerStart(slides, design.starts, peers, t.id));
        const clash = new Set(at.filter((v, i) => at.indexOf(v) !== i));
        return (
          <div key={st.id} className="starts-store">
            {stores.length > 1 && <b className="starts-name">{st.name}</b>}
            {st.tvs.map((t, k) => {
              const own = design.starts?.[t.id];
              const valid = !!own && slides.some((s) => s.id === own);
              return (
                <div key={t.id} className={`starts-row ${clash.has(at[k]) ? "clash" : ""}`}>
                  <button type="button" className="starts-thumb" onClick={() => onShow(at[k])} title={`Show ${label(at[k])}`} aria-label={`Show scene ${at[k] + 1}`}>
                    <SlideView slide={slides[at[k]]} scale={Math.min(64 / canvasOf(design).w, 36 / canvasOf(design).h)} playVideo={false} canvas={canvasOf(design)} />
                  </button>
                  <label className="starts-field">
                    <span>{t.name}</span>
                    <select value={valid ? own : ""} onChange={(e) => onPick(t.id, e.target.value || null)}>
                      <option value="">Automatic ({label(staggerStart(slides, undefined, peers, t.id))})</option>
                      {slides.map((s, i) => <option key={s.id} value={s.id}>Starts with {label(i)}</option>)}
                    </select>
                  </label>
                </div>
              );
            })}
            {clash.size > 0 && (
              <p className="starts-warn">{st.tvs.length > slides.length
                ? `${st.tvs.length} TVs and ${slides.length} scenes: some TVs show the same scene at the same time. Add scenes to keep them apart.`
                : "Two TVs start with the same scene, so they show the same thing at the same time. Give each its own scene."}</p>
            )}
          </div>
        );
      })}
      <p className="hint small">The TVs pick this up within a minute of saving. Click a picture to open that scene.</p>
    </div>
  );
}
