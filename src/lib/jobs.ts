import { checkOfflineAlerts } from "./alerts";

/** Boardly's background work, started once per server (src/instrumentation.ts). */
export function startJobs() {
  if (process.env.BOARDLY_NO_JOBS === "1") return;
  const g = globalThis as unknown as { __boardlyJobs?: boolean };
  if (g.__boardlyJobs) return;
  g.__boardlyJobs = true;
  const run = () => checkOfflineAlerts().catch((e) => console.error("[alerts]", e?.message ?? e));
  setTimeout(run, 30_000); // let the server and the database start first
  setInterval(run, 60_000).unref?.();
}
