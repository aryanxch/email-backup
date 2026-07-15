#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
NODE=${NODE_BINARY:-$(command -v node)}
VERSION=$("$NODE" -p "require('$ROOT/package.json').version")
ARCH=$(uname -m)
BUILD="$ROOT/release/macos-build"
PAYLOAD="$BUILD/payload"
SCRIPTS="$BUILD/scripts"
APP="$PAYLOAD/Applications/Daily Email Backup"
MANIFEST_DIR="$PAYLOAD/Library/Application Support/Mozilla/NativeMessagingHosts"
AGENT_DIR="$PAYLOAD/Library/LaunchAgents"
OUTPUT="$ROOT/release/DailyEmailBackup-macos-$ARCH.pkg"

command -v pkgbuild >/dev/null 2>&1 || { echo "pkgbuild is required (run this on macOS)." >&2; exit 1; }
[ -x "$NODE" ] || { echo "Node executable not found: $NODE" >&2; exit 1; }
if command -v otool >/dev/null 2>&1 && otool -L "$NODE" | awk 'NR > 1 { print $1 }' | grep -qvE '^(/usr/lib/|/System/Library/)'; then
  echo "Use the official Node.js runtime when building a redistributable installer; this Node binary has non-system dynamic-library dependencies." >&2
  exit 1
fi
rm -rf "$BUILD"
mkdir -p "$APP" "$MANIFEST_DIR" "$AGENT_DIR" "$SCRIPTS" "$(dirname "$OUTPUT")"
(cd "$ROOT" && npm run package:addon)
cp "$NODE" "$APP/node"
cp "$ROOT/native-host/daily-email-backup-host.js" "$APP/daily-email-backup-host.js"
cp "$ROOT/dist/thunderbird-email-backup.xpi" "$APP/Install Thunderbird Add-on.xpi"
cp "$ROOT/installer/SETUP.txt" "$APP/SETUP.txt"
cat > "$APP/daily-email-backup-host" <<'EOF'
#!/bin/sh
exec "/Applications/Daily Email Backup/node" "/Applications/Daily Email Backup/daily-email-backup-host.js"
EOF
cat > "$MANIFEST_DIR/com.local.daily_email_backup.json" <<'EOF'
{
  "name": "com.local.daily_email_backup",
  "description": "Daily Email Backup local writer",
  "path": "/Applications/Daily Email Backup/daily-email-backup-host",
  "type": "stdio",
  "allowed_extensions": ["daily-email-backup@local"]
}
EOF
cat > "$AGENT_DIR/com.local.daily-email-backup.wake.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.local.daily-email-backup.wake</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-gj</string><string>-a</string><string>Thunderbird</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>2</integer><key>Minute</key><integer>0</integer></dict>
</dict></plist>
EOF
cat > "$SCRIPTS/postinstall" <<'EOF'
#!/bin/sh
set -eu
TARGET="$3"
CONSOLE_USER=$(stat -f %Su /dev/console)
if [ "$CONSOLE_USER" != "root" ] && [ -n "$CONSOLE_USER" ]; then
  UID=$(id -u "$CONSOLE_USER")
  AGENT="$TARGET/Library/LaunchAgents/com.local.daily-email-backup.wake.plist"
  launchctl bootout "gui/$UID" "$AGENT" 2>/dev/null || true
  launchctl bootstrap "gui/$UID" "$AGENT" 2>/dev/null || true
fi
exit 0
EOF
chmod 755 "$APP/node" "$APP/daily-email-backup-host" "$SCRIPTS/postinstall"
chmod 644 "$APP/daily-email-backup-host.js" "$APP/Install Thunderbird Add-on.xpi" "$APP/SETUP.txt" "$MANIFEST_DIR/com.local.daily_email_backup.json" "$AGENT_DIR/com.local.daily-email-backup.wake.plist"
pkgbuild --root "$PAYLOAD" --scripts "$SCRIPTS" --identifier "com.aryanxch.dailyemailbackup" --version "$VERSION" --install-location / "$OUTPUT"
echo "Created $OUTPUT"
