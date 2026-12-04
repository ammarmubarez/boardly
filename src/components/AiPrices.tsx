"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";

/** The $/million-token prices the Analytics page uses to estimate AI cost, one row per model in use. */
export function AiPrices({ models }: { models: { model: string; provider: string; input: string | null; output: string | null }[] }) {
  if (!models.length) return <p className="muted">No AI models in use yet.</p>;
  return (
    <div className="tbl-wrap">
      <table className="tbl ai-prices">
        <thead><tr><th>Model</th><th>Input $ / 1M tokens</th><th>Output $ / 1M tokens</th><th /></tr></thead>
        <tbody>{models.map((m) => <PriceRow key={m.model} {...m} />)}</tbody>
      </table>
    </div>
  );
}

function PriceRow({ model, provider, input, output }: { model: string; provider: string; input: string | null; output: string | null }) {
  const router = useRouter();
  const [i, setI] = useState(input === null ? "" : String(Number(input)));
  const [o, setO] = useState(output === null ? "" : String(Number(output)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const dirty = i !== (input === null ? "" : String(Number(input))) || o !== (output === null ? "" : String(Number(output)));
  async function save() {
    setBusy(true); setMsg("");
    try { await api("PUT", "/api/analytics/ai-prices", { model, input: i, output: o }); setMsg("Saved"); router.refresh(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  }
  return (
    <tr>
      <td>{model}<small className="sub">{provider}</small></td>
      <td><input inputMode="decimal" placeholder="e.g. 3" value={i} onChange={(e) => setI(e.target.value)} aria-label={`${model} input price`} /></td>
      <td><input inputMode="decimal" placeholder="e.g. 15" value={o} onChange={(e) => setO(e.target.value)} aria-label={`${model} output price`} /></td>
      <td className="num">
        {msg && <span className={msg === "Saved" ? "muted small" : "warn-text small"}>{msg} </span>}
        <button type="button" className="secondary sm" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </td>
    </tr>
  );
}
