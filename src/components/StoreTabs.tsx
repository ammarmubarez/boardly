import Link from "next/link";

/** Overview | Menus | Prices | AI | History tabs under a store's page head. */
export function StoreTabs({ id, on }: { id: string; on: "overview" | "menus" | "prices" | "ai" | "history" }) {
  const tabs = [
    { key: "overview", label: "Overview", href: `/admin/locations/${id}` },
    { key: "menus", label: "Menus", href: `/admin/locations/${id}/menus` },
    { key: "prices", label: "Prices", href: `/admin/locations/${id}/prices` },
    { key: "ai", label: "AI", href: `/admin/locations/${id}/ai` },
    { key: "history", label: "History", href: `/admin/locations/${id}/history` },
  ];
  return (
    <nav className="tabs" aria-label="Store">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={`tab${t.key === on ? " on" : ""}`} aria-current={t.key === on ? "page" : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}
