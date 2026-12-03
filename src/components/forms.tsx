"use client";
/**
 * Every create / edit action in the dashboard opens a Square-style dialog from a page-header button
 * instead of an inline form. Rows carry their own overflow (···) menu.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { TEMPLATES } from "@/lib/design";
import { ActionsMenu, Field, Kebab, Modal } from "./ui";

/** Runs an async action, surfaces errors, refreshes server data on success. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true); setError("");
    try { await fn(); after?.(); router.refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return { busy, error, setError, run, router };
}

function Footer({ busy, onCancel, submit, extra }: { busy: boolean; onCancel: () => void; submit: string; extra?: React.ReactNode }) {
  return (
    <>
      {extra}
      <span className="sp" />
      <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : submit}</button>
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

export function CreateOrgButton() {
  const { busy, error, run, router, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", ownerName: "", ownerEmail: "", ownerPassword: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className="primary" onClick={() => setOpen(true)}>Create franchise</button>
      <Modal open={open} onClose={close} title="Create franchise">
        <form id="org-form" onSubmit={(e) => { e.preventDefault(); run(async () => {
          const org = await api("POST", "/api/orgs", { ...f, ownerEmail: f.ownerEmail || undefined });
          router.push(`/admin/orgs/${org.id}`);
        }); }}>
          <Field label="Brand name"><input value={f.name} onChange={set("name")} required autoFocus placeholder="Tony's Pizzeria" /></Field>
          <div className="fld-group">
            <div className="fld-group-title">Owner login <span className="muted">(optional)</span></div>
            <Field label="Owner name"><input value={f.ownerName} onChange={set("ownerName")} /></Field>
            <Field label="Owner email"><input type="email" value={f.ownerEmail} onChange={set("ownerEmail")} /></Field>
            <Field label="Temporary password" hint="At least 8 characters. The owner can change it later.">
              <input type="text" value={f.ownerPassword} onChange={set("ownerPassword")} required={!!f.ownerEmail} minLength={f.ownerEmail ? 8 : undefined} />
            </Field>
          </div>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Create" /></div>
        </form>
      </Modal>
    </>
  );
}

export function OrgActions({ org }: { org: { id: string; name: string } }) {
  const { run, router } = useAction();
  return (
    <ActionsMenu items={[
      { label: "Delete franchise", danger: true, onClick: () => {
        if (confirm(`Delete ${org.name} and ALL of its stores, screens and menus? This cannot be undone.`)) run(() => api("DELETE", `/api/orgs/${org.id}`), () => router.push("/admin"));
      } },
    ]} />
  );
}

// ---------------------------------------------------------------- stores

export function CreateLocationButton({ orgId, orgs }: { orgId?: string; orgs?: { id: string; name: string }[] }) {
  const { busy, error, run, router, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", address: "", city: "", state: "", orgId: orgId ?? orgs?.[0]?.id ?? "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className="primary" onClick={() => setOpen(true)}>Add store</button>
      <Modal open={open} onClose={close} title="Add store">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => {
          const loc = await api("POST", "/api/locations", { name: f.name, address: f.address, city: f.city, state: f.state, orgId: f.orgId || undefined });
          router.push(`/admin/locations/${loc.id}`);
        }); }}>
          {orgs && orgs.length > 0 && (
            <Field label="Franchise"><select value={f.orgId} onChange={set("orgId")}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          )}
          <Field label="Store name"><input value={f.name} onChange={set("name")} required autoFocus placeholder="Downtown" /></Field>
          <Field label="Address"><input value={f.address} onChange={set("address")} /></Field>
          <div className="fld-row">
            <Field label="City"><input value={f.city} onChange={set("city")} /></Field>
            <Field label="State" className="narrow"><input value={f.state} onChange={set("state")} maxLength={20} /></Field>
          </div>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Add store" /></div>
        </form>
      </Modal>
    </>
  );
}

export function EditLocationButton({ loc, menus, canDelete, redirect }: {
  loc: { id: string; name: string; address: string; city: string; state: string; default_menu_id: string | null };
  menus: { id: string; name: string; location_id: string | null }[];
  canDelete: boolean; redirect: string;
}) {
  const { busy, error, run, router, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: loc.name, address: loc.address, city: loc.city, state: loc.state, defaultMenuId: loc.default_menu_id ?? "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.value });
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className="secondary" onClick={() => setOpen(true)}>Edit store</button>
      <Modal open={open} onClose={close} title="Edit store">
        <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/locations/${loc.id}`, { ...f, defaultMenuId: f.defaultMenuId || null }), close); }}>
          <Field label="Store name"><input value={f.name} onChange={set("name")} required autoFocus /></Field>
          <Field label="Address"><input value={f.address} onChange={set("address")} /></Field>
          <div className="fld-row">
            <Field label="City"><input value={f.city} onChange={set("city")} /></Field>
            <Field label="State" className="narrow"><input value={f.state} onChange={set("state")} maxLength={20} /></Field>
          </div>
          <Field label="Default menu" hint="Shown on every screen that has no menu of its own.">
            <select value={f.defaultMenuId} onChange={set("defaultMenuId")}>
              <option value="">None</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}{m.location_id ? "" : " (franchise-wide)"}</option>)}
            </select>
          </Field>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner">
            <Footer busy={busy} onCancel={close} submit="Save" extra={canDelete && (
              <button type="button" className="link danger" disabled={busy}
                onClick={() => { if (confirm(`Delete ${loc.name}? Its screens will disconnect.`)) run(() => api("DELETE", `/api/locations/${loc.id}`), () => router.push(redirect)); }}>
                Delete store
              </button>
            )} />
          </div>
        </form>
      </Modal>
    </>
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

export function ScreenRow({ screen, menus, online }: {
  screen: { id: string; name: string; menu_id: string | null; last_seen_at: string | null; claimed: boolean; menu_name: string | null };
  menus: { id: string; name: string }[];
  online: boolean;
}) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(screen.name);
  const [identified, setIdentified] = useState(false);
  const status = !screen.claimed ? { cls: "wait", text: "Waiting for a TV" } : online ? { cls: "on", text: "Online" } : { cls: "off", text: "Offline" };
  const items = [
    ...(screen.claimed ? [
      { label: identified ? "Identify sent ✓" : "Identify on TV", onClick: () => run(() => api("POST", `/api/screens/${screen.id}/identify`), () => { setIdentified(true); setTimeout(() => setIdentified(false), 8000); }) },
      { label: "Disconnect TV", onClick: () => { if (confirm(`Disconnect the TV from "${screen.name}"? The screen and its menu are kept; a new TV can take its place.`)) run(() => api("POST", `/api/screens/${screen.id}/disconnect`)); } },
    ] : []),
    { label: "Delete screen", danger: true, onClick: () => { if (confirm(`Delete "${screen.name}"?${screen.claimed ? " Its TV will return to the code-entry screen." : ""}`)) run(() => api("DELETE", `/api/screens/${screen.id}`)); } },
  ];
  return (
    <tr>
      <td>
        <input className="ghost" value={name} aria-label="Screen name" onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== screen.name && run(() => api("PATCH", `/api/screens/${screen.id}`, { name }))} />
        {error && <div className="err">{error}</div>}
      </td>
      <td><span className={`pill ${status.cls}`}>{status.text}</span></td>
      <td>
        <select className="ghost" value={screen.menu_id ?? ""} disabled={busy} aria-label="Menu shown on this screen"
          onChange={(e) => run(() => api("PATCH", `/api/screens/${screen.id}`, { menuId: e.target.value || null }))}>
          <option value="">Store default</option>
          {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </td>
      <td className="muted small">{screen.last_seen_at ? new Date(screen.last_seen_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—"}</td>
      <td className="right"><Kebab items={items} /></td>
    </tr>
  );
}

export function AddScreenButton({ locationId, menus, secondary }: { locationId: string; menus: { id: string; name: string; location_id: string | null }[]; secondary?: boolean }) {
  const { busy, error, run, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [menuId, setMenuId] = useState("");
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>Add screen</button>
      <Modal open={open} onClose={close} title="Add screen">
        <form onSubmit={(e) => { e.preventDefault(); run(() => api("POST", `/api/locations/${locationId}/screens`, { name, menuId: menuId || undefined }), () => { setName(""); setMenuId(""); close(); }); }}>
          <p className="dialog-lead">A screen is one TV. When the TV enters the store code it picks its screen from this list.</p>
          <Field label="Screen name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="TV 2 – Food" /></Field>
          <Field label="Shows">
            <select value={menuId} onChange={(e) => setMenuId(e.target.value)}>
              <option value="">Store default menu</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Add screen" /></div>
        </form>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- menus

/**
 * Create a menu from a store or franchise page. `locations` are the stores the menu could be limited to;
 * pass `lockedLocationId` when the user can only make menus for one store (store managers).
 */
export function CreateMenuButton({ orgId, orgName, locations, defaultLocationId = "", lockedLocationId, from, secondary }: {
  orgId: string; orgName: string;
  locations: { id: string; name: string }[];
  defaultLocationId?: string; lockedLocationId?: string; from: string; secondary?: boolean;
}) {
  const { busy, error, run, router, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("cafe");
  const [locationId, setLocationId] = useState(lockedLocationId ?? defaultLocationId);
  const close = () => { setOpen(false); setError(""); };
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={() => setOpen(true)}>Create menu</button>
      <Modal open={open} onClose={close} title="Create menu">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => {
          const m = await api("POST", "/api/menus", { name, template, orgId, locationId: locationId || undefined });
          router.push(`/editor/${m.id}?from=${encodeURIComponent(from)}`);
        }); }}>
          <Field label="Menu name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="Summer menu" /></Field>
          <Field label="Start from">
            <select value={template} onChange={(e) => setTemplate(e.target.value)}>
              {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label} template</option>)}
            </select>
          </Field>
          {!lockedLocationId && (
            <Field label="Available at" hint="Franchise-wide menus can be shown on any store's screens.">
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">All {orgName} stores</option>
                {locations.map((l) => <option key={l.id} value={l.id}>Only {l.name}</option>)}
              </select>
            </Field>
          )}
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={close} submit="Create and open editor" /></div>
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
