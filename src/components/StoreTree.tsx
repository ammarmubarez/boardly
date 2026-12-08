"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LocationRow, ScreenTreeRow, StoreFormOrg, TreeMenu } from "@/lib/queries";
import { Empty } from "./page";
import { Kebab } from "./ui";
import { AddScreenDialog, CreateLocationDialog, EditLocationDialog, EditOrgDialog, EditScreenDialog, ScreenActions } from "./forms";
import { AiDialog } from "./AiDialog";
import type { ScreenFormat, Slide } from "@/lib/design";
import { MenuThumb } from "./MenuThumb";

const OPEN_KEY = "boardly.storeTree.closed";

/**
 * Stores as a tree: franchise → store → screen, in one table (like Square's "Category / Item / Variation" reports).
 * Every level folds; what's folded is remembered in this browser. Every row has a ··· menu to edit it in place:
 * add a store to a franchise, edit a store's details, add or edit its screens, set up its AI assistant.
 */
export function StoreTree({ orgs, stores, screens, showOrg, emptyAction, menus = [], formOrgs = [] }: {
  orgs: { id: string; name: string }[];
  stores: LocationRow[];
  screens: ScreenTreeRow[];
  /** more than one franchise to show: add the franchise level */
  showOrg: boolean;
  emptyAction?: ReactNode;
  /** every menu of these franchises, for the edit dialogs */
  menus?: TreeMenu[];
  /** franchises stores can be added to (with their menus), for "Add store" */
  formOrgs?: StoreFormOrg[];
}) {
  const router = useRouter();
  const slides = useMemo(() => new Map(menus.map((m) => [m.id, m.slide ? { slide: m.slide, screen: m.screen ?? null } : null])), [menus]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = () => setDialog(null);
  const menusAt = (l: { id: string; org_id: string }) => menus.filter((m) => m.org_id === l.org_id && (!m.location_id || m.location_id === l.id));
  const [term, setTerm] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setClosed(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || "[]"))); } catch {}
  }, []);
  const toggle = (id: string) => setClosed((c) => {
    const n = new Set(c);
    if (n.has(id)) n.delete(id); else n.add(id);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...n])); } catch {}
    return n;
  });
  const setAll = (close: boolean) => {
    const n = new Set(close ? [...orgs.map((o) => o.id), ...stores.map((s) => s.id)] : []);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...n])); } catch {}
    setClosed(n);
  };

  const t = term.trim().toLowerCase();
  const has = (...v: (string | null | undefined)[]) => v.some((x) => x?.toLowerCase().includes(t));
  const tree = useMemo(() => {
    const byStore = new Map<string, ScreenTreeRow[]>();
    for (const s of screens) byStore.set(s.location_id, [...(byStore.get(s.location_id) ?? []), s]);
    return orgs.map((o) => {
      const orgHit = !t || has(o.name);
      const list = stores.filter((l) => l.org_id === o.id).map((l) => {
        const all = byStore.get(l.id) ?? [];
        const storeHit = orgHit || has(l.name, l.city, l.state, l.enroll_code);
        const tvs = storeHit ? all : all.filter((s) => has(s.name, s.menu_name));
        return { store: l, screens: tvs, visible: storeHit || tvs.length > 0 };
      }).filter((x) => x.visible);
      return { org: o, stores: list, visible: orgHit || list.length > 0 };
    }).filter((x) => x.visible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgs, stores, screens, t]);

  if (stores.length === 0 && (!showOrg || orgs.length === 0)) {
    return <Empty icon="store" title="No stores yet" text="Add a store to get its 8-digit code, then connect its TVs." action={emptyAction} />;
  }
  // while searching everything that matches is shown, folded or not
  const isOpen = (id: string) => !!t || !closed.has(id);
  const open = (href: string) => (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(href); };
  const lvl = showOrg ? 0 : -1;

  return (
    <>
      <div className="toolbar">
        <label className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder={showOrg ? "Search franchises, stores, TVs" : "Search stores and TVs"} aria-label="Search" />
        </label>
        <span className="toolbar-end">
          <button type="button" className="secondary sm" onClick={() => setAll(false)}>Expand all</button>
          <button type="button" className="secondary sm" onClick={() => setAll(true)}>Collapse all</button>
        </span>
      </div>
      <div className="tbl-wrap"><table className="tbl tree">
        <thead>
          <tr>
            <th>{showOrg ? "Franchise / Store / TV" : "Store / TV"}</th>
            <th>TVs</th>
            <th>Showing</th>
            <th>Store code</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {tree.map(({ org, stores: list }) => {
            const storeRows = list.map(({ store: l, screens: tvs }) => {
              const href = `/admin/locations/${l.id}`;
              const rows = [
                <tr key={l.id} className="clickable t-store" onClick={open(href)}>
                  <td>
                    <span className="t-name" style={{ paddingLeft: (lvl + 1) * 28 }}>
                      <Chevron open={isOpen(l.id)} onClick={() => toggle(l.id)} label={l.name} empty={tvs.length === 0} />
                      <StoreIcon />
                      <span>
                        <Link className="rowlink" href={href}>{l.name}</Link>
                        {(l.city || l.state) && <small>{[l.city, l.state].filter(Boolean).join(", ")}</small>}
                      </span>
                    </span>
                  </td>
                  <td><StorePill l={l} /></td>
                  <td>
                    <span className="t-store-menus">
                      {l.menu_name ? <Showing name={l.menu_name} slide={slides.get(l.default_menu_id ?? "")} /> : <span className="muted">No default menu</span>}
                      <Link className="btn secondary sm" href={`${href}/menus`} onClick={(e) => e.stopPropagation()}>
                        All menus{menus.length > 0 && ` (${menusAt(l).length})`}
                      </Link>
                    </span>
                  </td>
                  <td><code className="mono">{l.enroll_code.slice(0, 4)} {l.enroll_code.slice(4)}</code></td>
                  <td className="right">
                    <Kebab label={`${l.name} actions`} items={[
                      { label: "Edit store details", onClick: () => setDialog({ k: "editStore", store: l }) },
                      { label: "Add screen", onClick: () => setDialog({ k: "addScreen", store: l }) },
                      { label: "AI assistant", onClick: () => setDialog({ k: "ai", orgId: l.org_id, storeId: l.id, name: l.name }) },
                      { label: "Open store page", onClick: () => router.push(href) },
                    ]} />
                  </td>
                </tr>,
              ];
              if (isOpen(l.id)) {
                for (const s of tvs) rows.push(
                  <tr key={s.id} className="clickable t-screen" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) setDialog({ k: "editScreen", screen: s, store: l }); }}>
                    <td>
                      <span className="t-name" style={{ paddingLeft: (lvl + 2) * 28 }}>
                        <span className="t-chev-space" aria-hidden />
                        <TvIcon />
                        <span>{s.name}</span>
                      </span>
                    </td>
                    <td><ScreenStatus s={s} /></td>
                    <td>{s.menu_name ? <Showing name={s.menu_name} slide={slides.get(s.menu_id ?? "")} />
                      : l.menu_name ? <Showing name={l.menu_name} note="store default" slide={slides.get(l.default_menu_id ?? "")} />
                      : <span className="muted">—</span>}</td>
                    <td />
                    {/* the menu's dialogs live in this cell: clicks in them mustn't reach the row (which opens Edit screen) */}
                    <td className="right" onClick={(e) => e.stopPropagation()}>
                      <ScreenActions label={`${s.name} actions`} screen={s}
                        others={screens.filter((x) => x.location_id === l.id && x.id !== s.id)}
                        lead={[{ label: "Edit screen", onClick: () => setDialog({ k: "editScreen", screen: s, store: l }) }]}
                        extra={[{ label: "Open store page", onClick: () => router.push(href) }]} />
                    </td>
                  </tr>,
                );
              }
              return rows;
            });
            if (!showOrg) return storeRows;
            const sc = list.reduce((n, x) => n + x.store.screens, 0), on = list.reduce((n, x) => n + x.store.online, 0);
            return [
              <tr key={org.id} className="t-org">
                <td>
                  <span className="t-name">
                    <Chevron open={isOpen(org.id)} onClick={() => toggle(org.id)} label={org.name} empty={list.length === 0} />
                    <span>
                      <Link className="rowlink" href={`/admin/orgs/${org.id}`}>{org.name}</Link>
                      <small>{list.length} store{list.length === 1 ? "" : "s"}</small>
                    </span>
                  </span>
                </td>
                <td>{sc > 0 ? <span className={`pill ${on === sc ? "on" : on === 0 ? "off" : "wait"}`}>{on}/{sc} online</span> : <span className="muted">None</span>}</td>
                <td />
                <td />
                <td className="right">
                  <Kebab label={`${org.name} actions`} items={[
                    ...(formOrgs.some((o) => o.id === org.id) ? [{ label: "Add store", onClick: () => setDialog({ k: "addStore", orgId: org.id }) }] : []),
                    { label: "Rename franchise", onClick: () => setDialog({ k: "editOrg", org }) },
                    { label: "AI assistant", onClick: () => router.push(`/admin/orgs/${org.id}/ai`) },
                    { label: "Open franchise page", onClick: () => router.push(`/admin/orgs/${org.id}`) },
                  ]} />
                </td>
              </tr>,
              ...(isOpen(org.id) ? storeRows : []),
            ];
          })}
          {tree.length === 0 && <tr><td colSpan={5} className="muted center">Nothing matches “{term}”.</td></tr>}
        </tbody>
      </table></div>
      {/* dialogs live outside the table so clicks in them don't reach the rows */}
      {dialog?.k === "addStore" && <CreateLocationDialog orgs={formOrgs} orgId={dialog.orgId} onClose={closeDialog} />}
      {dialog?.k === "editOrg" && <EditOrgDialog org={dialog.org} onClose={closeDialog} />}
      {dialog?.k === "editStore" && (
        <EditLocationDialog loc={dialog.store} menus={menusAt(dialog.store)} canDelete redirect={typeof window === "undefined" ? "/admin/locations" : window.location.pathname} onClose={closeDialog} />
      )}
      {dialog?.k === "addScreen" && <AddScreenDialog locationId={dialog.store.id} storeName={dialog.store.name} menus={menusAt(dialog.store)} defaultMenuId={dialog.store.default_menu_id} onClose={closeDialog} />}
      {dialog?.k === "editScreen" && <EditScreenDialog screen={dialog.screen} menus={menusAt(dialog.store)} defaultMenuId={dialog.store.default_menu_id} onClose={closeDialog} />}
      {dialog?.k === "ai" && <AiDialog orgId={dialog.orgId} storeId={dialog.storeId} name={dialog.name} onClose={closeDialog} />}
    </>
  );
}

type Dialog =
  | { k: "addStore"; orgId: string }
  | { k: "editOrg"; org: { id: string; name: string } }
  | { k: "editStore"; store: LocationRow }
  | { k: "addScreen"; store: LocationRow }
  | { k: "editScreen"; screen: ScreenTreeRow; store: LocationRow }
  | { k: "ai"; orgId: string; storeId?: string; name: string };

/** A menu's name with a small picture of its first slide; pointing at the picture shows it bigger. */
function Showing({ name, slide: shown, note }: { name: string; slide?: { slide: Slide; screen: ScreenFormat | null } | null; note?: string }) {
  const slide = shown?.slide;
  const [big, setBig] = useState(false);
  // the Stores page can list hundreds of TVs: draw a picture only once its row scrolls into view
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <span className="t-showing">
      <span className="t-thumb" ref={ref} onMouseEnter={() => setBig(true)} onMouseLeave={() => setBig(false)}>
        {slide && seen ? <MenuThumb slide={slide} screen={shown?.screen} w={THUMB_W} /> : <span className="t-thumb-none" />}
        {big && slide && <span className="t-thumb-big" role="tooltip"><MenuThumb slide={slide} screen={shown?.screen} w={BIG_W} /></span>}
      </span>
      <span className={note ? "muted" : undefined}>{name}{note && ` (${note})`}</span>
    </span>
  );
}
const THUMB_W = 80, BIG_W = 400;

function Chevron({ open, onClick, label, empty }: { open: boolean; onClick: () => void; label: string; empty?: boolean }) {
  if (empty) return <span className="t-chev-space" aria-hidden />;
  return (
    <button type="button" className="t-chev" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${label}`} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden
        style={{ transform: open ? "rotate(90deg)" : undefined }}><path d="m9 6 6 6-6 6" /></svg>
    </button>
  );
}

function StorePill({ l }: { l: LocationRow }) {
  if (l.screens === 0 && l.waiting === 0) return <span className="muted">None</span>;
  return (
    <span className="pills">
      {l.screens > 0 && <span className={`pill ${l.online === l.screens ? "on" : l.online === 0 ? "off" : "wait"}`}>{l.online}/{l.screens} online</span>}
      {l.waiting > 0 && <span className="pill none">{l.waiting} waiting for a TV</span>}
    </span>
  );
}

function ScreenStatus({ s }: { s: ScreenTreeRow }) {
  if (!s.claimed) return <span className="t-status"><i className="dot none" />No TV connected</span>;
  if (s.online) return <span className="t-status"><i className="dot on" />Online</span>;
  return <span className="t-status"><i className="dot off" />Offline{s.last_seen_at && <span className="muted" suppressHydrationWarning> · {ago(s.last_seen_at)}</span>}</span>;
}

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const StoreIcon = () => (
  <svg className="t-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 10v10h16V10M3 10l2-6h14l2 6M3 10h18M10 20v-5h4v5" />
  </svg>
);
const TvIcon = () => (
  <svg className="t-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 5h18v12H3zM8 21h8" />
  </svg>
);
