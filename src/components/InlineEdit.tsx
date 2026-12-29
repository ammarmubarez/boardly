"use client";
/**
 * In-place editing on the slide (Canva-style): the same layout as SlideView's static renderers, but every piece of
 * text is a real input. Row metrics come from tableMetrics so nothing jumps when you enter / leave edit mode.
 */
import type { CSSProperties } from "react";
import { noteLines, tableMetrics, uid, type MenuEl, type TableEl, type TextEl } from "@/lib/design";
import { lineUnder, PanelBox, tableTitleStyle, titleFace } from "@/components/SlideView";

type Commit<T> = (p: Partial<T>, key: string) => void;

export function EditableText({ el, commit, onBlur }: { el: TextEl; commit: Commit<TextEl>; onBlur: (e: React.FocusEvent) => void }) {
  return (
    <textarea
      className="ie-text" autoFocus spellCheck={false} value={el.text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => commit({ text: e.target.value }, `txt:${el.id}`)}
      onBlur={onBlur}
      style={{ fontSize: el.fontSize, fontWeight: el.fontWeight, fontFamily: el.fontFamily, color: el.color, textAlign: el.align }}
    />
  );
}

export function EditableTable({ el, commit }: { el: TableEl; commit: Commit<TableEl> }) {
  const m = tableMetrics(el);
  const cols = el.columns.length;
  const grid: CSSProperties = { display: "grid", gridTemplateColumns: `minmax(0, 1fr)${cols ? ` repeat(${cols}, ${el.colWidth}px)` : ""}` };
  const up: CSSProperties = el.uppercase ? { textTransform: "uppercase" } : {};
  const center: CSSProperties = { textAlign: "center" };

  const setRow = (i: number, p: Partial<TableEl["rows"][number]>) =>
    commit({ rows: el.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) }, `row:${el.id}:${i}:${Object.keys(p)[0]}`);
  const setPrice = (ri: number, ci: number, v: string) => {
    const prices = [...el.rows[ri].prices]; while (prices.length < cols) prices.push("");
    prices[ci] = v; setRow(ri, { prices });
  };
  const setCol = (i: number, p: Partial<TableEl["columns"][number]>) =>
    commit({ columns: el.columns.map((c, j) => (j === i ? { ...c, ...p } : c)) }, `col:${el.id}:${i}:${Object.keys(p)[0]}`);

  const groups: { label: string; start: number; span: number }[] = [];
  el.columns.forEach((c, i) => {
    const g = c.group ?? "";
    const last = groups[groups.length - 1];
    if (last && last.label === g) last.span++;
    else groups.push({ label: g, start: i, span: 1 });
  });

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", fontFamily: el.fontFamily, color: el.color, fontWeight: 700 }}>
      <PanelBox p={el.panel} />
      <div style={{ position: "relative" }}>
      {m.hasGroups && (
        <div style={{ ...grid, height: m.groupH, color: el.headerColor, fontSize: el.itemSize }}>
          <div />
          {groups.map((g, i) => (
            <div key={i} style={{ gridColumn: `${g.start + 2} / span ${g.span}`, display: "flex", alignItems: "center" }}>
              <input className="ie" style={center} value={g.label} placeholder="Group"
                onChange={(e) => commit({ columns: el.columns.map((c, ci) => (ci >= g.start && ci < g.start + g.span ? { ...c, group: e.target.value } : c)) }, `grp:${el.id}:${g.start}`)} />
            </div>
          ))}
        </div>
      )}
      {m.hasHeader && (
        <div style={{ ...grid, height: m.headerH, alignItems: "center", marginBottom: m.gapH }}>
          <input className="ie" value={el.title} placeholder="Section title" onChange={(e) => commit({ title: e.target.value }, `t:${el.id}`)}
            style={{ ...titleFace(el), ...tableTitleStyle(el), ...(el.titleBg ? { width: "auto", maxWidth: "100%", fieldSizing: "content" } : {}) } as CSSProperties} />
          {el.columns.map((c, i) => (
            <div key={i} style={{ position: "relative", color: el.headerColor, fontSize: el.itemSize }}>
              <input className="ie" style={center} value={c.label} placeholder="12 oz" onChange={(e) => setCol(i, { label: e.target.value })} />
              {el.columns.length > 1 && (
                <button className="ie-x" title="Remove column"
                  onClick={() => commit({ columns: el.columns.filter((_, j) => j !== i), rows: el.rows.map((r) => ({ ...r, prices: r.prices.filter((_, j) => j !== i), ...(r.pos ? { pos: r.pos.filter((_, j) => j !== i) } : null) })) }, "col-del")}>×</button>
              )}
            </div>
          ))}
        </div>
      )}
      {el.rows.map((r, ri) => (
        <div key={ri} className="ie-row" style={{ ...grid, height: m.rowHeights[ri], alignItems: "start", position: "relative", ...lineUnder(ri < el.rows.length - 1 ? el.rowLine : "") }}>
          <div style={{ minWidth: 0 }}>
            <input className="ie" value={r.name} placeholder="Item name" onChange={(e) => setRow(ri, { name: e.target.value })}
              style={{ ...up, fontSize: el.itemSize, height: m.rowH, lineHeight: `${m.rowH}px` }} />
            {r.note !== undefined && r.note !== "" && (
              <textarea className="ie" rows={noteLines(r.note).length} value={noteLines(r.note).join("\n")} onChange={(e) => setRow(ri, { note: e.target.value })}
                style={{ ...up, fontSize: m.noteSize, lineHeight: `${m.noteLineH}px`, whiteSpace: "pre", marginTop: -m.noteGap, opacity: 0.9, resize: "none", overflow: "hidden", height: noteLines(r.note).length * m.noteLineH }} />
            )}
          </div>
          {el.columns.map((_, ci) => (
            <input key={ci} className="ie" style={{ ...center, height: m.rowH, fontSize: el.itemSize, color: el.priceColor }}
              value={r.prices[ci] ?? ""} onChange={(e) => setPrice(ri, ci, e.target.value)} />
          ))}
          <button className="ie-del" title="Remove this line" onClick={() => commit({ rows: el.rows.filter((_, j) => j !== ri) }, "row-del")}>×</button>
        </div>
      ))}
      <button className="ie-btn" style={{ top: m.total + 14, left: 0 }}
        onClick={() => commit({ rows: [...el.rows, { id: uid(), name: "New item", prices: el.columns.map(() => "") }] }, "row-add")}>+ Add line</button>
      <button className="ie-btn" style={{ top: m.groupH, left: "100%", marginLeft: 16 }}
        onClick={() => commit({ columns: [...el.columns, { id: uid(), label: "" }], rows: el.rows.map((r) => ({ ...r, prices: [...r.prices, ""] })) }, "col-add")}>+ Column</button>
      </div>
    </div>
  );
}

export function EditableMenu({ el, commit }: { el: MenuEl; commit: Commit<MenuEl> }) {
  const setItem = (i: number, p: Partial<MenuEl["items"][number]>) =>
    commit({ items: el.items.map((it, j) => (j === i ? { ...it, ...p } : it)) }, `item:${el.id}:${i}:${Object.keys(p)[0]}`);
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", fontFamily: el.fontFamily, color: el.color }}>
      <PanelBox p={el.panel} />
      <div style={{ position: "relative" }}>
      <input className="ie" value={el.title} placeholder="Section title" onChange={(e) => commit({ title: e.target.value }, `t:${el.id}`)}
        style={{ ...titleFace(el), fontSize: el.titleSize, fontWeight: 800, color: el.titleColor, lineHeight: 1.1, marginBottom: el.itemSize * 0.5 }} />
      {el.items.map((it, i) => (
        <div key={i} className="ie-row" style={{ position: "relative", marginBottom: el.itemSize * 0.45, ...lineUnder(i < el.items.length - 1 ? el.rowLine : "") }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 14, fontSize: el.itemSize, fontWeight: 600, lineHeight: 1.2 }}>
            <input className="ie" style={{ flex: 1 }} value={it.name} placeholder="Item" onChange={(e) => setItem(i, { name: e.target.value })} />
            <input className="ie" style={{ width: el.itemSize * 4, textAlign: "right", color: el.priceColor, fontWeight: 800 }} value={it.price} placeholder="Price" onChange={(e) => setItem(i, { price: e.target.value })} />
          </div>
          {it.description !== undefined && it.description !== "" && (
            <input className="ie" style={{ fontSize: el.itemSize * 0.62, opacity: 0.75, marginTop: 2 }} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} />
          )}
          <button className="ie-del" title="Remove this line" onClick={() => commit({ items: el.items.filter((_, j) => j !== i) }, "item-del")}>×</button>
        </div>
      ))}
      <button className="ie-btn" style={{ marginTop: 8 }}
        onClick={() => commit({ items: [...el.items, { id: uid(), name: "New item", price: "$0.00", description: "" }] }, "item-add")}>+ Add line</button>
      </div>
    </div>
  );
}
