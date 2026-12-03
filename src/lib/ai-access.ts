import { HttpError, type User } from "./auth";

export const NO_AI = "The AI assistant isn't switched on for this franchise yet. A franchise owner can add an AI key under AI assistant in the sidebar.";

/** Franchise owners manage their own franchise's AI key; platform admins any franchise's. Store managers can't. */
export const canManageAi = (u: User, orgId: string) => u.role === "platform_admin" || (u.role === "org_owner" && u.org_id === orgId);

export function assertCanManageAi(u: User, orgId: string) {
  if (!orgId || !canManageAi(u, orgId)) throw new HttpError(403, "Only the franchise owner can change its AI settings.");
}
