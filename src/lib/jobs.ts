import { checkOfflineAlerts } from "./alerts";
import { syncAll } from "./pos";
import { pruneTvEvents } from "./diagnostics";
import { fastStartVideos } from "./storage";

/** Boardly's background work, started once per server (src/instrumentation.ts). */
export function startJobs() {
  if (process.env.BOARDLY_NO_JOBS === "1") return;
  const g = globalThis as unknown as { __boardlyJobs?: boolean };
  if (g.__boardlyJobs) return;
  g.__boardlyJobs = true;
  const run = () => checkOfflineAlerts().catch((e) => console.error("[alerts]", e?.message ?? e));
  setTimeout(run, 30_000); // let the server and the database start first
  setInterval(run, 60_000).unref?.();
  // prices from Square, for franchises that connected it (a Square webhook makes it sooner)
  const pos = () => syncAll().catch((e) => console.error("[pos]", e?.message ?? e));
  setTimeout(pos, 90_000);
  setInterval(pos, 10 * 60_000).unref?.();
  // videos uploaded with their index at the end start slowly on TVs: move it to the front once
  setTimeout(() => fastStartVideos().catch((e) => console.error("[storage]", e?.message ?? e)), 60_000);
  // TVs' diagnostic logs keep 30 days
  setInterval(() => pruneTvEvents().catch(() => {}), 6 * 3600_000).unref?.();
}
