import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { aiStatus, usageByMonth } from "@/lib/ai-config";
import { creditFor, dayName } from "@/lib/ai-credits";
import { canManageAi } from "@/lib/ai-access";
import { PROVIDER_NAME } from "@/lib/ai-providers";
import { PageHead, Section } from "@/components/page";
import { StoreTabs } from "@/components/StoreTabs";
import { AiSettings } from "@/components/AiSettings";
import { UsageByMonth } from "@/components/AiUsage";

/**
 * A store's AI: its own key (so its usage is billed to it) and what it has used. Franchise owners and admins set the
 * key; the store's manager sees whether the assistant is on and the store's usage.
 */
export default async function StoreAiPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = (await q1<{ name: string }>("select name from organizations where id = $1", [loc.org_id]))!;
  const target = { orgId: loc.org_id as string, storeId: loc.id as string };
  const status = await aiStatus(target);
  const usage = await usageByMonth(loc.org_id, loc.id);
  const manage = canManageAi(u, loc.org_id);
  const own = status.own;
  const credit = !own && status.server ? await creditFor(loc.org_id, loc.id) : null;

  return (
    <>
      <PageHead
        crumb={<>
          {u.role === "platform_admin" && <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          {u.role === "org_owner" && <><Link href={`/admin/orgs/${loc.org_id}`}>{org.name}</Link><i>/</i></>}
          <Link href={`/admin/locations/${loc.id}`}>{loc.name}</Link><i>/</i><span>AI</span>
        </>}
        title={loc.name}
        sub={[org.name, [loc.address, loc.city, loc.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      />
      <StoreTabs id={loc.id} on="ai" />

      {manage ? (
        <AiSettings key={loc.id} orgId={loc.org_id} storeId={loc.id} name={loc.name} heading={`${loc.name}'s AI key`} initial={status} />
      ) : (
        <Section title="AI assistant" sub="Designs and edits your store's menus and changes its prices when you ask.">
          <p className="ai-state">
            {own?.readable
              ? <>On. {loc.name} uses <b>{PROVIDER_NAME[own.provider]}</b> · {own.model} with its own key ending <b>{own.keyHint}</b>.
                  Ask it in the menu editor&apos;s <b>AI</b> tab or on the <Link className="link" href={`/admin/locations/${loc.id}/prices`}>Prices</Link> tab.</>
              : status.server
                ? <>On. {loc.name} uses <b>Boardly AI</b>, included with its screens each month.
                    Ask it in the menu editor&apos;s <b>AI</b> tab or on the <Link className="link" href={`/admin/locations/${loc.id}/prices`}>Prices</Link> tab.</>
                : <>Not set up yet. Each store uses its own AI key, so its usage is billed to that store. Ask your franchise owner to add {loc.name}&apos;s key.</>}
          </p>
        </Section>
      )}
      {!own && credit && (
        <Section title="Boardly AI this month" sub={`Included with ${loc.name}'s ${credit.units} screen${credit.units === 1 ? "" : "s"}. It resets on ${dayName(credit.resetsOn)} and doesn't carry over.`}>
          <div className="credit-cell" style={{ maxWidth: 420 }}>
            <div className="ai-credit-bar"><i style={{ width: `${credit.pct}%` }} /></div>
            <span className={credit.left <= 0 ? "bad-text" : "muted"}>{credit.left <= 0 ? "Used up for this month" : `${credit.pct}% used`}{u.role === "platform_admin" ? ` · $${credit.used.toFixed(2)} of $${credit.allowance.toFixed(2)}` : ""}</span>
          </div>
        </Section>
      )}

      <Section title="Usage" sub={`Every request ${loc.name}'s assistant made. For its own key, the exact cost is on the provider's billing page; these numbers are there to check it against.`}>
        <UsageByMonth rows={usage} />
      </Section>
    </>
  );
}
