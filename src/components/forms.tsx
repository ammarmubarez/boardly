"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { TEMPLATES } from "@/lib/design";

/** Runs an async action, surfaces errors, refreshes server data on success. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true); setError("");
    try { await fn(); after?.(); router.refresh(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return { busy, error, run, router };
}

export function LogoutButton() {
  return (
    <button className="sm" onClick={async () => { await api("POST", "/api/auth/logout"); window.location.href = "/login"; }}>
      Sign out
    </button>
  );
}

export function CreateOrgForm() {
  const { busy, error, run, router } = useAction();
  const [f, setF] = useState({ name: "", ownerName: "", ownerEmail: "", ownerPassword: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => {
      const org = await api("POST", "/api/orgs", { ...f, ownerEmail: f.ownerEmail || undefined });
      router.push(`/admin/orgs/${org.id}`);
    }); }}>
      <h2>Add a franchise / brand</h2>
      <div className="row">
        <div className="field"><label>Brand name</label><input value={f.name} onChange={set("name")} required placeholder="Tony's Pizzeria" /></div>
        <div className="field"><label>Owner name</label><input value={f.ownerName} onChange={set("ownerName")} placeholder="optional" /></div>
        <div className="field"><label>Owner email</label><input type="email" value={f.ownerEmail} onChange={set("ownerEmail")} placeholder="optional" /></div>
        <div className="field"><label>Owner password</label><input type="text" value={f.ownerPassword} onChange={set("ownerPassword")} placeholder="min 8 chars" required={!!f.ownerEmail} minLength={f.ownerEmail ? 8 : undefined} /></div>
        <button className="primary" disabled={busy}>Create</button>
      </div>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

export function CreateLocationForm({ orgId }: { orgId?: string }) {
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: "", address: "", city: "", state: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => api("POST", "/api/locations", { ...f, orgId }), () => setF({ name: "", address: "", city: "", state: "" })); }}>
      <h2>Add a store</h2>
      <div className="row">
        <div className="field"><label>Store name</label><input value={f.name} onChange={set("name")} required placeholder="Downtown" /></div>
        <div className="field"><label>Address</label><input value={f.address} onChange={set("address")} /></div>
        <div className="field"><label>City</label><input value={f.city} onChange={set("city")} /></div>
        <div className="field" style={{ minWidth: 80, maxWidth: 100 }}><label>State</label><input value={f.state} onChange={set("state")} /></div>
        <button className="primary" disabled={busy}>Add store</button>
      </div>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

export function CreateMenuForm({ orgs, locations, canPickOrg }: {
  orgs: { id: string; name: string }[];
  locations: { id: string; name: string; org_id: string }[];
  canPickOrg: boolean;
}) {
  const { busy, error, run, router } = useAction();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("cafe");
  const [orgId, setOrgId] = useState(orgs[0]?.id ?? "");
  const [locationId, setLocationId] = useState("");
  const locs = locations.filter((l) => !canPickOrg || l.org_id === orgId);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => {
      const m = await api("POST", "/api/menus", { name, template, orgId: canPickOrg ? orgId : undefined, locationId: locationId || undefined });
      router.push(`/editor/${m.id}`);
    }); }}>
      <h2>Create a menu</h2>
      <div className="row">
        <div className="field"><label>Menu name</label><input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Summer menu" /></div>
        <div className="field"><label>Start from</label>
          <select value={template} onChange={(e) => setTemplate(e.target.value)}>
            {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label} template</option>)}
          </select></div>
        {canPickOrg && (
          <div className="field"><label>Franchise</label>
            <select value={orgId} onChange={(e) => { setOrgId(e.target.value); setLocationId(""); }}>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select></div>
        )}
        {locations.length > 0 && (
          <div className="field"><label>Available at</label>
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">{locs.length > 1 || canPickOrg ? "All locations (franchise-wide)" : "This store"}</option>
              {locs.map((l) => <option key={l.id} value={l.id}>Only {l.name}</option>)}
            </select></div>
        )}
        <button className="primary" disabled={busy || (canPickOrg && !orgId)}>Create &amp; open editor</button>
      </div>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

export function LocationSettings({ loc, menus }: {
  loc: { id: string; name: string; address: string; city: string; state: string; default_menu_id: string | null };
  menus: { id: string; name: string; location_id: string | null }[];
}) {
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: loc.name, address: loc.address, city: loc.city, state: loc.state, defaultMenuId: loc.default_menu_id ?? "" });
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<any>) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/locations/${loc.id}`, { ...f, defaultMenuId: f.defaultMenuId || null }), () => setSaved(true)); }}>
      <h2>Store details</h2>
      <div className="row">
        <div className="field"><label>Name</label><input value={f.name} onChange={set("name")} required /></div>
        <div className="field"><label>Address</label><input value={f.address} onChange={set("address")} /></div>
        <div className="field"><label>City</label><input value={f.city} onChange={set("city")} /></div>
        <div className="field" style={{ minWidth: 80, maxWidth: 100 }}><label>State</label><input value={f.state} onChange={set("state")} /></div>
        <div className="field"><label>Default menu for all screens</label>
          <select value={f.defaultMenuId} onChange={set("defaultMenuId")}>
            <option value="">— none —</option>
            {menus.map((m) => <option key={m.id} value={m.id}>{m.name}{m.location_id ? "" : " (franchise-wide)"}</option>)}
          </select></div>
        <button className="primary" disabled={busy}>Save</button>
        {saved && <span className="muted small">Saved ✓</span>}
      </div>
      {error && <div className="err">{error}</div>}
    </form>
  );
}

export function RotateCode({ locationId, code }: { locationId: string; code: string }) {
  const { busy, error, run } = useAction();
  return (
    <div>
      <div className="code">{code.slice(0, 4)} {code.slice(4)}</div>
      <div style={{ marginTop: 10 }}>
        <button className="sm" disabled={busy} onClick={() => { if (confirm("Generate a new code? The old code stops working for new screens. Screens already connected are not affected.")) run(() => api("POST", `/api/locations/${locationId}/rotate-code`)); }}>
          Generate new code
        </button>
      </div>
      {error && <div className="err">{error}</div>}
    </div>
  );
}

export function ScreenRow({ screen, menus, online }: {
  screen: { id: string; name: string; menu_id: string | null; last_seen_at: string | null; menu_name: string | null };
  menus: { id: string; name: string }[];
  online: boolean;
}) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(screen.name);
  return (
    <tr>
      <td>
        <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: 150 }}
          onBlur={() => name.trim() && name !== screen.name && run(() => api("PATCH", `/api/screens/${screen.id}`, { name }))} />
      </td>
      <td><span className={`pill ${online ? "on" : "off"}`}><i />{online ? "Online" : screen.last_seen_at ? "Offline" : "Never connected"}</span></td>
      <td>
        <select value={screen.menu_id ?? ""} disabled={busy} onChange={(e) => run(() => api("PATCH", `/api/screens/${screen.id}`, { menuId: e.target.value || null }))}>
          <option value="">Use store default</option>
          {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </td>
      <td style={{ textAlign: "right" }}>
        <button className="sm danger" disabled={busy} onClick={() => { if (confirm(`Remove "${screen.name}"? The TV will return to the code-entry screen.`)) run(() => api("DELETE", `/api/screens/${screen.id}`)); }}>Remove</button>
        {error && <div className="err">{error}</div>}
      </td>
    </tr>
  );
}

export function DeleteButton({ url, label, confirmText, redirect }: { url: string; label: string; confirmText: string; redirect: string }) {
  const { busy, error, run, router } = useAction();
  return (
    <>
      <button className="danger" disabled={busy} onClick={() => { if (confirm(confirmText)) run(() => api("DELETE", url), () => router.push(redirect)); }}>{label}</button>
      {error && <span className="err"> {error}</span>}
    </>
  );
}

export function CreateLoginForm({ role, locationId, orgId, label }: { role: "location_manager" | "org_owner"; locationId?: string; orgId?: string; label: string }) {
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [done, setDone] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => api("POST", "/api/users", { ...f, role, locationId, orgId }), () => { setDone(f.email); setF({ name: "", email: "", password: "" }); }); }}>
      <h2>{label}</h2>
      <div className="row">
        <div className="field"><label>Name</label><input value={f.name} onChange={set("name")} /></div>
        <div className="field"><label>Email</label><input type="email" value={f.email} onChange={set("email")} required /></div>
        <div className="field"><label>Temporary password</label><input value={f.password} onChange={set("password")} required minLength={8} /></div>
        <button disabled={busy}>Create login</button>
      </div>
      {done && <div className="muted small" style={{ marginTop: 8 }}>Created login for {done}.</div>}
      {error && <div className="err">{error}</div>}
    </form>
  );
}
