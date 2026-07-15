#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
HOST="$ROOT/native-host/daily-email-backup-host.js"
MANIFEST_DIR="$HOME/Library/Mozilla/NativeMessagingHosts"
MANIFEST="$MANIFEST_DIR/com.local.daily_email_backup.json"
LAUNCHER_DIR="$HOME/Library/Application Support/DailyEmailBackup"
LAUNCHER="$LAUNCHER_DIR/daily-email-backup-host"
AGENT_DIR="$HOME/Library/LaunchAgents"
AGENT="$AGENT_DIR/com.local.daily-email-backup.wake.plist"

NODE=$(command -v node) || { echo "Node.js 20+ is required. Install it, then run this script again." >&2; exit 1; }
mkdir -p "$MANIFEST_DIR"
mkdir -p "$LAUNCHER_DIR"
"$NODE" - "$NODE" "$HOST" "$LAUNCHER" "$MANIFEST" <<'NODE'
const fs = require("node:fs");
const [node, host, launcher, manifest] = process.argv.slice(2);
const quote = (value) => `'${value.replace(/'/g, `'"'"'`)}'`;
fs.writeFileSync(launcher, `#!/bin/sh\nexec ${quote(node)} ${quote(host)}\n`, { mode: 0o700 });
fs.writeFileSync(manifest, `${JSON.stringify({
  name: "com.local.daily_email_backup",
  description: "Daily Email Backup local writer",
  path: launcher,
  type: "stdio",
  allowed_extensions: ["daily-email-backup@local"]
}, null, 2)}\n`, { mode: 0o600 });
NODE
chmod 700 "$LAUNCHER"
chmod 600 "$MANIFEST"
mkdir -p "$AGENT_DIR"
cat > "$AGENT" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.local.daily-email-backup.wake</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-gj</string><string>-a</string><string>Thunderbird</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>2</integer><key>Minute</key><integer>0</integer></dict>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)" "$AGENT" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AGENT"
echo "Installed native helper registration at $MANIFEST"
echo "Registered a 2:00 AM Thunderbird wake task at $AGENT"
