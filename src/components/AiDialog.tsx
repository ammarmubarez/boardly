"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AiStatus } from "@/lib/ai-config";
import { Modal } from "./ui";
import { AiSettings } from "./AiSettings";

/** Set up a store's (or the franchise's) AI key in a dialog, from the Stores tree or the franchise's AI tab. */
export function AiDialog({ orgId, storeId, name, onClose }: { orgId: string; storeId?: string; name: string; onClose: () => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const qs = new URLSearchParams({ orgId, ...(storeId ? { storeId } : {}) });
    fetch(`/api/ai/settings?${qs}`).then(async (r) => {
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Couldn't load the AI settings");
      setStatus(data);
    }).catch((e) => setError(e.message));
  }, [orgId, storeId]);
  // the page behind shows each store's key, so bring it up to date on the way out
  const close = () => { router.refresh(); onClose(); };
  return (
    <Modal open onClose={close} title={`AI assistant · ${name}`} width={640}>
      {error ? <div className="err">{error}</div>
        : !status ? <p className="muted">Loading…</p>
        : <AiSettings orgId={orgId} storeId={storeId} name={name} heading="Now" initial={status} />}
      <div className="dialog-foot inner"><span className="sp" /><button type="button" className="primary" onClick={close}>Done</button></div>
    </Modal>
  );
}
