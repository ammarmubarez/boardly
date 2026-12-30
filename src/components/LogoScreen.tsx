"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { uploadFile } from "@/lib/media";
import type { Design } from "@/lib/design";
import type { Upload } from "@/lib/logo-screen";
import { Modal } from "./ui";
import { useAction } from "./forms";
import { MenuThumb } from "./MenuThumb";
import { BOARDLY_SLIDE } from "@/lib/boardly-screen";

/**
 * The franchise's logo screen, on the franchise page: what a TV on "Store default" shows. Before there is one,
 * Boardly offers the one it can make from the pictures already uploaded (the logo, and the cup beside it).
 */
export function LogoScreenCard({ orgId, orgName, images, guess, menu, stores, showing }: {
  orgId: string; orgName: string; images: Upload[]; guess: { logo: string | null; art: string | null };
  menu: { id: string; design: Design } | null; stores: number; showing: number;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Design | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (menu || !guess.logo) return;
    api<Design>("GET", `/api/orgs/${orgId}/logo-screen?logo=${guess.logo}${guess.art ? `&art=${guess.art}` : ""}`).then(setPreview).catch(() => setPreview(null));
  }, [menu, guess.logo, guess.art, orgId]);

  const shown = menu?.design ?? preview;
  const useIt = () => run(() => api("POST", `/api/orgs/${orgId}/logo-screen`, { logo: guess.logo, art: guess.art, everyStore: true }));
  return (
    <div className="logo-card">
      <div className="logo-card-thumb">
        {shown ? <MenuThumb slide={shown.slides[0]} screen={shown.screen} w={320} /> : <MenuThumb slide={BOARDLY_SLIDE} w={320} />}
      </div>
      <div className="logo-card-text">
        {menu ? (<>
          <p><b>{showing === stores ? `Shown at ${stores === 1 ? `${orgName}'s store` : `all ${stores} ${orgName} stores`}` : `Shown at ${showing} of ${stores} ${orgName} stores`}</b></p>
          <p className="muted">Only {orgName} uses this logo. A TV shows it until you choose a menu for it, and new {orgName} stores start on it.</p>
          <div className="row-actions">
            <Link className="btn secondary" href={`/editor/${menu.id}?tab=looks&from=${encodeURIComponent(`/admin/orgs/${orgId}`)}`}>Suggested looks</Link>
            <button type="button" className="secondary" onClick={() => setOpen(true)}>Change pictures</button>
            {showing < stores && <button type="button" className="secondary" disabled={busy}
              onClick={() => run(() => api("POST", `/api/orgs/${orgId}/logo-screen`, { ...picked(menu.design), everyStore: true }))}>Use at every store</button>}
          </div>
        </>) : preview ? (<>
          <p><b>Boardly made this from your logo{guess.art ? " and the picture beside it" : ""}</b></p>
          <p className="muted">TVs without a menu show the Boardly logo until you use this one at every store. You can restyle it with any suggested look afterwards.</p>
          <div className="row-actions">
            <button type="button" className="primary" disabled={busy} onClick={useIt}>{busy ? "Saving…" : "Use at every store"}</button>
            <button type="button" className="secondary" onClick={() => setOpen(true)}>Choose other pictures</button>
          </div>
        </>) : (<>
          <p><b>TVs show the Boardly logo for now</b></p>
          <p className="muted">To show your own, upload it (a PNG or WebP with a see-through background works best), and a picture to stand beside it if you like.</p>
          <div className="row-actions"><button type="button" className="primary" onClick={() => setOpen(true)}>Set up the logo screen</button></div>
        </>)}
        {error && <p className="err">{error}</p>}
      </div>
      {open && <LogoScreenDialog orgId={orgId} images={images} start={menu ? picked(menu.design) : guess} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The pictures a logo screen is made of. */
function picked(d: Design): { logo: string | null; art: string | null } {
  const imgs = d.slides[0]?.elements.filter((e) => e.type === "image") ?? [];
  const logo = imgs.find((e) => e.type === "image" && e.logo);
  const art = imgs.find((e) => e !== logo);
  return { logo: logo?.type === "image" ? logo.assetId : null, art: art?.type === "image" ? art.assetId : null };
}

function LogoScreenDialog({ orgId, images, start, onClose }: {
  orgId: string; images: Upload[]; start: { logo: string | null; art: string | null }; onClose: () => void;
}) {
  const [list, setList] = useState(images);
  const [logo, setLogo] = useState(start.logo);
  const [art, setArt] = useState(start.art);
  const [every, setEvery] = useState(true);
  const [preview, setPreview] = useState<Design | null>(null);
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (!logo) { setPreview(null); return; }
    let live = true;
    api<Design>("GET", `/api/orgs/${orgId}/logo-screen?logo=${logo}${art ? `&art=${art}` : ""}`)
      .then((d) => live && setPreview(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [logo, art, orgId, setError]);

  async function upload(f: File, then: (id: string) => void) {
    let j: { id: string; mime: string };
    try { j = await uploadFile(f, orgId); } catch (e: any) { setError(e.message || "Upload failed"); return; }
    setList((l) => [{ id: j.id, filename: f.name, mime: j.mime }, ...l]);
    then(j.id);
  }

  return (
    <Modal open onClose={onClose} title="Logo screen" width={720}
      footer={<>
        <label className="check"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} /> The store default of every store</label>
        <span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy || !logo}
          onClick={() => run(() => api("POST", `/api/orgs/${orgId}/logo-screen`, { logo, art, everyStore: every }), onClose)}>{busy ? "Saving…" : "Save"}</button>
      </>}>
      <div className="logo-preview">{preview ? <MenuThumb slide={preview.slides[0]} screen={preview.screen} w={640} /> : <div className="logo-card-empty">Choose your logo below</div>}</div>
      <Picker label="Logo" images={list} value={logo} onChange={setLogo} onUpload={(f) => upload(f, setLogo)} />
      <Picker label="Picture beside it (optional)" images={list} value={art} onChange={setArt} onUpload={(f) => upload(f, setArt)} none />
      {error && <p className="err">{error}</p>}
    </Modal>
  );
}

function Picker({ label, images, value, onChange, onUpload, none }: {
  label: string; images: Upload[]; value: string | null; onChange: (id: string | null) => void; onUpload: (f: File) => void; none?: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <fieldset className="pic-picker">
      <legend>{label}</legend>
      <div className="pic-grid" role="radiogroup" aria-label={label}>
        {none && <button type="button" role="radio" aria-checked={value === null} className={`pic none${value === null ? " on" : ""}`} onClick={() => onChange(null)}>None</button>}
        {images.map((i) => (
          <button key={i.id} type="button" role="radio" aria-checked={value === i.id} title={i.filename} className={`pic${value === i.id ? " on" : ""}`} onClick={() => onChange(i.id)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/assets/${i.id}`} alt={i.filename} loading="lazy" />
          </button>
        ))}
        <button type="button" className="pic none" onClick={() => file.current?.click()}>Upload…</button>
        <input ref={file} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} />
      </div>
    </fieldset>
  );
}
