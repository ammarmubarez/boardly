import Link from "next/link";

/**
 * Stores & TVs | TVs (alerts and updates) | AI assistant | History tabs under a franchise's page head. (Each store
 * connects its own point of sale: Store → Point of sale.)
 */
export function FranchiseTabs({ id, on }: { id: string; on: "overview" | "tv" | "ai" | "history" }) {
  const tabs = [
    { key: "overview", label: "Stores & TVs", href: `/admin/orgs/${id}` },
    { key: "tv", label: "TVs", href: `/admin/orgs/${id}/tv` },
    { key: "ai", label: "AI assistant", href: `/admin/orgs/${id}/ai` },
    { key: "history", label: "History", href: `/admin/orgs/${id}/history` },
  ];
  return (
    <nav className="tabs" aria-label="Franchise">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={`tab${t.key === on ? " on" : ""}`} aria-current={t.key === on ? "page" : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}
