import { route, json } from "@/lib/api";
import { q1 } from "@/lib/db";
import { apiUser, getLocationFor, HttpError } from "@/lib/auth";
import { expireJobs, getHelperFor, publicJob } from "@/lib/helpers";

/** How a helper's job is going (the dashboard asks every second or so). */
export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const u = await apiUser();
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "Not found");
  await expireJobs();
  const j = await q1<any>("select * from helper_jobs where id = $1", [id]);
  if (!j) throw new HttpError(404, "Not found");
  await getHelperFor(u, j.helper_id);
  if (j.location_id) await getLocationFor(u, j.location_id);
  return json(publicJob(j));
});
