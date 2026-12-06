import { redirect } from "next/navigation";

/** The point of sale moved to each store (Store → Point of sale); old links land on the franchise. */
export default async function FranchisePosMoved({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/orgs/${(await params).id}`);
}
