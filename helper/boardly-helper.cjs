/*
 * Boardly Helper: sets up TVs at a store for the online Boardly.
 *
 * A website can't reach the TVs on a store's Wi-Fi, so this small program runs on a computer there. It links to
 * your franchise once (a code from Connect a TV in the dashboard), then asks Boardly every couple of seconds
 * whether there's work: find the TVs on this network, or install the Boardly TV app on one and connect it to a
 * screen. It uses Android's adb tool for that (downloaded from Google the first time).
 *
 * Plain Node, no packages, so it can be bundled into one Windows .exe (see build.mjs).
 *   node helper/boardly-helper.cjs [--server https://your-boardly]   (env: BOARDLY_SERVER, BOARDLY_ADB,
 *   BOARDLY_HELPER_CONFIG = settings file, BOARDLY_SCAN_ONLY = comma-separated addresses to look at,
 *   BOARDLY_PROBE_VIA = tests: knock on this host instead of each address)
 */
"use strict";
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

const VERSION = "1.2.0";
// replaced when the .exe is built for a particular Boardly
const BUILT_FOR = "__BOARDLY_SERVER__";
const PKG = "com.boardly.player";
const POLL_MS = 2_000;
const isWin = process.platform === "win32";

// ------------------------------------------------------------------ settings

const argServer = (() => { const i = process.argv.indexOf("--server"); return i > 0 ? process.argv[i + 1] : undefined; })();
const SERVER = (argServer || process.env.BOARDLY_SERVER || (BUILT_FOR.startsWith("http") ? BUILT_FOR : "https://boardly-4468.onrender.com")).replace(/\/+$/, "");

const dataDir = isWin
  ? path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Boardly")
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "boardly");
const configFile = process.env.BOARDLY_HELPER_CONFIG || path.join(dataDir, "helper.json");

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(configFile, "utf8")); } catch { return {}; }
}
function saveConfig(c) {
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(c, null, 2), { mode: 0o600 });
}

// ------------------------------------------------------------------ output

const stamp = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const say = (msg) => console.log(`[${stamp()}] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a.trim()); }));
}

// ------------------------------------------------------------------ talking to Boardly

class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function api(method, p, body, token) {
  let res;
  try {
    res = await fetch(SERVER + p, {
      method,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new ApiError(0, `Can't reach ${SERVER} (${e.cause?.code || e.message}). Check this computer's internet connection.`);
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new ApiError(res.status, data?.error || `Boardly answered ${res.status}`);
  return data;
}

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const o = a.address.split(".").map(Number);
      const priv = o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
      if (priv && !/vEthernet|VirtualBox|VMware|docker|br-|veth|WSL/i.test(name)) out.push({ address: a.address, netmask: a.netmask || "255.255.255.0" });
    }
  }
  return out;
}

const info = () => ({ computer: os.hostname().slice(0, 60), address: lanAddresses()[0]?.address ?? null, version: VERSION, os: `${process.platform} ${os.release()}` });

// ------------------------------------------------------------------ adb

function run(file, args, timeout = 60_000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const so = String(stdout ?? "").trim();
      const se = String(stderr ?? "").trim();
      const out = `${so}${so && se ? "\n" : ""}${se}`.trim();
      resolve({ out: out || (err ? String(err.message) : ""), stdout: so, stderr: se, code: err ? (err.code === "ENOENT" ? -2 : typeof err.code === "number" ? err.code : 1) : 0 });
    });
  });
}

let adbPath = null;
async function adb() {
  if (adbPath) return adbPath;
  const exe = isWin ? "adb.exe" : "adb";
  const mine = path.join(dataDir, "platform-tools", exe);
  for (const c of [process.env.BOARDLY_ADB, mine, "adb"].filter(Boolean)) {
    if (c !== "adb" && !fs.existsSync(c)) continue;
    if ((await run(c, ["version"], 15_000)).code === 0) return (adbPath = c);
  }
  say("Downloading Android's adb tool from Google (once)…");
  const kind = isWin ? "windows" : process.platform === "darwin" ? "darwin" : "linux";
  const res = await fetch(`https://dl.google.com/android/repository/platform-tools-latest-${kind}.zip`, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error("Couldn't download Android's adb tool. Check the internet connection and try again.");
  fs.mkdirSync(dataDir, { recursive: true });
  const zip = path.join(dataDir, "platform-tools.zip");
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // Windows 10+ and macOS ship a tar that reads zip files; Linux has unzip
  const unpack = process.platform === "linux" ? await run("unzip", ["-o", "-q", zip, "-d", dataDir], 120_000) : await run("tar", ["-xf", zip, "-C", dataDir], 120_000);
  fs.rmSync(zip, { force: true });
  if (unpack.code !== 0 || !fs.existsSync(mine)) throw new Error("Couldn't unpack Android's adb tool.");
  if (!isWin) fs.chmodSync(mine, 0o755);
  return (adbPath = mine);
}

/** Connect to a TV. "ready", "allow" (the TV is asking "Allow USB debugging?") or "off" (no adb there). */
async function connect(a, serial) {
  const c = await run(a, ["connect", serial], 15_000);
  if (/authenticate|unauthorized/i.test(c.out)) return "allow";
  if (/cannot|failed|unable|refused|timed out|no route/i.test(c.out) && !/already connected/i.test(c.out)) return "off";
  // give the TV a moment to show its prompt or accept us
  for (let i = 0; i < 3; i++) {
    const st = (await run(a, ["-s", serial, "get-state"], 10_000)).out;
    if (/^device/m.test(st)) return "ready";
    if (/unauthorized/i.test(st)) return "allow";
    await sleep(700);
  }
  return "off";
}

const prop = async (a, serial, args) => {
  const r = await run(a, ["-s", serial, "shell", ...args], 10_000);
  return r.code === 0 ? r.stdout.split(/\r?\n/)[0].trim() : "";
};

// ------------------------------------------------------------------ finding TVs

function portOpen(host, port, timeout = 450) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (ok) => { s.destroy(); resolve(ok); };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** Every address on this computer's local networks (/24 around it), or BOARDLY_SCAN_ONLY. */
function addressesToTry() {
  if (process.env.BOARDLY_SCAN_ONLY) return process.env.BOARDLY_SCAN_ONLY.split(",").map((s) => s.trim()).filter(Boolean);
  const out = new Set();
  for (const { address } of lanAddresses()) {
    const base = address.split(".").slice(0, 3).join(".");
    for (let i = 1; i < 255; i++) if (`${base}.${i}` !== address) out.add(`${base}.${i}`);
  }
  return [...out];
}

async function scan(job, report) {
  const hosts = addressesToTry();
  if (!hosts.length) throw new Error("This computer isn't on a local network (Wi-Fi or cable).");
  const nets = [...new Set(hosts.map((h) => h.split(".").slice(0, 3).join(".") + ".x"))].join(", ");
  await report(`Looking for TVs on ${nets}`);
  const open = [];
  for (let i = 0; i < hosts.length; i += 64) {
    const batch = hosts.slice(i, i + 64);
    const res = await Promise.all(batch.map((h) => portOpen(process.env.BOARDLY_PROBE_VIA || h, 5555)));
    batch.forEach((h, k) => res[k] && open.push(h));
  }
  if (!open.length) return { tvs: [] };
  const a = await adb();
  const tvs = [];
  for (const host of open) {
    const serial = `${host}:5555`;
    const state = await connect(a, serial);
    const tv = { address: serial, state, hasApp: false, model: null, maker: null, name: null };
    if (state === "ready") {
      tv.model = await prop(a, serial, ["getprop", "ro.product.model"]);
      tv.maker = await prop(a, serial, ["getprop", "ro.product.manufacturer"]);
      const n = await prop(a, serial, ["settings", "get", "global", "device_name"]);
      tv.name = n && n !== "null" ? n : null;
      tv.hasApp = (await run(a, ["-s", serial, "shell", "pm", "list", "packages", PKG], 10_000)).stdout.includes(PKG);
      Object.assign(tv, await hardware(a, serial));
    }
    tvs.push(tv);
  }
  say(`Found ${tvs.length} TV${tvs.length === 1 ? "" : "s"}: ${tvs.map((t) => `${t.address} (${t.model || t.state})`).join(", ")}`);
  return { tvs };
}

const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const cleanMac = (m) => (m && MAC_RE.test(m) ? m : null);

/**
 * The box's serial number (as on its label) and MAC address, which Android hides from apps but shows over adb.
 * The Wi-Fi MAC may be a private (random) one for this network; a cable's (eth0) is the box's own.
 */
async function hardware(a, serial) {
  let sn = await prop(a, serial, ["getprop", "ro.serialno"]);
  if (!sn || sn === "unknown") sn = await prop(a, serial, ["getprop", "ro.boot.serialno"]);
  let mac = null;
  for (const dev of ["eth0", "wlan0"]) {
    const m = await prop(a, serial, ["cat", `/sys/class/net/${dev}/operstate`]);
    if (m !== "up") continue;
    mac = cleanMac(await prop(a, serial, ["cat", `/sys/class/net/${dev}/address`]));
    if (mac) break;
  }
  if (!mac) mac = cleanMac(await prop(a, serial, ["cat", "/sys/class/net/wlan0/address"]));
  return { serial: sn || null, mac: mac || null };
}

// ------------------------------------------------------------------ installing

async function apkFile() {
  const file = path.join(dataDir, "boardly-tv.apk");
  const res = await fetch(SERVER + "/tv", { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Couldn't download the TV app from ${SERVER}/tv (${res.status}).`);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

const SAFE_SERIAL = /^[a-zA-Z0-9._:-]{1,128}$/;
const SAFE_TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const SAFE_URL = /^https?:\/\/[a-zA-Z0-9._:/-]+$/;

async function install(job, report, token) {
  const a = await adb();
  const serial = String(job.address || "");
  if (!SAFE_SERIAL.test(serial)) throw new Error("Invalid TV address.");
  if (!SAFE_TOKEN.test(String(job.token || ""))) throw new Error("Invalid device token.");
  const playerUrl = `${SERVER}/player`;
  if (!SAFE_URL.test(playerUrl)) throw new Error("Invalid server URL.");
  await report(`Connecting to the TV at ${serial.replace(/:5555$/, "")}`);
  const state = await connect(a, serial);
  if (state === "allow") throw new Error("The TV is asking “Allow USB debugging?”. On the TV, tick “Always allow from this computer”, choose OK, then click Install again.");
  if (state === "off") throw new Error("Couldn't reach the TV. Check it's on and on the same Wi-Fi, and that USB debugging is on (Settings → System → Developer options).");
  const model = await prop(a, serial, ["getprop", "ro.product.model"]);

  await report("Downloading the Boardly TV app");
  const apk = await apkFile();
  await report("Installing it on the TV");
  let inst = await run(a, ["-s", serial, "install", "-r", apk], 240_000);
  if (!/Success/.test(inst.out) && /UPDATE_INCOMPATIBLE|signatures do not match/i.test(inst.out)) {
    await run(a, ["-s", serial, "uninstall", PKG], 60_000);
    inst = await run(a, ["-s", serial, "install", apk], 240_000);
  }
  if (!/Success/.test(inst.out)) throw new Error(`The TV refused the app: ${inst.out.slice(-200)}`);

  // lets the app reopen by itself after a power cut (Android 10+)
  await run(a, ["-s", serial, "shell", "appops", "set", PKG, "SYSTEM_ALERT_WINDOW", "allow"], 20_000);
  await report("Allowed it to come back after a power cut");
  // "Install unknown apps" for Boardly only: with it on, Android 12+ lets the app install its own updates without an OK
  await run(a, ["-s", serial, "shell", "appops", "set", PKG, "REQUEST_INSTALL_PACKAGES", "allow"], 20_000);
  await report("Allowed it to update itself");

  const hw = await hardware(a, serial);
  if (hw.serial || hw.mac) await report(`Noted its serial number${hw.mac ? " and MAC address" : ""}`);
  const ready = await api("POST", `/api/helper/jobs/${job.id}`, { ready: true, model, ...hw }, token);
  const start = await run(a, ["-s", serial, "shell", "am", "start", "-S", "-n", `${PKG}/.MainActivity`,
    "--es", "url", `'${playerUrl}'`, "--es", "token", `'${job.token}'`], 30_000);
  if (/Error/i.test(start.out)) throw new Error(`Installed, but couldn't open the app: ${start.out.slice(-200)}`);
  await report(`Opened it as “${ready.screenName}”`);
  say(`TV at ${serial} is set up as “${ready.screenName}”.`);
  return { screenId: ready.screenId, screenName: ready.screenName, model };
}

// ------------------------------------------------------------------ main loop

async function link(config) {
  console.log("");
  console.log("  To link this computer: in Boardly open a store, click Connect a TV → With a computer at the store,");
  console.log("  and type the code it shows here.");
  console.log("");
  for (;;) {
    const code = await ask("  Code: ");
    if (!code) continue;
    try {
      const r = await api("POST", "/api/helper/link", { code, info: info() });
      Object.assign(config, { server: SERVER, token: r.token, name: r.name, orgName: r.orgName });
      saveConfig(config);
      say(`Linked to ${r.orgName} as “${r.name}”.`);
      return;
    } catch (e) {
      console.log(`  ${e.message}`);
    }
  }
}

async function runJob(job, token) {
  const report = async (step) => { say(step); await api("POST", `/api/helper/jobs/${job.id}`, { step }, token).catch(() => {}); };
  try {
    const result = job.kind === "scan" ? await scan(job, report) : await install(job, report, token);
    await api("POST", `/api/helper/jobs/${job.id}`, { done: result }, token);
  } catch (e) {
    say(`Couldn't finish: ${e.message}`);
    await api("POST", `/api/helper/jobs/${job.id}`, { error: String(e.message || e) }, token).catch(() => {});
  }
}

async function main() {
  console.log(`Boardly Helper ${VERSION}: sets up TVs on this network for ${SERVER}`);
  let config = loadConfig();
  if (config.server && config.server !== SERVER) config = {}; // linked to another Boardly before
  if (!config.token) await link(config);
  console.log("");
  say(`Ready. Leave this window open while you set up TVs from Boardly (${config.orgName ?? "your franchise"}).`);

  let lastInfo = 0;
  let warned = false;
  for (;;) {
    try {
      const sendInfo = Date.now() - lastInfo > 5 * 60_000;
      const r = await api("POST", "/api/helper/poll", sendInfo ? { info: info() } : {}, config.token);
      if (sendInfo) lastInfo = Date.now();
      if (warned) { say("Connected to Boardly again."); warned = false; }
      if (r.job) await runJob(r.job, config.token);
      else await sleep(POLL_MS);
    } catch (e) {
      if (e.status === 401) {
        say("This computer was removed from Boardly.");
        config = {}; saveConfig(config);
        await link(config);
        continue;
      }
      if (!warned) { say(`${e.message} Trying again…`); warned = true; }
      await sleep(10_000);
    }
  }
}

main().catch(async (e) => {
  console.error(`\nBoardly Helper stopped: ${e.message}`);
  if (isWin) await ask("Press Enter to close.");
  process.exit(1);
});
