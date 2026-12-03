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
  const usingSaved = !key && own?.provider === provider && own.readable;

  function pick(p: Provider) {
    setProvider(p); setModels(null); setError(""); setNotice("");
    setModel(own?.provider === p ? own.model : "");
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

  async function remove() {
    if (!confirm(`Remove ${orgName}'s AI key?`)) return;
    setBusy("remove"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/ai/settings", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(target) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't remove it");
      setStatus(data); setModels(null); setModel(""); setNotice("Key removed.");
    } finally {
      setBusy("");
    }
  }

  const canSave = !!model && (key.trim() ? !!models : usingSaved && model !== own?.model);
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
              ? <>Using the server&apos;s built-in assistant ({status.server.name} · {status.server.model}). Add {orgName}&apos;s own key below to use your own account instead.</>
              : storeId
                ? <>Off. {orgName} has no AI key, so the assistant is off for its own menus and its Prices tab. It never borrows another store&apos;s or the franchise&apos;s key.</>
                : <>Off. Add a key below to switch on the assistant for franchise-wide menus and Franchise prices.</>}</p>
        </div></div>
      </section>

      <section className="sec">
        <div className="sec-head"><div>
          <h2>{own ? "Change the AI service or key" : "Connect an AI service"}</h2>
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
            <input type="password" autoComplete="off" spellCheck={false} value={key} placeholder={usingSaved ? `Saved key ending ${own!.keyHint} — paste a new one to replace it` : INFO[provider].keyPlace}
              onChange={(e) => { setKey(e.target.value); setModels(null); }} aria-label={`${INFO[provider].by} API key`} />
          </label>
          <p className="fld-hint">Create one at <a href={INFO[provider].keyUrl} target="_blank" rel="noreferrer">{INFO[provider].keyUrl.replace("https://", "")}</a>. It&apos;s stored encrypted and never shown again.</p>
        </div>

        <div className="btnrow-inline">
          <button className="secondary" onClick={check} disabled={busy !== "" || (!key.trim() && !usingSaved)}>
            {busy === "check" ? "Checking…" : "Check key"}
          </button>
          {models && models.length > 0 && (
            <label className="fld model-pick"><span>Model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
                {models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.label !== m.id ? ` (${m.id})` : ""}</option>)}
              </select>
            </label>
          )}
          <span className="sp" />
          {own && <button className="secondary" onClick={remove} disabled={busy !== ""}>{busy === "remove" ? "Removing…" : "Remove key"}</button>}
          <button className="primary" onClick={save} disabled={busy !== "" || !canSave}>{busy === "save" ? "Saving…" : "Save"}</button>
        </div>
        {notice && <div className="notice ok" role="status">{notice}</div>}
        {error && <div className="notice bad" role="alert">{error}</div>}
      </section>
    </div>
  );
}
