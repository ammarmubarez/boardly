import { requireUser } from "@/lib/auth";
import { PasswordForm } from "./PasswordForm";

export const dynamic = "force-dynamic";

/** Choose your own password: required after signing in with a temporary one, and open to everyone any time. */
export default async function PasswordPage() {
  const u = await requireUser({ allowTemporaryPassword: true });
  return <PasswordForm email={u.email} temporary={u.must_change_password} />;
}
