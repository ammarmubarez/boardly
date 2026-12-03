import Link from "next/link";
import { when, type MenuListRow } from "@/lib/queries";
import { CANVAS_W } from "@/lib/design";
import { SlideView } from "./SlideView";
import { MenuRowActions } from "./forms";
import { Empty } from "./page";

/** Menus of one franchise or one store. `from` is where the editor's back button returns to. */
export function MenusTable({ rows, from, canDelete, showWhere = true, emptyAction }: {
  rows: MenuListRow[]; from: string; canDelete: (m: MenuListRow) => boolean; showWhere?: boolean; emptyAction?: React.ReactNode;
}) {
  if (rows.length === 0) {
    return <Empty icon="menu" title="No menus yet" text="Start from a café or pizzeria template, or import pages designed in Canva." action={emptyAction} />;
  }
  return (
    <table className="tbl">
      <thead><tr><th>Menu</th>{showWhere && <th>Available at</th>}<th>On screens</th><th>Updated</th><th className="right" /></tr></thead>
      <tbody>{rows.map((m) => {
        const href = `/editor/${m.id}?from=${encodeURIComponent(from)}`;
        const first = m.design?.slides?.[0];
        const n = m.design?.slides?.length ?? 0;
        return (
          <tr key={m.id}>
            <td>
              <Link className="rowlink withthumb" href={href}>
                <span className="mthumb">{first && <SlideView slide={first} scale={72 / CANVAS_W} playVideo={false} />}</span>
                <span>{m.name}<small>{n} slide{n === 1 ? "" : "s"}</small></span>
              </Link>
            </td>
            {showWhere && <td>{m.location_name ?? <span className="pill none">All stores</span>}</td>}
            <td className="muted">{m.screens === 0 ? "—" : `${m.screens} screen${m.screens === 1 ? "" : "s"}`}</td>
            <td className="muted">{when(m.updated_at)}</td>
            <td className="right">
              <Link className="btn secondary sm" href={href}>Open editor</Link>{" "}
              <MenuRowActions menu={m} href={href} canDelete={canDelete(m)} />
            </td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}
