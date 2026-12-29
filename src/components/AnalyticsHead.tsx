import Link from "next/link";
import { PageHead } from "./page";

const TABS = [["stores", "Stores & TVs", "/admin/analytics"], ["render", "Render", "/admin/analytics/render"], ["supabase", "Supabase", "/admin/analytics/supabase"], ["ai", "AI", "/admin/analytics/ai"]] as const;
const SUB = {
  stores: "How every store and TV is doing.",
  render: "The server Boardly runs on: what it sends, how hard it works, and its deploys.",
  supabase: "The database that holds every menu, store, picture and video.",
  ai: "What the menu assistant is used for, and what it costs.",
};

/** The top of the Analytics pages, which only the Boardly team sees. */
export function AnalyticsHead({ on, actions }: { on: (typeof TABS)[number][0]; actions?: React.ReactNode }) {
  return (
    <>
      <PageHead title="Analytics" sub={SUB[on]} actions={actions} />
      <nav className="tabs" aria-label="Analytics">
        {TABS.map(([k, label, href]) => <Link key={k} href={href} className={`tab${k === on ? " on" : ""}`} aria-current={k === on ? "page" : undefined}>{label}</Link>)}
      </nav>
    </>
  );
}
