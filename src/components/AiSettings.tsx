"use client";
import { useState } from "react";
import type { AiStatus } from "@/lib/ai-config";

type Provider = "anthropic" | "openai" | "gemini";
interface Model { id: string; label: string }

const INFO: Record<Provider, { name: string; by: string; keyUrl: string; keyPlace: string; hint: string }> = {
  anthropic: { name: "Claude", by: "Anthropic", keyUrl: "https://console.anthropic.com/settings/keys", keyPlace: "sk-ant-…",
    hint: "Best at design work and rebuilding a menu from a photo." },
  openai: { name: "ChatGPT models", by: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", keyPlace: "sk-…",
    hint: "Use the key from your OpenAI platform account." },
  gemini: { name: "Gemini", by: "Google", keyUrl: "https://aistudio.google.com/apikey", keyPlace: "AIza…",
    hint: "Use a key from Google AI Studio." },
};

/**
 * Choose the AI service for a franchise's franchise-wide work, or for one store, paste its key, check it (which also
 * lists the models the key can use) and save. The key is sent to the server once, checked with the provider and
 * stored encrypted; afterwards only its last 4 characters are shown.
 */
export function AiSettings({ orgId, storeId, name, heading = "Now", initial }: { orgId: string; storeId?: string; name: string; heading?: string; initial: AiStatus }) {
  const orgName = name;
  const target = { orgId, storeId: storeId ?? null };
  const [status, setStatus] = useState(initial);
  const own = status.own;
  const [provider, setProvider] = useState<Provider>(own?.provider ?? "anthropic");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<Model[] | null>(null);
  const [model, setModel] = useState(own?.model ?? "");
  const [busy, setBusy] = useState<"" | "check" | "save" | "remove">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const keys = status.keys ?? [];
  const saved = (p: Provider) => keys.find((k) => k.provider === p && k.readable);
  const usingSaved = !key && !!saved(provider);

  function pick(p: Provider, keepNotice = false) {
    setProvider(p); setModels(null); setError(""); if (!keepNotice) setNotice("");
    setModel(own?.provider === p ? own.model : saved(p)?.model ?? "");
  }

  /** A pasted key shows which service it's for: Claude keys start sk-ant-, Google's AIza, OpenAI's sk-. */
  function typeKey(v: string) {
    setKey(v); setModels(null);
    const k = v.trim();
    const found: Provider | null = /^sk-ant-/.test(k) ? "anthropic" : /^AIza/.test(k) ? "gemini" : /^sk-/.test(k) ? "openai" : null;
    if (found && found !== provider) { pick(found, true); setNotice(`That's a ${INFO[found].name} key, so ${INFO[found].name} is picked.`); }
  }

  async function use(p: Provider, m: string) {
    setBusy("save"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, provider: p, model: m }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't switch");
      setStatus(data); setProvider(p); setModel(m); setModels(null);
      setNotice(`${storeId ? orgName : `${orgName}'s franchise-wide work`} now uses ${INFO[p].name} (${m}).`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function check() {
    setBusy("check"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/models", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, provider, key: key.trim() || undefined }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't check the key");
      setModels(data.models);
      if (!data.models.some((m: Model) => m.id === model)) setModel(data.models[0]?.id ?? "");
      setNotice(data.models.length ? `The key works. Pick the model to use — the first is our suggestion.` : "The key works, but it can't use any chat models. Check the account on the provider's site.");
    } catch (e: any) {
      setModels(null); setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("save"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, provider, model, key: key.trim() || undefined }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save");
      setStatus(data); setKey(""); setNotice(`Saved. ${storeId ? orgName : `${orgName}'s franchise-wide work`} now uses ${INFO[provider].name} (${model}).`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function remove(p: Provider) {
    if (!confirm(`Remove ${orgName}'s ${INFO[p].name} key?`)) return;
    setBusy("remove"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/settings", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...target, provider: p }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't remove it");
      setStatus(data); setModels(null); setModel(p === provider ? "" : model);
      setNotice(data.own ? `${INFO[p].name} key removed. Now using ${INFO[data.own.provider as Provider].name} (${data.own.model}).` : "Key removed.");
    } catch (e: any) {
      setError(e?.message || "Couldn't remove it");
    } finally {
      setBusy("");
    }
  }

  const inUse = own?.provider === provider && model === own?.model;
  const canSave = !!model && (key.trim() ? !!models : usingSaved && !inUse);
  return (
    <div className="ai-settings">
      <section className="sec">
        <div className="sec-head"><div>
          <h2>{heading}</h2>
          <p>{own
            ? own.readable
              ? <>Using <b>{INFO[own.provider].name}</b> · {own.model} with {orgName}&apos;s own key ending <b>{own.keyHint}</b>.</>
              : <>A key was saved but can&apos;t be read on this server any more (its APP_SECRET changed). Paste the key again.</>
            : status.server
              ? <>Using <b>Boardly AI</b>, included with {storeId ? `${orgName}'s screens` : "the franchise's stores"} each month (it resets on the 1st). Add {orgName}&apos;s own key below to use your own account instead, with no monthly limit.</>
              : storeId
                ? <>Off. {orgName} has no AI key, so the assistant is off for its own menus and its Prices tab. It never borrows another store&apos;s or the franchise&apos;s key.</>
                : <>Off. Add a key below to switch on the assistant for franchise-wide menus and Franchise prices.</>}</p>
        </div></div>
      </section>

      {keys.length > 0 && (
        <section className="sec">
          <div className="sec-head"><div>
            <h2>Saved keys</h2>
            <p>One key per AI service. Switch between them here, or pick a service and model for one chat in the menu editor&apos;s assistant.</p>
          </div></div>
          <table className="tbl ai-keys">
            <tbody>{keys.map((k) => (
              <tr key={k.provider}>
                <td><b>{INFO[k.provider].name}</b> <span className="muted">· {INFO[k.provider].by}</span><small className="muted" style={{ display: "block" }}>Key ending {k.keyHint} · {k.model}</small></td>
                <td>{!k.readable ? <span className="pill off">Paste again</span> : k.inUse ? <span className="pill on">In use</span> : null}</td>
                <td className="right">
                  {!k.inUse && k.readable && <button className="secondary sm" disabled={busy !== ""} onClick={() => use(k.provider, k.model)}>Use this</button>}{" "}
                  <button className="secondary sm" disabled={busy !== ""} onClick={() => remove(k.provider)}>Remove</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}

      <section className="sec">
        <div className="sec-head"><div>
          <h2>{own ? "Add a key or change the model" : "Connect an AI service"}</h2>
          <p>{storeId
            ? <>Only {orgName} uses this key: the menu editor for its own menus and its Prices tab. The provider bills that key&apos;s account, so create it in the account (or project) you bill {orgName} from.</>
            : <>Used for franchise-wide menus and Franchise prices. Each store&apos;s own work uses that store&apos;s key. The provider bills this key&apos;s account.</>}</p>
        </div></div>

        <div className="choices-v ai-providers" role="radiogroup" aria-label="AI service">
          {(Object.keys(INFO) as Provider[]).map((p) => (
            <label key={p} className={`opt${provider === p ? " on" : ""}`}>
              <input type="radio" name="provider" checked={provider === p} onChange={() => pick(p)} />
              <span><b>{INFO[p].name} <span className="muted">· {INFO[p].by}</span></b><small>{INFO[p].hint}</small></span>
            </label>
          ))}
        </div>

        <div className="fld-wrap">
          <label className="fld"><span>{INFO[provider].by} API key</span>
            <input type="password" autoComplete="off" spellCheck={false} value={key} placeholder={saved(provider) ? `Saved key ending ${saved(provider)!.keyHint} — paste a new one to replace it` : INFO[provider].keyPlace}
              onChange={(e) => typeKey(e.target.value)} aria-label={`${INFO[provider].by} API key`} />
          </label>
          <p className="fld-hint">Create one at <a href={INFO[provider].keyUrl} target="_blank" rel="noreferrer">{INFO[provider].keyUrl.replace("https://", "")}</a>. It&apos;s stored encrypted and never shown again.</p>
        </div>

        <div className="btnrow-inline">
          <button className="secondary" onClick={check} disabled={busy !== "" || (!key.trim() && !usingSaved)}>
            {busy === "check" ? "Checking…" : usingSaved ? "Show models" : "Check key"}
          </button>
          {models && models.length > 0 && (
            <label className="fld model-pick"><span>Model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
                {models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.label !== m.id ? ` (${m.id})` : ""}</option>)}
              </select>
            </label>
          )}
          <span className="sp" />
          <button className="primary" onClick={save} disabled={busy !== "" || !canSave}>{busy === "save" ? "Saving…" : "Save"}</button>
        </div>
        {notice && <div className="notice ok" role="status">{notice}</div>}
        {error && <div className="notice bad" role="alert">{error}</div>}
      </section>
    </div>
  );
}
