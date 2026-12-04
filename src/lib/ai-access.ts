import { HttpError, type User } from "./auth";
import { q1 } from "./db";
import type { AiTarget } from "./ai-config";

/** Why there's no assistant: a store without its own key, or a franchise without one (and no server default). */
export function noAi(storeName?: string | null) {
  return storeName
    ? `The AI assistant isn't set up for ${storeName} yet. Each store uses its own AI key, so its usage is billed to that store — the franchise owner adds it on the franchise's AI assistant tab.`
    : "The AI assistant isn't switched on for this franchise yet. A franchise owner can add an AI key on the franchise's AI assistant tab.";
}

/** Franchise owners manage their franchise's and its stores' AI keys; platform admins any. Store managers can't. */
export const canManageAi = (u: User, orgId: string) => u.role === "platform_admin" || (u.role === "org_owner" && u.org_id === orgId);

/** Checks the user may manage this key, and that the store (if any) belongs to the franchise. */
export async function assertCanManageAi(u: User, t: AiTarget) {
  if (!t.orgId || !canManageAi(u, t.orgId)) throw new HttpError(403, "Only the franchise owner can change AI keys.");
  if (t.storeId && !(await q1("select 1 from locations where id = $1 and org_id = $2", [t.storeId, t.orgId]))) throw new HttpError(404, "Store not found");
}

/** { orgId, storeId? } from a request; an empty storeId means the franchise. */
export const aiTarget = (b: Record<string, unknown>): AiTarget => ({
  orgId: String(b.orgId ?? ""),
  storeId: typeof b.storeId === "string" && b.storeId ? b.storeId : null,
});
