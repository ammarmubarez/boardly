"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Field, Modal } from "./ui";

/** A private (randomized) Wi-Fi MAC: the "locally administered" bit is set. */
export const randomMac = (mac: string | null | undefined) => !!mac && (parseInt(mac.slice(0, 2), 16) & 2) === 2;

/** "SN R9ONN… · MAC 1C:3B:…" for a TV's row, or "" when neither is known. */
export const hardwareText = (s: { serial?: string | null; mac?: string | null }) =>
  [s.serial ? `SN ${s.serial}` : "", s.mac ? `MAC ${s.mac}` : ""].filter(Boolean).join(" · ");

/**
 * Type in (or correct) a TV box's serial number and MAC address. Boardly Helper fills them in by itself when it sets
 * up a TV or finds one that already runs Boardly; Android doesn't let the Boardly app read them.
 */
export function TvHardware({ screen, onClose }: { screen: { id: string; name: string; serial?: string | null; mac?: string | null; hw_source?: string | null }; onClose: () => void }) {
  const router = useRouter();
  const [serial, setSerial] = useState(screen.serial ?? "");
  const [mac, setMac] = useState(screen.mac ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("PATCH", `/api/screens/${screen.id}`, { serial, mac }); router.refresh(); onClose(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`Serial number and MAC: ${screen.name}`}>
      <form onSubmit={save}>
        <p className="dialog-lead">
          So you can tell which box is which, e.g. when one needs replacing. {screen.hw_source === "helper"
            ? "Boardly Helper read these from the box."
            : "Boardly Helper fills them in when it sets up a TV, or when you use Find TVs at a store whose TVs already run Boardly. You can also type them in."}
        </p>
        <Field label="Serial number" hint="On the label under the box, or in the TV's Settings → System → About → Status.">
          <input value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={40} spellCheck={false} autoComplete="off" placeholder="e.g. R9ONN4K0012345" />
        </Field>
        <Field label="MAC address" hint="In the TV's Settings → Network & Internet → (your Wi-Fi) → MAC address, or in the router's list of devices.">
          <input value={mac} onChange={(e) => setMac(e.target.value)} maxLength={20} spellCheck={false} autoComplete="off" placeholder="e.g. 1C:3B:F3:12:AB:90" />
        </Field>
        {randomMac(mac.replace(/[\s:.-]/g, "").length === 12 ? mac.replace(/[\s:.-]/g, "").slice(0, 2) : null) && (
          <p className="muted small">This is a private Wi-Fi address the TV made up for this network (Android does this by default). It stays the same
            on this Wi-Fi, but changes if the TV joins another network or is reset.</p>
        )}
        {err && <div className="err">{err}</div>}
        <div className="dialog-foot inner">
          <span className="sp" />
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}
