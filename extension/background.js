const HOST = "com.local.daily_email_backup";
const ALARM = "daily-email-backup";
const DAY_MS = 24 * 60 * 60 * 1000;
let running = false;

function cleanSegment(value, fallback = "unknown") {
  const result = String(value || fallback).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/\.+$/g, "").trim();
  return result.slice(0, 100) || fallback;
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes) {
  let output = "";
  const view = new Uint8Array(bytes);
  for (let offset = 0; offset < view.length; offset += 0x8000) output += String.fromCharCode(...view.subarray(offset, offset + 0x8000));
  return btoa(output);
}

function folderPath(account, folder, ancestry = []) {
  return [cleanSegment(account.name || account.identities?.[0]?.email || account.id), ...ancestry, cleanSegment(folder.name)].join("/");
}

async function schedule(settings) {
  const [hour, minute] = (settings.dailyTime || "02:00").split(":").map(Number);
  const next = new Date();
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  await messenger.alarms.create(ALARM, { when: next.getTime(), periodInMinutes: 24 * 60 });
}

class NativeSession {
  constructor() {
    this.port = messenger.runtime.connectNative(HOST);
    this.waiting = [];
    this.port.onMessage.addListener((response) => {
      const next = this.waiting.shift();
      if (next) response.error ? next.reject(new Error(response.error)) : next.resolve(response);
    });
    this.port.onDisconnect.addListener(() => {
      const error = messenger.runtime.lastError?.message || "The local backup helper disconnected.";
      while (this.waiting.length) this.waiting.shift().reject(new Error(error));
    });
  }
  request(payload) {
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      try { this.port.postMessage(payload); } catch (error) { this.waiting.pop(); reject(error); }
    });
  }
  close() { this.port.disconnect(); }
}

async function exportMessage(message, account, folder, storageFolder, nativeRoot, session) {
  const keySource = [account.id, folder.path || folder.name, message.headerMessageId || "", message.date, message.author, message.subject, message.size].join("\u001f");
  const key = await digest(keySource);
  const date = new Date(message.date || Date.now()).toISOString().slice(0, 10);
  const stamp = new Date(message.date || Date.now()).toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const fileName = `${stamp}_${cleanSegment(message.subject, "message")}_${key.slice(0, 10)}.eml`;
  const relativePath = `${storageFolder}/${date}/${fileName}`;
  let transferId;
  try {
    const start = await session.request({ type: "start", root: nativeRoot, key, relativePath });
    if (start.skip) return { saved: 0, skipped: 1 };
    transferId = start.transferId;
    const raw = await messenger.messages.getRaw(message.id, { data_format: "File" });
    const chunkSize = 192 * 1024;
    for (let offset = 0; offset < raw.size; offset += chunkSize) {
      const bytes = await raw.slice(offset, offset + chunkSize).arrayBuffer();
      await session.request({ type: "chunk", transferId, data: toBase64(bytes) });
    }
    await session.request({ type: "finish", transferId });
    return { saved: 1, skipped: 0 };
  } catch (error) {
    if (transferId) {
      try { await session.request({ type: "abort", transferId }); } catch (_) { /* The host may already have cleaned up. */ }
    }
    throw error;
  }
}

async function exportFolder(account, folder, totals, session, nativeRoot, ancestry = []) {
  const storageFolder = folderPath(account, folder, ancestry);
  let page = await messenger.messages.list(folder);
  while (page) {
    for (const message of page.messages) {
      try {
        const result = await exportMessage(message, account, folder, storageFolder, nativeRoot, session);
        totals.saved += result.saved; totals.skipped += result.skipped;
      } catch (error) {
        totals.failed += 1;
        console.error(`Could not export ${message.id}:`, error);
      }
    }
    page = page.id ? await messenger.messages.continueList(page.id) : null;
  }
  for (const child of folder.subFolders || []) await exportFolder(account, child, totals, session, nativeRoot, [...ancestry, cleanSegment(folder.name)]);
}

async function backup(reason = "manual") {
  if (running) return { message: "A backup is already running." };
  const { settings = {}, status = {} } = await messenger.storage.local.get(["settings", "status"]);
  if (!settings.backupRoot) throw new Error("Choose a backup folder first.");
  running = true;
  const totals = { saved: 0, skipped: 0, failed: 0 };
  let session;
  try {
    session = new NativeSession();
    const configuration = await session.request({ type: "configure", root: settings.backupRoot });
    const accounts = await messenger.accounts.list();
    for (const account of accounts) for (const folder of account.folders || []) await exportFolder(account, folder, totals, session, configuration.root);
    const message = `Backup complete: ${totals.saved} saved, ${totals.skipped} already backed up${totals.failed ? `, ${totals.failed} failed` : ""}.`;
    await messenger.storage.local.set({ status: { message, lastSuccess: Date.now(), totals } });
    return { message };
  } catch (error) {
    const message = `Backup failed: ${error.message}`;
    await messenger.storage.local.set({ status: { message, lastFailure: Date.now() } });
    throw error;
  } finally { session?.close(); running = false; }
}

messenger.runtime.onMessage.addListener(async (message) => {
  if (message.type === "getState") return messenger.storage.local.get({ settings: {}, status: {} });
  if (message.type === "configureAndBackup") {
    if (!message.settings.backupRoot) throw new Error("Enter an absolute backup-folder path.");
    await messenger.storage.local.set({ settings: message.settings });
    await schedule(message.settings);
    return backup("setup");
  }
  if (message.type === "backupNow") return backup();
});

messenger.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) void backup("scheduled").catch(console.error); });
messenger.runtime.onStartup.addListener(async () => {
  const { settings = {}, status = {} } = await messenger.storage.local.get(["settings", "status"]);
  if (!settings.backupRoot) return;
  await schedule(settings);
  if (!status.lastSuccess || Date.now() - status.lastSuccess > DAY_MS) void backup("catch-up").catch(console.error);
});
