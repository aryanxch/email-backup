#!/usr/bin/env node
/* Run on Windows before compiling installer/EmailBackup.iss. */
const fs = require("node:fs");
const path = require("node:path");

if (process.platform !== "win32") throw new Error("Windows runtime staging must run on Windows.");
const root = path.resolve(__dirname, "..");
const release = path.join(root, "release", "windows");
const required = [
  [process.execPath, "node.exe"],
  [path.join(root, "native-host", "daily-email-backup-host.js"), "daily-email-backup-host.js"],
  [path.join(root, "dist", "thunderbird-email-backup.xpi"), "thunderbird-email-backup.xpi"]
];
for (const [source, target] of required) {
  if (!fs.existsSync(source)) throw new Error(`Missing build input: ${source}`);
  fs.mkdirSync(release, { recursive: true });
  fs.copyFileSync(source, path.join(release, target));
}
fs.writeFileSync(path.join(release, "daily-email-backup-host.cmd"), "@echo off\r\n\"%~dp0node.exe\" \"%~dp0daily-email-backup-host.js\"\r\n", { encoding: "utf8" });
console.log(`Staged Windows installer files in ${release}`);
