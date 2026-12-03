import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { aiStatus, usageByMonth, usageThisMonth } from "@/lib/ai-config";
import { canManageAi } from "@/lib/ai-access";
import { PROVIDER_NAME, type Provider } from "@/lib/ai-providers";
import { PageHead, Empty, Section, StatusPill } from "@/components/page";
import { OrgPicker } from "@/components/PriceBoard";
import { AiSettings } from "@/components/AiSettings";
import { UsageByMonth, fmtTokens } from "@/components/AiUsage";

/**
 * AI assistant: every store brings its own Claude, OpenAI or Gemini key so its usage is billed to it, and the
 * franchise has one for franchise-wide work. This page lists each store's key and this month's usage.
 */
export default async function AiPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/ai`);
  const orgs = u.role === "platform_admin"
    ? await q<{ id: string; name: string }>("select id, name from organizations order by name")
    : await q<{ id: string; name: string }>("select id, name from organizations where id = $1", [u.org_id]);
  const orgId = u.role === "platform_admin" ? ((await searchParams).org || orgs[0]?.id) : u.org_id;
  const org = orgId ? await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [orgId]) : null;
  if (org && !canManageAi(u, org.id)) notFound();

  const switcher = u.role === "platform_admin" && orgs.length > 1 && (orgs.length <= 5 ? (
    <nav className="tabs" aria-label="Franchise">
      {orgs.map((o) => <Link key={o.id} href={`/admin/ai?org=${o.id}`} className={`tab${o.id === orgId ? " on" : ""}`} aria-current={o.id === orgId ? "page" : undefined}>{o.name}</Link>)}
    </nav>
  ) : <OrgPicker orgs={orgs} current={orgId!} path="/admin/ai" />);

  const stores = org ? await q<{ id: string; name: string; city: string; provider: Provider | null; model: string | null; key_hint: string | null }>(
    `select l.id, l.name, l.city, s.provider, s.model, s.key_hint
       from locations l left join store_ai_settings s on s.location_id = l.id
      where l.org_id = $1 order by l.name`, [org.id]) : [];
  const month = org ? await usageThisMonth(org.id) : {};
  const withKey = stores.filter((s) => s.provider).length;

  return (
    <>
      <PageHead title="AI assistant"
        sub={org ? `Each ${org.name} store uses its own AI key, so each store's usage is billed to that store` : undefined}
        actions={orgs.length > 5 ? switcher : undefined} />
      {orgs.length <= 5 && switcher}
      {!org ? <Empty title="No franchise yet" text="Create a franchise first." icon="org" /> : (
        <>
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
                          <td className="num"><Link className="link" href={`/admin/locations/${s.id}/ai`}>{s.provider ? "Manage" : "Add key"}</Link></td>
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
      )}
    </>
  );
}
