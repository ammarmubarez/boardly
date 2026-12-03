"use client";
import { useState } from "react";
import { api } from "@/lib/client";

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
      window.location.href = "/admin";
    } catch (err: any) {
      setError(err.message); setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="box" onSubmit={submit}>
        <div className="logo"><span className="mark">B</span>Boardly</div>
        <p className="muted" style={{ marginTop: 0 }}>Sign in to manage your menu boards.</p>
        <div className="field"><label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></div>
        <div className="field"><label htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <button className="primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        {error && <div className="err">{error}</div>}
      </form>
    </div>
  );
}
