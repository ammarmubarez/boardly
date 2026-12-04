import { route, json, body } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { undoActivity } from "@/lib/activity";

/** POST /api/activity/:id/undo { force? } — put back how things were before that change. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const u = await apiUser();
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "That change isn't in the history");
  const b = await body(req).catch(() => ({}));
  return json(await undoActivity(u, id, !!(b as any).force));
});
