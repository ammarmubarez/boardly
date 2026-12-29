import Link from "next/link";
import { PageHead } from "./page";

/** The top of a franchise's settings: General | TV alerts & updates | AI assistant. Its stores, menus, files and history are in the sidebar. */
export function FranchiseHead({ org, on, sub, actions }: { org: { id: string; name: string }; on: "general" | "tv" | "ai"; sub?: React.ReactNode; actions?: React.ReactNode }) {
  const tabs = [
    { key: "general", label: "General", href: `/admin/orgs/${org.id}` },
    { key: "tv", label: "TV alerts & updates", href: `/admin/orgs/${org.id}/tv` },
    { key: "ai", label: "AI assistant", href: `/admin/orgs/${org.id}/ai` },
  ];
  return (
    <>
      <PageHead title="Settings" sub={sub ?? org.name} actions={actions} />
      <nav className="tabs" aria-label="Settings">
        {tabs.map((t) => <Link key={t.key} href={t.href} className={`tab${t.key === on ? " on" : ""}`} aria-current={t.key === on ? "page" : undefined}>{t.label}</Link>)}
      </nav>
    </>
  );
}
