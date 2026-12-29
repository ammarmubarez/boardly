import { toStoreTab } from "@/lib/to-store";
/** Prices are on each store's page. */
export default async function PricesPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) { return toStoreTab("prices", (await searchParams).store); }
