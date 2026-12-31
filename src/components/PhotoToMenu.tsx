"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Modal } from "./ui";

/** AI Photo-to-Menu Importer (#23): snap or upload a paper menu photo and create an editable Boardly menu. */
export function PhotoToMenuButton({ orgId, locationId }: { orgId: string; locationId?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  async function submit() {
    if (!preview) return;
    setBusy(true); setError("");
    try {
      const res = await api<{ id: string }>("POST", "/api/ai/photo-to-menu", {
        orgId,
        locationId: locationId ?? null,
        name: name.trim() || undefined,
        image: preview,
      });
      setOpen(false);
      router.push(`/editor/${res.id}`);
    } catch (e: any) {
      setError(e.message || "Could not import menu from photo");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn secondary sm" onClick={() => { setOpen(true); setError(""); }}>
        Import from photo (AI)
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="AI Photo-to-Menu Importer"
        width={500}
        footer={
          <>
            <button type="button" className="btn secondary" onClick={() => setOpen(false)}>Cancel</button>
            <span className="sp" />
            <button type="button" className="btn primary" disabled={busy || !preview} onClick={submit}>
              {busy ? "Reading menu photo…" : "Extract & open in Editor"}
            </button>
          </>
        }
      >
        <div style={{ display: "grid", gap: 12 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Upload or take a photo of a paper menu, counter board, or whiteboard. Boardly AI reads every category, size, and price into a live editable TV menu.
          </p>
          <input
            type="text"
            placeholder="Menu name (optional — AI can name it)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => onFile(e.target.files?.[0])} />
          {preview && (
            <img src={preview} alt="Menu photo preview" style={{ maxHeight: 220, width: "100%", objectFit: "contain", borderRadius: 8, border: "1px solid var(--line)" }} />
          )}
          {error && <div className="err" role="alert">{error}</div>}
        </div>
      </Modal>
    </>
  );
}
