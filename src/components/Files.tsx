"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isAppleTouch, isInstalled } from "@/lib/app";
import { api } from "@/lib/client";
import { FORMATS, canvasOf, mediaSlide, type Design, type Slide } from "@/lib/design";
import { MEDIA_ACCEPT, MEDIA_NAMES, MAX_UPLOAD, cantPlay, fileSize, mediaKind, uploadFile, videoInfo } from "@/lib/media";
import type { FileRow } from "@/lib/files";
import { Field, FilterPill, Kebab, Modal, SearchBox } from "./ui";
import { StoreFolds } from "./StoreFold";
import { MediaThumb } from "./MediaThumb";
import { Footer, useAction } from "./forms";

type Store = { id: string; name: string };
type MenuOpt = { id: string; name: string; location_name: string | null };

const isVideo = (f: { mime: string }) => f.mime.startsWith("video/");
const src = (id: string) => `/api/assets/${id}`;

/** The file at full size (the preview dialog). */
function Thumb({ f }: { f: FileRow; big?: boolean }) {
  if (isVideo(f)) return <video src={src(f.id)} controls autoPlay muted playsInline loop />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src(f.id)} alt="" loading="lazy" />;
}

/** One full-screen slide per file, in this order; a video's slide lasts as long as the video. */
async function slidesFor(files: FileRow[], design: Pick<Design, "screen">): Promise<Slide[]> {
  const c = canvasOf(design);
  const out: Slide[] = [];
  for (const f of files) {
    const video = isVideo(f) ? await videoInfo(src(f.id)) : null;
    if (isVideo(f) && !video) throw new Error(cantPlay(f.filename));
    out.push(mediaSlide(f.id, video, c));
  }
  return out;
}

/** files shown before "Show more" */
const PAGE = 60, NEW = 12;
/** where a file is used: nowhere yet, by several stores (or a menu they share), or at one store */
const place = (f: FileRow) => {
  const at = new Set(f.usedOn.map((m) => m.location_id));
  return !at.size ? "unused" : at.size > 1 || at.has(null) ? "shared" : [...at][0]!;
};

/**
 * A franchise's files as pictures: the ones not on a menu yet, the ones its stores share, then a line per store that
 * opens to its own. Searching or a filter shows what matches in one grid. Upload more, preview, delete (it comes off
 * its menus too), or use them: a new menu made of them, or added to a menu.
 */
export function FilesManager({ orgId, files, stores, menus, canDelete, ownStore }: {
  orgId: string; files: FileRow[]; stores: Store[]; menus: MenuOpt[]; canDelete: boolean;
  /** a store manager's store: new menus are made for it only */
  ownStore?: string | null;
}) {
  const router = useRouter();
  const [find, setFind] = useState("");
  const [kind, setKind] = useState("");
  const [at, setAt] = useState("");
  const [max, setMax] = useState(PAGE);
  const [allNew, setAllNew] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<null | { kind: "preview" | "delete" | "new" | "add"; files: FileRow[] }>(null);
  const [upload, setUpload] = useState("");
  const [err, setErr] = useState("");
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const storeName = (id: string | null) => (id ? stores.find((s) => s.id === id)?.name ?? "A store" : "Every store");

  const by = useMemo(() => { const m = new Map<string, FileRow[]>(); for (const f of files) m.set(place(f), [...(m.get(place(f)) ?? []), f]); return m; }, [files]);
  const unused = by.get("unused") ?? [], shared = by.get("shared") ?? [];
  const perStore = stores.flatMap((s) => (by.get(s.id) ? [{ ...s, files: by.get(s.id)! }] : []));
  const words = find.trim().toLowerCase();
  const narrowed = !!(words || kind || at);
  const shown = useMemo(() => files.filter((f) =>
    (!kind || (kind === "videos") === isVideo(f))
    && (!at || (at === "unused" || at === "shared" ? place(f) === at : place(f) === at || f.location_id === at || f.usedOn.some((m) => m.location_id === at)))
    && (!words || f.filename.toLowerCase().includes(words) || f.usedOn.some((m) => m.name.toLowerCase().includes(words)))), [files, kind, at, words]);
  const selected = files.filter((f) => picked.has(f.id));
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function send(list: FileList | File[]) {
    const all = Array.from(list);
    const ok = all.filter((f) => mediaKind(f));
    setErr(all.length > ok.length ? `Skipped ${all.length - ok.length} file${all.length - ok.length > 1 ? "s" : ""}: use ${MEDIA_NAMES}` : "");
    for (const [i, f] of ok.entries()) {
      const at = `Uploading ${ok.length > 1 ? `${i + 1} of ${ok.length}: ` : ""}${f.name}`;
      setUpload(at);
      try {
        if (mediaKind(f) === "video" && !(await videoInfo(f))) throw new Error(cantPlay(f.name));
        await uploadFile(f, orgId, (pct, step) => setUpload(`${at} · ${step ? "converting for TVs " : ""}${pct}%`));
      } catch (e: any) { setErr(e.message); }
    }
    setUpload("");
    router.refresh();
  }

  const selectAll = (list: FileRow[]) => {
    const all = list.every((f) => picked.has(f.id));
    return <button type="button" className="linkbtn" onClick={() => setPicked((p) => { const n = new Set(p); for (const f of list) { if (all) n.delete(f.id); else n.add(f.id); } return n; })}>{all ? "Deselect all" : `Select all ${list.length}`}</button>;
  };
  const grid = (list: FileRow[]) => (
    <div className={`fgrid${picked.size ? " picking" : ""}`}>
      {list.map((f) => (
        <article key={f.id} className={`fcard${picked.has(f.id) ? " on" : ""}`}>
          <button type="button" className="fcard-pic" onClick={() => (picked.size ? toggle(f.id) : setDialog({ kind: "preview", files: [f] }))} aria-label={`Preview ${f.filename}`}><MediaThumb id={f.id} mime={f.mime} /></button>
          <label className="fcard-chk"><input type="checkbox" aria-label={`Select ${f.filename}`} checked={picked.has(f.id)} onChange={() => toggle(f.id)} /></label>
          <div className="fcard-body">
            <div title={f.filename}><b>{f.filename}</b><span>{f.usedOn.length === 0 ? "Not on a menu" : f.usedOn.length === 1 ? `On ${f.usedOn[0].name}` : `On ${f.usedOn.length} menus`}</span></div>
            <Kebab label={`Actions for ${f.filename}`} items={[
              { label: "Preview", onClick: () => setDialog({ kind: "preview", files: [f] }) },
              { label: "New menu from it", onClick: () => setDialog({ kind: "new", files: [f] }) },
              { label: "Add to a menu…", onClick: () => setDialog({ kind: "add", files: [f] }), disabled: menus.length === 0 },
              { label: "Download", onClick: () => {
                // the Home Screen app has no downloads list: a page over the app, with its own Share and Done buttons
                if (isAppleTouch() && isInstalled()) { window.open(src(f.id), "_blank"); return; }
                const a = document.createElement("a"); a.href = src(f.id); a.download = f.filename; a.click(); } },
              ...(canDelete ? [{ label: "Delete", danger: true, onClick: () => setDialog({ kind: "delete", files: [f] }) }] : []),
            ]} />
          </div>
        </article>
      ))}
    </div>
  );

  return (
    <div className={`files${dropping ? " drop" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={(e) => { e.preventDefault(); setDropping(false); if (e.dataTransfer.files.length) send(e.dataTransfer.files); }}>
      <div className="toolbar">
        <SearchBox value={find} onChange={setFind} placeholder="Search files" label="Search files" />
        <FilterPill label="Where" value={at} onChange={(v) => { setAt(v); setMax(PAGE); }} options={[{ value: "", label: "All" }, { value: "unused", label: "Not on a menu" },
          ...(stores.length > 1 ? [{ value: "shared", label: "Shared by stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))] : [])]} />
        <FilterPill label="Type" value={kind} onChange={(v) => { setKind(v); setMax(PAGE); }} options={[{ value: "", label: "All" }, { value: "pictures", label: "Pictures" }, { value: "videos", label: "Videos" }]} />
        <span className="sp" />
        <button type="button" className="primary" disabled={!!upload} onClick={() => input.current?.click()}>{upload ? "Uploading…" : "Upload files"}</button>
        <input ref={input} type="file" multiple hidden accept={MEDIA_ACCEPT} onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
      </div>
      {upload && <div className="ok-note" role="status">{upload}</div>}
      {err && <div className="err">{err}</div>}

      {files.length === 0 ? (
        <div className="files-empty">
          <b>No files yet</b>
          <p className="muted">Drop pictures and videos here, or press Upload files. {MEDIA_NAMES}, up to {MAX_UPLOAD / 1048576} MB each.</p>
        </div>
      ) : narrowed ? (shown.length === 0 ? <p className="muted">No files match.</p> : (
        <section className="sec">
          <div className="sec-head"><div><h2>{shown.length} file{shown.length === 1 ? "" : "s"}</h2></div>{selectAll(shown)}</div>
          {grid(shown.slice(0, max))}
          {shown.length > max && <button type="button" className="secondary more" onClick={() => setMax(max + PAGE)}>Show more</button>}
        </section>
      )) : (
        <>
          {unused.length > 0 && (
            <section className="sec">
              <div className="sec-head"><div><h2>Not on a menu</h2><p>New uploads, and files no menu uses any more.</p></div>{selectAll(unused)}</div>
              {grid(allNew ? unused : unused.slice(0, NEW))}
              {!allNew && unused.length > NEW && <button type="button" className="secondary more" onClick={() => setAllNew(true)}>Show all {unused.length}</button>}
            </section>
          )}
          {shared.length > 0 && (
            <section className="sec">
              <div className="sec-head"><div><h2>Shared by your stores</h2><p>On a menu every store can show, or on the menus of more than one store.</p></div></div>
              {grid(shared.slice(0, max))}
              {shared.length > max && <button type="button" className="secondary more" onClick={() => setMax(max + PAGE)}>Show more</button>}
            </section>
          )}
          {perStore.length > 0 && (
            <section className="sec">
              <div className="sec-head"><div><h2>At one store</h2><p>Only on that store&apos;s own menus.</p></div></div>
              <StoreFolds rows={perStore.map((s) => ({ id: s.id, name: s.name,
                note: `${s.files.length} file${s.files.length === 1 ? "" : "s"} · ${fileSize(s.files.reduce((t, f) => t + Number(f.size), 0))}`,
                pics: s.files.slice(0, 3).map((f) => <MediaThumb key={f.id} id={f.id} mime={f.mime} />), children: () => grid(s.files) }))} />
            </section>
          )}
        </>
      )}

      {selected.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Selected files">
          <b>{selected.length} selected</b>
          <button type="button" className="linkbtn" onClick={() => setPicked(new Set())}>Deselect all</button>
          <span className="sp" />
          <button type="button" className="secondary" onClick={() => setDialog({ kind: "add", files: selected })} disabled={menus.length === 0}>Add to a menu…</button>
          <button type="button" className="secondary" onClick={() => setDialog({ kind: "new", files: selected })}>New menu from these</button>
          {canDelete && <button type="button" className="danger" onClick={() => setDialog({ kind: "delete", files: selected })}>Delete</button>}
        </div>
      )}

      {dialog?.kind === "preview" && <PreviewDialog f={dialog.files[0]} storeName={storeName} onClose={() => setDialog(null)} />}
      {dialog?.kind === "delete" && <DeleteDialog files={dialog.files} onClose={() => setDialog(null)} onDone={() => setPicked(new Set())} />}
      {dialog?.kind === "new" && <NewMenuDialog orgId={orgId} files={dialog.files} stores={ownStore ? stores.filter((s) => s.id === ownStore) : stores} ownStore={ownStore} onClose={() => setDialog(null)} />}
      {dialog?.kind === "add" && <AddToMenuDialog files={dialog.files} menus={menus} onClose={() => setDialog(null)} />}
    </div>
  );
}

function PreviewDialog({ f, storeName, onClose }: { f: FileRow; storeName: (id: string | null) => string; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={f.filename} width={760}>
      <div className="file-preview"><Thumb f={f} big /></div>
      <p className="muted small">{isVideo(f) ? "Video" : "Picture"} · {fileSize(Number(f.size))} · {storeName(f.store)} · uploaded {new Date(f.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</p>
      <p className="small">{f.usedOn.length === 0 ? "Not on any menu." : <>On {f.usedOn.map((m, i) => <span key={m.id}>{i > 0 && ", "}<Link className="link" href={`/editor/${m.id}`}>{m.name}</Link></span>)}.</>}</p>
    </Modal>
  );
}

function DeleteDialog({ files, onClose, onDone }: { files: FileRow[]; onClose: () => void; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const menus = [...new Map(files.flatMap((f) => f.usedOn).map((m) => [m.id, m.name])).values()];
  const one = files.length === 1;
  return (
    <Modal open onClose={onClose} title={one ? `Delete “${files[0].filename}”?` : `Delete ${files.length} files?`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { for (const f of files) await api("DELETE", `/api/assets/${f.id}`); onDone(); }, onClose); }}>
        <p className="dialog-lead">
          {menus.length === 0
            ? `${one ? "It isn't" : "They aren't"} on any menu. This can't be undone.`
            : <>{one ? "It's" : "They're"} on {menus.map((n, i) => <span key={n}>{i > 0 && (i === menus.length - 1 ? " and " : ", ")}<b>{n}</b></span>)}: deleting takes {one ? "it" : "them"} off,
              and a slide that was only {one ? "this file" : "one of them"} goes. TVs showing {menus.length === 1 ? "that menu" : "those menus"} change within a minute. This can&apos;t be undone.</>}
        </p>
        {!one && <ul className="list small">{files.slice(0, 8).map((f) => <li key={f.id}>{f.filename} <span className="muted">· {fileSize(Number(f.size))}</span></li>)}{files.length > 8 && <li className="muted">and {files.length - 8} more</li>}</ul>}
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit={one ? "Delete file" : `Delete ${files.length} files`} busyText="Deleting…" /></div>
      </form>
    </Modal>
  );
}

function NewMenuDialog({ orgId, files, stores, ownStore, onClose }: { orgId: string; files: FileRow[]; stores: Store[]; ownStore?: string | null; onClose: () => void }) {
  const { busy, error, run, router } = useAction();
  const [name, setName] = useState(files.length === 1 ? files[0].filename.replace(/\.[^.]+$/, "") : "Slideshow");
  const [format, setFormat] = useState("landscape");
  const [store, setStore] = useState(ownStore ?? "");
  return (
    <Modal open onClose={onClose} title={files.length === 1 ? "New menu from this file" : `New menu from ${files.length} files`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const screen = FORMATS.find((f) => f.key === format)?.screen ?? {};
        const slides = await slidesFor(files, { screen });
        const m = await api<{ id: string; version?: number }>("POST", "/api/menus", { name, template: "blank", format, orgId, locationId: store || undefined });
        await api("PUT", `/api/menus/${m.id}`, { version: m.version ?? 1, design: { slides, screen, transition: { style: "fade", seconds: 0.8 } } });
        router.push(`/editor/${m.id}?tab=looks`);
      }); }}>
        <p className="dialog-lead">Each file becomes a full-screen slide, in the order shown; a video&apos;s slide lasts as long as the video. Then pick a look.</p>
        <Field label="Menu name"><input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
        <Field label="Made for">
          <select value={format} onChange={(e) => setFormat(e.target.value)}>{FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label} — {f.hint}</option>)}</select>
        </Field>
        <Field label="For">
          <select value={store} onChange={(e) => setStore(e.target.value)}>
            {!ownStore && <option value="">Every store (franchise-wide)</option>}
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}
          </select>
        </Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Create and open editor" busyText="Creating…" /></div>
      </form>
    </Modal>
  );
}

function AddToMenuDialog({ files, menus, onClose }: { files: FileRow[]; menus: MenuOpt[]; onClose: () => void }) {
  const { busy, error, run, router } = useAction();
  const [menu, setMenu] = useState(menus[0]?.id ?? "");
  return (
    <Modal open onClose={onClose} title={files.length === 1 ? `Add “${files[0].filename}” to a menu` : `Add ${files.length} files to a menu`}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const m = await api<{ id: string; version: number; design: Design }>("GET", `/api/menus/${menu}`);
        const slides = await slidesFor(files, m.design);
        if (m.design.slides.length + slides.length > 50) throw new Error(`A menu holds at most 50 slides, and this one has ${m.design.slides.length}. Pick at most ${Math.max(0, 50 - m.design.slides.length)} files, or another menu.`);
        await api("PUT", `/api/menus/${m.id}`, { version: m.version, design: { ...m.design, slides: [...m.design.slides, ...slides] } });
        router.push(`/editor/${m.id}`);
      }); }}>
        <p className="dialog-lead">{files.length === 1 ? "It's added as a full-screen slide" : "Each is added as a full-screen slide"} at the end of the menu, which then opens in the editor.</p>
        <Field label="Menu">
          <select value={menu} onChange={(e) => setMenu(e.target.value)} required>
            {[...new Set(menus.map((m) => m.location_name))].sort((a, b) => (a ?? "").localeCompare(b ?? "")).map((at) => (
              <optgroup key={at ?? ""} label={at ?? "For every store"}>{menus.filter((m) => m.location_name === at).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
            ))}
          </select>
        </Field>
        {error && <div className="err">{error}</div>}
        <div className="dialog-foot inner"><Footer busy={busy} onCancel={onClose} submit="Add and open editor" busyText="Adding…" /></div>
      </form>
    </Modal>
  );
}
