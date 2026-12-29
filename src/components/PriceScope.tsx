"use client";
import { useRouter } from "next/navigation";

/** Whose prices: every store's, or one store's. */
export function PriceScope({ stores, current }: { stores: { id: string; name: string }[]; current: string }) {
  const router = useRouter();
  return (
    <select className="org-pick" value={current} aria-label="Prices for" onChange={(e) => router.push(e.target.value ? `/admin/prices?store=${e.target.value}` : "/admin/prices")}>
      <option value="">Every store</option>
      {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
}
