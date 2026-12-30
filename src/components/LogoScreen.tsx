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
 * Which logo the franchise's TVs show until a menu is chosen for them: Boardly's, the default, or the franchise's own.
 * Before it has made its own, Boardly offers one made from the pictures already uploaded (the logo, and the cup beside it).
 */
export function LogoScreenCard({ orgId, orgName, images, guess, menu, own, others }: {
  orgId: string; orgName: string; images: Upload[]; guess: { logo: string | null; art: string | null };
  menu: { id: string; design: Design } | null; own: boolean; /** stores with a default menu of their own */ others: number;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Design | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (menu || !guess.logo) return;
    api<Design>("GET", `/api/orgs/${orgId}/logo-screen?logo=${guess.logo}${guess.art ? `&art=${guess.art}` : ""}`).then(setPreview).catch(() => setPreview(null));
  }, [menu, guess.logo, guess.art, orgId]);

  const mine = menu?.design ?? preview;
  const url = `/api/orgs/${orgId}/logo-screen`;
  const choose = (v: "boardly" | "own") => {
    if (busy || (v === "own") === own) return;
    if (v === "own" && !menu) return void (guess.logo && preview ? run(() => api("POST", url, { logo: guess.logo, art: guess.art, everyStore: false })) : setOpen(true));
    run(() => api("POST", url, { use: v }));
  };
  const card = (v: "boardly" | "own", name: string, sub: string, pic: React.ReactNode) => {
    const on = (v === "own") === own;
    return (
      <label className={`mpick-card${on ? " on" : ""}`}>
        <input type="radio" name="logo" value={v} checked={on} disabled={busy} onChange={() => choose(v)} />
        <span className="mpick-pic">{pic}{on && <span className="mpick-check" aria-hidden>✓</span>}</span>
        <span className="mpick-name">{name}</span>
        <span className="mpick-sub">{sub}</span>
      </label>
    );
  };
  return (
    <>
      <div className="mpick logo-pick" role="radiogroup" aria-label="Logo screen">
        {card("boardly", "Boardly logo", "The default", <MenuThumb slide={BOARDLY_SLIDE} w={212} />)}
        {card("own", `${orgName} logo`, menu ? "Your own logo screen" : preview ? "Made from the logo you uploaded" : "Add your logo to use it",
          mine ? <MenuThumb slide={mine.slides[0]} screen={mine.screen} w={212} /> : <span className="mpick-none">Add your logo</span>)}
      </div>
      <div className="row-actions logo-acts">
        <button type="button" className="secondary" onClick={() => setOpen(true)}>{mine ? "Change your logo" : "Add your logo"}</button>
        {menu && <Link className="btn secondary" href={`/editor/${menu.id}?tab=looks&from=${encodeURIComponent(`/admin/orgs/${orgId}`)}`}>Change its look</Link>}
      </div>
      {others > 0 && <p className="muted small">{others === 1 ? "1 store has" : `${others} stores have`} a default menu, so TVs there show that menu instead.</p>}
      {error && <p className="err">{error}</p>}
      {open && <LogoScreenDialog orgId={orgId} images={images} start={menu ? picked(menu.design) : guess} onClose={() => setOpen(false)} />}
    </>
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
    <Modal open onClose={onClose} title="Your logo" width={720}
      footer={<>
        <span className="sp" />
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy || !logo}
          onClick={() => run(() => api("POST", `/api/orgs/${orgId}/logo-screen`, { logo, art, everyStore: false }), onClose)}>{busy ? "Saving…" : "Save and use it"}</button>
      </>}>
      <div className="logo-preview">{preview ? <MenuThumb slide={preview.slides[0]} screen={preview.screen} w={640} /> : <div className="logo-preview-empty">Choose your logo below</div>}</div>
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
