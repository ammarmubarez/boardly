import { notFound } from "next/navigation";
import { managesFiles, requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { menusFor } from "@/lib/queries";
import { listFiles } from "@/lib/files";
import { fileSize } from "@/lib/media";
import { PageHead } from "@/components/page";
import { FilesManager } from "@/components/Files";

/**
 * A franchise's Files page: the pictures and videos it uploaded (from the editor, a new slideshow menu or here),
 * where each one is used, and the room they take. From here they're previewed, deleted or used in a menu.
 * A store manager the owners let manage files gets this page too; the menus
 * they can add files to, or make, are their own store's.
 */
export default async function FranchiseFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role !== "platform_admin" && (u.org_id !== id || !managesFiles(u))) notFound();
  const mgr = u.role === "location_manager" ? u.location_id : null;
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [id]);
  if (!org) notFound();
  const [files, stores, allMenus] = await Promise.all([
    listFiles(id),
    q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [id]),
    menusFor(id),
  ]);
  const menus = mgr ? allMenus.filter((m) => m.location_id === mgr) : allMenus;
  const total = files.reduce((t, f) => t + Number(f.size), 0);

  return (
    <>
      <PageHead title="Files" sub={`Pictures and videos for your menus. Drop files anywhere on this page to upload them.${files.length ? ` ${files.length} so far, ${fileSize(total)}.` : ""}`} />
      <FilesManager orgId={org.id} files={files} stores={stores}
        menus={menus.map((m) => ({ id: m.id, name: m.name, location_name: m.location_name ?? null }))} canDelete ownStore={mgr} />
    </>
  );
}
