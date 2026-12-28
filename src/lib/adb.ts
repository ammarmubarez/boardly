import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cloudUrl } from "./cloud";

/**
 * Install the Boardly TV app from the dashboard, using adb on the computer that runs Boardly.
 *
 * Only for a server on the owner's own computer (`npm run dev`, or BOARDLY_LOCAL_TOOLS=1): a hosted server
 * can't reach TVs on a shop's network, and running adb there makes no sense.
 */
export const localToolsEnabled = () => process.env.NODE_ENV !== "production" || process.env.BOARDLY_LOCAL_TOOLS === "1";

export const APK = () => path.join(process.cwd(), "android", "dist", "boardly-player.apk");
const PKG = "com.boardly.player";
const exe = process.platform === "win32" ? "adb.exe" : "adb";
const toolsDir = () => path.join(process.cwd(), ".data", "platform-tools");

export class AdbError extends Error {
  constructor(message: string, public code: "no_adb" | "unreachable" | "unauthorized" | "install_failed" | "other" = "other") { super(message); }
}

function run(file: string, args: string[], timeout = 60_000): Promise<{ out: string; code: number }> {
  return new Promise((resolve) => {
    // execFile: arguments are never passed through a shell. stdio is ignored by the adb daemon it may start.
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = `${stdout ?? ""}${stderr ?? ""}`.trim();
      resolve({ out: out || (err ? String(err.message) : ""), code: err ? ((err as any).code === "ENOENT" ? -2 : typeof (err as any).code === "number" ? (err as any).code : 1) : 0 });
    });
  });
}

/** adb from PATH, from winget (whose PATH a running server may not have picked up yet), the Android SDK, or our own copy. */
async function candidates(): Promise<string[]> {
  const list = ["adb"];
  const env = process.env;
  if (process.platform === "win32") {
    const local = env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
    list.push(path.join(local, "Microsoft", "WinGet", "Links", exe));
    const pkgs = path.join(local, "Microsoft", "WinGet", "Packages");
    try {
      for (const d of fs.readdirSync(pkgs)) if (d.startsWith("Google.PlatformTools")) list.push(path.join(pkgs, d, "platform-tools", exe));
    } catch {}
    list.push("C:\\platform-tools\\" + exe, path.join(os.homedir(), "Downloads", "platform-tools", exe), path.join(local, "Android", "Sdk", "platform-tools", exe));
  } else {
    list.push(path.join(os.homedir(), "Library", "Android", "sdk", "platform-tools", exe), path.join(os.homedir(), "Android", "Sdk", "platform-tools", exe));
  }
  for (const v of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]) if (v) list.push(path.join(v, "platform-tools", exe));
  list.push(path.join(toolsDir(), exe));
  return list;
}

let found: string | null = null;

/** Find adb, or download Google's platform-tools into .data/ the first time. */
export async function findAdb(download = true): Promise<string> {
  if (found) return found;
  for (const c of await candidates()) {
    if (c !== "adb" && !fs.existsSync(c)) continue;
    if ((await run(c, ["version"], 15_000)).code === 0) return (found = c);
  }
  if (!download) throw new AdbError("adb isn't installed on this computer.", "no_adb");
  const os_ = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : "linux";
  const res = await fetch(`https://dl.google.com/android/repository/platform-tools-latest-${os_}.zip`);
  if (!res.ok) throw new AdbError("Couldn't download Android's platform tools (adb). Check the internet connection, or install adb yourself (Windows: winget install Google.PlatformTools).", "no_adb");
  const dataDir = path.dirname(toolsDir());
  fs.mkdirSync(dataDir, { recursive: true });
  const zip = path.join(dataDir, "platform-tools.zip");
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // Windows 10+ ships bsdtar, which reads zip files; macOS's tar does too; Linux has unzip
  const unpack = process.platform === "linux" ? await run("unzip", ["-o", "-q", zip, "-d", dataDir], 120_000) : await run("tar", ["-xf", zip, "-C", dataDir], 120_000);
  fs.rmSync(zip, { force: true });
  const mine = path.join(toolsDir(), exe);
  if (unpack.code !== 0 || !fs.existsSync(mine)) throw new AdbError("Couldn't unpack Android's platform tools (adb). Install adb yourself (Windows: winget install Google.PlatformTools) and try again.", "no_adb");
  if (process.platform !== "win32") fs.chmodSync(mine, 0o755);
  return (found = mine);
}

/** "192.168.1.30" or "192.168.1.30:5555" on a private network; anything else is refused. */
export function parseTvAddress(raw: string): { host: string; port: number } | null {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{2,5}))?\s*$/.exec(raw);
  if (!m) return null;
  const o = m.slice(1, 5).map(Number);
  if (o.some((n) => n > 255)) return null;
  const privateNet = o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
  if (!privateNet) return null;
  const port = m[5] ? Number(m[5]) : 5555;
  if (port < 1024 || port > 65535) return null;
  return { host: o.join("."), port };
}

/** This computer's address on the TV's network, so the TV knows where to load Boardly from. */
export function serverAddressFor(tvHost: string): string | null {
  const tv = tvHost.split(".").map(Number);
  let fallback: string | null = null;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const me = a.address.split(".").map(Number);
      const mask = (a.netmask ?? "255.255.255.0").split(".").map(Number);
      if (me.every((n, i) => (n & mask[i]) === (tv[i] & mask[i]))) return a.address;
      fallback ??= a.address;
    }
  }
  return fallback;
}

export interface InstallResult { serverUrl: string; steps: string[] }

export async function installOnTv(addr: { host: string; port: number }, serverPort: number): Promise<InstallResult> {
  const apk = APK();
  if (!fs.existsSync(apk)) throw new AdbError("The TV app file (android/dist/boardly-player.apk) is missing. Run git pull in the Boardly folder.", "other");
  const adb = await findAdb();
  const serial = `${addr.host}:${addr.port}`;
  const steps: string[] = [];

  const conn = await run(adb, ["connect", serial], 20_000);
  const askPermission = () => new AdbError("The TV is asking for permission. On the TV, choose “Always allow from this computer” and OK, then click Install again.", "unauthorized");
  // newer adb says "failed to authenticate" while the TV's "Allow USB debugging?" prompt is open
  if (/authenticate|unauthorized/i.test(conn.out)) throw askPermission();
  if (/cannot|failed|unable|refused|timed out|no route/i.test(conn.out) && !/already connected/i.test(conn.out)) {
    throw new AdbError(`Couldn't reach the TV at ${addr.host}. Check the address (TV: Settings → Network), that it's on the same network as this computer, and that USB debugging is on in Developer options.`, "unreachable");
  }
  steps.push("Connected to the TV");

  const state = (await run(adb, ["-s", serial, "get-state"], 15_000)).out;
  if (/unauthorized/i.test(state)) throw askPermission();
  if (!/device/.test(state)) throw new AdbError(`The TV didn't answer (${state || "no reply"}). Turn USB debugging off and on in Developer options, then try again.`, "unreachable");

  const inst = await run(adb, ["-s", serial, "install", "-r", apk], 180_000);
  if (!/Success/.test(inst.out)) {
    if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(inst.out)) {
      // an older build signed with another key: remove it first (the TV will need connecting again)
      await run(adb, ["-s", serial, "uninstall", PKG], 60_000);
      const again = await run(adb, ["-s", serial, "install", apk], 180_000);
      if (!/Success/.test(again.out)) throw new AdbError(`The TV refused the app: ${again.out.slice(-200)}`, "install_failed");
    } else throw new AdbError(`The TV refused the app: ${inst.out.slice(-200)}`, "install_failed");
  }
  steps.push("Installed the Boardly app");

  // the online Boardly when there is one, else this computer
  const cloud = cloudUrl();
  const me = cloud ? null : serverAddressFor(addr.host);
  if (!cloud && !me) throw new AdbError("This computer has no network address the TV can reach.", "other");
  const serverUrl = cloud ? `${cloud}/player` : `http://${me}:${serverPort}/player`;
  await run(adb, ["-s", serial, "shell", "appops", "set", PKG, "SYSTEM_ALERT_WINDOW", "allow"], 20_000);
  steps.push("Allowed it to start after a power cut");
  // "Install unknown apps" for Boardly only: with it on, Android 12+ lets the app install its own updates without an OK
  await run(adb, ["-s", serial, "shell", "appops", "set", PKG, "REQUEST_INSTALL_PACKAGES", "allow"], 20_000);
  steps.push("Allowed it to update itself");
  const start = await run(adb, ["-s", serial, "shell", "am", "start", "-n", `${PKG}/.MainActivity`, "--es", "url", serverUrl], 20_000);
  if (/Error/i.test(start.out)) throw new AdbError(`Installed, but couldn't open the app: ${start.out.slice(-200)}`, "other");
  steps.push(`Opened it, pointed at ${serverUrl}`);
  return { serverUrl, steps };
}
