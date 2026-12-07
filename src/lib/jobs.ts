import { checkOfflineAlerts } from "./alerts";
import { syncDue } from "./pos";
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
  // prices from Square and Clover: each account when its turn comes (every few minutes, set per account; a Square
  // webhook makes it sooner). One round at a time, in case a slow point of sale takes over a minute.
  let posBusy = false;
  const pos = async () => {
    if (posBusy) return;
    posBusy = true;
    try { await syncDue(); } catch (e) { console.error("[pos]", (e as Error)?.message ?? e); } finally { posBusy = false; }
  };
  setTimeout(pos, 90_000);
  setInterval(pos, 60_000).unref?.();
  // videos uploaded with their index at the end start slowly on TVs: move it to the front once
  setTimeout(() => fastStartVideos().catch((e) => console.error("[storage]", e?.message ?? e)), 60_000);
  // TVs' diagnostic logs keep 30 days
  setInterval(() => pruneTvEvents().catch(() => {}), 6 * 3600_000).unref?.();
}
