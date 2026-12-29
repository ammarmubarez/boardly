import { notFound } from "next/navigation";
import { requireUser, getLocationFor, HttpError } from "@/lib/auth";
import { StoreHead } from "@/components/StoreHead";
import { StorePrices } from "@/components/StorePrices";

/** A store's prices: what its TVs charge, franchise price unless the store sets its own. */
export default async function StorePricesPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  let loc: any;
  try { loc = await getLocationFor(u, id); } catch (e) { if (e instanceof HttpError) notFound(); throw e; }
  return (
    <>
      <StoreHead u={u} loc={loc} on="prices" />
      <StorePrices u={u} loc={loc} />
    </>
  );
}
