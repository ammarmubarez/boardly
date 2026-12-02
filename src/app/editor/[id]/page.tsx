import { notFound } from "next/navigation";
import { requireUser, getMenuFor, HttpError } from "@/lib/auth";
import { q1 } from "@/lib/db";
import MenuEditor from "./MenuEditor";

export const dynamic = "force-dynamic";

export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let menu: any;
  try { menu = await getMenuFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const org = await q1<{ name: string }>("select name from organizations where id = $1", [menu.org_id]);
  const loc = menu.location_id ? await q1<{ name: string }>("select name from locations where id = $1", [menu.location_id]) : null;
  return (
    <MenuEditor
      menu={{ id: menu.id, name: menu.name, version: menu.version, design: menu.design, orgId: menu.org_id }}
      scopeLabel={loc ? `${org?.name} · ${loc.name} only` : `${org?.name} · all locations`}
    />
  );
}
