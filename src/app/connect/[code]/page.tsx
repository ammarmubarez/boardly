import type { Metadata } from "next";
import { locationScope, requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { ConnectTv, type ConnectStore } from "./ConnectTv";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Connect a TV · Boardly" };

/** Where the QR code on a new TV leads: signed in on a phone, choose the store and which TV it is. No code to type. */
export default async function ConnectPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  const u = await requireUser({ next: `/connect/${code}` });
  const { where, params: who } = locationScope(u, "l");
  const [waiting, stores, screens, menus] = await Promise.all([
    q1("select 1 from pairing_requests where code = $1 and expires_at > now()", [code]),
    q<Omit<ConnectStore, "tvs" | "menus"> & { org_id: string }>(
      `select l.id, l.org_id, l.name, concat_ws(', ', nullif(l.address, ''), nullif(l.city, '')) as place, o.name as org
         from locations l join organizations o on o.id = l.org_id where ${where} order by o.name, l.name`, who),
    q<{ id: string; location_id: string; name: string; claimed: boolean }>(
      `select s.id, s.location_id, s.name, s.token_hash is not null as claimed from screens s join locations l on l.id = s.location_id
        where ${where} order by s.name`, who),
    q<{ id: string; org_id: string; location_id: string | null; name: string }>(
      `select id, org_id, location_id, name from menus ${u.role === "platform_admin" ? "" : "where org_id = $1"} order by name`, u.role === "platform_admin" ? [] : [u.org_id]),
  ]);
  return (
    <ConnectTv code={code} waiting={!!waiting} brands={u.role === "platform_admin"} me={u.id}
      stores={stores.map(({ org_id, ...s }) => ({
        ...s, tvs: screens.filter((t) => t.location_id === s.id).map(({ id, name, claimed }) => ({ id, name, claimed })),
        menus: menus.filter((m) => m.org_id === org_id && (!m.location_id || m.location_id === s.id)).map(({ id, name }) => ({ id, name })),
      }))} />
  );
}
