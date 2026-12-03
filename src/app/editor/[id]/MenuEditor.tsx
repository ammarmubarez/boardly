"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CANVAS_H, CANVAS_W, FONTS, blankSlide, tableHeight, uid, type Design, type El, type MenuEl, type Slide, type TableEl, type TextEl } from "@/lib/design";
import { SlideView } from "@/components/SlideView";
import { Slideshow } from "@/components/Slideshow";

type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: { h: Handle; x: number; y: number; cursor: string }[] = [
  { h: "nw", x: 0, y: 0, cursor: "nwse-resize" }, { h: "n", x: 0.5, y: 0, cursor: "ns-resize" }, { h: "ne", x: 1, y: 0, cursor: "nesw-resize" },
  { h: "w", x: 0, y: 0.5, cursor: "ew-resize" }, { h: "e", x: 1, y: 0.5, cursor: "ew-resize" },
  { h: "sw", x: 0, y: 1, cursor: "nesw-resize" }, { h: "s", x: 0.5, y: 1, cursor: "ns-resize" }, { h: "se", x: 1, y: 1, cursor: "nwse-resize" },
];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

interface Props {
  menu: { id: string; name: string; version: number; design: Design; orgId: string };
  scopeLabel: string;
}

export default function MenuEditor({ menu, scopeLabel }: Props) {
  const [design, setDesign] = useState<Design>(menu.design);
  const designRef = useRef(design);
  const [name, setName] = useState(menu.name);
  const [version, setVersion] = useState(menu.version);
  const [slideIdx, setSlideIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [conflict, setConflict] = useState(false);
  const [preview, setPreview] = useState(false);
  const [scale, setScale] = useState(0.5);

  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const undo = useRef<Design[]>([]);
  const redo = useRef<Design[]>([]);
  const lastKey = useRef<{ key: string; t: number } | null>(null);

  const slide: Slide = design.slides[Math.min(slideIdx, design.slides.length - 1)];
  const selected = slide.elements.find((e) => e.id === selectedId) ?? null;

  const flash = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(""), 2200); }, []);

  // ---------- state changes with undo ----------
  const change = useCallback((fn: (d: Design) => Design, key?: string) => {
    const prev = designRef.current;
    const next = fn(prev);
    if (next === prev) return;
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

  const addEl = (el: El) => {
    change((d) => ({ slides: d.slides.map((s, i) => (i === slideIdx ? { ...s, elements: [...s.elements, el] } : s)) }));
    setSelectedId(el.id);
  };
  const removeEl = (id: string) => { patchSlide({ elements: slide.elements.filter((e) => e.id !== id) }); setSelectedId(null); };
  const duplicateEl = (id: string) => {
    const src = slide.elements.find((e) => e.id === id);
    if (src) addEl({ ...clone(src), id: uid(), x: src.x + 30, y: src.y + 30 });
  };
  const reorder = (id: string, dir: "front" | "back") => {
    const els = slide.elements.filter((e) => e.id !== id);
    const me = slide.elements.find((e) => e.id === id)!;
    patchSlide({ elements: dir === "front" ? [...els, me] : [me, ...els] });
  };

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(designRef.current);
    designRef.current = prev; setDesign(prev); setDirty(true); lastKey.current = null;
    if (slideIdx >= prev.slides.length) setSlideIdx(prev.slides.length - 1);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(designRef.current);
    designRef.current = next; setDesign(next); setDirty(true); lastKey.current = null;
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
  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/menus/${menu.id}`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ version, name, design: designRef.current }),
      });
      const data = await res.json();
      if (res.status === 409) { setConflict(true); return; }
      if (!res.ok) throw new Error(data.error || "Save failed");
      setVersion(data.version); setDirty(false); flash("Saved — screens update within a minute");
    } catch (e: any) { flash(e.message || "Save failed"); } finally { setSaving(false); }
  }, [saving, menu.id, version, name, flash]);

  // ---------- upload (images/videos, e.g. exported from Canva) ----------
  async function upload(file: File) {
    flash("Uploading…");
    const fd = new FormData();
    fd.append("file", file); fd.append("orgId", menu.orgId);
    const res = await fetch("/api/assets", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) return flash(data.error || "Upload failed");
    const url = data.url as string;
    if (file.type.startsWith("video/")) {
      addEl({ id: uid(), type: "video", x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, assetId: data.id, fit: "contain" });
    } else {
      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: CANVAS_W, h: CANVAS_H });
        img.src = url;
      });
      const k = Math.min(CANVAS_W / dims.w, CANVAS_H / dims.h);
      const w = Math.round(dims.w * k), h = Math.round(dims.h * k);
      addEl({ id: uid(), type: "image", x: Math.round((CANVAS_W - w) / 2), y: Math.round((CANVAS_H - h) / 2), w, h, assetId: data.id, fit: "contain", radius: 0 });
    }
    flash("Added to slide");
  }

  // ---------- stage sizing ----------
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => setScale(Math.max(0.1, Math.min((el.clientWidth - 48) / CANVAS_W, (el.clientHeight - 48) / CANVAS_H)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------- drag / resize ----------
  function startDrag(e: React.PointerEvent, el: El, mode: Handle) {
    e.preventDefault(); e.stopPropagation();
    setSelectedId(el.id);
    lastKey.current = null;
    const sx = e.clientX, sy = e.clientY, o = { x: el.x, y: el.y, w: el.w, h: el.h };
    const k = scale, MIN = 24, SNAP = 10;
    // Snap an element's start / middle / end to the canvas start / middle / end when within SNAP px.
    const snapAxis = (pos: number, size: number, canvas: number) => {
      let best = 0, bestDist = SNAP;
      for (const ref of [pos, pos + size / 2, pos + size]) {
        for (const target of [0, canvas / 2, canvas]) {
          const d = target - ref;
          if (Math.abs(d) < bestDist) { best = d; bestDist = Math.abs(d); }
        }
      }
      return pos + best;
    };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / k, dy = (ev.clientY - sy) / k;
      let { x, y, w, h } = o;
      if (mode === "move") {
        x = o.x + dx; y = o.y + dy;
        x = snapAxis(x, w, CANVAS_W); y = snapAxis(y, h, CANVAS_H);
      } else {
        if (mode.includes("e")) w = o.w + dx;
        if (mode.includes("s")) h = o.h + dy;
        if (mode.includes("w")) { w = o.w - dx; x = o.x + dx; }
        if (mode.includes("n")) { h = o.h - dy; y = o.y + dy; }
        if (w < MIN) { if (mode.includes("w")) x -= MIN - w; w = MIN; }
        if (h < MIN) { if (mode.includes("n")) y -= MIN - h; h = MIN; }
      }
      patchEl(el.id, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }, "drag");
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); lastKey.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") { setPreview(false); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if (mod && e.key.toLowerCase() === "d" && selectedId) { e.preventDefault(); duplicateEl(selectedId); return; }
      if (!selectedId) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeEl(selectedId); return; }
      const step = e.shiftKey ? 10 : 1;
      const el = slide.elements.find((x) => x.id === selectedId);
      if (!el) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); patchEl(el.id, { x: el.x - step }, "nudge"); }
      if (e.key === "ArrowRight") { e.preventDefault(); patchEl(el.id, { x: el.x + step }, "nudge"); }
      if (e.key === "ArrowUp") { e.preventDefault(); patchEl(el.id, { y: el.y - step }, "nudge"); }
      if (e.key === "ArrowDown") { e.preventDefault(); patchEl(el.id, { y: el.y + step }, "nudge"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // ---------- element factories ----------
  const addText = () => addEl({ id: uid(), type: "text", x: 200, y: 200, w: 700, h: 120, text: "Your text", fontSize: 72, fontWeight: 700, fontFamily: FONTS[0].value, color: "#ffffff", align: "left" });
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

  return (
    <div className="editor">
      <div className="bar">
        <Link href="/admin/menus" className="btn sm" style={{ background: "#2a2d35", borderColor: "#3a3e48", color: "#e5e7eb" }}>← Menus</Link>
        <input className="title" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} aria-label="Menu name" />
        <span className="small" style={{ color: "#98a2b3" }}>{scopeLabel}</span>
        <span className="sp" />
        <button onClick={addText}>+ Text</button>
        <button onClick={addMenu}>+ Price list</button>
        <button onClick={addTable} title="A list with size columns, e.g. 12 oz / 16 oz">+ Price table</button>
        <button onClick={addShape}>+ Shape</button>
        <button onClick={() => fileRef.current?.click()} title="Upload an image or video — e.g. a design you exported from Canva">⬆ Image / video</button>
        <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
        <span style={{ width: 12 }} />
        <button onClick={doUndo} title="Undo (Ctrl+Z)">↶</button>
        <button onClick={doRedo} title="Redo (Ctrl+Shift+Z)">↷</button>
        <button onClick={() => setPreview(true)}>▶ Preview</button>
        <button className="primary" onClick={save} disabled={saving || (!dirty && !saving)}>{saving ? "Saving…" : dirty ? "Save" : "Saved ✓"}</button>
      </div>

      {/* slide list */}
      <div className="slides">
        {design.slides.map((s, i) => (
          <button key={s.id} className={`thumb ${i === slideIdx ? "sel" : ""}`} onClick={() => { setSlideIdx(i); setSelectedId(null); }} aria-label={`Slide ${i + 1}`}>
            <span className="n">{i + 1} · {s.duration}s</span>
            <SlideView slide={s} scale={160 / CANVAS_W} playVideo={false} />
          </button>
        ))}
        <button onClick={addSlide}>+ New slide</button>
      </div>

      {/* canvas */}
      <div className="stage" ref={stageRef} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest("[data-el]")) setSelectedId(null); }}>
        <div className="stage-inner">
          <SlideView slide={slide} scale={scale} playVideo={false}>
            {slide.elements.map((el) => (
              <div key={el.id} data-el style={{ position: "absolute", left: el.x, top: el.y, width: el.w, height: el.h, cursor: "move" }}
                onPointerDown={(e) => startDrag(e, el, "move")} />
            ))}
            {selected && (
              <div style={{ position: "absolute", left: selected.x, top: selected.y, width: selected.w, height: selected.h, outline: `${2 / scale}px solid #4dabf7`, pointerEvents: "none" }}>
                {HANDLES.map((hd) => {
                  const s = 12 / scale;
                  return (
                    <div key={hd.h} data-el onPointerDown={(e) => startDrag(e, selected, hd.h)}
                      style={{ position: "absolute", left: `calc(${hd.x * 100}% - ${s / 2}px)`, top: `calc(${hd.y * 100}% - ${s / 2}px)`, width: s, height: s,
                        background: "#fff", border: `${2 / scale}px solid #4dabf7`, borderRadius: 3 / scale, cursor: hd.cursor, pointerEvents: "auto" }} />
                  );
                })}
              </div>
            )}
          </SlideView>
        </div>
      </div>

      {/* properties */}
      <div className="panel">
        {selected ? (
          <ElementPanel el={selected} patch={(p, k) => patchEl(selected.id, p, k ?? `f:${selected.id}:${Object.keys(p)[0]}`)}
            onDelete={() => removeEl(selected.id)} onDuplicate={() => duplicateEl(selected.id)}
            onFront={() => reorder(selected.id, "front")} onBack={() => reorder(selected.id, "back")}
            onReplace={() => fileRef.current?.click()} />
        ) : (
          <>
            <h3>Slide {slideIdx + 1}</h3>
            <div className="two">
              <div><label>Background</label><input type="color" value={slide.background} onChange={(e) => patchSlide({ background: e.target.value }, "bg")} /></div>
              <div><label>Seconds on screen</label><input type="number" min={1} max={600} value={slide.duration} onChange={(e) => patchSlide({ duration: Math.max(1, Math.min(600, +e.target.value || 1)) }, "dur")} /></div>
            </div>
            <div className="btnrow">
              <button onClick={duplicateSlide}>Duplicate</button>
              <button onClick={() => moveSlide(-1)} disabled={slideIdx === 0}>↑ Move up</button>
              <button onClick={() => moveSlide(1)} disabled={slideIdx === design.slides.length - 1}>↓ Move down</button>
              <button onClick={deleteSlide}>Delete slide</button>
            </div>
            <h3>Tips</h3>
            <p style={{ color: "#98a2b3", lineHeight: 1.5 }}>
              Click anything on the slide to edit it. Drag to move, use the handles to resize, arrow keys to nudge, Delete to remove.
            </p>
            <p style={{ color: "#98a2b3", lineHeight: 1.5 }}>
              <b style={{ color: "#e5e7eb" }}>Designed it in Canva?</b> In Canva choose Share → Download and pick PNG or MP4 at 1920×1080,
              then use <b>⬆ Image / video</b> to drop it in as a slide.
            </p>
          </>
        )}
      </div>

      {preview && (
        <div style={{ position: "fixed", inset: 0, zIndex: 40 }}>
          <Slideshow design={design} />
          <button style={{ position: "fixed", top: 14, right: 14, zIndex: 41 }} onClick={() => setPreview(false)}>✕ Close preview (Esc)</button>
        </div>
      )}

      {conflict && (
        <div style={{ position: "fixed", inset: 0, background: "#000a", display: "grid", placeItems: "center", zIndex: 60 }}>
          <div style={{ background: "#1b1d22", padding: 24, borderRadius: 12, maxWidth: 420 }}>
            <h2 style={{ marginTop: 0 }}>This menu was changed elsewhere</h2>
            <p style={{ color: "#c0c5ce" }}>Someone else (perhaps our team helping with your menu) saved a newer version. Reload to see it — your unsaved changes here would be lost.</p>
            <button className="primary" onClick={() => { setDirty(false); window.location.reload(); }}>Reload latest</button>{" "}
            <button onClick={() => setConflict(false)}>Keep editing</button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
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

function ElementPanel({ el, patch, onDelete, onDuplicate, onFront, onBack, onReplace }: {
  el: El; patch: (p: Record<string, unknown>, key?: string) => void;
  onDelete: () => void; onDuplicate: () => void; onFront: () => void; onBack: () => void; onReplace: () => void;
}) {
  return (
    <>
      <h3>{{ text: "Text", shape: "Shape", image: "Image", video: "Video", menu: "Price list", table: "Price table" }[el.type]}</h3>
      <div className="btnrow">
        <button onClick={onDuplicate}>Duplicate</button>
        <button onClick={onFront}>To front</button>
        <button onClick={onBack}>To back</button>
        <button onClick={onDelete}>Delete</button>
      </div>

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
      {(el.type === "image" || el.type === "video") && (
        <>
          <div className="two">
            <div><label>Fit</label>
              <select value={el.fit} onChange={(e) => patch({ fit: e.target.value })}>
                <option value="contain">Fit inside</option><option value="cover">Fill (crop)</option>
              </select></div>
            {el.type === "image" && <Num label="Corner radius" value={el.radius} min={0} onChange={(n) => patch({ radius: n })} />}
          </div>
          <div className="btnrow"><button onClick={() => patch({ x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, fit: "cover" }, "fill")}>Fill whole slide</button></div>
          <p style={{ color: "#98a2b3", margin: "0 0 8px" }}>To swap the file, upload a new one and delete this.</p>
          <button onClick={onReplace}>⬆ Upload another</button>
        </>
      )}
      {el.type === "menu" && <MenuProps el={el} patch={patch} />}
      {el.type === "table" && <TableProps el={el} patch={patch} />}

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

function FontSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="stack"><label>Font</label>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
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
      <FontSelect value={el.fontFamily} onChange={(v) => patch({ fontFamily: v })} />
      <div className="two">
        <Num label="Title size" value={el.titleSize} min={8} onChange={(n) => patch({ titleSize: Math.max(8, n) })} />
        <Num label="Item size" value={el.itemSize} min={8} onChange={(n) => patch({ itemSize: Math.max(8, n) })} />
        <div><label>Title color</label><input type="color" value={el.titleColor} onChange={(e) => patch({ titleColor: e.target.value })} /></div>
        <div><label>Item color</label><input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value })} /></div>
        <div><label>Price color</label><input type="color" value={el.priceColor} onChange={(e) => patch({ priceColor: e.target.value })} /></div>
      </div>
      <h3>Items</h3>
      {el.items.map((it, i) => (
        <div key={i} style={{ marginBottom: 10 }}>
          <div className="itemrow">
            <input value={it.name} placeholder="Name" onChange={(e) => setItem(i, { name: e.target.value })} />
            <input value={it.price} placeholder="Price" onChange={(e) => setItem(i, { price: e.target.value })} />
            <button className="sm" title="Remove" style={{ padding: 0 }} onClick={() => patch({ items: el.items.filter((_, j) => j !== i) }, "item-del")}>✕</button>
            <input className="desc" value={it.description ?? ""} placeholder="Description (optional)" onChange={(e) => setItem(i, { description: e.target.value })} />
          </div>
          <div className="btnrow" style={{ marginBottom: 0 }}>
            <button className="sm" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
            <button className="sm" onClick={() => move(i, 1)} disabled={i === el.items.length - 1}>↓</button>
          </div>
        </div>
      ))}
      <button onClick={() => patch({ items: [...el.items, { name: "New item", price: "$0.00", description: "" }] }, "item-add")}>+ Add item</button>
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
      <FontSelect value={el.fontFamily} onChange={(v) => patch({ fontFamily: v })} />
      <div className="two">
        <Num label="Title size" value={el.titleSize} min={8} onChange={(n) => upd({ titleSize: Math.max(8, n) }, `ts:${el.id}`)} />
        <Num label="Item size" value={el.itemSize} min={8} onChange={(n) => upd({ itemSize: Math.max(8, n) }, `is:${el.id}`)} />
        <Num label="Price column width" value={el.colWidth} min={20} onChange={(n) => patch({ colWidth: Math.max(20, n) })} />
        <div><label>ALL CAPS</label>
          <select value={el.uppercase ? "1" : "0"} onChange={(e) => patch({ uppercase: e.target.value === "1" })}><option value="0">Off</option><option value="1">On</option></select></div>
        <div><label>Title color</label><input type="color" value={el.titleColor} onChange={(e) => patch({ titleColor: e.target.value })} /></div>
        <div><label>Title glow</label>
          <div style={{ display: "flex", gap: 4 }}>
            <input type="color" value={el.titleGlow || "#3b5bdb"} onChange={(e) => patch({ titleGlow: e.target.value })} />
            <button className="sm" onClick={() => patch({ titleGlow: "" })} disabled={!el.titleGlow}>Off</button></div></div>
        <div><label>Column label color</label><input type="color" value={el.headerColor} onChange={(e) => patch({ headerColor: e.target.value })} /></div>
        <div><label>Name color</label><input type="color" value={el.color} onChange={(e) => patch({ color: e.target.value })} /></div>
        <div><label>Price color</label><input type="color" value={el.priceColor} onChange={(e) => patch({ priceColor: e.target.value })} /></div>
      </div>

      <h3>Columns</h3>
      {el.columns.map((c, i) => (
        <div key={i} className="itemrow" style={{ gridTemplateColumns: "1fr 1fr 24px" }}>
          <input value={c.label} placeholder="Label (12 oz)" onChange={(e) => setCol(i, { label: e.target.value })} />
          <input value={c.group ?? ""} placeholder="Group (HOT)" onChange={(e) => setCol(i, { group: e.target.value })} />
          <button className="sm" style={{ padding: 0 }} title="Remove column"
            onClick={() => upd({ columns: el.columns.filter((_, j) => j !== i), rows: el.rows.map((r) => ({ ...r, prices: r.prices.filter((_, j) => j !== i) })) }, "col-del")}>✕</button>
        </div>
      ))}
      <button onClick={() => upd({ columns: [...el.columns, { label: "" }], rows: el.rows.map((r) => ({ ...r, prices: [...r.prices, ""] })) }, "col-add")}>+ Add column</button>

      <h3>Items</h3>
      {el.rows.map((r, ri) => (
        <div key={ri} style={{ marginBottom: 12 }}>
          <div className="itemrow" style={{ gridTemplateColumns: "1fr 24px" }}>
            <input value={r.name} placeholder="Item name" onChange={(e) => setRow(ri, { name: e.target.value })} />
            <button className="sm" style={{ padding: 0 }} title="Remove item" onClick={() => upd({ rows: el.rows.filter((_, j) => j !== ri) }, "row-del")}>✕</button>
          </div>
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
      <button onClick={() => upd({ rows: [...el.rows, { name: "New item", prices: el.columns.map(() => "") }] }, "row-add")}>+ Add item</button>
    </>
  );
}
