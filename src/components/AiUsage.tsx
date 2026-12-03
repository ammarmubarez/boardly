import type { UsageRow } from "@/lib/ai-config";
import { PROVIDER_NAME, type Provider } from "@/lib/ai-providers";

/** 1234 -> "1,234"; 2_400_000 -> "2.4M" */
export function fmtTokens(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  return Math.round(n).toLocaleString("en-US");
}

const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Month-by-month usage of one key: what to check the provider's bill against. */
export function UsageByMonth({ rows }: { rows: (UsageRow & { month: string; provider: string; model: string; key_hint: string })[] }) {
  if (!rows.length) return <p className="muted small">No requests yet.</p>;
  return (
    <div className="price-scroll">
      <table className="tbl">
        <thead><tr><th>Month</th><th>Key</th><th className="num">Requests</th><th className="num">Input tokens</th><th className="num">Output tokens</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{monthName(r.month)}</td>
              <td className="muted">{PROVIDER_NAME[r.provider as Provider] ?? r.provider} · {r.model}{r.key_hint ? ` · ending ${r.key_hint}` : ""}</td>
              <td className="num">{r.requests.toLocaleString("en-US")}</td>
              <td className="num">{fmtTokens(r.input)}</td>
              <td className="num">{fmtTokens(r.output)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
