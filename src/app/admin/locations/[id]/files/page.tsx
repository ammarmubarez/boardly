import { notFound } from "next/navigation";
import { getLocationFor, HttpError, managesFiles, requireUser } from "@/lib/auth";
import { menusFor } from "@/lib/queries";
import { storeFiles } from "@/lib/files";
import { FilesManager } from "@/components/Files";
import { StoreHead } from "@/components/StoreHead";

/**
 * A store's pictures and videos: on the menus it can show, or uploaded for it and not used yet. They're previewed,
 * deleted or used in a menu from here. A store manager gets this page once the owners let them manage files.
 */
export default async function StoreFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (!managesFiles(u)) notFound();
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  const [files, menus] = await Promise.all([storeFiles(loc.org_id, loc.id), menusFor(loc.org_id, loc.id)]);
  const manager = u.role === "location_manager";
  return (
    <>
      <StoreHead u={u} loc={loc} on="files" />
      <FilesManager orgId={loc.org_id} store={{ id: loc.id, name: loc.name }} files={files} manager={manager}
        menus={menus.filter((m) => !manager || m.location_id).map((m) => ({ id: m.id, name: m.name, shared: !m.location_id }))} />
    </>
  );
}
