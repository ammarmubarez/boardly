/**
 * Runs once when the server starts (Next.js). Starts Boardly's background check: every minute, look for TVs that
 * have gone offline while their store is open (src/lib/alerts.ts). BOARDLY_NO_JOBS=1 turns it off.
 * The import sits inside the Node.js check so it isn't built for the edge runtime, where the database can't run.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./lib/jobs");
    startJobs();
  }
}
