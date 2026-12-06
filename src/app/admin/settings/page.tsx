import { requireUser } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { avatarColor } from "@/lib/avatars";
import { PageHead } from "@/components/page";
import { SettingsView } from "./SettingsView";

/** Your own profile & settings: name and badge colour, sign-in email and password, other devices, light / dark. */
export default async function SettingsPage() {
  const u = await requireUser();
  const role = { platform_admin: "Platform admin", org_owner: "Franchise owner", location_manager: "Store manager" }[u.role];
  const scope = u.role === "platform_admin" ? "Every franchise and store"
    : u.role === "org_owner" ? (await q1<{ name: string }>("select name from organizations where id = $1", [u.org_id]))?.name ?? ""
    : (await q1<{ name: string }>("select name from locations where id = $1", [u.location_id]))?.name ?? "";
  const prefs = await q1<{ alert_emails: boolean }>("select alert_emails from users where id = $1", [u.id]);
  const sessions = await q1<{ n: number }>("select count(*)::int as n from sessions where user_id = $1 and expires_at > now()", [u.id]);
  return (
    <>
      <PageHead title="Profile & settings" sub="How you sign in, and how Boardly looks for you." />
      <SettingsView me={{ id: u.id, name: u.name, email: u.email, role, scope, color: avatarColor(u.id, u.avatar_color).key, chosenColor: u.avatar_color, theme: u.theme, appearance: u.appearance }}
        otherDevices={Math.max(0, (sessions?.n ?? 1) - 1)}
        alertEmails={u.role === "platform_admin" ? null : prefs?.alert_emails ?? true} />
    </>
  );
}
