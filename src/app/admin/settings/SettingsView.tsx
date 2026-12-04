"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { AVATAR_COLORS, initialsOf } from "@/lib/avatars";
import { MIN_PASSWORD } from "@/lib/passwords";
import type { ThemeChoice } from "@/lib/theme";
import { Field, Modal } from "@/components/ui";
import { Footer, useAction } from "@/components/forms";
import { useTheme } from "@/components/AccountMenu";

interface Me { id: string; name: string; email: string; role: string; scope: string; color: string; chosenColor: string; theme: ThemeChoice }

/** Square-style settings: each row says what it is, with its action on the right; edits open a dialog. */
export function SettingsView({ me, otherDevices }: { me: Me; otherDevices: number }) {
  const [dialog, setDialog] = useState<"" | "profile" | "email" | "password">("");
  const [theme, setTheme] = useTheme(me.theme);
  const { busy, error, run } = useAction();
  const [signedOut, setSignedOut] = useState(false);
  const close = () => setDialog("");
  const c = AVATAR_COLORS[me.color];

  return (
    <>
      <section className="set-card profile-card">
        <span className="avatar" aria-hidden style={{ width: 64, height: 64, fontSize: 22, background: c.bg, color: c.fg }}>{initialsOf(me.name, me.email)}</span>
        <div className="profile-text">
          <h2>{me.name || <span className="muted">Add your name</span>}</h2>
          <p>{me.email}</p>
          <span className="pill none">{me.role}{me.scope ? ` · ${me.scope}` : ""}</span>
        </div>
        <button type="button" className="secondary" onClick={() => setDialog("profile")}>Edit profile</button>
      </section>

      <section className="set-card">
        <h2 className="set-title">Sign-in &amp; security</h2>
        <Row title="Email" text={<>You sign in with <b>{me.email}</b>.</>} action={<button type="button" className="secondary sm" onClick={() => setDialog("email")}>Change</button>} />
        <Row title="Password" text="Choose a new password any time. Other devices signed in to your login are signed out."
          action={<button type="button" className="secondary sm" onClick={() => setDialog("password")}>Change</button>} />
        <Row title="Other devices"
          text={signedOut ? "Every other device was signed out." : otherDevices === 0 ? "You're only signed in here." : `Signed in on ${otherDevices} other device${otherDevices === 1 ? "" : "s"} or browser${otherDevices === 1 ? "" : "s"}.`}
          action={<button type="button" className="secondary sm" disabled={busy || signedOut || otherDevices === 0}
            onClick={() => run(() => api("DELETE", "/api/account/sessions"), () => setSignedOut(true))}>Sign out other devices</button>} />
        {error && <div className="err">{error}</div>}
      </section>

      <section className="set-card">
        <h2 className="set-title">Appearance</h2>
        <p className="muted small">How the dashboard and the menu editor look for you. The TVs aren't affected.</p>
        <div className="theme-cards" role="radiogroup" aria-label="Appearance">
          {([["light", "Light"], ["dark", "Dark"], ["system", "Match my device"]] as [ThemeChoice, string][]).map(([t, label]) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} className={`theme-card${theme === t ? " on" : ""}`} onClick={() => setTheme(t)}>
              <span className={`theme-prev ${t}`} aria-hidden><i /><i /><i /></span>
              <b>{label}</b>
              <small>{t === "system" ? "Light or dark, following this device's setting" : t === "dark" ? "Easier on the eyes at night" : "The classic look"}</small>
            </button>
          ))}
        </div>
      </section>

      {dialog === "profile" && <ProfileDialog me={me} onClose={close} />}
      {dialog === "email" && <EmailDialog me={me} onClose={close} />}
      {dialog === "password" && <PasswordDialog email={me.email} onClose={close} />}
    </>
  );
}

function Row({ title, text, action }: { title: string; text: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="set-row">
      <div><b>{title}</b><p>{text}</p></div>
      {action}
    </div>
  );
}

function ProfileDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(me.name);
  const [color, setColor] = useState(me.color);
  const c = AVATAR_COLORS[color];
  return (
    <Modal open onClose={onClose} title="Edit profile">
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", "/api/account", { name, avatarColor: color }), onClose); }}>
        <div className="profile-preview">
          <span className="avatar" aria-hidden style={{ width: 56, height: 56, fontSize: 20, background: c.bg, color: c.fg }}>{initialsOf(name, me.email)}</span>
          <div><b>{name || me.email}</b><div className="muted small">{me.role}</div></div>
        </div>
        <Field label="Your name" hint="Shown in the sidebar and to your team."><input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus /></Field>
        <div className="fld-group-label">Badge colour</div>
        <div className="swatches" role="radiogroup" aria-label="Badge colour">
          {Object.entries(AVATAR_COLORS).map(([k, v]) => (
            <button key={k} type="button" role="radio" aria-checked={color === k} aria-label={v.label} title={v.label}
              className={`swatch${color === k ? " on" : ""}`} style={{ background: v.bg }} onClick={() => setColor(k)} />
          ))}
        </div>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Save" /></div>
      </form>
    </Modal>
  );
}

function EmailDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState(me.email);
  const [pw, setPw] = useState("");
  return (
    <Modal open onClose={onClose} title="Change sign-in email">
      <form onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", "/api/account", { email, currentPassword: pw }), onClose); }}>
        <p className="dialog-lead">You'll sign in with the new email from now on.</p>
        <Field label="New email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="email" /></Field>
        <Field label="Current password" hint="To make sure it's you."><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="current-password" /></Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Save" disabled={email.trim().toLowerCase() === me.email} /></div>
      </form>
    </Modal>
  );
}

function PasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const { busy, error, run, setError } = useAction();
  const router = useRouter();
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  if (done) return (
    <Modal open onClose={onClose} title="Password changed">
      <p className="dialog-lead">Your new password works now. Other devices signed in to your login were signed out.</p>
      <div className="dialog-foot inner"><span className="sp" /><button type="button" className="primary" onClick={() => { router.refresh(); onClose(); }}>Done</button></div>
    </Modal>
  );
  return (
    <Modal open onClose={onClose} title="Change password">
      <form onSubmit={(e) => {
        e.preventDefault();
        if (f.next !== f.again) { setError("The two new passwords don't match."); return; }
        run(() => api("POST", "/api/account/password", { current: f.current, next: f.next }), () => setDone(true));
      }}>
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <Field label="Current password"><input type="password" autoComplete="current-password" value={f.current} onChange={set("current")} required autoFocus /></Field>
        <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}><input type="password" autoComplete="new-password" value={f.next} onChange={set("next")} required minLength={MIN_PASSWORD} /></Field>
        <Field label="New password again"><input type="password" autoComplete="new-password" value={f.again} onChange={set("again")} required /></Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Change password" /></div>
      </form>
    </Modal>
  );
}
