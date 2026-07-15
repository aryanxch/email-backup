const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

function frame(value) {
  const body = Buffer.from(JSON.stringify(value));
  const header = Buffer.alloc(4); header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

function startHost(t) {
  const host = spawn(process.execPath, [path.join(__dirname, "..", "daily-email-backup-host.js")]);
  t.after(() => host.kill());
  let buffer = Buffer.alloc(0); const responses = [];
  host.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
      const length = buffer.readUInt32LE(0); responses.push(JSON.parse(buffer.subarray(4, 4 + length).toString()));
      buffer = buffer.subarray(4 + length);
    }
  });
  return async (request) => {
    host.stdin.write(frame(request));
    while (!responses.length) await new Promise((resolve) => setTimeout(resolve, 5));
    return responses.shift();
  };
}

function temporaryRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "email-backup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("host saves a chunked email below its configured root", async (t) => {
  const root = temporaryRoot(t); const send = startHost(t);
  const configured = await send({ type: "configure", root });
  assert.equal(configured.ok, true);
  const key = "a".repeat(64);
  const start = await send({ type: "start", root: configured.root, key, relativePath: "account/Inbox/test.eml" });
  await send({ type: "chunk", transferId: start.transferId, data: Buffer.from("Subject: Test\r\n\r\nHello").toString("base64") });
  assert.deepEqual(await send({ type: "finish", transferId: start.transferId }), { ok: true });
  assert.equal(fs.readFileSync(path.join(root, "account/Inbox/test.eml"), "utf8"), "Subject: Test\r\n\r\nHello");
  assert.equal((await send({ type: "start", root: configured.root, key, relativePath: "other.eml" })).skip, true);
});

test("host rejects a symlink in the backup path", { skip: process.platform === "win32" }, async (t) => {
  const root = temporaryRoot(t); const outside = temporaryRoot(t); const send = startHost(t);
  fs.symlinkSync(outside, path.join(root, "account"));
  const configured = await send({ type: "configure", root });
  const response = await send({ type: "start", root: configured.root, key: "b".repeat(64), relativePath: "account/Inbox/test.eml" });
  assert.match(response.error, /Unsafe backup directory/);
});

test("host never overwrites an existing backup file", async (t) => {
  const root = temporaryRoot(t); const send = startHost(t);
  const configured = await send({ type: "configure", root });
  const relativePath = "account/Inbox/existing.eml";
  const start = await send({ type: "start", root: configured.root, key: "c".repeat(64), relativePath });
  await send({ type: "chunk", transferId: start.transferId, data: Buffer.from("new backup").toString("base64") });
  const target = path.join(root, relativePath);
  fs.writeFileSync(target, "do not replace");
  const response = await send({ type: "finish", transferId: start.transferId });
  assert.match(response.error, /refusing to overwrite/i);
  assert.equal(fs.readFileSync(target, "utf8"), "do not replace");
});
