import fs from "node:fs";
import path from "node:path";

/** The TV app this server hands out at /tv (android/dist/version.json is written with each new build of it). */
export function latestTvApp(): { versionCode: number; versionName: string } | null {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(process.cwd(), "android", "dist", "version.json"), "utf8"));
    return typeof v.versionCode === "number" && typeof v.versionName === "string" ? { versionCode: v.versionCode, versionName: v.versionName } : null;
  } catch {
    return null;
  }
}
