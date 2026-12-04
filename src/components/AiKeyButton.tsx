"use client";
import { useState } from "react";
import { AiDialog } from "./AiDialog";

/** "Add key" / "Manage" for one store's AI key, in a dialog over the franchise's AI tab. */
export function AiKeyButton({ orgId, storeId, name, label, primary }: { orgId: string; storeId?: string; name: string; label: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${primary ? "primary" : "secondary"} sm`} onClick={() => setOpen(true)}>{label}</button>
      {open && <AiDialog orgId={orgId} storeId={storeId} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
