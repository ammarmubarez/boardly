// Installs packages when package-lock.json has changed since the last `npm install` (e.g. after a `git pull` that
// added a library), so the app never starts with a "Module not found" error. Quick no-op when nothing changed.
import { execSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";

const lock = "package-lock.json";
const installed = "node_modules/.package-lock.json"; // npm rewrites this on every install
const stale = !existsSync(installed) || (existsSync(lock) && statSync(lock).mtimeMs > statSync(installed).mtimeMs);
if (stale) {
  console.log("Packages changed since the last install — running npm install…");
  execSync("npm install --no-audit --no-fund", { stdio: "inherit" });
}
