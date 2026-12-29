"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LocationRow, StoreFormOrg, TreeMenu } from "@/lib/queries";
import { AiDialog } from "./AiDialog";
import { AddScreenDialog, CreateLocationDialog, EditLocationDialog } from "./forms";
import { FilterPill, Kebab, SearchBox } from "./ui";
import { find } from "@/lib/match";

/* What a list of stores is made of: an owner's Stores (StoresTable) and each branch of Franchises (FranchiseTree). */

const same = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
/** "ny" and "NY" are one state */
const stateName = (v: string) => (v.trim().length <= 3 ? v.trim().toUpperCase() : v.trim());
const city = (l: LocationRow) => `${same(l.city)}|${same(l.state)}`;

/** The places the stores are in, to filter by: each city, a whole state when it has several, and stores with no address. */
function places(rows: LocationRow[]) {
  const states = new Map<string, { name: string; cities: Map<string, string> }>();
  for (const l of rows) {
    if (!same(l.city) && !same(l.state)) continue;
    const s = states.get(same(l.state)) ?? { name: stateName(l.state), cities: new Map() };
    states.set(same(l.state), s);
    s.cities.set(city(l), [l.city.trim(), s.name].filter(Boolean).join(", "));
  }
  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
  return [
    ...[...states].sort((a, b) => a[1].name.localeCompare(b[1].name)).flatMap(([key, s]) => [
      ...(key && s.cities.size > 1 ? [{ value: `state:${key}`, label: `All of ${s.name}` }] : []),
      ...[...s.cities].map(([value, label]) => ({ value, label })).sort(byName),
    ]),
    ...(rows.some((l) => !same(l.city) && !same(l.state)) ? [{ value: "none", label: "No address yet" }] : []),
  ];
}
const inPlace = (l: LocationRow, place: string) => !place
  || (place === "none" ? !same(l.city) && !same(l.state) : place.startsWith("state:") ? same(l.state) === place.slice(6) : city(l) === place);

/** A store's default menu, its own copy of one under the same name as the others' ("Drinks – Airport" is "Drinks"). */
const menuOf = (l: LocationRow) => {
  const n = l.menu_name ?? "";
  return n.endsWith(` – ${l.name}`) ? n.slice(0, -l.name.length - 3) : n;
};

const TV_STATES: { value: string; label: string; has: (l: LocationRow) => boolean }[] = [
  { value: "offline", label: "Some offline", has: (l) => l.online < l.screens },
  { value: "online", label: "All online", has: (l) => l.screens > 0 && l.online === l.screens },
  { value: "waiting", label: "Waiting to connect", has: (l) => l.waiting > 0 },
  { value: "none", label: "No TVs", has: (l) => l.screens === 0 && l.waiting === 0 },
];

/**
 * What a list is narrowed to, and on Franchises which branches are open. It's kept in the address, so Back from a
 * store returns to the same list.
 */
interface Narrow { q: string; place: string; tvs: string; menu: string; open: string }
const KEYS = ["q", "place", "tvs", "menu", "open"] as const;
const read = (p: { get(k: string): string | null }): Narrow => ({ q: p.get("q") ?? "", place: p.get("place") ?? "", tvs: p.get("tvs") ?? "", menu: p.get("menu") ?? "", open: p.get("open") ?? "" });

/** A list of stores' search box and filters, and the stores they leave. */
export function useStoreFilters(rows: LocationRow[], placeholder = "Search stores") {
  const path = usePathname();
  const params = useSearchParams();
  const [f, setF] = useState<Narrow>(() => read(params));
  const url = params.toString();
  const known = useRef(url);
  // typed or picked here: into the address, a moment later
  useEffect(() => {
    const next = new URLSearchParams(known.current);
    for (const k of KEYS) { if (f[k].trim()) next.set(k, f[k]); else next.delete(k); }
    if (next.toString() === known.current) return;
    const t = setTimeout(() => { known.current = next.toString(); window.history.replaceState(null, "", `${path}${next.size ? `?${next}` : ""}`); }, 250);
    return () => clearTimeout(t);
  }, [f, path]);
  // the address changed by itself (the page pressed in the sidebar): follow it
  useEffect(() => { if (url !== known.current) { known.current = url; setF(read(new URLSearchParams(url))); } }, [url]);

  const locations = places(rows);
  const names = [...new Set(rows.map(menuOf))].sort((a, b) => a.localeCompare(b));
  // a filter whose choice is gone (a city whose last store moved) doesn't hide everything
  const place = locations.some((o) => o.value === f.place) ? f.place : "";
  const tvs = TV_STATES.find((s) => s.value === f.tvs);
  const menu = names.some((n) => (n || "-") === f.menu) ? f.menu : "";
  const text = (l: LocationRow) => [l.name, l.address, l.city, l.state, l.zip, l.phone, l.enroll_code, `${l.enroll_code.slice(0, 4)} ${l.enroll_code.slice(4)}`, l.org_name].join(" ");
  const shown = find(rows, f.q, text, true).filter((l) => inPlace(l, place) && (!tvs || tvs.has(l)) && (!menu || (menuOf(l) || "-") === menu));
  const picked = !!(place || tvs || menu), narrowed = !!f.q.trim() || picked;
  const clear = () => setF({ ...f, q: "", place: "", tvs: "", menu: "" });
  const bar = (end?: ReactNode) => (
    <div className="toolbar filters">
      <SearchBox value={f.q} onChange={(q) => setF({ ...f, q })} placeholder={placeholder} label={placeholder} />
      <FilterPill label="Location" value={place} options={[{ value: "", label: "All" }, ...locations]} onChange={(place) => setF({ ...f, place })} />
      <FilterPill label="TVs" value={tvs?.value ?? ""} options={[{ value: "", label: "All" }, ...TV_STATES]} onChange={(tvs) => setF({ ...f, tvs })} />
      {names.length > 1 && <FilterPill label="Default menu" value={menu} options={[{ value: "", label: "All" }, ...names.map((n) => ({ value: n || "-", label: n || "None" }))]} onChange={(menu) => setF({ ...f, menu })} />}
      {narrowed ? <><button type="button" className="linkbtn" onClick={clear}>Clear</button><span className="muted small" role="status">{shown.length} of {rows.length} stores</span></> : end}
    </div>
  );
  return { shown, narrowed, picked, term: f.q, clear, bar, open: f.open, setOpen: (open: string) => setF((was) => ({ ...was, open })) };
}

/** How many TVs are on, and how many are still to be connected. */
export function TvPills({ screens, online, waiting }: Pick<LocationRow, "screens" | "online" | "waiting">) {
  if (screens + waiting === 0) return <span className="muted">None</span>;
  return (
    <span className="pills">
      {screens > 0 && <span className={`pill ${online === screens ? "on" : online === 0 ? "off" : "wait"}`}>{online} of {screens} online</span>}
      {waiting > 0 && <span className="pill none">{waiting} not connected</span>}
    </span>
  );
}

/** The windows a store's row opens (edit, copy, add a TV, AI), and the row itself: Store, TVs, Default menu, Store code, ···. */
export function useStoreRow(menus: TreeMenu[], orgs: StoreFormOrg[]) {
  const [dialog, setDialog] = useState<{ k: "edit" | "screen" | "ai" | "copy"; store: LocationRow } | null>(null);
  const router = useRouter();
  const menusAt = (l: LocationRow) => menus.filter((m) => m.org_id === l.org_id && (!m.location_id || m.location_id === l.id));
  const close = () => setDialog(null);
  const row = (l: LocationRow, className = "") => (
    <tr key={l.id} className={`clickable ${className}`} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(`/admin/locations/${l.id}`); }}>
      <td><Link className="rowlink" href={`/admin/locations/${l.id}`}>{l.name}</Link>
        <div className="muted small">{[l.address, l.city, l.state].filter(Boolean).join(", ")
          || <button type="button" className="linkbtn" onClick={() => setDialog({ k: "edit", store: l })}>Add address</button>}</div></td>
      <td><TvPills {...l} /></td>
      <td>{l.menu_name ?? <span className="muted">None</span>}</td>
      <td><code className="mono">{l.enroll_code.slice(0, 4)} {l.enroll_code.slice(4)}</code></td>
      {/* the menu's own clicks mustn't reach the row */}
      <td className="right" onClick={(e) => e.stopPropagation()}>
        <Kebab label={`${l.name} actions`} items={[
          { label: "TVs", onClick: () => router.push(`/admin/locations/${l.id}`) },
          { label: "Menus", onClick: () => router.push(`/admin/locations/${l.id}/menus`) },
          { label: "Prices", onClick: () => router.push(`/admin/locations/${l.id}/prices`) },
          { label: "Files", onClick: () => router.push(`/admin/locations/${l.id}/files`) },
          { label: "Edit store details", onClick: () => setDialog({ k: "edit", store: l }) },
          { label: "Copy this store", onClick: () => setDialog({ k: "copy", store: l }) },
          { label: "Add a TV", onClick: () => setDialog({ k: "screen", store: l }) },
          { label: "AI assistant", onClick: () => setDialog({ k: "ai", store: l }) },
        ]} />
      </td>
    </tr>
  );
  const windows = (<>
    {dialog?.k === "edit" && <EditLocationDialog loc={dialog.store} menus={menusAt(dialog.store)} canDelete redirect="/admin/locations" onClose={close} />}
    {dialog?.k === "copy" && <CreateLocationDialog orgs={orgs} orgId={dialog.store.org_id} like={dialog.store.id} onClose={close} />}
    {dialog?.k === "screen" && <AddScreenDialog locationId={dialog.store.id} storeName={dialog.store.name} menus={menusAt(dialog.store)} defaultMenuId={dialog.store.default_menu_id} onClose={close} />}
    {dialog?.k === "ai" && <AiDialog orgId={dialog.store.org_id} storeId={dialog.store.id} name={dialog.store.name} onClose={close} />}
  </>);
  return { row, windows };
}
