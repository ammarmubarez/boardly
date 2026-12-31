"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Modal } from "./ui";

/** Franchise Rollout Wave / Canary Push (#19): push a shared menu to 1 test store first, then roll out to all remaining stores. */
export function CanaryRollout({
  menuId,
  menuName,
  stores,
  open,
  onClose,
}: {
  menuId: string;
  menuName: string;
  stores: { id: string; name: string }[];
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [canaryId, setCanaryId] = useState(stores[0]?.id ?? "");
  const [step, setStep] = useState<"canary" | "verified" | "done">("canary");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function push(ids: string[], nextStep: "verified" | "done") {
    if (!ids.length) return;
    setBusy(true); setMsg("");
    try {
      const res = await api<{ stores: number; screens: number }>("POST", `/api/menus/${menuId}/rollout`, {
        locationIds: ids,
        setDefault: true,
        assignScreens: true,
      });
      setMsg(`Pushed to ${res.stores} store${res.stores === 1 ? "" : "s"} (${res.screens} TV${res.screens === 1 ? "" : "s"}).`);
      setStep(nextStep);
      router.refresh();
    } catch (e: any) {
      setMsg(e.message || "Rollout failed");
    } finally {
      setBusy(false);
    }
  }

  const remaining = stores.filter((s) => s.id !== canaryId).map((s) => s.id);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Roll out “${menuName}”`}
      width={480}
      footer={
        <>
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
          <span className="sp" />
          {step === "canary" && (
            <button type="button" className="btn primary" disabled={busy || !canaryId} onClick={() => push([canaryId], "verified")}>
              {busy ? "Pushing…" : "1. Push to test store"}
            </button>
          )}
          {step === "verified" && remaining.length > 0 && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => push(remaining, "done")}>
              {busy ? "Rolling out…" : `2. Roll out to remaining ${remaining.length} store${remaining.length === 1 ? "" : "s"}`}
            </button>
          )}
        </>
      }
    >
      <div style={{ display: "grid", gap: 12, fontSize: 13.5 }}>
        <p className="muted" style={{ margin: 0 }}>
          Test a menu update on <strong>one canary store</strong> first, verify it via <em>See the screen</em>, then push to the rest of the franchise in one click.
        </p>
        <div>
          <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Canary test store</label>
          <select value={canaryId} disabled={step !== "canary"} onChange={(e) => setCanaryId(e.target.value)} style={{ width: "100%" }}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {msg && <div className="notice" style={{ margin: 0 }}>{msg}</div>}
      </div>
    </Modal>
  );
}
