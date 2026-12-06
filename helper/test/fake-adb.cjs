#!/usr/bin/env node
// Stands in for adb in tests: behaves like one onn TV with USB debugging on. Logs every call to FAKE_ADB_LOG.
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.FAKE_ADB_LOG) fs.appendFileSync(process.env.FAKE_ADB_LOG, JSON.stringify(args) + "\n");
const cmd = args[0] === "-s" ? args.slice(2) : args;
const out = (s) => { process.stdout.write(s + "\n"); process.exit(0); };
if (cmd[0] === "version") out("Android Debug Bridge version 1.0.41");
if (cmd[0] === "connect") out(`connected to ${cmd[1]}`);
if (cmd[0] === "get-state") out(process.env.FAKE_ADB_STATE || "device");
if (cmd[0] === "install") out("Performing Streamed Install\nSuccess");
if (cmd[0] === "shell") {
  const s = cmd.slice(1).join(" ");
  if (s === "getprop ro.product.model") out("onn. 4K Streaming Box");
  if (s === "getprop ro.product.manufacturer") out("onn");
  if (s === "getprop ro.serialno") out("R9ONN4K0012345");
  if (s === "cat /sys/class/net/wlan0/operstate") out("up");
  if (s === "cat /sys/class/net/eth0/operstate") out("down");
  if (s === "cat /sys/class/net/wlan0/address") out("1c:3b:f3:12:ab:90");
  if (s.startsWith("settings get global device_name")) out("Lobby TV");
  // once the test says the app is on, the TV lists it
  if (s.startsWith("pm list packages")) out(process.env.FAKE_ADB_LOG && fs.existsSync(process.env.FAKE_ADB_LOG + ".hasapp") ? "package:com.boardly.player" : "");
  if (s.startsWith("appops")) out("");
  if (s.startsWith("am start")) out("Starting: Intent { cmp=com.boardly.player/.MainActivity (has extras) }");
}
out("");
