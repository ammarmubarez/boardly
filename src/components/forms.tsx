"use client";
/**
 * Every create / edit action in the dashboard opens a Square-style dialog from a page-header button
 * instead of an inline form. Rows carry their own overflow (···) menu.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { FORMATS, TEMPLATES, canvasOf, mediaSlide, type ScreenFormat, type Slide } from "@/lib/design";
import { MEDIA_ACCEPT, MEDIA_NAMES, cantPlay, mediaKind, videoInfo, uploadFile } from "@/lib/media";
import { ActionsMenu, Field, Kebab, Modal, type MenuItem } from "./ui";
import { HelperConnect } from "./HelperConnect";
import { MenuPicker, type PickerMenu } from "./MenuPicker";
import { ScreenPeek } from "./ScreenPeek";
import { TvHardware, randomMac } from "./TvHardware";
import { TvLog } from "./TvLog";
import type { StoreFormOrg } from "@/lib/queries";
import { TIMEZONES } from "@/lib/stores";
import { MIN_PASSWORD, temporaryPassword } from "@/lib/passwords";

/** Runs an async action, surfaces errors, refreshes server data on success. */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true); setError("");
    try { await fn(); after?.(); router.refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return { busy, error, setError, run, router };
}

export function Footer({ busy, onCancel, submit, extra, disabled, busyText = "Saving…" }: {
  busy: boolean; onCancel: () => void; submit: string; extra?: React.ReactNode;
  /** can't submit yet (e.g. the form isn't filled in), without claiming to be saving */
  disabled?: boolean; busyText?: string;
}) {
  return (
    <>
      {extra}
      <span className="sp" />
      <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={busy || disabled}>{busy ? busyText : submit}</button>
    </>
  );
}

export function LogoutButton() {
  return (
    <button type="button" className="secondary block" onClick={async () => { await api("POST", "/api/auth/logout"); window.location.href = "/login"; }}>
      Sign out
    </button>
  );
}

// ---------------------------------------------------------------- franchises

export function CreateOrgButton({ label = "Create franchise", secondary }: { label?: string; secondary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>{label}</button>
      {open && <CreateOrgDialog onClose={() => setOpen(false)} />}
    </>
  );
}

interface CreatedOrg { id: string; name: string; stores: { id: string; name: string; enroll_code: string }[] }

/**
 * One dialog for a new franchise: the brand, its owner's login (with a temporary password made up for you), its
 * first stores and a starting menu. Ends on a page with what to send the owner and each store's TV code.
 */
function CreateOrgDialog({ onClose }: { onClose: () => void }) {
  const { busy, error, run, router, setError } = useAction();
  const [f, setF] = useState(() => ({ name: "", ownerName: "", ownerEmail: "", ownerPassword: temporaryPassword(), template: "" }));
  const [stores, setStores] = useState([{ name: "", city: "" }]);
  const [done, setDone] = useState<{ org: CreatedOrg; owner: { email: string; password: string } | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const setStore = (i: number, k: "name" | "city", v: string) => setStores(stores.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const close = () => { setError(""); onClose(); };

  if (done) {
    const url = typeof window === "undefined" ? "/login" : `${window.location.origin}/login`;
    const text = done.owner && `Your Boardly login for ${done.org.name}\nSign in at: ${url}\nEmail: ${done.owner.email}\nTemporary password: ${done.owner.password}\nYou'll choose your own password the first time you sign in.`;
    return (
      <Modal open onClose={close} title={`${done.org.name} is ready`} width={560}>
        {done.owner && (
          <>
            <p className="dialog-lead">Send these to the owner. The password only works until they choose their own.</p>
            <dl className="share-box">
              <dt>Sign in at</dt><dd>{url}</dd>
              <dt>Email</dt><dd>{done.owner.email}</dd>
              <dt>Temporary password</dt><dd><code className="mono">{done.owner.password}</code></dd>
            </dl>
          </>
        )}
        {done.org.stores.length > 0 && (
          <>
            <div className="fld-group-title">Store codes</div>
            <p className="muted small">Each store's TVs connect with its code. You'll find them again on each store's page.</p>
            <ul className="list code-list">
              {done.org.stores.map((st) => <li key={st.id}><b>{st.name}</b><code className="mono">{st.enroll_code.slice(0, 4)} {st.enroll_code.slice(4)}</code></li>)}
            </ul>
          </>
        )}
        <div className="dialog-foot inner">
          {text && <button type="button" className="secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
          }}>{copied ? "Copied" : "Copy sign-in details"}</button>}
          <span className="sp" />
          <button type="button" className="secondary" onClick={close}>Close</button>
          <button type="button" className="primary" onClick={() => { router.push(`/admin/orgs/${done.org.id}`); onClose(); }}>Open {done.org.name}</button>
        </div>
      </Modal>
    );
  }

  const filled = stores.filter((x) => x.name.trim());
  return (
    <Modal open onClose={close} title="Create franchise" width={600}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const email = f.ownerEmail.trim();
        const org: CreatedOrg = await api("POST", "/api/orgs", {
          name: f.name, ownerName: f.ownerName, ownerEmail: email || undefined, ownerPassword: email ? f.ownerPassword : undefined,
          stores: filled, template: f.template || undefined,
        });
        setDone({ org, owner: email ? { email, password: f.ownerPassword } : null });
      }); }}>
        <Field label="Brand name"><input value={f.name} onChange={set("name")} required autoFocus placeholder="Mokafé" /></Field>

        <div className="fld-group">
          <div className="fld-group-title">Owner login <span className="muted">(optional — you can add it later on Team)</span></div>
          <div className="fld-row even">
            <Field label="Owner name"><input value={f.ownerName} onChange={set("ownerName")} autoComplete="off" /></Field>
            <Field label="Owner email"><input type="email" value={f.ownerEmail} onChange={set("ownerEmail")} autoComplete="off" /></Field>
          </div>
          {f.ownerEmail.trim() && (
            <div className="fld-with-btn">
              <Field label="Temporary password" hint="Made up for you. They choose their own the first time they sign in.">
                <input type="text" value={f.ownerPassword} onChange={set("ownerPassword")} required minLength={MIN_PASSWORD} autoComplete="off" />
              </Field>
              <button type="button" className="secondary" onClick={() => setF({ ...f, ownerPassword: temporaryPassword() })}>New password</button>
            </div>
          )}
        </div>

        <div className="fld-group">
          <div className="fld-group-title">Stores <span className="muted">(optional — add more any time)</span></div>
          {stores.map((st, i) => (
            <div className="new-store" key={i}>
              <Field label={`Store ${i + 1} name`}><input value={st.name} onChange={(e) => setStore(i, "name", e.target.value)} placeholder={i === 0 ? "Mokafé – Downtown" : ""} /></Field>
              <Field label="City"><input value={st.city} onChange={(e) => setStore(i, "city", e.target.value)} /></Field>
              <button type="button" className="icon" aria-label={`Remove store ${i + 1}`} disabled={stores.length === 1 && !st.name && !st.city}
                onClick={() => setStores(stores.length === 1 ? [{ name: "", city: "" }] : stores.filter((_, j) => j !== i))}>
                <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          ))}
          <button type="button" className="link" onClick={() => setStores([...stores, { name: "", city: "" }])}>+ Add another store</button>
          <Field label="Menu on their TVs" hint="A franchise menu every store shares: edit it once and every store updates.">
            <select value={f.template} onChange={set("template")}>
              <option value="">Set up later</option>
              {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>Start from the {t.label} template</option>)}
            </select>
          </Field>
        </div>

        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner">
          <Footer busy={busy} onCancel={close} busyText="Creating…"
            submit={filled.length ? `Create with ${filled.length} store${filled.length === 1 ? "" : "s"}` : "Create franchise"} />
        </div>
      </form>
    </Modal>
  );
}

/** Rename (franchise owners and admins) and delete (admins) a franchise. */
export function OrgActions({ org, canDelete }: { org: { id: string; name: string }; canDelete: boolean }) {
  const { run, router } = useAction();
  const [rename, setRename] = useState(false);
  return (
    <>
      <ActionsMenu items={[
        { label: "Rename franchise", onClick: () => setRename(true) },
        ...(canDelete ? [{ label: "Delete franchise", danger: true, onClick: () => {
          if (confirm(`Delete ${org.name} and ALL of its stores, screens and menus? This cannot be undone.`)) run(() => api("DELETE", `/api/orgs/${org.id}`), () => router.push("/admin"));
        } }] : []),
      ]} />
      {rename && <EditOrgDialog org={org} onClose={() => setRename(false)} />}
    </>
  );
}

export function EditOrgDialog({ org, onClose }: { org: { id: string; name: string }; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(org.name);
  return (
    <Modal open onClose={onClose} title="Rename franchise">
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/orgs/${org.id}`, { name }), onClose); }}>
        <Field label="Brand name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Save" /></div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- stores

interface StoreFields { name: string; address: string; city: string; state: string; zip: string; phone: string; timezone: string }
const blankStore = (timezone = "America/New_York"): StoreFields => ({ name: "", address: "", city: "", state: "", zip: "", phone: "", timezone });

/** The address / contact block shared by "Add store" and "Edit store". */
function StoreFieldset({ f, set, autoFocus }: { f: StoreFields; set: (k: keyof StoreFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void; autoFocus?: boolean }) {
  const tz = TIMEZONES.some(([v]) => v === f.timezone) ? TIMEZONES : [[f.timezone, f.timezone] as const, ...TIMEZONES];
  return (
    <>
      <Field label="Store name"><input value={f.name} onChange={set("name")} required autoFocus={autoFocus} placeholder="Mokafé – Downtown" /></Field>
      <Field label="Street address"><input value={f.address} onChange={set("address")} autoComplete="street-address" placeholder="123 Main St" /></Field>
      <div className="fld-row three">
        <Field label="City"><input value={f.city} onChange={set("city")} autoComplete="address-level2" /></Field>
        <Field label="State"><input value={f.state} onChange={set("state")} maxLength={20} autoComplete="address-level1" /></Field>
        <Field label="ZIP"><input value={f.zip} onChange={set("zip")} maxLength={20} autoComplete="postal-code" /></Field>
      </div>
      <div className="fld-row even">
        <Field label="Phone"><input type="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" /></Field>
        <Field label="Time zone">
          <select value={f.timezone} onChange={set("timezone")}>{tz.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
      </div>
    </>
  );
}

type MenuChoice = "existing" | "copy" | "new" | "later";

/**
 * One dialog to add a store: franchise, address, contact, and which menu its screens show.
 * "Save & add another" keeps the dialog open (same franchise) for brands with many locations.
 */
export function CreateLocationButton({ orgs, orgId, label = "Add store", secondary }: { orgs: StoreFormOrg[]; orgId?: string; label?: string; secondary?: boolean }) {
  const [open, setOpen] = useState(false);
  if (orgs.length === 0) return null;
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>{label}</button>
      {open && <CreateLocationDialog orgs={orgs} orgId={orgId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function CreateLocationDialog({ orgs, orgId: startOrg, onClose }: { orgs: StoreFormOrg[]; orgId?: string; onClose: () => void }) {
  const { busy, error, run, router, setError } = useAction();
  const [orgId, setOrgId] = useState(startOrg && orgs.some((o) => o.id === startOrg) ? startOrg : orgs[0]?.id ?? "");
  const [f, setF] = useState<StoreFields>(blankStore());
  const org = orgs.find((o) => o.id === orgId);
  const franchiseMenus = org?.menus ?? [];
  const storeMenus = org?.storeMenus ?? [];
  const firstChoice = (o?: StoreFormOrg): MenuChoice => (o?.menus.length ? "existing" : o?.storeMenus.length ? "copy" : "new");
  const [choice, setChoice] = useState<MenuChoice>(firstChoice(org));
  const [menuId, setMenuId] = useState(franchiseMenus[0]?.id ?? "");
  const [copyFrom, setCopyFrom] = useState(storeMenus[0]?.id ?? "");
  const [template, setTemplate] = useState("cafe");
  const [added, setAdded] = useState<string[]>([]);
  const set = (k: keyof StoreFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const pickOrg = (id: string) => {
    setOrgId(id);
    const o = orgs.find((x) => x.id === id);
    setMenuId(o?.menus[0]?.id ?? ""); setCopyFrom(o?.storeMenus[0]?.id ?? ""); setChoice(firstChoice(o));
  };
  const close = () => { setError(""); if (added.length) router.refresh(); onClose(); };
  const submit = (another: boolean) => run(async () => {
    const menu = choice === "existing" && menuId ? { menuId }
      : choice === "copy" && copyFrom ? { copyFrom }
      : choice === "new" ? { template, name: `${f.name} menu` } : undefined;
    const loc = await api("POST", "/api/locations", { ...f, orgId, menu });
    if (another) { setAdded((a) => [...a, f.name]); setF(blankStore(f.timezone)); // back to the store name, ready for the next location
      setTimeout(() => (document.getElementById("store-name-first")?.nextElementSibling?.querySelector("input") as HTMLInputElement | null)?.focus(), 0); }
    else router.push(`/admin/locations/${loc.id}`);
  });

  return (
    <Modal open onClose={close} title="Add store" width={560}>
        <form onSubmit={(e) => { e.preventDefault(); submit(false); }}>
          {added.length > 0 && <div className="notice ok">Added {added.join(", ")}. Add the next location below.</div>}
          {orgs.length > 1 && !startOrg && (
            <Field label="Franchise"><select value={orgId} onChange={(e) => pickOrg(e.target.value)}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          )}
          <div id="store-name-first" tabIndex={-1} />
          <StoreFieldset f={f} set={set} autoFocus />

          <div className="fld-group">
            <div className="fld-group-title">Menu on this store's TVs</div>
            <div className="choices-v">
              {franchiseMenus.length > 0 && (
                <label className={`opt${choice === "existing" ? " on" : ""}`}>
                  <input type="radio" name="menuchoice" checked={choice === "existing"} onChange={() => setChoice("existing")} />
                  <span><b>Use a {org?.name} menu</b><small>Same menu as the other locations. Edit it once, every store updates.</small></span>
                </label>
              )}
              {choice === "existing" && franchiseMenus.length > 0 && (
                <Field label="Menu" className="indent">
                  <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>{franchiseMenus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                </Field>
              )}
              {storeMenus.length > 0 && (
                <label className={`opt${choice === "copy" ? " on" : ""}`}>
                  <input type="radio" name="menuchoice" checked={choice === "copy"} onChange={() => setChoice("copy")} />
                  <span><b>Copy a menu from another location</b><small>Same design, but this store gets its own copy so prices can differ.</small></span>
                </label>
              )}
              {choice === "copy" && storeMenus.length > 0 && (
                <Field label="Copy from" className="indent">
                  <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>{storeMenus.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.store}</option>)}</select>
                </Field>
              )}
              <label className={`opt${choice === "new" ? " on" : ""}`}>
                <input type="radio" name="menuchoice" checked={choice === "new"} onChange={() => setChoice("new")} />
                <span><b>Start a new menu for this store</b><small>Opens from a template; you can edit it right after.</small></span>
              </label>
              {choice === "new" && (
                <Field label="Template" className="indent">
                  <select value={template} onChange={(e) => setTemplate(e.target.value)}>
                    {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
                  </select>
                </Field>
              )}
              <label className={`opt${choice === "later" ? " on" : ""}`}>
                <input type="radio" name="menuchoice" checked={choice === "later"} onChange={() => setChoice("later")} />
                <span><b>Set up later</b></span>
              </label>
            </div>
          </div>

          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner">
            <button type="button" className="secondary" disabled={busy || !f.name.trim()} onClick={() => submit(true)}>Save &amp; add another</button>
            <span className="sp" />
            <button type="button" className="secondary" onClick={close}>Cancel</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Add store"}</button>
          </div>
        </form>
    </Modal>
  );
}

export interface EditableStore { id: string; name: string; address: string; city: string; state: string; zip: string; phone: string; timezone: string; default_menu_id: string | null }

export function EditLocationButton({ loc, menus, canDelete, redirect, label = "Edit store" }: {
  loc: EditableStore; menus: { id: string; name: string; location_id: string | null }[]; canDelete: boolean; redirect: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="secondary" onClick={() => setOpen(true)}>{label}</button>
      {open && <EditLocationDialog loc={loc} menus={menus} canDelete={canDelete} redirect={redirect} onClose={() => setOpen(false)} />}
    </>
  );
}

export function EditLocationDialog({ loc, menus, canDelete, redirect, onClose }: {
  loc: EditableStore; menus: { id: string; name: string; location_id: string | null }[];
  canDelete: boolean;
  /** where to go after deleting the store (stays put when it's the page you're on) */
  redirect: string;
  onClose: () => void;
}) {
  const { busy, error, run, router, setError } = useAction();
  const [f, setF] = useState<StoreFields>({ name: loc.name, address: loc.address, city: loc.city, state: loc.state, zip: loc.zip ?? "", phone: loc.phone ?? "", timezone: loc.timezone });
  const [defaultMenuId, setDefaultMenuId] = useState(loc.default_menu_id ?? "");
  const set = (k: keyof StoreFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const close = () => { setError(""); onClose(); };
  return (
    <Modal open onClose={close} title={`Edit ${loc.name}`} width={560}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/locations/${loc.id}`, { ...f, defaultMenuId: defaultMenuId || null }), close); }}>
        <StoreFieldset f={f} set={set} autoFocus />
        <Field label="Default menu" hint="Shown on every screen that has no menu of its own.">
          <select value={defaultMenuId} onChange={(e) => setDefaultMenuId(e.target.value)}>
            <option value="">None</option>
            {menus.map((m) => <option key={m.id} value={m.id}>{m.name}{m.location_id ? "" : " (franchise-wide)"}</option>)}
          </select>
        </Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner">
          <Footer busy={busy} onCancel={close} submit="Save" extra={canDelete && (
            <button type="button" className="link danger" disabled={busy}
              onClick={() => { if (confirm(`Delete ${loc.name}? Its screens will disconnect.`)) run(() => api("DELETE", `/api/locations/${loc.id}`), () => { close(); router.push(redirect); }); }}>
              Delete store
            </button>
          )} />
        </div>
      </form>
    </Modal>
  );
}

/** How the Editor on the store's TVs opens: with a PIN, with no PIN (anyone with the remote), or not at all. */
export function TvPin({ locationId, mode }: { locationId: string; mode: "pin" | "open" | "off" }) {
  const { busy, error, run, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const close = () => { setOpen(false); setPin(""); setError(""); };
  const put = (b: object) => run(() => api("PUT", `/api/locations/${locationId}/tv-pin`, b));
  const noPin = () => {
    if (confirm("Remove the PIN? Anyone with a TV's remote, staff or customer, will be able to change this store's menu and prices from the TV. Every change still shows up in History and can be undone."))
      put({ open: true });
  };
  const state = {
    pin: <><span className="pill on">On</span> With a PIN. Changes made on a TV show up in History.</>,
    open: <><span className="pill warn">On, no PIN</span> Anyone with the remote can open the Editor. Changes show up in History.</>,
    off: <><span className="pill none">Off</span> The Editor on the TVs is locked.</>,
  }[mode];
  return (
    <div className="pin-block">
      <p className="pin-state">{state}</p>
      <div className="row-actions">
        <button type="button" className="secondary sm" onClick={() => setOpen(true)}>{mode === "pin" ? "Change PIN" : "Set a PIN"}</button>
        {mode !== "open" && <button type="button" className="secondary sm" disabled={busy} onClick={noPin}>{mode === "pin" ? "Remove the PIN" : "Turn on without a PIN"}</button>}
        {mode !== "off" && <button type="button" className="link danger small" disabled={busy}
          onClick={() => { if (confirm("Turn off the Editor on this store's TVs?")) put({ pin: "" }); }}>Turn off</button>}
      </div>
      {error && !open && <div className="err">{error}</div>}
      <Modal open={open} onClose={close} title={mode === "pin" ? "Change the TV editor PIN" : "Set a TV editor PIN"}>
        <form onSubmit={(e) => { e.preventDefault(); run(() => api("PUT", `/api/locations/${locationId}/tv-pin`, { pin }), close); }}>
          <p className="dialog-lead">On a TV: Back on the remote → <b>Editor</b>, then this PIN. It stays open for 10 minutes after the last change.
            Give it only to staff who may change the menu and prices.</p>
          <Field label="PIN (4 to 6 digits)">
            <input autoFocus inputMode="numeric" autoComplete="off" pattern="\d{4,6}" maxLength={6} value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required />
          </Field>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Save PIN" /></div>
        </form>
      </Modal>
    </div>
  );
}

export function RotateCode({ locationId, code }: { locationId: string; code: string }) {
  const { busy, error, run } = useAction();
  return (
    <div className="code-block">
      <div className="code">{code.slice(0, 4)} {code.slice(4)}</div>
      <button type="button" className="secondary sm" disabled={busy}
        onClick={() => { if (confirm("Generate a new code? The old code stops working for new TVs. TVs already connected are not affected.")) run(() => api("POST", `/api/locations/${locationId}/rotate-code`)); }}>
        Generate new code
      </button>
      {error && <div className="err">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- screens

/** "onn. 4K Streaming Box" / "AFTKM" from the TV's user agent, so you can tell boxes apart. */
function deviceName(info: any): string {
  const ua: string = info?.ua ?? "";
  return /;\s*([^;()]+?)\s+Build\//.exec(ua)?.[1]?.trim() ?? "";
}

export type ScreenForActions = {
  id: string; name: string; claimed: boolean; device_info?: any; app_code?: number; app_version?: string;
  rotation?: number; span_part?: number | null; menu_screen?: ScreenFormat | null; serial?: string | null; mac?: string | null; hw_source?: string | null;
  menu_name?: string | null;
};

/**
 * A TV's ··· menu with everything that can be done to it (see the screen, diagnostic log, restart, update the app,
 * swap, disconnect, delete, …) and the dialogs those open. The store page and the Stores tree both use it.
 */
export function ScreenActions({ screen, others, lead = [], extra = [], label }: {
  screen: ScreenForActions;
  /** the store's other screens, for "Swap with another TV" */
  others: { id: string; name: string; claimed: boolean }[];
  /** items before / after the TV's own (e.g. Rename, Edit screen, Open store page) */
  lead?: MenuItem[]; extra?: MenuItem[];
  label?: string;
}) {
  const { busy, error, run } = useAction();
  const [identified, setIdentified] = useState(false);
  const [updateSent, setUpdateSent] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapWith, setSwapWith] = useState("");
  const [peek, setPeek] = useState(false);
  const [diag, setDiag] = useState(false);
  const [hw, setHw] = useState(false);
  const [setup, setSetup] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const items: MenuItem[] = [
    ...lead,
    { label: "Portrait or several TVs…", onClick: () => setSetup(true) },
    ...(screen.claimed && others.length > 0 ? [{ label: "Swap with another TV…", onClick: () => { setSwapWith(""); setSwapOpen(true); } }] : []),
    ...(screen.claimed ? [
      { label: "See the screen", onClick: () => setPeek(true) },
      { label: "Diagnostic log", onClick: () => setDiag(true) },
      { label: "Serial number and MAC…", onClick: () => setHw(true) },
      { label: restarted ? "Restarting the TV ✓" : "Restart the TV", onClick: () => {
        if (!confirm(`Restart "${screen.name}"? Its menu goes off for a few seconds and comes back on its own, within 30 seconds of now. Use it if the TV looks stuck.`)) return;
        run(() => api("POST", `/api/screens/${screen.id}/restart`), () => { setRestarted(true); setTimeout(() => setRestarted(false), 20000); });
      } },
      { label: identified ? "Name shown on the TV ✓" : "Identify on TV", onClick: () => run(() => api("POST", `/api/screens/${screen.id}/identify`), () => { setIdentified(true); setTimeout(() => setIdentified(false), 12000); }) },
      { label: updateSent ? "Update sent to the TV ✓" : "Update the TV app", onClick: () => run(() => api("POST", `/api/screens/${screen.id}/update-app`), () => {
        setUpdateSent(true); setTimeout(() => setUpdateSent(false), 15000);
        alert(`"${screen.name}" will download the newest Boardly app within 30 seconds. Android then shows an Install screen on the TV: someone at the store presses OK on the remote. The first time, it also asks to allow Boardly to install apps — turn on "Allow from this source", press Back, and choose Update again on the TV.`);
      }) },
      { label: "Disconnect TV", onClick: () => { if (confirm(`Disconnect the TV from "${screen.name}"? The screen and its menu are kept; a new TV can take its place.`)) run(() => api("POST", `/api/screens/${screen.id}/disconnect`)); } },
    ] : []),
    ...extra,
    { label: "Delete screen", danger: true, onClick: () => { if (confirm(`Delete "${screen.name}"?${screen.claimed ? " Its TV will return to the code-entry screen." : ""}`)) run(() => api("DELETE", `/api/screens/${screen.id}`)); } },
  ];
  return (
    <>
      <Kebab items={items} label={label} />
      {error && <div className="err small">{error}</div>}
      {setup && <ScreenSetup screen={screen} onClose={() => setSetup(false)} />}
      {diag && <TvLog screenId={screen.id} name={screen.name} onClose={() => setDiag(false)} />}
      {hw && <TvHardware screen={screen} onClose={() => setHw(false)} />}
      {peek && <ScreenPeek screenId={screen.id} name={screen.name} open={peek} onClose={() => setPeek(false)} />}
      <Modal open={swapOpen} onClose={() => setSwapOpen(false)} title="Swap with another TV">
        <form onSubmit={(e) => { e.preventDefault(); if (swapWith) run(() => api("POST", `/api/screens/${screen.id}/swap`, { with: swapWith }), () => setSwapOpen(false)); }}>
          <p className="dialog-lead">“{screen.name}” and the one you pick trade names and menus, so each physical TV shows what the other did.
            Use it if two TVs got mixed up. Nothing needs to be done on the TVs; they change within 30 seconds.</p>
          <div className="radio-list">
            {others.map((o) => (
              <label key={o.id} className="radio-row">
                <input type="radio" name={`swap-${screen.id}`} value={o.id} checked={swapWith === o.id} onChange={() => setSwapWith(o.id)} />
                <span>{o.name}</span>
                <span className="muted small">{o.claimed ? "connected" : "no TV connected yet"}</span>
              </label>
            ))}
          </div>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={() => setSwapOpen(false)} submit="Swap" /></div>
        </form>
      </Modal>
    </>
  );
}

export function ScreenRow({ screen, menus, online, others }: {
  screen: ScreenForActions & { menu_id: string | null; last_seen_at: string | null; menu_name: string | null };
  menus: { id: string; name: string }[];
  online: boolean;
  /** the store's other screens, for "Make this TV a different screen" */
  others: { id: string; name: string; claimed: boolean }[];
}) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(screen.name);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => setName(screen.name), [screen.name]);
  const device = screen.claimed ? deviceName(screen.device_info) : "";
  const status = !screen.claimed ? { cls: "wait", text: "Waiting for a TV" } : online ? { cls: "on", text: "Online" } : { cls: "off", text: "Offline" };
  const lastSeen = screen.last_seen_at ? new Date(screen.last_seen_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  return (
    <tr>
      <td>
        <label className="name-edit" title="Click to rename">
          <input ref={nameRef} className="ghost" value={name} aria-label="TV name" maxLength={100} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setName(screen.name); setTimeout(() => (e.target as HTMLInputElement).blur()); } }}
            onBlur={() => { if (!name.trim()) setName(screen.name); else if (name !== screen.name) run(() => api("PATCH", `/api/screens/${screen.id}`, { name: name.trim() })); }} />
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        </label>
        {error && <div className="err">{error}</div>}
      </td>
      <td>
        <span className={`pill ${status.cls}`}>{status.text}</span>
        {screen.claimed && /BoardlySim/.test(screen.device_info?.ua ?? "") && <span className="pill none" style={{ marginLeft: 6 }} title="A TV in the TV simulator, not a real one. Left out of Analytics.">Simulated</span>}
        {(device || (screen.claimed && screen.app_code !== undefined)) && <div className="muted small device">{[device, screen.claimed ? `app ${screen.app_version || "0.3"}` : ""].filter(Boolean).join(" · ")}</div>}
        {mountText(screen) && <div className="muted small">{mountText(screen)}</div>}
        {lastSeen && <div className="muted small seen-under">{lastSeen}</div>}
      </td>
      <td>
        <select className="ghost" value={screen.menu_id ?? ""} disabled={busy} aria-label="Menu shown on this screen"
          onChange={(e) => run(() => api("PATCH", `/api/screens/${screen.id}`, { menuId: e.target.value || null }))}>
          <option value="">Store default</option>
          {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </td>
      <td>{screen.claimed ? <HardwareField screenId={screen.id} field="serial" value={screen.serial ?? null} name={screen.name} /> : <span className="muted">—</span>}</td>
      <td>{screen.claimed ? <HardwareField screenId={screen.id} field="mac" value={screen.mac ?? null} name={screen.name} /> : <span className="muted">—</span>}</td>
      <td className="muted small seen-col">{lastSeen ?? "—"}</td>
      <td className="right">
        <ScreenActions screen={screen} others={others}
          lead={[{ label: "Rename", onClick: () => { nameRef.current?.focus(); nameRef.current?.select(); } }]} />
      </td>
    </tr>
  );
}

/**
 * A TV box's serial number or MAC address, typed straight into the store page's table (saved when you leave the
 * field). Boardly Helper fills them in by itself; see TvHardware for where to find them.
 */
export function HardwareField({ screenId, field, value, name }: { screenId: string; field: "serial" | "mac"; value: string | null; name: string }) {
  const { busy, error, run } = useAction();
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  const label = field === "serial" ? "Serial number" : "MAC address";
  return (
    <div className="hw-field">
      <input className="ghost mono" value={v} disabled={busy} placeholder="Add" aria-label={`${label} of ${name}`} spellCheck={false} autoComplete="off"
        maxLength={field === "serial" ? 40 : 20}
        title={field === "serial" ? "On the label under the box, or the TV's Settings → System → About" : "In the TV's Settings → Network & Internet → your Wi-Fi, or the router's device list"}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setV(value ?? ""); setTimeout(() => (e.target as HTMLInputElement).blur()); } }}
        onBlur={() => { if (v.trim() !== (value ?? "")) run(() => api("PATCH", `/api/screens/${screenId}`, { [field]: v.trim() })); }} />
      {field === "mac" && randomMac(value) && <span className="muted small" title="A private Wi-Fi address Android made up for this network: it changes if the TV joins another network or is reset">private</span>}
      {error && <div className="err small">{error}</div>}
    </div>
  );
}

/** "Portrait · part 2 of 3": how a TV is set up, when it isn't one landscape TV showing its whole menu. */
function mountText(s: { rotation?: number; span_part?: number | null; menu_screen?: ScreenFormat | null }) {
  const c = canvasOf({ screen: s.menu_screen ?? undefined });
  const bits = [s.rotation ? "Portrait (on its side)" : "", s.span_part != null ? `Part ${s.span_part + 1}${c.across > 1 ? ` of ${c.across}` : ""}` : ""].filter(Boolean);
  return bits.join(" · ");
}

/**
 * A TV turned on its side for a portrait menu, or one of several TVs side by side that show one wide menu between
 * them. The TV changes within 30 seconds.
 */
function ScreenSetup({ screen, onClose }: {
  screen: { id: string; name: string; rotation?: number; span_part?: number | null; menu_screen?: ScreenFormat | null; menu_name?: string | null };
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  const [rotation, setRotation] = useState(screen.rotation ?? 0);
  const [part, setPart] = useState<number | null>(screen.span_part ?? null);
  const c = canvasOf({ screen: screen.menu_screen ?? undefined });
  const warn = c.orientation === "portrait" && rotation === 0
    ? "Its menu is made for a portrait TV: choose how the TV is turned, or it shows small in the middle."
    : c.orientation === "landscape" && rotation !== 0 ? "Its menu is made for a landscape TV, so it will show small on a TV on its side." : "";
  return (
    <Modal open onClose={onClose} title={`Set up “${screen.name}”`}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/screens/${screen.id}`, { rotation, part }), onClose); }}>
        <Field label="How the TV is mounted" hint="If the menu shows upside down, choose the other “on its side”.">
          <select value={rotation} onChange={(e) => setRotation(Number(e.target.value))}>
            <option value={0}>The usual way (landscape)</option>
            <option value={270}>On its side, turned clockwise (portrait)</option>
            <option value={90}>On its side, turned counter-clockwise (portrait)</option>
          </select>
        </Field>
        <Field label="Several TVs side by side" hint={c.across > 1 ? `${screen.menu_name ?? "Its menu"} is spread over ${c.across} TVs. Choose which part this TV shows, counting from the left as customers see them.` : "For a menu made for 2 or 3 TVs side by side (in the editor: Made for). Each TV shows its part, and they change slides together."}>
          <select value={part ?? ""} onChange={(e) => setPart(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Shows the whole menu</option>
            {[0, 1, 2, 3].slice(0, Math.max(c.across, 3)).map((i) => <option key={i} value={i}>{["Leftmost", "Second from the left", "Third from the left", "Fourth from the left"][i]} TV (part {i + 1})</option>)}
          </select>
        </Field>
        {warn && <div className="notice">{warn}</div>}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Save" /></div>
      </form>
    </Modal>
  );
}

/**
 * Connect a TV from the laptop: the TV shows a 6-character code (when it has no store code typed in);
 * type it here and choose which screen the TV is.
 */
export function ConnectTvButton({ locationId, screens, menus, secondary, canInstall }: {
  locationId: string;
  /** Boardly runs on this computer: offer to install the TV app over the network with adb */
  canInstall?: boolean;
  screens: { id: string; name: string; claimed: boolean }[];
  menus: { id: string; name: string }[];
  secondary?: boolean;
}) {
  const { busy, error, run, setError, router } = useAction();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const firstFree = screens.find((x) => !x.claimed)?.id ?? "new";
  const [screenId, setScreenId] = useState(firstFree);
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const [done, setDone] = useState("");
  const [mode, setMode] = useState<"choose" | "helper" | "code" | "install" | "app">("choose");
  // this site's address, for typing into Downloader on the TV
  const [host, setHost] = useState("");
  const [tvIp, setTvIp] = useState("");
  const [installed, setInstalled] = useState("");
  // the TV was pointed at the online Boardly: its code is typed in there
  const [elsewhere, setElsewhere] = useState("");
  const show = () => { setElsewhere(""); setCode(""); setScreenId(firstFree); setName(""); setMenuId(""); setDone(""); setError(""); setMode("choose"); setInstalled(""); setHost(window.location.host); setOpen(true); };
  const close = () => setOpen(false);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={show}>Connect a TV</button>
      <Modal open={open} onClose={close} title="Connect a TV" width={mode === "helper" ? 580 : 520}>
        {mode === "choose" && !done ? (
          <div>
            <p className="dialog-lead">How do you want to connect this TV?</p>
            <div className="ways">
              <button type="button" className="way" onClick={() => setMode("helper")}>
                <span><b>With a computer at the store</b>
                  <small>Boardly Helper finds the TV on the Wi-Fi and sets it up. Nothing to type on the TV; best for several TVs.</small></span>
                <span className="pill on">Recommended</span>
              </button>
              <button type="button" className="way" onClick={() => setMode("app")}>
                <span><b>With the TV&apos;s remote</b>
                  <small>Install the Boardly app on the TV with Downloader, then type the code it shows here.</small></span>
              </button>
              <button type="button" className="way" onClick={() => setMode("code")}>
                <span><b>The TV already shows a code</b>
                  <small>The Boardly app is open on the TV.</small></span>
              </button>
            </div>
            <div className="dialog-foot inner"><span className="sp" /><button type="button" className="secondary" onClick={close}>Cancel</button></div>
          </div>
        ) : mode === "helper" && !done ? (
          <HelperConnect locationId={locationId} screens={screens} menus={menus}
            onBack={() => setMode("choose")} onConnected={(n) => { setDone(n); router.refresh(); }} />
        ) : mode === "install" && !done ? (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            const r = await api("POST", "/api/tv-install", { address: tvIp });
            const origin = new URL(r.serverUrl).origin;
            if (origin !== window.location.origin) setElsewhere(origin);
            setInstalled(tvIp); setMode("code");
          }); }}>
            <p className="dialog-lead">Boardly installs its app on the TV from this computer, sets it up and opens it. The TV and this computer must be on the same Wi-Fi.</p>
            <Field label="TV's IP address">
              <input value={tvIp} onChange={(e) => setTvIp(e.target.value)} required autoFocus inputMode="decimal" placeholder="192.168.1.30" autoComplete="off" />
            </Field>
            <ol className="install-help muted small">
              <li>On the TV turn on <b>USB debugging</b>: Settings → Device Preferences (or System) → About → select <i>Build</i> 7 times, then Developer options → USB debugging.</li>
              <li>Its IP address is under Settings → Network &amp; Internet → your Wi-Fi.</li>
              <li>The first time, the TV asks “Allow USB debugging?”: tick <i>Always allow</i> and choose OK.</li>
            </ol>
            {busy && <p className="muted small">Installing… this can take up to a minute.</p>}
            {error && <div className="err">{error}</div>}
            <div className="dialog-foot inner"><Footer busy={busy} busyText="Installing…" onCancel={() => { setError(""); setMode("code"); }} submit={error ? "Try again" : "Install"} /></div>
          </form>
        ) : mode === "app" && !done ? (
          <div>
            <p className="dialog-lead">Install the Boardly app with the TV&apos;s remote. It takes about two minutes, once per TV.</p>
            <ol className="install-steps">
              <li>On the TV, open the <b>Google Play Store</b> (Fire TV: <b>Appstore</b>) and install <b>Downloader</b> by AFTVnews.</li>
              <li>Open Downloader, type <code className="tv-url">{host}/tv</code> and choose <b>Go</b>.</li>
              <li>If the TV asks, allow Downloader to install apps (turn it on, then press Back). Choose <b>Install</b>, then <b>Open</b>.
                <span className="muted small"> If Play Protect warns about the app, choose <i>Install anyway</i>.</span></li>
              <li>Boardly asks once to <b>come back after a power cut</b>: choose <i>Open setting</i>, turn it on for Boardly, press Back.</li>
              <li>The TV shows a 6-character code. Type it on the next step.</li>
            </ol>
            <div className="dialog-foot inner">
              {canInstall && <button type="button" className="linkish toolbar-start" onClick={() => { setError(""); setMode("install"); }}>Install from this computer instead</button>}
              <button type="button" className="secondary" onClick={close}>Close</button>
              <button type="button" className="primary" onClick={() => setMode("code")}>Type the code</button>
            </div>
          </div>
        ) : elsewhere ? (
          <div>
            <p className="dialog-lead">Installed and opened on the TV at {installed}. It loads the online Boardly and shows a 6-character code: type it in
              {" "}<b>Connect a TV</b> on the online Boardly.</p>
            <div className="dialog-foot inner">
              <button type="button" className="secondary" onClick={close}>Close</button>
              <a className="btn primary" href={`${elsewhere}/admin/locations/${locationId}`} target="_blank" rel="noreferrer">Open the online Boardly</a>
            </div>
          </div>
        ) : done ? (
          <div>
            <p className="dialog-lead">Connected. <b>{done}</b> starts showing its menu in a few seconds. You can rename it any time in the list.</p>
            <div className="dialog-foot inner"><button type="button" className="primary" onClick={close}>Done</button></div>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            const r = await api("POST", `/api/locations/${locationId}/pair`, { code: clean, screenId, name, menuId: menuId || undefined });
            setDone(r.name);
          }); }}>
            {installed
              ? <p className="ok-note">Installed and opened on the TV at {installed}. It now shows a 6-character code; type it here.</p>
              : <p className="dialog-lead">Open the Boardly app on the TV. It shows a 6-character code; type it here.
                  {" "}App not on the TV yet? <button type="button" className="linkish" onClick={() => { setError(""); setMode("app"); }}>Install it on the TV</button></p>}
            <Field label="Code on the TV">
              <input className="pair-input" value={clean.length > 3 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean} onChange={(e) => setCode(e.target.value)}
                required autoFocus autoComplete="off" spellCheck={false} placeholder="K7Q 4MD" aria-label="Code shown on the TV" />
            </Field>
            <Field label="Which TV is this?">
              <select value={screenId} onChange={(e) => setScreenId(e.target.value)}>
                {screens.map((x) => <option key={x.id} value={x.id}>{x.name}{x.claimed ? " (replaces the TV connected now)" : ""}</option>)}
                <option value="new">A new TV…</option>
              </select>
            </Field>
            {screenId === "new" && (
              <>
                <Field label="Name this TV"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="TV 3" /></Field>
                <Field label="Shows">
                  <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
                    <option value="">Store default menu</option>
                    {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </Field>
              </>
            )}
            {error && <div className="err">{error}</div>}
            <div className="dialog-foot inner"><Footer busy={busy} disabled={clean.length !== 6} busyText="Connecting…" onCancel={close} submit="Connect" /></div>
          </form>
        )}
      </Modal>
    </>
  );
}

export function AddScreenButton({ locationId, menus, defaultMenuId, secondary }: { locationId: string; menus: PickerMenu[]; defaultMenuId?: string | null; secondary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>Add screen</button>
      {open && <AddScreenDialog locationId={locationId} menus={menus} defaultMenuId={defaultMenuId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function AddScreenDialog({ locationId, storeName, menus, defaultMenuId, onClose }: {
  locationId: string; storeName?: string; menus: PickerMenu[]; defaultMenuId?: string | null; onClose: () => void;
}) {
  const { busy, error, run, setError } = useAction();
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const close = () => { setError(""); onClose(); };
  return (
    <Modal open onClose={close} title={storeName ? `Add screen to ${storeName}` : "Add screen"} width={776}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("POST", `/api/locations/${locationId}/screens`, { name, menuId: menuId || undefined }), close); }}>
        <p className="dialog-lead">A screen is one TV. When the TV enters the store code it picks its screen from this list.</p>
        <Field label="Screen name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="TV 2 – Food" /></Field>
        <div className="fld-wrap"><div className="mpick-label">Shows</div>
          <MenuPicker menus={menus} value={menuId} onChange={setMenuId} defaultMenuId={defaultMenuId} />
        </div>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Add screen" /></div>
      </form>
    </Modal>
  );
}

/** Rename a screen, change what it shows, or delete it, from anywhere (the Stores tree). */
export function EditScreenDialog({ screen, menus, defaultMenuId, onClose }: {
  screen: { id: string; name: string; menu_id: string | null; claimed: boolean };
  menus: PickerMenu[];
  defaultMenuId?: string | null;
  onClose: () => void;
}) {
  const { busy, error, run, setError } = useAction();
  const [name, setName] = useState(screen.name);
  const [menuId, setMenuId] = useState(screen.menu_id ?? "");
  const close = () => { setError(""); onClose(); };
  return (
    <Modal open onClose={close} title={`Edit ${screen.name}`} width={776}>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/screens/${screen.id}`, { name: name.trim(), menuId: menuId || null }), close); }}>
        <Field label="Screen name"><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus /></Field>
        <div className="fld-wrap"><div className="mpick-label">Shows</div>
          <MenuPicker menus={menus} value={menuId} onChange={setMenuId} defaultMenuId={defaultMenuId} />
          {screen.claimed && <div className="fld-hint">The TV changes within 30 seconds.</div>}
        </div>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner">
          <Footer busy={busy} onCancel={close} submit="Save" extra={
            <button type="button" className="link danger" disabled={busy}
              onClick={() => { if (confirm(`Delete "${screen.name}"?${screen.claimed ? " Its TV will return to the code-entry screen." : ""}`)) run(() => api("DELETE", `/api/screens/${screen.id}`), close); }}>
              Delete screen
            </button>
          } />
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- menus

/**
 * Create a menu from a store or franchise page. `locations` are the stores the menu could be limited to;
 * pass `lockedLocationId` when the user can only make menus for one store (store managers).
 */
export function CreateMenuButton({ orgId, orgName, locations, defaultLocationId = "", lockedLocationId, from, secondary, card }: {
  orgId: string; orgName: string;
  locations: { id: string; name: string }[];
  defaultLocationId?: string; lockedLocationId?: string; from: string; secondary?: boolean;
  /** draw the button as a "New menu" card, for a grid of menu cards */
  card?: boolean;
}) {
  const { busy, error, run, router, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("cafe");
  const [format, setFormat] = useState("landscape");
  const [locationId, setLocationId] = useState(lockedLocationId ?? defaultLocationId);
  const [files, setFiles] = useState<File[]>([]);
  const [step, setStep] = useState("");
  const close = () => { setOpen(false); setError(""); setFiles([]); setStep(""); };
  const media = template === "media";
  // a photo or file of the store's current menu: Import reads it and rebuilds it, per store
  const rebuild = template === "import";
  const importStore = lockedLocationId ?? locationId;

  /** A slideshow of the chosen photos and videos: one full-screen slide each, a video's slide as long as the video. */
  async function createFromMedia() {
    const screen = FORMATS.find((f) => f.key === format)?.screen ?? {};
    const c = canvasOf({ screen });
    const slides: Slide[] = [];
    for (const [i, f] of files.entries()) {
      const at = `Adding ${i + 1} of ${files.length}: ${f.name}`;
      setStep(at);
      const video = mediaKind(f) === "video" ? await videoInfo(f) : null;
      if (mediaKind(f) === "video" && !video) throw new Error(cantPlay(f.name));
      const j = await uploadFile(f, orgId, (pct, step) => setStep(`${at} · ${step ? "converting for TVs " : ""}${pct}%`));
      slides.push(mediaSlide(j.id, video, c));
    }
    setStep("Opening the editor…");
    const m = await api("POST", "/api/menus", { name, template: "blank", format, orgId, locationId: locationId || undefined });
    await api("PUT", `/api/menus/${m.id}`, { version: m.version ?? 1, design: { slides, screen, transition: { style: "fade", seconds: 0.8 } } });
    return m;
  }
  return (
    <>
      {card ? (
        <button type="button" className="mcard-new" onClick={() => setOpen(true)}>
          <span className="mcard-plus" aria-hidden>+</span><b>New menu</b><small>Start from a template</small>
        </button>
      ) : <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>Create menu</button>}
      <Modal open={open} onClose={close} title="Create menu">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => {
          if (rebuild) {
            if (!importStore) throw new Error("Pick the store whose menu it is: Import rebuilds it for that store.");
            router.push(`/admin/locations/${importStore}/import`);
            return;
          }
          if (media) {
            if (!files.length) throw new Error("Choose the photos and videos to show");
            const m = await createFromMedia();
            router.push(`/editor/${m.id}?tab=looks&from=${encodeURIComponent(from)}`);
            return;
          }
          const m = await api("POST", "/api/menus", { name, template: format === "landscape" ? template : "blank", format, orgId, locationId: locationId || undefined });
          router.push(`/editor/${m.id}?from=${encodeURIComponent(from)}`);
        }); }}>
          {!rebuild && <Field label="Menu name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="Summer menu" /></Field>}
{!rebuild && (
          <Field label="Made for" hint={format === "landscape" || media ? undefined : "It starts blank: the templates are made for one landscape TV. Fill it in the editor, or ask the AI assistant."}>
            <select value={format} onChange={(e) => {
              const v = e.target.value;
              setFormat(v);
              // the templates are only for one landscape TV: show what will really be used
              if (v !== "landscape" && template !== "media" && template !== "import") setTemplate("blank");
              if (v === "landscape" && template === "blank") setTemplate("cafe");
            }}>
              {FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label} — {f.hint}</option>)}
            </select>
          </Field>
          )}
          <Field label="Start from">
            <select value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="import">A photo or file of their current menu (rebuilt, with editable prices)</option>
              <option value="media">Your photos and videos (a slideshow)</option>
              {format === "landscape" && Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label} template</option>)}
              {format !== "landscape" && <option value="blank">Blank</option>}
            </select>
          </Field>
          {media && (
            <div className="media-pick">
              <label className="btn secondary">Choose photos and videos
                <input type="file" multiple hidden accept={MEDIA_ACCEPT}
                  onChange={(e) => { const add = Array.from(e.target.files ?? []).filter((f) => mediaKind(f)); setFiles((x) => [...x, ...add]); e.target.value = ""; }} />
              </label>
              {files.length > 0 ? (
                <ol>{files.map((f, i) => (
                  <li key={i}><span>{f.name}</span><small className="muted">{(f.size / 1048576).toFixed(1)} MB</small>
                    <button type="button" className="linkbtn" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>Remove</button></li>
                ))}</ol>
              ) : <p className="hint">{MEDIA_NAMES}. Each becomes its own slide, in this order; a video&apos;s slide lasts as long as the video. Fades between them; change the style in the editor. They show exactly as they are: for a picture of a menu whose prices you want to edit, start from &ldquo;A photo or file of their current menu&rdquo; instead.</p>}
              {step && busy && <p className="hint">{step}</p>}
            </div>
          )}
          {rebuild && (
            <p className="hint">Boardly&apos;s AI reads every section, item and price from their photo, PDF or the files on their TV&apos;s USB stick, and rebuilds it as a menu you can edit. Prices can then follow the point of sale. You check it side by side with theirs before anything is saved.</p>
          )}
          {!lockedLocationId && (
            <Field label={rebuild ? "Store" : "Available at"} hint={rebuild ? "Import rebuilds the menu for one store; you can share it with the others after." : "Franchise-wide menus can be shown on any store's screens."}>
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">{rebuild ? "Pick a store" : `All ${orgName} stores`}</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{rebuild ? l.name : `Only ${l.name}`}</option>)}
              </select>
            </Field>
          )}
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit={rebuild ? "Continue to Import" : "Create and open editor"} /></div>
        </form>
      </Modal>
    </>
  );
}

export function MenuRowActions({ menu, href, canDelete }: { menu: { id: string; name: string }; href: string; canDelete: boolean }) {
  const { run, router, error } = useAction();
  return (
    <>
      <Kebab items={[
        { label: "Open editor", onClick: () => router.push(href) },
        ...(canDelete ? [{ label: "Delete menu", danger: true, onClick: () => {
          if (confirm(`Delete "${menu.name}"? Screens showing it fall back to their store's default menu.`)) run(() => api("DELETE", `/api/menus/${menu.id}`));
        } }] : []),
      ]} />
      {error && <div className="err">{error}</div>}
    </>
  );
}

// ---------------------------------------------------------------- logins

export function AddLoginButton({ role, locationId, orgId, label }: { role: "location_manager" | "org_owner"; locationId?: string; orgId?: string; label: string }) {
  const { busy, error, run, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className="secondary sm" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={close} title={label}>
        <form onSubmit={(e) => { e.preventDefault(); run(() => api("POST", "/api/users", { ...f, role, locationId, orgId }), () => { setF({ name: "", email: "", password: "" }); close(); }); }}>
          <Field label="Name"><input value={f.name} onChange={set("name")} autoFocus /></Field>
          <Field label="Email"><input type="email" value={f.email} onChange={set("email")} required /></Field>
          <Field label="Temporary password" hint="At least 8 characters."><input value={f.password} onChange={set("password")} required minLength={8} /></Field>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Create login" /></div>
        </form>
      </Modal>
    </>
  );
}
