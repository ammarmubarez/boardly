"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { AVATAR_COLORS, initialsOf } from "@/lib/avatars";
import { MIN_PASSWORD } from "@/lib/passwords";
import { ACCENTS, APPEARANCE_COOKIE, DEFAULT_APPEARANCE, appearanceCookie, applyAppearance, type Accent, type Appearance, type ThemeChoice } from "@/lib/theme";
import { Field, Modal } from "@/components/ui";
import { Footer, useAction } from "@/components/forms";
import { useTheme } from "@/components/AccountMenu";
import { AlertEmailsToggle } from "@/components/Alerts";

interface Me { id: string; name: string; email: string; role: string; scope: string; color: string; chosenColor: string; theme: ThemeChoice; appearance: Appearance }

/** Square-style settings: each row says what it is, with its action on the right; edits open a dialog. */
export function SettingsView({ me, otherDevices, alertEmails }: { me: Me; otherDevices: number; alertEmails: boolean | null }) {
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

      {alertEmails !== null && (
        <section className="set-card">
          <h2 className="set-title">Notifications</h2>
          <Row title="TV offline emails" text="An email when one of your TVs goes offline while its store is open, and another when it's back."
            action={<AlertEmailsToggle initial={alertEmails} />} />
        </section>
      )}

      <section className="set-card">
        <h2 className="set-title">Appearance</h2>
        <p className="muted small">How the dashboard and the menu editor look for you, on every device you sign in to. The TVs aren't affected.</p>
        <div className="theme-cards" role="radiogroup" aria-label="Appearance">
          {([["light", "Light"], ["dark", "Dark"], ["system", "Match my device"]] as [ThemeChoice, string][]).map(([t, label]) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} className={`theme-card${theme === t ? " on" : ""}`} onClick={() => setTheme(t)}>
              <span className={`theme-prev ${t}`} aria-hidden><i /><i /><i /></span>
              <b>{label}</b>
              <small>{t === "system" ? "Light or dark, following this device's setting" : t === "dark" ? "Easier on the eyes at night" : "The classic look"}</small>
            </button>
          ))}
        </div>
        <DisplaySettings initial={me.appearance} />
      </section>

      {dialog === "profile" && <ProfileDialog me={me} onClose={close} />}
      {dialog === "email" && <EmailDialog me={me} onClose={close} />}
      {dialog === "password" && <PasswordDialog email={me.email} onClose={close} />}
    </>
  );
}

/** Accent colour, density, page width and text size: shown at once, saved to the login. */
function DisplaySettings({ initial }: { initial: Appearance }) {
  const [a, setA] = useState(initial);
  const [error, setError] = useState("");
  // saves go one after another, so quick clicks can't land out of order and leave an older choice saved
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const save = (next: Appearance) => {
    setA(next);
    applyAppearance(next);
    document.cookie = `${APPEARANCE_COOKIE}=${appearanceCookie(next)}; path=/; max-age=${365 * 86400}; samesite=lax`;
    setError("");
    queue.current = queue.current.then(() => api("PATCH", "/api/account", { appearance: next }))
      .catch(() => setError("Couldn't save that. It's showing here, but check your connection and try again."));
  };
  const set = <K extends keyof Appearance>(k: K, v: Appearance[K]) => save({ ...a, [k]: v });
  const isDefault = (Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]).every((k) => a[k] === DEFAULT_APPEARANCE[k]);
  return (
    <>
      <div className="look-group">
        <b>Accent colour</b>
        <p className="muted small">Buttons, the selected tab and page, and the outline around what you're typing in.</p>
        <div className="accents" role="radiogroup" aria-label="Accent colour">
          {(Object.entries(ACCENTS) as [Accent, (typeof ACCENTS)[Accent]][]).map(([k, c]) => (
            <button key={k} type="button" role="radio" aria-checked={a.accent === k} className={`accent-card${a.accent === k ? " on" : ""}`} onClick={() => set("accent", k)}>
              <span className="accent-dot" aria-hidden style={{ background: k === "classic" ? "linear-gradient(135deg, #000 50%, #f4f4f5 50%)" : `linear-gradient(135deg, ${c.light} 50%, ${c.dark} 50%)` }}>
                {a.accent === k && <span style={{ color: k === "classic" ? "#888" : "#fff" }}>✓</span>}
              </span>
              <span><b>{c.label}</b><small>{c.note}</small></span>
            </button>
          ))}
        </div>
      </div>
      <div className="look-group look-segs">
        <Choice label="Density" text="Compact fits more stores and TVs on the screen." value={a.density} onChange={(v) => set("density", v)}
          options={[["comfortable", "Comfortable"], ["compact", "Compact"]]} />
        <Choice label="Page width" text="Full width uses the whole window on big screens." value={a.width} onChange={(v) => set("width", v)}
          options={[["standard", "Standard"], ["full", "Full width"]]} />
        <Choice label="Text size" text="Makes the dashboard bigger. The menu editor keeps its size." value={a.text} onChange={(v) => set("text", v)}
          options={[["default", "Default"], ["large", "Large"], ["larger", "Larger"]]} />
      </div>
      {!isDefault && <button type="button" className="link look-reset" onClick={() => save(DEFAULT_APPEARANCE)}>Reset display settings</button>}
      {error && <div className="err">{error}</div>}
    </>
  );
}

function Choice<T extends string>({ label, text, value, options, onChange }: { label: string; text: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <b className="small">{label}</b>
      <p className="muted small" style={{ margin: "2px 0 8px" }}>{text}</p>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}
      </div>
    </div>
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
