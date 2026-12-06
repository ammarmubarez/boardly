import { route, json } from "@/lib/api";
import { apiUser, HttpError } from "@/lib/auth";
import { checkOfflineAlerts } from "@/lib/alerts";
import { safeEqual } from "@/lib/crypto";

/**
 * POST — look for offline TVs now, instead of waiting for the server's own once-a-minute check. For the platform
 * admin, or an outside scheduler sending `x-cron-secret: CRON_SECRET`.
 */
export const POST = route(async (req) => {
  const secret = process.env.CRON_SECRET, sent = req.headers.get("x-cron-secret");
  if (!(secret && sent && safeEqual(sent, secret))) {
    const u = await apiUser();
    if (u.role !== "platform_admin") throw new HttpError(403, "Only the platform admin can do this");
  }
  return json({ alerted: await checkOfflineAlerts() });
});
