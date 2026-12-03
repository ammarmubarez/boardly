import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { aiStatus } from "@/lib/ai-config";
import { canManageAi } from "@/lib/ai-access";
import { PageHead, Empty } from "@/components/page";
import { OrgPicker } from "@/components/PriceBoard";
import { AiSettings } from "@/components/AiSettings";

/** AI assistant settings: each franchise brings its own Claude, OpenAI or Gemini key. */
export default async function AiPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") notFound();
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
  return (
    <>
      <PageHead title="AI assistant" sub={org ? `Which AI ${org.name} uses to design menus and change prices` : undefined} actions={orgs.length > 5 ? switcher : undefined} />
      {orgs.length <= 5 && switcher}
      {!org ? <Empty title="No franchise yet" text="Create a franchise first." icon="org" />
        : <AiSettings key={org.id} orgId={org.id} orgName={org.name} initial={await aiStatus(org.id)} />}
    </>
  );
}
