import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listLocations, listMenus, when } from "@/lib/queries";
import { CreateMenuButton } from "@/components/forms";
import { Empty, PageHead } from "@/components/page";
import { SlideView } from "@/components/SlideView";
import { CANVAS_W } from "@/lib/design";

export default async function MenusPage() {
  const u = await requireUser();
  const menus = await listMenus(u);
  const locations = await listLocations(u);
  const orgs = u.role === "platform_admin"
    ? await q<{ id: string; name: string }>("select id, name from organizations order by name")
    : [];
  const showOrg = u.role === "platform_admin";
  const action = (u.role !== "platform_admin" || orgs.length > 0) ? (
    <CreateMenuButton orgs={orgs} canPickOrg={showOrg}
      locations={u.role === "location_manager" ? [] : locations.map((l) => ({ id: l.id, name: l.name, org_id: l.org_id }))} />
  ) : null;

  return (
    <>
      <PageHead title="Menus" sub="Design once, show on any screen. Saved edits reach the TVs within a minute." actions={action} />
      {menus.length === 0 ? (
        <Empty icon="menu" title="No menus yet" text="Start from a café or pizzeria template, or import a design from Canva." action={action} />
      ) : (
        <table className="tbl">
          <thead><tr><th>Menu</th>{showOrg && <th>Franchise</th>}<th>Available at</th><th>Updated</th><th className="right" /></tr></thead>
          <tbody>{menus.map((m) => {
            const first = m.design?.slides?.[0];
            return (
              <tr key={m.id}>
                <td>
                  <Link className="rowlink withthumb" href={`/editor/${m.id}`}>
                    <span className="mthumb">{first && <SlideView slide={first} scale={72 / CANVAS_W} playVideo={false} />}</span>
                    <span>{m.name}<small>{m.design?.slides?.length ?? 0} slide{m.design?.slides?.length === 1 ? "" : "s"}</small></span>
                  </Link>
                </td>
                {showOrg && <td className="muted">{m.org_name}</td>}
                <td>{m.location_name ?? <span className="pill none">All locations</span>}</td>
                <td className="muted">{when(m.updated_at)}</td>
                <td className="right"><Link className="btn secondary sm" href={`/editor/${m.id}`}>Open editor</Link></td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
    </>
  );
}
