import { avatarColor, initialsOf } from "@/lib/avatars";

/** A person's initials in their colour (round, like Square's account badge). */
export function Avatar({ id, name, email, color, size = 32 }: { id: string; name: string; email: string; color?: string | null; size?: number }) {
  const c = avatarColor(id, color);
  return (
    <span className="avatar" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: c.bg, color: c.fg }}>
      {initialsOf(name, email)}
    </span>
  );
}
