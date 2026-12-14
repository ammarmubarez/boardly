import Link from "next/link";
import { notFound } from "next/navigation";
import { managesFiles, requireUser } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { menusFor } from "@/lib/queries";
import { listFiles } from "@/lib/files";
import { fileSize } from "@/lib/media";
import { PageHead, Tile, Tiles } from "@/components/page";
import { FranchiseTabs } from "@/components/FranchiseTabs";
import { FilesManager } from "@/components/Files";

/**
 * A franchise's Files tab: the pictures and videos it uploaded (from the editor, a new slideshow menu or here),
 * which menus show each one, and the room they take. From here they're previewed, deleted or used in a menu.
 * A store manager the owners let manage files gets this page too (without the franchise's other tabs); the menus
 * they can add files to, or make, are their own store's.
 */
export default async function FranchiseFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (u.role !== "platform_admin" && (u.org_id !== id || !managesFiles(u))) notFound();
  const mgr = u.role === "location_manager" ? u.location_id : null;
  const org = await q1<{ id: string; name: string }>("select id, name from organizations where id = $1", [id]);
  if (!org) notFound();
  const [files, allStores, allMenus] = await Promise.all([
    listFiles(id),
    q<{ id: string; name: string }>("select id, name from locations where org_id = $1 order by name", [id]),
    menusFor(id),
  ]);
  const stores = allStores; // names for the Store column
  const menus = mgr ? allMenus.filter((m) => m.location_id === mgr) : allMenus;
  const total = files.reduce((t, f) => t + Number(f.size), 0);
  const videos = files.filter((f) => f.mime.startsWith("video/"));

  return (
    <>
      <PageHead
        crumb={u.role === "platform_admin" ? <><Link href="/admin">Home</Link><i>/</i><Link href={`/admin/orgs/${org.id}`}>{org.name}</Link><i>/</i><span>Files</span></> : undefined}
        title={org.name}
        sub="Every picture and video uploaded for your menus. Drop files anywhere on this page to upload them." />
      {!mgr && <FranchiseTabs id={org.id} on="files" />}
      <Tiles>
        <Tile label="Files" value={files.length} />
        <Tile label="Videos" value={videos.length} note={videos.length ? fileSize(videos.reduce((t, f) => t + Number(f.size), 0)) : undefined} />
        <Tile label="Room used" value={fileSize(total)} />
        <Tile label="Not on a menu" value={files.filter((f) => f.usedOn.length === 0).length} />
      </Tiles>
      <FilesManager orgId={org.id} files={files} stores={stores}
        menus={menus.map((m) => ({ id: m.id, name: m.name, location_name: m.location_name ?? null }))} canDelete ownStore={mgr} />
    </>
  );
}
