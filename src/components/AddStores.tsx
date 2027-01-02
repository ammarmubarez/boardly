"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import type { StoreFormOrg } from "@/lib/queries";
import { MAX_TVS, blankRow, isBlank, namePrefix, storesToSend, type StoreRow } from "@/lib/store-list";
import { Footer, comesAlong, useAction } from "./forms";
import { StoreListFields } from "./StoreList";
import { Field, Modal } from "./ui";

export function AddStoresButton({ org, label = "Add several" }: { org: StoreFormOrg; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="secondary" onClick={() => setOpen(true)}>{label}</button>
      {open && <AddStoresDialog org={org} onClose={() => setOpen(false)} />}
    </>
  );
}

interface Added { id: string; name: string; enroll_code: string; tvs: number }
const code = (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`;

/** Several stores in one go: what they all start with, a row for each, then every store's code to send out. */
export function AddStoresDialog({ org, onClose }: { org: StoreFormOrg; onClose: () => void }) {
  const { busy, error, run, setError } = useAction();
  const [rows, setRows] = useState<StoreRow[]>([blankRow()]);
  // "like:<store>", "menu:<menu>" or "" (decide later)
  const [setup, setSetup] = useState(org.menus.length ? `menu:${org.menus[0].id}` : "");
  const [done, setDone] = useState<Added[] | null>(null);
  const [copied, setCopied] = useState(false);
  const model = org.stores.find((s) => `like:${s.id}` === setup);
  const zone = model?.timezone ?? org.stores[0]?.timezone ?? "America/New_York";
  const prefix = namePrefix(org.name, org.stores.map((s) => s.name));
  const stores = storesToSend(rows, prefix, zone), ready = stores.length > 0 && stores.every((s) => s.name && s.tvs >= 0 && s.tvs <= MAX_TVS);
  const n = (k: number) => `${k} store${k === 1 ? "" : "s"}`;
  const close = () => {
    if (!done && rows.some((r) => !isBlank(r)) && !confirm("Close without adding these stores?")) return;
    setError(""); onClose();
  };

  if (done) {
    const text = done.map((s) => `${s.name}: ${code(s.enroll_code)}`).join("\n");
    return (
      <Modal open onClose={onClose} title={`${n(done.length)} added`} width={560}>
        <p className="dialog-lead">Each store connects its TVs with its own code. You&apos;ll find the codes again in the list of stores.</p>
        <ul className="list code-list">{done.map((s) => <li key={s.id}><b>{s.name}</b><code className="mono">{code(s.enroll_code)}</code></li>)}</ul>
        <div className="dialog-foot inner">
          <button type="button" className="secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
          }}>{copied ? "Copied" : "Copy names and codes"}</button>
          <span className="sp" />
          <button type="button" className="primary" onClick={onClose}>Done</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open onClose={close} title={`Add stores to ${org.name}`} width={940}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) run(async () => {
        const r = await api<{ stores: Added[] }>("POST", `/api/orgs/${org.id}/stores/bulk`, {
          stores, ...(model ? { like: model.id } : setup.startsWith("menu:") ? { menuId: setup.slice(5) } : {}),
        });
        setDone(r.stores);
      }); }}>
        {(org.stores.length > 0 || org.menus.length > 0) && (
          <Field label="Set up every store" hint={model ? `Each store gets ${comesAlong(model)}. Changing them there doesn't change ${model.name}.`
            : setup ? "Their TVs all show this menu. Edit it once and every store updates." : "Their TVs show the logo screen until you choose a menu."}>
            <select value={setup} onChange={(e) => setSetup(e.target.value)}>
              {org.menus.length > 0 && <optgroup label="Show a shared menu">{org.menus.map((m) => <option key={m.id} value={`menu:${m.id}`}>With the menu {m.name}</option>)}</optgroup>}
              {org.stores.length > 0 && <optgroup label="Like another store">{org.stores.map((s) => <option key={s.id} value={`like:${s.id}`}>Like {s.name}</option>)}</optgroup>}
              <option value="">Choose menus later</option>
            </select>
          </Field>
        )}
        <StoreListFields rows={rows} onChange={setRows} prefix={prefix} zone={zone} tvs={!model} taken={org.stores.map((s) => s.name)} autoFocus />
        {error && <div className="err" role="alert">{error}</div>}
        <div className="dialog-foot inner">
          <Footer busy={busy} onCancel={close} disabled={!ready} busyText="Adding…" submit={stores.length ? `Add ${n(stores.length)}` : "Add stores"} />
        </div>
      </form>
    </Modal>
  );
}
