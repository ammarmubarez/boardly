"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import { avatarColor, initialsOf } from "@/lib/avatars";
import type { ActivityRow, Change } from "@/lib/activity";
import { Modal } from "./ui";
import { Empty } from "./page";

const KIND_LABEL: Record<string, string> = { menu: "Menus", prices: "Prices", store: "Stores", screen: "Screens", team: "Team", franchise: "Franchise", ai: "AI assistant" };

/**
 * The History feed: every change, newest first, grouped by day, with what changed (old → new) and Undo for
 * changes the viewer could make. Filters (franchise, store, person, kind) re-query the server.
 */
export function History({ initial, fixed, filters, showStore }: {
  initial: { items: ActivityRow[]; more: boolean };
  /** narrowed by the page: one franchise or one store */
  fixed: { org?: string; store?: string };
  filters: { stores: { id: string; name: string }[]; people: { id: string; name: string }[]; orgs: { id: string; name: string }[] };
  showStore: boolean;
}) {
  const [items, setItems] = useState(initial.items);
  const [more, setMore] = useState(initial.more);
  const [f, setF] = useState({ org: "", store: "", user: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<ActivityRow | null>(null);
  const first = useRef(true);

  const query = (before?: string) => {
    const p = new URLSearchParams();
    const org = fixed.org || f.org, store = fixed.store || f.store;
    if (org) p.set("org", org);
    if (store) p.set("store", store);
    if (f.user) p.set("user", f.user);
    if (f.kind) p.set("kind", f.kind);
    if (before) p.set("before", before);
    return `/api/activity?${p}`;
  };
  const load = async (append = false) => {
    setLoading(true); setError("");
    try {
      const r = await api<{ items: ActivityRow[]; more: boolean }>("GET", query(append ? items[items.length - 1]?.created_at : undefined));
      setItems(append ? [...items, ...r.items] : r.items); setMore(r.more);
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  };
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f]);

  const days = useMemo(() => {
    const out: { day: string; rows: ActivityRow[] }[] = [];
    for (const r of items) {
      const d = dayLabel(r.created_at);
      if (out[out.length - 1]?.day !== d) out.push({ day: d, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  }, [items]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLSelectElement>) => setF({ ...f, [k]: e.target.value, ...(k === "org" ? { store: "" } : {}) });
  const filtered = !!(f.org || f.store || f.user || f.kind);

  return (
    <>
      <div className="toolbar hist-filters">
        {filters.orgs.length > 1 && (
          <select className="filter" value={f.org} onChange={set("org")} aria-label="Franchise">
            <option value="">Franchise: All</option>
            {filters.orgs.map((o) => <option key={o.id} value={o.id}>Franchise: {o.name}</option>)}
          </select>
        )}
        {filters.stores.length > 1 && (
          <select className="filter" value={f.store} onChange={set("store")} aria-label="Store">
            <option value="">Store: All</option>
            {filters.stores.map((s) => <option key={s.id} value={s.id}>Store: {s.name}</option>)}
          </select>
        )}
        {filters.people.length > 1 && (
          <select className="filter" value={f.user} onChange={set("user")} aria-label="Person">
            <option value="">Person: Everyone</option>
            {filters.people.map((p) => <option key={p.id} value={p.id}>Person: {p.name}</option>)}
          </select>
        )}
        <select className="filter" value={f.kind} onChange={set("kind")} aria-label="Kind of change">
          <option value="">Type: All changes</option>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>Type: {l}</option>)}
        </select>
        {filtered && <button type="button" className="link" onClick={() => setF({ org: "", store: "", user: "", kind: "" })}>Clear</button>}
        {loading && <span className="muted small">Loading…</span>}
      </div>
      {error && <div className="err">{error}</div>}

      {items.length === 0 ? (
        <Empty icon="menu" title={filtered ? "No changes match" : "No changes yet"}
          text={filtered ? "Try another store, person or type." : "Edits to menus, prices, stores and screens show up here, with who made them. Most can be undone."} />
      ) : (
        <div className="hist">
          {days.map(({ day, rows }) => (
            <section key={day} className="hist-day">
              <h3>{day}</h3>
              <ul>
                {rows.map((r) => <Entry key={r.id} r={r} showStore={showStore} onUndo={() => setUndo(r)} />)}
              </ul>
            </section>
          ))}
          {more && <div className="center"><button type="button" className="secondary" disabled={loading} onClick={() => load(true)}>{loading ? "Loading…" : "Show older changes"}</button></div>}
        </div>
      )}
      {undo && <UndoDialog r={undo} onClose={() => setUndo(null)} onDone={() => { setUndo(null); load(); }} />}
    </>
  );
}

function Entry({ r, showStore, onUndo }: { r: ActivityRow; showStore: boolean; onUndo: () => void }) {
  const [open, setOpen] = useState(false);
  const c = avatarColor(r.user_id ?? r.id, r.user_color);
  const where = r.location_name || (r.location_id ? "" : r.action.startsWith("team") || r.action.startsWith("franchise") ? "" : "All stores");
  return (
    <li className={`hist-row${r.undone_at ? " undone" : ""}`}>
      <span className="avatar" aria-hidden style={{ width: 32, height: 32, background: c.bg, color: c.fg }}>{initialsOf(r.user_name, r.user_email ?? "")}</span>
      <div className="hist-body">
        <p className="hist-text"><b>{r.user_name || "Someone"}</b> {r.summary}</p>
        <div className="hist-meta">
          <span suppressHydrationWarning>{time(r.created_at)}</span>
          {showStore && where && <><i>·</i><span>{where}</span></>}
          <i>·</i><span>{KIND_LABEL[r.action.split(".")[0]] ?? ""}</span>
          {r.undo_of && <span className="pill none">Undo</span>}
          {r.undone_at && <span className="pill wait">Undone by {r.undone_by_name}</span>}
        </div>
        {r.details.length > 0 && (
          <>
            <button type="button" className="hist-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Show"} {r.details.length === 1 ? "the change" : `${r.details.length} changes`}
            </button>
            {open && <Changes list={r.details} />}
          </>
        )}
      </div>
      {r.can_undo && <button type="button" className="secondary sm" onClick={onUndo}>Undo</button>}
    </li>
  );
}

function Changes({ list }: { list: Change[] }) {
  return (
    <ul className="hist-changes">
      {list.slice(0, 60).map((d, i) => (
        <li key={i}>
          <span>{d.label}</span>
          {(d.from !== undefined || d.to !== undefined) && (
            <span className="hist-diff">
              {d.from !== undefined && <s>{d.from || "—"}</s>}
              {d.from !== undefined && d.to !== undefined && <i aria-hidden>→</i>}
              {d.to !== undefined && <b>{d.to || "—"}</b>}
            </span>
          )}
        </li>
      ))}
      {list.length > 60 && <li className="muted">and {list.length - 60} more</li>}
    </ul>
  );
}

function UndoDialog({ r, onClose, onDone }: { r: ActivityRow; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newer, setNewer] = useState(r.newer);
  async function go() {
    setBusy(true); setError("");
    try {
      await api("POST", `/api/activity/${r.id}/undo`, { force: newer > 0 });
      onDone();
    } catch (e: any) {
      const m = /undoes the (later change|(\d+) later changes)/.exec(e.message);
      if (m) setNewer(m[2] ? Number(m[2]) : 1);
      setError(e.message); setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Undo this change?">
      <p className="dialog-lead"><b>{r.user_name}</b> {r.summary}{r.location_name ? ` at ${r.location_name}` : ""}, <span suppressHydrationWarning>{dayLabel(r.created_at).toLowerCase()} at {time(r.created_at)}</span>.</p>
      {r.details.length > 0 && <Changes list={r.details} />}
      <p className="muted small">{whatUndoDoes(r.action)}</p>
      {newer > 0 && <div className="notice warn">It was changed again after this. Undoing it also undoes <b>{newer === 1 ? "the later change" : `${newer} later changes`}</b> to “{r.target_name}”.</div>}
      {error && !/later change/.test(error) && <div className="err">{error}</div>}
      <div className="dialog-foot inner">
        <span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={go}>{busy ? "Undoing…" : "Undo change"}</button>
      </div>
    </Modal>
  );
}

function whatUndoDoes(action: string) {
  if (/\.(add|create)$/.test(action)) return "Undo deletes it again.";
  if (action === "screen.delete") return "Undo brings the screen back with its name and menu. Its TV will need connecting again.";
  if (action === "menu.delete") return "Undo brings the menu back, on the screens and stores that showed it.";
  const tv = /^(menu|prices|screen)\./.test(action) ? " TVs showing it update within 30 seconds." : "";
  return `Undo puts it back the way it was before.${tv}`;
}

function dayLabel(iso: string) {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
