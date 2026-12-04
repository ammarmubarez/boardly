import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { aiStatus, usageByMonth, usageThisMonth } from "@/lib/ai-config";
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

  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>AI assistant</span></> : undefined}
        title={org.name}
        sub={`Each ${org.name} store uses its own AI key, so each store's usage is billed to that store`} />
      <FranchiseTabs id={org.id} on="ai" />

      <Section title="Stores" sub={`${withKey} of ${stores.length} stores have their own key. A store's own menus and its Prices tab use only that store's key — a store without one has no assistant.`}>
        {stores.length === 0 ? <p className="muted small">No stores yet.</p> : (
          <div className="price-scroll">
            <table className="tbl">
              <thead><tr><th>Store</th><th>AI key</th><th className="num">Requests this month</th><th className="num">Tokens this month</th><th /></tr></thead>
              <tbody>
                {stores.map((s) => {
                  const m = month[s.id];
                  return (
                    <tr key={s.id}>
                      <td><Link className="row-link" href={`/admin/locations/${s.id}/ai`}><b>{s.name}</b></Link>{s.city && <div className="muted small">{s.city}</div>}</td>
                      <td>{s.provider
                        ? <><StatusPill tone="on">{PROVIDER_NAME[s.provider]}</StatusPill> <span className="muted small">{s.model} · ending {s.key_hint}</span></>
                        : <StatusPill tone="none">No key</StatusPill>}</td>
                      <td className="num">{m ? m.requests.toLocaleString("en-US") : "—"}</td>
                      <td className="num">{m ? `${fmtTokens(m.input)} in · ${fmtTokens(m.output)} out` : "—"}</td>
                      <td className="right"><AiKeyButton orgId={org.id} storeId={s.id} name={s.name} label={s.provider ? "Manage" : "Add key"} primary={!s.provider} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <AiSettings key={org.id} orgId={org.id} name={org.name} heading="Franchise key" initial={await aiStatus({ orgId: org.id })} />
      <Section title="Franchise key usage" sub="Requests for franchise-wide menus and Franchise prices.">
        <UsageByMonth rows={await usageByMonth(org.id, null)} />
      </Section>
    </>
  );
}
