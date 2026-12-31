"use client";
import { BOARDLY_SLIDE } from "@/lib/boardly-screen";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LocationRow, ScreenTreeRow, TreeMenu } from "@/lib/queries";
import { api } from "@/lib/client";
import { Modal } from "./ui";
import { FitThumb } from "./FitThumb";
import { MenuPicker } from "./MenuPicker";
import { OwnCopy } from "./MenuCards";
import { ScreenPeek } from "./ScreenPeek";
import { ScreenCalibrationCard } from "./ScreenCalibration";
import { Footer, HardwareField, NameEdit, ScreenActions, deviceName, mountText, useAction } from "./forms";

export type WallStore = Pick<LocationRow, "id" | "org_id" | "name" | "address" | "city" | "state" | "timezone" | "default_menu_id">;

/**
 * Every TV as a picture of what it's showing, store by store: Home, and a store's TVs. Pressing a TV opens its window,
 * where its menu is edited or changed and the TV itself is looked after.
 */
export function TvWall({ stores, tvs, menus, headings, from, add, manager }: {
  stores: WallStore[]; tvs: ScreenTreeRow[]; menus: TreeMenu[];
  /** a heading for each store (Home) */
  headings?: boolean;
  /** where the editor's Back returns to */
  from: string;
  /** a last card on a single store's wall: Connect a TV */
  add?: ReactNode;
  /** a store manager can't change a menu every store shares: editing it makes their store's own copy */
  manager?: boolean;
}) {
  const [open, setOpen] = useState<{ id: string; view: "tv" | "menu" } | null>(null);
  const [offlineOnly, setOfflineOnly] = useState(false);
  const byId = useMemo(() => new Map(menus.map((m) => [m.id, m])), [menus]);
  const downCount = useMemo(() => tvs.filter((t) => t.claimed && !t.online).length, [tvs]);
  const at = (id: string) => tvs.filter((t) => t.location_id === id);
  const current = open && tvs.find((t) => t.id === open.id);
  const store = current && stores.find((s) => s.id === current.location_id);
  const router = useRouter(), path = usePathname();
  // Search opens a store on one of its TVs (?tv=); closing its window takes that off the address
  const asked = useSearchParams().get("tv");
  useEffect(() => { if (asked) setOpen({ id: asked, view: "tv" }); }, [asked]);
  const close = () => { setOpen(null); if (asked) router.replace(path, { scroll: false }); };
  const [own, setOwn] = useState<{ menu: TreeMenu; store: WallStore } | null>(null);
  const edit = (menu: TreeMenu, s: WallStore) => (manager && !menu.location_id ? (setOpen(null), setOwn({ menu, store: s })) : router.push(`/editor/${menu.id}?from=${encodeURIComponent(from)}&store=${s.id}`));
  const filterOn = offlineOnly && downCount > 0;
  return (
    <>
      {headings && downCount > 0 && (
        <div className="wall-filter" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <button type="button" className={filterOn ? "btn secondary sm" : "btn primary sm"} onClick={() => setOfflineOnly(false)}>
            All TVs ({tvs.length})
          </button>
          <button type="button" className={filterOn ? "btn primary sm" : "btn secondary sm"} onClick={() => setOfflineOnly(true)}>
            Offline only ({downCount})
          </button>
        </div>
      )}
      {stores.map((s) => {
        const all = at(s.id);
        const list = filterOn ? all.filter((t) => t.claimed && !t.online) : all;
        if (filterOn && list.length === 0) return null;
        const on = all.filter((t) => t.online).length, has = all.filter((t) => t.claimed).length;
        return (
          <section key={s.id} className="wall">
            {headings && (
              <div className="wall-head">
                <div>
                  <h2><Link href={`/admin/locations/${s.id}`}>{s.name}</Link></h2>
                  <p>{[[s.address, s.city].filter(Boolean).join(", "), has ? `${on} of ${has} TV${has === 1 ? "" : "s"} online` : "No TV connected yet"].filter(Boolean).join(" · ")}</p>
                </div>
                <Link className="btn secondary sm" href={`/admin/locations/${s.id}`}>Open store</Link>
              </div>
            )}
            {list.length === 0 && !add
              ? <p className="wall-none">This store has no TVs yet. <Link className="link" href={`/admin/locations/${s.id}`}>Set it up</Link></p>
              : <div className="tvcs">
                  {list.map((t) => (
                    <TvCard key={t.id} tv={t} store={s} menu={byId.get(t.menu_id ?? s.default_menu_id ?? "")}
                      others={all.filter((o) => o.id !== t.id)} onEdit={edit} onOpen={(view) => setOpen({ id: t.id, view })} />
                  ))}
                  <Fragment key="add">{add}</Fragment>
                </div>}
          </section>
        );
      })}
      {current && store && open.view === "tv" && (
        <TvWindow tv={current} store={store} menu={byId.get(current.menu_id ?? store.default_menu_id ?? "")} onEdit={edit}
          others={at(store.id).filter((o) => o.id !== current.id)} onChange={() => setOpen({ id: current.id, view: "menu" })} onClose={close} />
      )}
      {current && store && open.view === "menu" && (
        <ChangeMenu tv={current} store={store} menus={menus.filter((m) => m.org_id === store.org_id && (!m.location_id || m.location_id === store.id))} onClose={close} />
      )}
      {own && <OwnCopy menu={own.menu} store={own.store} from={from} onClose={() => setOwn(null)} />}
    </>
  );
}

const simulated = (t: ScreenTreeRow) => /BoardlySim/.test(String((t.device_info as { ua?: string })?.ua ?? ""));

function stateOf(t: ScreenTreeRow) {
  if (!t.claimed) return { tone: "none", text: "No TV connected" };
  return t.online ? { tone: "on", text: "Online" } : { tone: "off", text: "Offline" };
}
/** "3:15 PM", or with the day when it wasn't today, in the store's own time */
function seenAt(iso: string | null, zone: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => { try { return d.toLocaleString("en-US", { ...o, timeZone: zone }); } catch { return d.toLocaleString("en-US", { ...o, timeZone: "America/New_York" }); } };
  const same = d.toDateString() === new Date().toDateString();
  return f({ ...(same ? {} : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
}

type Edit = (menu: TreeMenu, store: WallStore) => void;

function TvCard({ tv, store, menu, others, onEdit, onOpen }: {
  tv: ScreenTreeRow; store: WallStore; menu?: TreeMenu; others: ScreenTreeRow[]; onEdit: Edit; onOpen: (view: "tv" | "menu") => void;
}) {
  const st = stateOf(tv);
  return (
    <article className={`tvc ${st.tone}`}>
      <button type="button" className="tvc-pic" onClick={() => onOpen("tv")} aria-label={`Open ${tv.name}`}>
        {menu?.slide ? <FitThumb slide={menu.slide} screen={menu.screen} /> : menu ? <span className="tvc-blank">This menu is empty</span> : <FitThumb slide={BOARDLY_SLIDE} />}
      </button>
      <div className="tvc-body">
        <button type="button" className="tvc-text" onClick={() => onOpen("tv")} tabIndex={-1}>
          <b>{tv.name}{simulated(tv) && <span className="pill none" title="A TV in the TV simulator, not a real one">Simulated</span>}</b>
          <span className="tvc-menu">{menu ? menu.name : "Choose what it shows"}</span>
          <span className={`tvc-state ${st.tone}`} suppressHydrationWarning><i aria-hidden />{st.text}{st.tone === "off" && tv.last_seen_at ? ` since ${seenAt(tv.last_seen_at, store.timezone)}` : ""}</span>
        </button>
        <ScreenActions label={`${tv.name} actions`} screen={tv} others={others} lead={[
          { label: "Change menu", onClick: () => onOpen("menu") },
          ...(menu ? [{ label: "Edit this menu", onClick: () => onEdit(menu, store) }] : []),
          { label: "Rename", onClick: () => onOpen("tv") },
        ]} />
      </div>
    </article>
  );
}

/** One TV: what it shows and the two things done most (edit that menu, show another), then the TV itself. */
function TvWindow({ tv, store, menu, others, onEdit, onChange, onClose }: {
  tv: ScreenTreeRow; store: WallStore; menu?: TreeMenu; others: ScreenTreeRow[]; onEdit: Edit; onChange: () => void; onClose: () => void;
}) {
  const [peek, setPeek] = useState(false);
  const st = stateOf(tv);
  const box = [deviceName(tv.device_info), tv.claimed ? `Boardly ${tv.app_version || "0.3"}` : ""].filter(Boolean).join(" · ");
  if (peek) return <ScreenPeek screenId={tv.id} name={tv.name} open onClose={() => setPeek(false)} />;
  return (
    <Modal open onClose={onClose} title={tv.name} width={820}>
      <div className="tvw">
        <div className="tvw-pic">{menu?.slide ? <FitThumb slide={menu.slide} screen={menu.screen} /> : menu ? <span className="tvc-blank">This menu is empty</span> : <FitThumb slide={BOARDLY_SLIDE} />}</div>
        <div className="tvw-side">
          <span className={`tvc-state ${st.tone}`} suppressHydrationWarning><i aria-hidden />{st.text}{st.tone === "off" && tv.last_seen_at ? ` since ${seenAt(tv.last_seen_at, store.timezone)}` : ""}</span>
          <div>
            <small className="muted">Showing{!tv.menu_id && menu ? " (the store's default)" : ""}</small>
            <b className="tvw-menu">{menu?.name ?? "The Boardly logo"}</b>
          </div>
          {menu && <button type="button" className="primary block" onClick={() => onEdit(menu, store)}>Edit this menu</button>}
          <button type="button" className={`${menu ? "secondary" : "primary"} block`} onClick={onChange}>{menu ? "Change menu" : "Choose a menu"}</button>
          {tv.claimed && <button type="button" className="secondary block" onClick={() => setPeek(true)}>See the TV right now</button>}
        </div>
      </div>
      <dl className="tvw-facts">
        <div><dt>Name</dt><dd><NameEdit screen={tv} /></dd></div>
        <div><dt>Store</dt><dd>{store.name}</dd></div>
        {tv.claimed && <>
          <div><dt>TV box</dt><dd>{box || "Unknown"}</dd></div>
          <div><dt>Last seen</dt><dd suppressHydrationWarning>{seenAt(tv.last_seen_at, store.timezone) || "Never"}</dd></div>
          <div><dt>Serial number</dt><dd><HardwareField screenId={tv.id} field="serial" value={tv.serial} name={tv.name} /></dd></div>
          <div><dt>MAC address</dt><dd><HardwareField screenId={tv.id} field="mac" value={tv.mac} name={tv.name} /></dd></div>
        </>}
        <div><dt>Mounted</dt><dd>{mountText(tv) || "Landscape"}</dd></div>
      </dl>
      <ScreenCalibrationCard screenId={tv.id} initial={(tv as any).calibration} />
      <div className="tvw-tools">
        <h3>{tv.claimed ? "Fix or move this TV" : "This TV"}</h3>
        <ScreenActions screen={tv} others={others} buttons onDeleted={onClose} />
      </div>
    </Modal>
  );
}

/** What a TV shows, picked from pictures of the menus. */
function ChangeMenu({ tv, store, menus, onClose }: { tv: ScreenTreeRow; store: WallStore; menus: TreeMenu[]; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [menuId, setMenuId] = useState(tv.menu_id ?? "");
  return (
    <Modal open onClose={onClose} title={`What should ${tv.name} show?`} width={820}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/screens/${tv.id}`, { menuId: menuId || null }), onClose); }}>
        <MenuPicker menus={menus} value={menuId} onChange={setMenuId} defaultMenuId={store.default_menu_id} />
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner">
          <Footer busy={busy} disabled={menuId === (tv.menu_id ?? "")} onCancel={onClose} submit="Show this menu"
            extra={tv.claimed ? <span className="muted small">The TV changes within 30 seconds.</span> : undefined} />
        </div>
      </form>
    </Modal>
  );
}
