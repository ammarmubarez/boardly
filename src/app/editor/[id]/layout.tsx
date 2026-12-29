import { notFound } from "next/navigation";
import { isId } from "@/lib/ids";
import { AppSetup } from "@/components/AppSetup";

/** An address with something that isn't an id in it (a typo, an old link) is a "not found" page, not a server error. */
export default async function IdLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  if (!isId((await params).id)) notFound();
  return <><AppSetup />{children}</>;
}
