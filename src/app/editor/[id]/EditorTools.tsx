"use client";
import { useEffect, useMemo, useState } from "react";
import type { BrandKit, Canvas, Design, El, MenuEl, ScreenFormat, Slide, TableEl } from "@/lib/design";
import { BADGES, type BadgeId } from "@/lib/badges";
import { lintSlide } from "@/lib/readability";
import { reflowElement } from "@/lib/reflow";
import { diffDesigns } from "@/lib/diff";
import { api } from "@/lib/client";
import { Modal } from "@/components/ui";

interface LibraryItem {
  id: string;
  name: string;
  kind: string;
  element: El;
  created_at: string;
}

const elLabel = (el: El) => {
  if (el.type === "table" || el.type === "menu") return el.title?.trim() || (el.type === "table" ? "Price table" : "Price list");
  if (el.type === "text") return el.text.trim().slice(0, 22) || "Text";
  if (el.type === "image") return el.logo ? "Logo" : "Image";
  if (el.type === "video") return "Video";
  if (el.type === "html") return "HTML board";
  return "Shape";
};

/** Realistic TV bezel frame & seam gap overlay for 2-TV and 3-TV wide menus (#4). */
export function BezelOverlay({ cv, scale, across }: { cv: Canvas; scale: number; across: number }) {
  if (across <= 1) return null;
  const tvW = (cv.w / across) * scale;
  const h = cv.h * scale;
  return (
    <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 12 }}>
      {Array.from({ length: across }, (_, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: i * tvW,
            top: 0,
            width: tvW,
            height: h,
            boxSizing: "border-box",
            border: "5px solid #09090b",
            boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.14)",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 6,
              left: 8,
              background: "rgba(9,9,11,0.82)",
              color: "#e4e4e7",
              fontSize: 11,
              fontWeight: 700,
              padding: "2px 7px",
              borderRadius: 999,
            }}
          >
            TV {i + 1}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Compact dietary / allergen / Best Seller badge toggle strip for TableProps & MenuProps (#14). */
export function RowBadgePicker({ badges, onChange }: { badges?: BadgeId[]; onChange: (next: BadgeId[] | undefined) => void }) {
  const active = new Set(badges ?? []);
  const toggle = (id: BadgeId) => {
    const next = new Set(active);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next.size ? [...next] : undefined);
  };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
      {BADGES.map((b) => {
        const on = active.has(b.id);
        return (
          <button
            key={b.id}
            type="button"
            onClick={() => toggle(b.id)}
            title={b.label}
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              padding: "2px 7px",
              borderRadius: 999,
              border: on ? `1px solid ${b.bg}` : "1px solid var(--line-2)",
              background: on ? b.bg : "transparent",
              color: on ? b.fg : "var(--muted)",
              cursor: "pointer",
            }}
          >
            {b.short}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Compact stage power bar combining:
 *  - Zoom + Fit (#9)
 *  - Collapsible Layers panel (#9)
 *  - 10-Foot Readability & WCAG Contrast Linter (#11)
 *  - Multi-TV Bezel Preview toggle (#4)
 *  - Smart Auto-Reflow button for selected table/menu (#12)
 *  - Franchise Brand Kit swatches (#10)
 *  - Reusable Section Library (#13)
 *  - Visual Draft Diff modal (#15)
 */
export function EditorPowerBar({
  orgId,
  slide,
  screen,
  liveDesign,
  currentDesign,
  selected,
  zoom,
  onZoom,
  bezels,
  onBezels,
  onSelect,
  onReorder,
  onToggleLock,
  onReflow,
  onInsertElement,
  onApplyColor,
}: {
  orgId: string;
  slide: Slide;
  screen?: ScreenFormat;
  liveDesign: Design;
  currentDesign: Design;
  selected: El | null;
  zoom: number;
  onZoom: (z: number) => void;
  bezels: boolean;
  onBezels: (on: boolean) => void;
  onSelect: (id: string) => void;
  onReorder: (id: string, dir: "front" | "back") => void;
  onToggleLock: (id: string) => void;
  onReflow: (id: string, replacement: El[]) => void;
  onInsertElement: (el: El) => void;
  onApplyColor: (hex: string) => void;
}) {
  const [pop, setPop] = useState<"layers" | "lint" | "library" | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  const [brandKit, setBrandKit] = useState<BrandKit | null>(null);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libBusy, setLibBusy] = useState(false);

  const issues = useMemo(() => lintSlide(slide, screen), [slide, screen]);
  const diff = useMemo(() => (diffOpen ? diffDesigns(liveDesign, currentDesign) : null), [diffOpen, liveDesign, currentDesign]);
  const across = screen?.across ?? 1;

  useEffect(() => {
    api<BrandKit>("GET", `/api/orgs/${orgId}/brand-kit`).then(setBrandKit).catch(() => {});
  }, [orgId]);

  const loadLibrary = () => {
    api<LibraryItem[]>("GET", `/api/orgs/${orgId}/library`).then(setLibrary).catch(() => {});
  };

  const saveToLibrary = async () => {
    if (!selected) return;
    const name = window.prompt("Name for this reusable section:", elLabel(selected));
    if (!name?.trim()) return;
    setLibBusy(true);
    try {
      const item = await api<LibraryItem>("POST", `/api/orgs/${orgId}/library`, { name: name.trim(), element: selected });
      setLibrary((prev) => [item, ...prev]);
      setPop("library");
    } finally {
      setLibBusy(false);
    }
  };

  const deleteFromLibrary = async (id: string) => {
    await api("DELETE", `/api/orgs/${orgId}/library/${id}`).catch(() => {});
    setLibrary((prev) => prev.filter((x) => x.id !== id));
  };

  const canReflow = selected && (selected.type === "table" || selected.type === "menu");

  return (
    <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 6 }}>
      {/* Zoom controls (#9) */}
      <div className="st-grp" style={{ display: "inline-flex", alignItems: "center", gap: 2, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 999, padding: "2px 4px", fontSize: 12 }}>
        <button type="button" className="btn ghost sm" style={{ padding: "2px 8px", height: 26 }} onClick={() => onZoom(Math.max(0.5, Math.round((zoom - 0.25) * 100) / 100))} aria-label="Zoom out">−</button>
        <span style={{ minWidth: 42, textAlign: "center", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{Math.round(zoom * 100)}%</span>
        <button type="button" className="btn ghost sm" style={{ padding: "2px 8px", height: 26 }} onClick={() => onZoom(Math.min(3.5, Math.round((zoom + 0.25) * 100) / 100))} aria-label="Zoom in">+</button>
        {zoom !== 1 && <button type="button" className="btn ghost sm" style={{ padding: "2px 8px", height: 26 }} onClick={() => onZoom(1)}>Fit</button>}
      </div>

      {/* Layers button (#9) */}
      <button type="button" className={`btn ${pop === "layers" ? "primary" : "secondary"} sm`} style={{ height: 28, fontSize: 12 }} onClick={() => setPop(pop === "layers" ? null : "layers")}>
        Layers ({slide.elements.length})
      </button>

      {/* 10-Foot Readability Linter (#11) */}
      <button
        type="button"
        className={`btn ${pop === "lint" ? "primary" : "secondary"} sm`}
        style={{ height: 28, fontSize: 12, color: pop === "lint" ? undefined : issues.length ? "var(--warn, #d97706)" : "var(--ok, #15803d)" }}
        onClick={() => setPop(pop === "lint" ? null : "lint")}
      >
        {issues.length ? `⚠ ${issues.length} readability` : "✓ 10-ft OK"}
      </button>

      {/* Multi-TV Bezel Preview (#4) */}
      {across > 1 && (
        <button type="button" className={`btn ${bezels ? "primary" : "secondary"} sm`} style={{ height: 28, fontSize: 12 }} onClick={() => onBezels(!bezels)}>
          {bezels ? "Hide TV bezels" : `Preview ${across}-TV bezels`}
        </button>
      )}

      {/* Auto-Reflow (#12) */}
      {canReflow && (
        <button
          type="button"
          className="btn secondary sm"
          style={{ height: 28, fontSize: 12 }}
          title="Automatically tighten spacing or split into 2 balanced columns to fit the TV"
          onClick={() => onReflow(selected.id, reflowElement(selected as TableEl | MenuEl, screen))}
        >
          Auto-reflow
        </button>
      )}

      {/* Section Library (#13) */}
      <button
        type="button"
        className={`btn ${pop === "library" ? "primary" : "secondary"} sm`}
        style={{ height: 28, fontSize: 12 }}
        onClick={() => {
          if (pop !== "library") loadLibrary();
          setPop(pop === "library" ? null : "library");
        }}
      >
        Library
      </button>

      {/* Visual Diff (#15) */}
      <button type="button" className="btn secondary sm" style={{ height: 28, fontSize: 12 }} onClick={() => setDiffOpen(true)}>
        Review diff
      </button>

      {/* Brand Kit quick swatches (#10) */}
      {selected && brandKit?.colors && brandKit.colors.length > 0 && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 6px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)" }} title="Brand Kit colors — click to apply">
          <span style={{ fontSize: 11, color: "var(--muted)" }}>Brand:</span>
          {brandKit.colors.slice(0, 6).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onApplyColor(c)}
              aria-label={`Apply brand color ${c}`}
              style={{ width: 16, height: 16, borderRadius: "50%", background: c, border: "1px solid rgba(0,0,0,0.2)", cursor: "pointer", padding: 0 }}
            />
          ))}
        </div>
      )}

      {/* Layers Popover */}
      {pop === "layers" && (
        <div style={{ position: "absolute", bottom: 36, left: "50%", transform: "translateX(-50%)", width: 290, maxHeight: 280, overflowY: "auto", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 12px 32px rgba(0,0,0,0.18)", padding: 10, zIndex: 30 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12, fontWeight: 700 }}>
            <span>Slide Layers (top first)</span>
            <button type="button" className="btn ghost sm" onClick={() => setPop(null)}>Close</button>
          </div>
          {slide.elements.length === 0 && <p className="muted small">No elements on this slide.</p>}
          {[...slide.elements].reverse().map((el) => {
            const isSel = selected?.id === el.id;
            return (
              <div key={el.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 6px", borderRadius: 6, background: isSel ? "var(--soft)" : "transparent", fontSize: 12.5 }}>
                <button type="button" onClick={() => onSelect(el.id)} style={{ flex: 1, textAlign: "left", background: "none", border: 0, cursor: "pointer", color: "var(--ink)", fontWeight: isSel ? 700 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {elLabel(el)} <span style={{ color: "var(--muted)", fontSize: 11 }}>({el.type})</span>
                </button>
                <button type="button" title="Bring to front" onClick={() => onReorder(el.id, "front")} style={{ background: "none", border: 0, cursor: "pointer", fontSize: 12 }}>↑</button>
                <button type="button" title="Send to back" onClick={() => onReorder(el.id, "back")} style={{ background: "none", border: 0, cursor: "pointer", fontSize: 12 }}>↓</button>
                <button type="button" title={el.locked ? "Unlock" : "Lock"} onClick={() => onToggleLock(el.id)} style={{ background: "none", border: 0, cursor: "pointer", fontSize: 11, color: el.locked ? "var(--accent)" : "var(--muted)" }}>
                  {el.locked ? "Locked" : "Lock"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Readability Lint Popover */}
      {pop === "lint" && (
        <div style={{ position: "absolute", bottom: 36, left: "50%", transform: "translateX(-50%)", width: 340, maxHeight: 280, overflowY: "auto", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 12px 32px rgba(0,0,0,0.18)", padding: 10, zIndex: 30 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12, fontWeight: 700 }}>
            <span>10-Foot Readability &amp; Contrast Check</span>
            <button type="button" className="btn ghost sm" onClick={() => setPop(null)}>Close</button>
          </div>
          {issues.length === 0 ? (
            <p className="muted small">Everything on this slide passes 10-foot font size, WCAG contrast, and TV bezel checks.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {issues.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => { onSelect(it.elId); setPop(null); }}
                  style={{ textAlign: "left", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--bg)", cursor: "pointer", fontSize: 12, color: "var(--ink)" }}
                >
                  <strong style={{ color: it.severity === "error" ? "var(--bad, #dc2626)" : "var(--warn, #d97706)" }}>
                    {it.severity === "error" ? "Seam: " : "Tip: "}
                  </strong>
                  {it.message}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section Library Popover */}
      {pop === "library" && (
        <div style={{ position: "absolute", bottom: 36, left: "50%", transform: "translateX(-50%)", width: 320, maxHeight: 300, overflowY: "auto", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 12px 32px rgba(0,0,0,0.18)", padding: 10, zIndex: 30 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12, fontWeight: 700 }}>
            <span>Franchise Section Library</span>
            <button type="button" className="btn ghost sm" onClick={() => setPop(null)}>Close</button>
          </div>
          {selected && (
            <button type="button" className="btn primary sm" style={{ width: "100%", marginBottom: 8 }} disabled={libBusy} onClick={saveToLibrary}>
              {libBusy ? "Saving…" : `+ Save “${elLabel(selected)}” to Library`}
            </button>
          )}
          {library.length === 0 ? (
            <p className="muted small">No saved sections yet. Select any price table, list, or banner and save it here to reuse across menus.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {library.map((item) => (
                <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12.5 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>{item.kind}</div>
                  </div>
                  <button type="button" className="btn secondary sm" onClick={() => { onInsertElement(item.element); setPop(null); }}>Insert</button>
                  <button type="button" className="btn ghost sm" onClick={() => deleteFromLibrary(item.id)} aria-label="Remove">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Visual Version Diff Modal (#15) */}
      <Modal open={diffOpen} onClose={() => setDiffOpen(false)} title="Changes since live version" width={540}
        footer={<><span className="sp" /><button type="button" className="btn primary" onClick={() => setDiffOpen(false)}>Done</button></>}>
        {diff && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13 }}>
            {diff.totalChanges === 0 ? (
              <p className="muted">No differences from the live menu.</p>
            ) : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <span className="pill">{diff.pricesChanged.length} price changes</span>
                  <span className="pill">{diff.itemsAdded.length} added</span>
                  <span className="pill">{diff.itemsRemoved.length} removed</span>
                  <span className="pill">{diff.layoutChanges} layout/style updates</span>
                  {diff.slidesBefore !== diff.slidesAfter && (
                    <span className="pill">Slides: {diff.slidesBefore} → {diff.slidesAfter}</span>
                  )}
                </div>
                {diff.pricesChanged.length > 0 && (
                  <div>
                    <h4 style={{ margin: "0 0 6px", fontSize: 12, textTransform: "uppercase", color: "var(--muted)" }}>Price changes</h4>
                    {diff.pricesChanged.map((c) => (
                      <div key={c.key} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                        <span>{c.label}</span>
                        <span><s style={{ color: "var(--muted)", marginRight: 6 }}>{c.from}</s><b>{c.to}</b></span>
                      </div>
                    ))}
                  </div>
                )}
                {diff.itemsAdded.length > 0 && (
                  <div>
                    <h4 style={{ margin: "0 0 6px", fontSize: 12, textTransform: "uppercase", color: "var(--ok, #15803d)" }}>Added items</h4>
                    {diff.itemsAdded.map((c) => (
                      <div key={c.key} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
                        <span>+ {c.label}</span><b>{c.to}</b>
                      </div>
                    ))}
                  </div>
                )}
                {diff.itemsRemoved.length > 0 && (
                  <div>
                    <h4 style={{ margin: "0 0 6px", fontSize: 12, textTransform: "uppercase", color: "var(--bad, #dc2626)" }}>Removed items</h4>
                    {diff.itemsRemoved.map((c) => (
                      <div key={c.key} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
                        <span>− {c.label}</span><span className="muted">{c.from}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
