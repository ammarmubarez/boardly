import { notFound } from "next/navigation";
import { isId } from "@/lib/ids";
import { getUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { InOrg } from "@/components/OrgSwitch";

/** An address with something that isn't an id in it (a typo, an old link) is a "not found" page, not a server error. */
export default async function IdLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  const org = (await getUser())?.role === "platform_admin" ? (await q1<{ org_id: string }>("select org_id from locations where id = $1", [id]))?.org_id : null;
  return <>{org && <InOrg id={org} />}{children}</>;
}
