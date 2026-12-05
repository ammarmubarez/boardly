"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Modal, Field } from "./ui";

/** Platform admin: extra Boardly AI for a store or the franchise pool (every month, and/or this month only). */
export function AiExtraButton({ orgId, storeId, name, monthly, thisMonth }: { orgId: string; storeId: string | null; name: string; monthly: number; thisMonth: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [m, setM] = useState(String(monthly || ""));
  const [t, setT] = useState(String(thisMonth || ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    setBusy(true); setErr("");
    try {
      await api("PUT", "/api/ai/credits", { orgId, storeId, monthly: m || 0, thisMonth: t || 0 });
      setOpen(false); router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return <>
    <button className="secondary sm" onClick={() => setOpen(true)}>Extra AI</button>
    {open && (
      <Modal open title={`Extra AI for ${name}`} onClose={() => setOpen(false)}
        footer={<><button className="secondary" onClick={() => setOpen(false)}>Cancel</button><button className="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button></>}>
        <p className="muted small">On top of what&apos;s included with the screens. In dollars of AI at the provider&apos;s prices.</p>
        <Field label="Every month ($)"><input inputMode="decimal" value={m} onChange={(e) => setM(e.target.value)} placeholder="0" /></Field>
        <Field label="This month only ($)"><input inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} placeholder="0" /></Field>
        {err && <div className="notice bad">{err}</div>}
      </Modal>
    )}
  </>;
}
