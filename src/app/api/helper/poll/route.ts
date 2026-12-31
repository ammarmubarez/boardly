import { route, json, body } from "@/lib/api";
import { q, q1 } from "@/lib/db";
import { expireJobs, helperFromRequest } from "@/lib/helpers";
import { safeJsonInfo } from "@/lib/rate-limit";

/**
 * The helper checks in every couple of seconds: "I'm here (this is my computer and address), any work?"
 * The oldest queued job is handed over and marked running. An install's device token leaves the database here.
 */
export const POST = route(async (req) => {
  const h = await helperFromRequest(req);
  const b = await body(req).catch(() => ({}) as any);
  if (b && typeof b.info === "object" && b.info) {
    await q("update helpers set info = $2 where id = $1", [h.id, safeJsonInfo(b.info, 2000)]);
  }
  await expireJobs();
  const job = await q1<any>(
    `with picked as (
       select id, payload from helper_jobs where helper_id = $1 and status = 'queued' order by created_at limit 1 for update skip locked)
     update helper_jobs j set status = 'running', updated_at = now(), payload = j.payload - 'token'
       from picked where j.id = picked.id
     returning j.id, j.kind, picked.payload as original`,
    [h.id],
  );
  if (!job) return json({ job: null, name: h.name });
  const p = job.original ?? {};
  return json({ name: h.name, job: { id: job.id, kind: job.kind, address: p.address, token: p.token } });
});
