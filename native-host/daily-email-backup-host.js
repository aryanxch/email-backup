#!/usr/bin/env node
/* Native Messaging host. Writes only below the configured backup root. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const transfers = new Map();
let configuredRoot = null;
let manifest = null;
const MAX_NATIVE_MESSAGE_BYTES = 1024 * 1024;

function statePaths(root) {
  const state = path.join(root, ".thunderbird-email-backup");
  return { state, manifest: path.join(state, "manifest.json"), status: path.join(state, "status.json") };
}

function ensurePrivateDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = fs.lstatSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Unsafe backup directory: ${directory}`);
  fs.chmodSync(directory, 0o700);
  if (process.platform === "win32") {
    const username = process.env.USERNAME;
    const icacls = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe");
    if (!username || !fs.existsSync(icacls)) throw new Error("Cannot set private permissions for the backup directory.");
    const result = spawnSync(icacls, [directory, "/inheritance:r", "/grant:r", `${username}:(OI)(CI)F`], { windowsHide: true });
    if (result.status !== 0) throw new Error("Cannot set private permissions for the backup directory.");
  }
}

function ensureRoot(value) {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw new Error("Backup folder must be an absolute path.");
  const requestedRoot = path.resolve(value);
  if (path.parse(requestedRoot).root === requestedRoot) throw new Error("Refusing to use the filesystem root as a backup folder.");
  fs.mkdirSync(requestedRoot, { recursive: true, mode: 0o700 });
  const root = fs.realpathSync(requestedRoot);
  if (!fs.statSync(root).isDirectory()) throw new Error("Backup folder is not a directory.");
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  ensurePrivateDirectory(statePaths(root).state);
  return root;
}

function loadManifest(root) {
  const manifestPath = statePaths(root).manifest;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : { version: 1, exported: {} };
  } catch (error) {
    if (error.code === "ENOENT") return { version: 1, exported: {} };
    throw new Error(`Cannot read backup manifest: ${error.message}`);
  }
}

function saveManifest() {
  const file = statePaths(configuredRoot).manifest;
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(manifest), { mode: 0o600 });
  fs.renameSync(temp, file);
}

function safeTarget(root, relativePath) {
  if (typeof relativePath !== "string" || path.isAbsolute(relativePath)) throw new Error("Invalid output path.");
  const target = path.resolve(root, relativePath);
  const relative = path.relative(root, target);
  if (!relative || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) throw new Error("Output path escapes the backup folder.");
  return target;
}

function ensureSafeParent(root, target) {
  const relative = path.relative(root, path.dirname(target));
  let current = root;
  for (const segment of relative.split(path.sep)) {
    if (!segment) continue;
    current = path.join(current, segment);
    ensurePrivateDirectory(current);
  }
}

function messageLength(buffer) { return buffer.readUInt32LE(0); }
function writeResponse(response) {
  const body = Buffer.from(JSON.stringify(response));
  const header = Buffer.alloc(4); header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

function handle(request) {
  if (!request || typeof request !== "object") throw new Error("Invalid native-messaging request.");
  if (request.type === "configure") {
    configuredRoot = ensureRoot(request.root);
    manifest = loadManifest(configuredRoot);
    return { ok: true, root: configuredRoot };
  }
  if (!configuredRoot || !manifest) throw new Error("Backup folder has not been configured.");
  if (request.type === "start") {
    if (request.root !== configuredRoot) throw new Error("Backup root changed during export.");
    if (typeof request.key !== "string" || !/^[a-f0-9]{64}$/.test(request.key)) throw new Error("Invalid message key.");
    if (manifest.exported[request.key]) return { skip: true };
    const target = safeTarget(configuredRoot, request.relativePath);
    ensureSafeParent(configuredRoot, target);
    const transferId = crypto.randomUUID();
    const temp = `${target}.${transferId}.part`;
    transfers.set(transferId, { target, temp, key: request.key });
    fs.closeSync(fs.openSync(temp, "w", 0o600));
    return { transferId, skip: false };
  }
  if (request.type === "chunk") {
    const transfer = transfers.get(request.transferId);
    if (!transfer || typeof request.data !== "string") throw new Error("Unknown or invalid transfer.");
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(request.data)) throw new Error("Invalid base64 chunk.");
    const data = Buffer.from(request.data, "base64");
    if (data.length > 256 * 1024) throw new Error("Backup chunk is too large.");
    fs.appendFileSync(transfer.temp, data);
    return { ok: true };
  }
  if (request.type === "finish") {
    const transfer = transfers.get(request.transferId);
    if (!transfer) throw new Error("Unknown transfer.");
    try {
      fs.linkSync(transfer.temp, transfer.target);
    } catch (error) {
      fs.rmSync(transfer.temp, { force: true });
      transfers.delete(request.transferId);
      if (error.code === "EEXIST") throw new Error("Backup file already exists; refusing to overwrite it.");
      throw error;
    }
    fs.unlinkSync(transfer.temp);
    manifest.exported[transfer.key] = { file: path.relative(configuredRoot, transfer.target), exportedAt: new Date().toISOString() };
    saveManifest();
    transfers.delete(request.transferId);
    return { ok: true };
  }
  if (request.type === "abort") {
    const transfer = transfers.get(request.transferId);
    if (!transfer) return { ok: true };
    fs.rmSync(transfer.temp, { force: true });
    transfers.delete(request.transferId);
    return { ok: true };
  }
  throw new Error("Unsupported native-messaging request.");
}

let incoming = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  incoming = Buffer.concat([incoming, chunk]);
  while (incoming.length >= 4) {
    const length = messageLength(incoming);
    if (length > MAX_NATIVE_MESSAGE_BYTES) {
      writeResponse({ error: "Native-messaging request is too large." });
      process.stdin.pause();
      return;
    }
    if (incoming.length < 4 + length) return;
    const raw = incoming.subarray(4, 4 + length); incoming = incoming.subarray(4 + length);
    try { writeResponse(handle(JSON.parse(raw.toString("utf8")))); }
    catch (error) { writeResponse({ error: error.message }); }
  }
});
process.stdin.on("end", () => process.exit(0));
