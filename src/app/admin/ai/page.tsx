import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { q1 } from "@/lib/db";

/** Old address of the AI page: AI keys now live on each franchise's AI assistant tab (and each store's AI tab). */
export default async function AiPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const u = await requireUser();
  if (u.role === "location_manager") redirect(`/admin/locations/${u.location_id}/ai`);
  if (u.role === "org_owner") redirect(`/admin/orgs/${u.org_id}/ai`);
  const org = (await searchParams).org;
  const first = org ? { id: org } : await q1<{ id: string }>("select id from organizations order by name limit 1");
  redirect(first ? `/admin/orgs/${first.id}/ai` : "/admin");
}
