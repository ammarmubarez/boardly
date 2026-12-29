"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { afterLogin } from "@/lib/after-login";
import { AppSetup } from "@/components/AppSetup";
import { Field } from "@/components/ui";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api("POST", "/api/auth/login", { email, password });
      window.location.href = afterLogin(new URLSearchParams(window.location.search).get("next"));
    } catch (err: any) {
      setError(err.message); setBusy(false);
    }
  }

  return (
    <div className="login">
      <AppSetup />
      <div className="login-form">
        <div className="brand"><span className="mark" aria-hidden>B</span>Boardly</div>
        <form className="box" onSubmit={submit}>
          <h1>Sign in</h1>
          <p className="muted">Manage your stores, screens and menus.</p>
          <Field label="Email"><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></Field>
          <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          {error && <div className="err">{error}</div>}
          <button className="primary block" disabled={busy}>{busy ? "Signing in…" : "Continue"}</button>
          <p className="muted small">Need an account? Ask the Boardly team or your franchise owner for a login. <a className="link" href="/privacy">Privacy</a></p>
        </form>
      </div>
      <aside className="login-promo" aria-hidden>
        <div className="promo-copy">
          <h2>Every screen in every store, from one dashboard.</h2>
          <p>Change a price here and the TVs update within a minute.</p>
        </div>
        <div className="promo-board">
          <div className="pb-title">Hot drinks</div>
          <div className="pb-row"><span>Drip coffee</span><i /><b>3.50</b></div>
          <div className="pb-row"><span>Latte</span><i /><b>5.25</b></div>
          <div className="pb-row"><span>Cappuccino</span><i /><b>5.00</b></div>
          <div className="pb-row"><span>Mocha</span><i /><b>5.75</b></div>
          <div className="pb-foot">TV 1 · Drinks <em>Online</em></div>
        </div>
      </aside>
    </div>
  );
}
