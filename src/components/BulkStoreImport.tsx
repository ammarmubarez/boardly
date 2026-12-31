"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Modal } from "./ui";

interface ParsedRow {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  timezone: string;
  screenNames: string[];
}

function parseCsv(text: string): ParsedRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (line: string) => line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const first = split(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = first.includes("name") || first.includes("store") || first.includes("city");
  const rows = hasHeader ? lines.slice(1) : lines;
  return rows.map((line) => {
    const cols = split(line);
    const get = (idx: number, key: string) => {
      if (hasHeader) {
        const i = first.findIndex((h) => h === key || h.includes(key));
        return i >= 0 ? (cols[i] ?? "") : "";
      }
      return cols[idx] ?? "";
    };
    const screensRaw = get(7, "screen");
    return {
      name: get(0, "name") || get(0, "store"),
      address: get(1, "address"),
      city: get(2, "city"),
      state: get(3, "state"),
      zip: get(4, "zip"),
      phone: get(5, "phone"),
      timezone: get(6, "timezone") || "America/New_York",
      screenNames: screensRaw ? screensRaw.split(";").map((s) => s.trim()).filter(Boolean) : [],
    };
  }).filter((r) => r.name);
}

/** Bulk Store Onboarding via CSV (#20). */
export function BulkStoreImport({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("name,address,city,state,zip,phone,timezone,screens\nAstoria — Steinway,25-77 Steinway St,Astoria,NY,11103,(718) 555-0101,America/New_York,TV 1 - Drinks;TV 2 - Food");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ name: string; enroll_code: string }[] | null>(null);

  const parsed = parseCsv(csv);

  async function submit() {
    if (!parsed.length) return;
    setBusy(true); setError("");
    try {
      const res = await api<{ created: { name: string; enroll_code: string }[] }>("POST", `/api/orgs/${orgId}/stores/bulk`, { stores: parsed });
      setDone(res.created);
      router.refresh();
    } catch (e: any) {
      setError(e.message || "Bulk import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn secondary sm" onClick={() => { setOpen(true); setDone(null); setError(""); }}>
        Bulk import CSV
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Bulk store onboarding (CSV)"
        width={620}
        footer={
          <>
            <button type="button" className="btn secondary" onClick={() => setOpen(false)}>Close</button>
            <span className="sp" />
            {!done && (
              <button type="button" className="btn primary" disabled={busy || !parsed.length} onClick={submit}>
                {busy ? "Creating…" : `Create ${parsed.length} store${parsed.length === 1 ? "" : "s"}`}
              </button>
            )}
          </>
        }
      >
        {done ? (
          <div>
            <p style={{ marginTop: 0 }}>Created <strong>{done.length}</strong> stores with unique 8-digit TV enroll codes:</p>
            <div style={{ display: "grid", gap: 6, maxHeight: 260, overflowY: "auto" }}>
              {done.map((s) => (
                <div key={s.enroll_code} style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, fontSize: 13 }}>
                  <span>{s.name}</span>
                  <code>{s.enroll_code}</code>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            <p className="muted small" style={{ margin: 0 }}>
              Paste CSV rows or upload a <code>.csv</code> file. Columns: <code>name, address, city, state, zip, phone, timezone, screens</code> (separate multiple TV names with <code>;</code>).
            </p>
            <input type="file" accept=".csv,text/csv" onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) f.text().then(setCsv);
            }} />
            <textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} style={{ width: "100%", fontFamily: "monospace", fontSize: 12, padding: 8, borderRadius: 8, border: "1px solid var(--line)" }} />
            <div className="muted small">Ready to import: <strong>{parsed.length}</strong> store{parsed.length === 1 ? "" : "s"}</div>
            {error && <div className="err" role="alert">{error}</div>}
          </div>
        )}
      </Modal>
    </>
  );
}
