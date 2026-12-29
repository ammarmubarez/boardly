"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { afterLogin } from "@/lib/after-login";
import { Field } from "@/components/ui";
import { MIN_PASSWORD } from "@/lib/passwords";

export function PasswordForm({ email, temporary }: { email: string; temporary: boolean }) {
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.next !== f.again) { setError("The two new passwords don't match."); return; }
    setBusy(true); setError("");
    try {
      await api("POST", "/api/account/password", { current: f.current, next: f.next });
      window.location.href = afterLogin(new URLSearchParams(window.location.search).get("next"));
    } catch (err: any) {
      setError(err.message); setBusy(false);
    }
  }

  return (
    <div className="login solo">
      <div className="login-form">
        <div className="brand"><span className="mark" aria-hidden>B</span>Boardly</div>
        <form className="box" onSubmit={submit}>
          <h1>{temporary ? "Choose your password" : "Change password"}</h1>
          <p className="muted">{temporary
            ? <>You signed in as <b>{email}</b> with a temporary password. Choose your own to continue.</>
            : <>For <b>{email}</b>. Other devices signed in to this login will be signed out.</>}</p>
          {/* lets password managers save the new password under the right email */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <Field label={temporary ? "Temporary password" : "Current password"}>
            <input type="password" autoComplete="current-password" value={f.current} onChange={set("current")} required autoFocus />
          </Field>
          <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}>
            <input type="password" autoComplete="new-password" value={f.next} onChange={set("next")} required minLength={MIN_PASSWORD} />
          </Field>
          <Field label="New password again"><input type="password" autoComplete="new-password" value={f.again} onChange={set("again")} required /></Field>
          {error && <div className="err">{error}</div>}
          <button className="primary block" disabled={busy}>{busy ? "Saving…" : temporary ? "Save and continue" : "Save password"}</button>
          <p className="muted small">
            {temporary
              ? <button type="button" className="linkish" onClick={async () => { await api("POST", "/api/auth/logout").catch(() => {}); window.location.href = "/login"; }}>Sign out</button>
              : <a className="link" href="/admin">Back to the dashboard</a>}
          </p>
        </form>
      </div>
    </div>
  );
}
