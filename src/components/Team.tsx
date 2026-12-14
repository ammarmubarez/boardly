"use client";
import { useMemo, useState } from "react";
import { api } from "@/lib/client";
import { MIN_PASSWORD, temporaryPassword } from "@/lib/passwords";
import { Avatar } from "./Avatar";
import { Field, Kebab, Modal } from "./ui";
import { Footer, useAction } from "./forms";
import { Empty } from "./page";

export interface TeamRow {
  avatar_color?: string;
  id: string; name: string; email: string; role: "org_owner" | "location_manager";
  org_id: string; org_name: string; location_id: string | null; location_name: string | null;
  must_change_password: boolean; last_login_at: string | null;
  /** a store manager allowed to manage the franchise's files */
  manage_files?: boolean;
}
type Org = { id: string; name: string };
type Store = { id: string; name: string; org_id: string };

const who = (r: { name: string; email: string }) => r.name || r.email;

export function TeamTable({ rows, me, orgs, stores, showOrg }: { rows: TeamRow[]; me: string; orgs: Org[]; stores: Store[]; showOrg: boolean }) {
  const [term, setTerm] = useState("");
  const [store, setStore] = useState("");
  const [edit, setEdit] = useState<TeamRow | null>(null);
  const [reset, setReset] = useState<TeamRow | null>(null);
  const { run, error } = useAction();
  const t = term.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) =>
    (!t || [r.name, r.email, r.org_name, r.location_name].some((v) => v?.toLowerCase().includes(t)))
    && (!store || (store === "owners" ? r.role === "org_owner" : r.location_id === store))), [rows, t, store]);

  if (rows.length === 0) {
    return <Empty icon="org" title="No logins yet" text="Add a login for each owner and store manager. Everyone gets their own, so you can remove one person without affecting anyone else."
      action={<AddTeamLogin orgs={orgs} stores={stores} showOrg={showOrg} secondary />} />;
  }
  return (
    <>
      <div className="toolbar">
        <label className="search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search names and emails" aria-label="Search team" />
        </label>
        <select className="filter" value={store} onChange={(e) => setStore(e.target.value)} aria-label="Filter by store">
          <option value="">Everyone</option>
          <option value="owners">Owners</option>
          {stores.map((s) => <option key={s.id} value={s.id}>{showOrg ? `${orgs.find((o) => o.id === s.org_id)?.name} · ${s.name}` : s.name}</option>)}
        </select>
        <span className="muted small">{shown.length} of {rows.length}</span>
      </div>
      {error && <div className="err">{error}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>Name</th><th>Access</th>{showOrg && <th>Franchise</th>}<th>Status</th><th>Last signed in</th><th /></tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td>
                <span className="withthumb">
                  <Avatar id={r.id} name={r.name} email={r.email} color={r.avatar_color} size={32} />
                  <span><b>{who(r)}</b>{r.name && <small>{r.email}</small>}</span>
                </span>
              </td>
              <td>{r.role === "org_owner"
                ? <><b className="role">Owner</b> <span className="muted">· every store</span></>
                : <><b className="role">Manager</b> <span className="muted">· {r.location_name}{r.manage_files ? " · manages files" : ""}</span></>}</td>
              {showOrg && <td>{r.org_name}</td>}
              <td><Status r={r} /></td>
              <td className="muted" suppressHydrationWarning>{r.last_login_at ? when(r.last_login_at) : "Never"}</td>
              <td className="right">
                {r.id !== me && <Kebab label={`Actions for ${who(r)}`} items={[
                  { label: "Edit name and access", onClick: () => setEdit(r) },
                  { label: "Reset password", onClick: () => setReset(r) },
                  { label: "Remove login", danger: true, onClick: () => {
                    if (confirm(`Remove ${who(r)}'s login? They're signed out right away and can't sign in again.`)) run(() => api("DELETE", `/api/users/${r.id}`));
                  } },
                ]} />}
              </td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={showOrg ? 6 : 5} className="muted center">Nobody matches.</td></tr>}
        </tbody>
      </table></div>
      {edit && <EditLogin r={edit} stores={stores.filter((s) => s.org_id === edit.org_id)} onClose={() => setEdit(null)} />}
      {reset && <ResetPassword r={reset} onClose={() => setReset(null)} />}
    </>
  );
}

function Status({ r }: { r: TeamRow }) {
  if (r.must_change_password && !r.last_login_at) return <span className="pill wait">Hasn't signed in yet</span>;
  if (r.must_change_password) return <span className="pill wait">Temporary password</span>;
  return <span className="pill on">Active</span>;
}

function when(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return `Today, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  if (days < 2) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(days > 300 ? { year: "numeric" } : {}) });
}

/** "Whole franchise" or one of its stores. */
function AccessPicker({ access, setAccess, stores, name }: { access: string; setAccess: (v: string) => void; stores: Store[]; name: string }) {
  return (
    <div className="radio-list">
      <label className="radio-row">
        <input type="radio" name={name} checked={access === "owner"} onChange={() => setAccess("owner")} />
        <span>Owner<small className="radio-sub">Every store, menu and price in the franchise, and the team</small></span>
        <span />
      </label>
      <label className="radio-row">
        <input type="radio" name={name} checked={access !== "owner"} onChange={() => setAccess(stores[0]?.id ?? "")} disabled={stores.length === 0} />
        <span>Store manager<small className="radio-sub">{stores.length ? "One store's TVs, menus and prices" : "Add a store first"}</small></span>
        <span />
      </label>
      {access !== "owner" && stores.length > 0 && (
        <div className="radio-extra">
          <Field label="Store">
            <select value={access} onChange={(e) => setAccess(e.target.value)}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </div>
      )}
    </div>
  );
}

const accessBody = (access: string) => access === "owner" ? { role: "org_owner" } : { role: "location_manager", locationId: access };

export function AddTeamLogin({ orgs, stores, showOrg, secondary }: { orgs: Org[]; stores: Store[]; showOrg: boolean; secondary?: boolean }) {
  const { busy, error, run, setError } = useAction();
  const [open, setOpen] = useState(false);
  const [orgId, setOrgId] = useState(orgs[0]?.id ?? "");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [access, setAccess] = useState("owner");
  const [made, setMade] = useState<{ name: string; email: string; password: string } | null>(null);
  const orgStores = stores.filter((s) => s.org_id === orgId);
  const show = () => {
    setF({ name: "", email: "", password: temporaryPassword() }); setAccess(orgStores.length ? orgStores[0].id : "owner");
    setMade(null); setError(""); setOpen(true);
  };
  const close = () => setOpen(false);
  if (orgs.length === 0) return null;
  return (
    <>
      <button type="button" className={secondary ? "secondary" : "primary"} onClick={show}>Add login</button>
      <Modal open={open} onClose={close} title={made ? "Login created" : "Add login"}>
        {made ? <Share {...made} onClose={close} /> : (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            await api("POST", "/api/users", { name: f.name, email: f.email, password: f.password, orgId, ...accessBody(access) });
            setMade({ name: f.name, email: f.email.trim().toLowerCase(), password: f.password });
          }); }}>
            <p className="dialog-lead">One login per person, so each can be removed on their own. They choose their own password the first time they sign in.</p>
            <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus placeholder="Sara Ahmed" /></Field>
            <Field label="Email"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required autoComplete="off" /></Field>
            {showOrg && (
              <Field label="Franchise">
                <select value={orgId} onChange={(e) => { setOrgId(e.target.value); const first = stores.find((s) => s.org_id === e.target.value); setAccess(first ? first.id : "owner"); }}>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
            <div className="fld-group-label">Access</div>
            <AccessPicker access={access} setAccess={setAccess} stores={orgStores} name="new-access" />
            <Field label="Temporary password" hint={`At least ${MIN_PASSWORD} characters. You'll see it again on the next step to send them.`}>
              <input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={MIN_PASSWORD} autoComplete="off" spellCheck={false} />
            </Field>
            {error && <div className="err">{error}</div>}
            <div className="dialog-foot inner">
              <Footer busy={busy} onCancel={close} submit="Create login"
                extra={<button type="button" className="secondary" onClick={() => setF({ ...f, password: temporaryPassword() })}>New password</button>} />
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

/** What to send the person: where to sign in, their email and the temporary password. */
function Share({ name, email, password, onClose }: { name: string; email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? "/login" : `${window.location.origin}/login`;
  const text = `Your Boardly login\nSign in at: ${url}\nEmail: ${email}\nTemporary password: ${password}\nYou'll choose your own password the first time you sign in.`;
  return (
    <div>
      <p className="dialog-lead">Send these to {name || email}. The password only works until they choose their own.</p>
      <dl className="share-box">
        <dt>Sign in at</dt><dd>{url}</dd>
        <dt>Email</dt><dd>{email}</dd>
        <dt>Temporary password</dt><dd><code className="mono">{password}</code></dd>
      </dl>
      <div className="dialog-foot inner">
        <span className="sp" />
        <button type="button" className="secondary" onClick={async () => {
          try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
        }}>{copied ? "Copied" : "Copy details"}</button>
        <button type="button" className="primary" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function EditLogin({ r, stores, onClose }: { r: TeamRow; stores: Store[]; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(r.name);
  const [access, setAccess] = useState(r.role === "org_owner" ? "owner" : r.location_id ?? "owner");
  const was = r.role === "org_owner" ? "owner" : r.location_id;
  const [files, setFiles] = useState(!!r.manage_files);
  return (
    <Modal open onClose={onClose} title={`Edit ${who(r)}`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        await api("PATCH", `/api/users/${r.id}`, { name, ...(access !== was ? accessBody(access) : {}), ...(access !== "owner" && files !== !!r.manage_files ? { manageFiles: files } : {}) });
      }, onClose); }}>
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Email"><input value={r.email} disabled /></Field>
        <div className="fld-group-label">Access</div>
        <AccessPicker access={access} setAccess={setAccess} stores={stores} name={`access-${r.id}`} />
        {access !== "owner" && (
          <label className="radio-row">
            <input type="checkbox" checked={files} onChange={(e) => setFiles(e.target.checked)} />
            <span>Can manage files<small className="radio-sub">The franchise&apos;s Files page: upload, and delete any picture or video, even ones other stores show</small></span>
            <span />
          </label>
        )}
        {access !== was && <p className="muted small">They'll be signed out and see their new access the next time they sign in.</p>}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Save" /></div>
      </form>
    </Modal>
  );
}

function ResetPassword({ r, onClose }: { r: TeamRow; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [pw, setPw] = useState(() => temporaryPassword());
  const [done, setDone] = useState(false);
  return (
    <Modal open onClose={onClose} title={done ? "Password reset" : `Reset ${who(r)}'s password`}>
      {done ? <Share name={r.name} email={r.email} password={pw} onClose={onClose} /> : (
        <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", `/api/users/${r.id}`, { password: pw }), () => setDone(true)); }}>
          <p className="dialog-lead">They're signed out everywhere and sign in with this temporary password, then choose their own.</p>
          <Field label="Temporary password" hint={`At least ${MIN_PASSWORD} characters.`}>
            <input value={pw} onChange={(e) => setPw(e.target.value)} required minLength={MIN_PASSWORD} autoFocus autoComplete="off" spellCheck={false} />
          </Field>
          {error && <div className="err">{error}</div>}
          <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Reset password" busyText="Resetting…" /></div>
        </form>
      )}
    </Modal>
  );
}
