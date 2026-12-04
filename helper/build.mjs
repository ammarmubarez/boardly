// Builds "Boardly Helper.exe": the helper bundled into Node's own Windows executable (Node "single executable
// application"), so a store's computer needs nothing installed. Runs after `next build` (Render does this on every
// deploy) and never fails the build: without the .exe, /helper says it's missing and the rest of Boardly works.
//
//   node helper/build.mjs [--platform win|linux] [--server https://…]
// The .exe is built for the Boardly it's served from (RENDER_EXTERNAL_URL on Render) unless --server says otherwise.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const platform = arg("--platform") || "win";
const server = (arg("--server") || process.env.BOARDLY_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "https://boardly-4468.onrender.com").replace(/\/+$/, "");
const out = path.join(root, "helper", "dist");
const exeName = platform === "win" ? "Boardly Helper.exe" : "boardly-helper";

try {
  fs.mkdirSync(out, { recursive: true });
  const work = path.join(out, "work");
  fs.mkdirSync(work, { recursive: true });

  // 1. the script, pointed at this Boardly
  const src = fs.readFileSync(path.join(root, "helper", "boardly-helper.cjs"), "utf8").replace("__BOARDLY_SERVER__", server);
  fs.writeFileSync(path.join(work, "helper.cjs"), src);

  // 2. Node's blob of it (must come from the same Node version as the executable it goes into)
  fs.writeFileSync(path.join(work, "sea-config.json"), JSON.stringify({
    main: path.join(work, "helper.cjs"), output: path.join(work, "helper.blob"), disableExperimentalSEAWarning: true, useCodeCache: false,
  }));
  execFileSync(process.execPath, ["--experimental-sea-config", path.join(work, "sea-config.json")], { stdio: "inherit" });

  // 3. a Node executable to put it in: Windows' from nodejs.org (cached), or this one for a local test
  let base;
  if (platform === "win") {
    base = path.join(root, ".data", `node-${process.version}-win-x64.exe`);
    if (!fs.existsSync(base)) {
      const url = `https://nodejs.org/dist/${process.version}/win-x64/node.exe`;
      console.log(`helper: downloading ${url}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (${res.status})`);
      fs.mkdirSync(path.dirname(base), { recursive: true });
      fs.writeFileSync(base, Buffer.from(await res.arrayBuffer()));
    }
  } else {
    base = process.execPath;
  }
  const exe = path.join(out, exeName);
  // node.exe is signed by the Node.js project; adding our script would leave that signature broken, which Windows
  // treats worse than none, so take it off first (as `signtool remove /s` does)
  fs.writeFileSync(exe, platform === "win" ? withoutSignature(fs.readFileSync(base)) : fs.readFileSync(base));
  if (platform !== "win") fs.chmodSync(exe, 0o755);

  // 4. inject the blob
  const postject = path.join(root, "node_modules", "postject", "dist", "cli.js");
  execFileSync(process.execPath, [postject, exe, "NODE_SEA_BLOB", path.join(work, "helper.blob"),
    "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2", "--overwrite"], { stdio: ["ignore", "ignore", "inherit"] });

  fs.rmSync(work, { recursive: true, force: true });
  console.log(`helper: built ${path.relative(root, exe)} for ${server}`);
} catch (e) {
  console.warn(`helper: couldn't build ${exeName} (${e.message}). Boardly works without it; /helper will say it's missing.`);
}

/** A Windows .exe without its Authenticode signature: clear the certificate table entry and drop its bytes. */
function withoutSignature(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString("latin1", pe, pe + 4) !== "PE\0\0") throw new Error("not a Windows executable");
  const opt = pe + 24;
  const dirs = opt + (buf.readUInt16LE(opt) === 0x20b ? 112 : 96); // PE32+ / PE32
  const sec = dirs + 4 * 8; // IMAGE_DIRECTORY_ENTRY_SECURITY
  const at = buf.readUInt32LE(sec), size = buf.readUInt32LE(sec + 4);
  if (!at || !size) return buf;
  const copy = Buffer.from(at + size === buf.length ? buf.subarray(0, at) : buf);
  copy.writeUInt32LE(0, sec);
  copy.writeUInt32LE(0, sec + 4);
  return copy;
}
