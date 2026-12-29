import { notFound } from "next/navigation";
import { isId } from "@/lib/ids";
import { getUser } from "@/lib/auth";
import { InOrg } from "@/components/OrgSwitch";

/** An address with something that isn't an id in it (a typo, an old link) is a "not found" page, not a server error. */
export default async function IdLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  return <>{(await getUser())?.role === "platform_admin" && <InOrg id={id} />}{children}</>;
}
