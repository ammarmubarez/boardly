import Link from "next/link";
import { Fragment } from "react";
import type { StorageReport } from "@/lib/files";
import { fileSize } from "@/lib/media";
import { Section } from "./page";

const PART_COLORS = ["#006aff", "#8b5cf6", "#f59e0b", "#9aa3ad"];

/** How full the database is, what fills it, and each franchise's and store's pictures and videos. */
export function Storage({ r }: { r: StorageReport }) {
  const pct = (n: number) => Math.min(100, (n / r.limit) * 100);
  const used = pct(r.db);
  const biggest = Math.max(1, ...r.franchises.map((f) => f.bytes));
  // the franchises with files, biggest first; each with its biggest stores
  const withFiles = r.franchises.filter((f) => f.files > 0);
  const shown = withFiles.slice(0, 10);
  const none = r.franchises.length - withFiles.length;
  return (
    <Section title="Storage" sub={`Everything Boardly keeps is in one database: menus, stores, TVs and every uploaded picture and video. The plan holds ${fileSize(r.limit)}.`}>
      <div className="storage-head">
        <b className={used >= 85 ? "bad" : undefined}>{fileSize(r.db)}</b>
        <span className="muted">of {fileSize(r.limit)} used ({used < 1 ? "<1" : Math.round(used)}%) · {fileSize(Math.max(0, r.limit - r.db))} free</span>
      </div>
      <div className="store-meter" role="img" aria-label={`${Math.round(used)}% of the database used`}>
        {r.parts.map((p, i) => <i key={p.label} style={{ width: `${pct(p.bytes)}%`, background: PART_COLORS[i] }} title={`${p.label}: ${fileSize(p.bytes)}`} />)}
      </div>
      <div className="store-legend">
        {r.parts.map((p, i) => <span key={p.label}><i style={{ background: PART_COLORS[i] }} />{p.label} <b>{fileSize(p.bytes)}</b></span>)}
      </div>
      {shown.length > 0 && (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Pictures and videos by franchise and store</th><th className="num">Files</th><th className="num">Room</th><th className="bar-cell" aria-label="Share" /></tr></thead>
          <tbody>
            {shown.map((f) => (
              <Fragment key={f.id}>
                <tr>
                  <td><Link className="rowlink" href={`/admin/orgs/${f.id}/files`}>{f.name}</Link></td>
                  <td className="num">{f.files}</td>
                  <td className="num"><b>{fileSize(f.bytes)}</b></td>
                  <td className="bar-cell"><div className="store-meter"><i style={{ width: `${(f.bytes / biggest) * 100}%`, background: PART_COLORS[0] }} /></div></td>
                </tr>
                {f.stores.some((s) => s.id && s.files > 0) && f.stores.filter((s) => s.files > 0).slice(0, 6).map((s) => (
                  <tr key={`${f.id}:${s.id ?? "all"}`} className="sub">
                    <td>{s.id ? <Link className="link" href={`/admin/locations/${s.id}`}>{s.name}</Link> : <span className="muted">{s.name}</span>}</td>
                    <td className="num">{s.files}</td>
                    <td className="num">{fileSize(s.bytes)}</td>
                    <td className="bar-cell"><div className="store-meter"><i style={{ width: `${(s.bytes / biggest) * 100}%`, background: PART_COLORS[0], opacity: 0.6 }} /></div></td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table></div>
      )}
      {(withFiles.length > shown.length || none > 0) && <p className="muted small">{withFiles.length > shown.length ? `${withFiles.length - shown.length} more franchise${withFiles.length - shown.length === 1 ? "" : "s"} with smaller files. ` : ""}{none > 0 ? `${none} franchise${none === 1 ? " has" : "s have"} no files yet.` : ""}</p>}
      <p className="hint small">A file counts toward the store it was uploaded for, or the only store whose menus show it; the rest are shared by the franchise&apos;s stores. Open a franchise to see, use or delete its files.</p>
    </Section>
  );
}
