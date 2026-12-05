import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { aiStatus, serverAi, usageByMonth, usageThisMonth } from "@/lib/ai-config";
import { creditFor, creditPerScreen, type Credit } from "@/lib/ai-credits";
import { AiExtraButton } from "@/components/AiExtra";
import { canManageAi } from "@/lib/ai-access";
import { PROVIDER_NAME, type Provider } from "@/lib/ai-providers";
import { PageHead, Section, StatusPill } from "@/components/page";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { AiSettings } from "@/components/AiSettings";
import { AiKeyButton } from "@/components/AiKeyButton";
import { UsageByMonth, fmtTokens } from "@/components/AiUsage";

/**
 * A franchise's AI assistant tab: every store brings its own Claude, OpenAI or Gemini key so its usage is billed to
 * it, and the franchise has one for franchise-wide work. Each store's key is added or changed right here.
 */
export default async function FranchiseAiPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (!canManageAi(u, id)) notFound();
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [id]);
  if (!org) notFound();

  const stores = await q<{ id: string; name: string; city: string; provider: Provider | null; model: string | null; key_hint: string | null }>(
    `select l.id, l.name, l.city, s.provider, s.model, s.key_hint
       from locations l left join store_ai_settings s on s.location_id = l.id
      where l.org_id = $1 order by l.name`, [org.id]);
  const month = await usageThisMonth(org.id);
  const withKey = stores.filter((s) => s.provider).length;
  // Boardly's own AI for stores without a key: this month's credits (dollars only for the platform admin)
  const boardly = serverAi();
  const admin = u.role === "platform_admin";
  const credits = new Map<string, Credit>(boardly ? await Promise.all(stores.map(async (s) => [s.id, await creditFor(org.id, s.id)] as const)) : []);
  const franchiseKey = (await aiStatus({ orgId: org.id })).own;
  const pool = boardly && !franchiseKey ? await creditFor(org.id, null) : null;
  const dollars = (n: number) => "$" + n.toFixed(2);
  const creditCell = (c: Credit | undefined, own: boolean) => own ? <span className="muted small">Own key (no limit)</span>
    : !c ? <span className="muted small">—</span>
    : <div className="credit-cell">
        <div className="ai-credit-bar"><i style={{ width: `${c.pct}%` }} /></div>
        <span className={c.left <= 0 ? "bad-text" : "muted"}>{c.left <= 0 ? "Used up" : `${c.pct}% used`}{admin ? ` · ${dollars(c.used)} of ${dollars(c.allowance)}` : ""}</span>
      </div>;

  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>AI assistant</span></> : undefined}
        title={org.name}
        sub={boardly
          ? `Each ${org.name} store uses Boardly AI, included with its screens each month, or its own AI key with no limit`
          : `Each ${org.name} store uses its own AI key, so each store's usage is billed to that store`} />
      <FranchiseTabs id={org.id} on="ai" />

      <Section title="Stores" sub={boardly
        ? `${withKey} of ${stores.length} stores have their own key. A store without one uses Boardly AI, included with its screens each month${admin ? ` (${dollars(creditPerScreen())} a screen)` : ""}; it resets on the 1st.`
        : `${withKey} of ${stores.length} stores have their own key. A store's own menus and its Prices tab use only that store's key — a store without one has no assistant.`}>
        {stores.length === 0 ? <p className="muted small">No stores yet.</p> : (
          <div className="price-scroll">
            <table className="tbl">
              <thead><tr><th>Store</th><th>AI key</th>{boardly && <th>Boardly AI this month</th>}<th className="num">Requests this month</th><th className="num">Tokens this month</th><th /></tr></thead>
              <tbody>
                {stores.map((s) => {
                  const m = month[s.id];
                  return (
                    <tr key={s.id}>
                      <td><Link className="row-link" href={`/admin/locations/${s.id}/ai`}><b>{s.name}</b></Link>{s.city && <div className="muted small">{s.city}</div>}</td>
                      <td>{s.provider
                        ? <><StatusPill tone="on">{PROVIDER_NAME[s.provider]}</StatusPill> <span className="muted small">{s.model} · ending {s.key_hint}</span></>
                        : <StatusPill tone={boardly ? "on" : "none"}>{boardly ? "Boardly AI" : "No key"}</StatusPill>}</td>
                      {boardly && <td>{creditCell(credits.get(s.id), !!s.provider)}</td>}
                      <td className="num">{m ? m.requests.toLocaleString("en-US") : "—"}</td>
                      <td className="num">{m ? `${fmtTokens(m.input)} in · ${fmtTokens(m.output)} out` : "—"}</td>
                      <td className="right">
                        {admin && boardly && !s.provider && <><AiExtraButton orgId={org.id} storeId={s.id} name={s.name} monthly={credits.get(s.id)?.extraMonthly ?? 0} thisMonth={credits.get(s.id)?.extraThisMonth ?? 0} />{" "}</>}
                        <AiKeyButton orgId={org.id} storeId={s.id} name={s.name} label={s.provider ? "Manage" : "Add key"} primary={!s.provider && !boardly} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <AiSettings key={org.id} orgId={org.id} name={org.name} heading="Franchise key" initial={await aiStatus({ orgId: org.id })} />
      {pool && (
        <Section title="Franchise-wide Boardly AI" sub="Franchise menus and Franchise prices have their own allowance, included for each store. It resets on the 1st."
          aside={admin ? <AiExtraButton orgId={org.id} storeId={null} name={`${org.name} (franchise-wide)`} monthly={pool.extraMonthly} thisMonth={pool.extraThisMonth} /> : undefined}>
          <div style={{ maxWidth: 360 }}>{creditCell(pool, false)}</div>
        </Section>
      )}
      <Section title="Franchise key usage" sub="Requests for franchise-wide menus and Franchise prices.">
        <UsageByMonth rows={await usageByMonth(org.id, null)} />
      </Section>
    </>
  );
}
