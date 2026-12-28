import fs from "node:fs";
import path from "node:path";

const readVersion = () => JSON.parse(fs.readFileSync(path.join(process.cwd(), "android", "dist", "version.json"), "utf8"));

/** The TV app this server hands out at /tv (android/dist/version.json is written with each new build of it). */
export function latestTvApp(): { versionCode: number; versionName: string } | null {
  try {
    const v = readVersion();
    return typeof v.versionCode === "number" && typeof v.versionName === "string" ? { versionCode: v.versionCode, versionName: v.versionName } : null;
  } catch {
    return null;
  }
}

/**
 * Whether this build is being sent out right away instead of waiting for the stores' quiet hours: "rushUntil" in
 * version.json, a time after which the quiet hours count again (so a forgotten one does no harm).
 */
export function rushingTvApp(now = new Date()): boolean {
  try {
    const until = Date.parse(readVersion().rushUntil);
    return until > now.getTime();
  } catch {
    return false;
  }
}
