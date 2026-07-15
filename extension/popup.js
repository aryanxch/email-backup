const $ = (id) => document.getElementById(id);

async function refresh() {
  const state = await messenger.runtime.sendMessage({ type: "getState" });
  $("backupRoot").value = state.settings.backupRoot || "";
  $("dailyTime").value = state.settings.dailyTime || "02:00";
  $("status").textContent = state.status.message || "Choose a backup folder to begin.";
}

async function run(message) {
  $("save").disabled = $("backup").disabled = true;
  try {
    const result = await messenger.runtime.sendMessage(message);
    $("status").textContent = result.message;
  } catch (error) {
    $("status").textContent = `Error: ${error.message}`;
  } finally {
    $("save").disabled = $("backup").disabled = false;
  }
}

$("save").addEventListener("click", () => run({ type: "configureAndBackup", settings: { backupRoot: $("backupRoot").value.trim(), dailyTime: $("dailyTime").value } }));
$("backup").addEventListener("click", () => run({ type: "backupNow" }));
refresh();
