# Thunderbird Email Backup

A local-first daily email backup for Thunderbird 128+ on macOS and Windows.

It has two pieces:

- **MailExtension** (`extension/`) finds every configured account and folder, reads each message, and asks the local helper to save it as an `.eml` file.
- **Native helper** (`native-host/`) writes to the user-selected folder and maintains a manifest so completed messages are not exported twice.

No email content, credentials, or metadata is sent to a server.

## Install (recommended)

1. Open [GitHub Releases](https://github.com/aryanxch/email-backup/releases) and download the installer for the computer:

   - Windows: `DailyEmailBackup-windows-x64-setup.exe`
   - macOS Apple Silicon: `DailyEmailBackup-macos-arm64.pkg`
   - macOS Intel: `DailyEmailBackup-macos-x86_64.pkg`

2. Open the download and complete the installer. It installs the local backup writer and registers the daily 2:00 AM wake-up task.
3. In Thunderbird, choose **Add-ons and Themes → gear menu → Install Add-on From File**, then select the bundled `Install Thunderbird Add-on.xpi` file. Approve its permission prompt.
4. Click the **Email Backup** toolbar button, choose an absolute backup-folder path and daily time, then click **Save and back up now**.

No Node.js, terminal commands, or manual native-host registration are needed for installed releases. The one Thunderbird add-on approval is intentionally required: Thunderbird does not let an installer silently grant all-email access.

The installers are not yet code-signed or notarized; macOS and Windows may show a warning until signing certificates are configured.

## Build from source

1. Install [Node.js 20 or later](https://nodejs.org/).
2. Clone this repository and enter it:

   ```sh
   git clone https://github.com/aryanxch/email-backup.git
   cd email-backup
   ```

3. Build the Thunderbird add-on:

   ```sh
   npm run package:addon
   ```

4. Run the platform installer below.
5. In Thunderbird, install `dist/thunderbird-email-backup.xpi` from **Add-ons and Themes → gear menu → Install Add-on From File**.
6. Click the **Email Backup** toolbar button, enter an absolute backup-folder path, choose a daily time, and click **Save and back up now**.

The add-on scans every Thunderbird account and all folders. It then performs an incremental backup at the configured daily time whenever Thunderbird is open. If Thunderbird was closed at that time, the overdue backup starts on the next Thunderbird launch. The included macOS and Windows installers also register a 2:00 AM per-user wake task that starts Thunderbird so the overdue backup can run; it can be removed if the user does not want Thunderbird started automatically.

The first backup can take a long time for 20 accounts. Thunderbird must remain open and connected until it finishes.

## Folder layout

```
chosen-backup-folder/
  account@example.com/
    Inbox/2026-07-16/20260716_091503_Invoice.eml
  .thunderbird-email-backup/
    manifest.json
    status.json
```

The hidden state directory is required for de-duplication and status. Do not delete it unless you intentionally want a complete re-export.

Email backup data is sensitive. Choose a private folder that only the user can access. The helper creates account and message directories with private permissions; on Windows it also removes inherited access from those directories. It intentionally does not alter permissions on the backup root itself, because that folder may contain unrelated files.

## Development

```sh
npm run package:addon
npm run test
```

Use Thunderbird's **Tools → Developer Tools → Debug Add-ons** page to temporarily load `extension/manifest.json` while developing.

## Installers

### macOS

```sh
sh scripts/install-macos.sh
```

This registers the native-messaging manifest in `~/Library/Mozilla/NativeMessagingHosts/` for the current user. Enter the same local path in the extension setup screen.

### Windows

Run PowerShell (not as Administrator) and execute:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\install-windows.ps1
```

It registers the native-messaging manifest under the current user's registry hive.

To remove the optional wake task later, use `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.local.daily-email-backup.wake.plist` on macOS, or `Unregister-ScheduledTask -TaskName 'DailyEmailBackupWake-aryanxch' -Confirm:$false` in PowerShell on Windows.

## Security model

The add-on asks Thunderbird only for account/folder information, read access to messages, alarms, storage, and permission to communicate with the named local helper. The helper only accepts paths relative to the backup folder selected in the extension. It does not run network requests or read Thunderbird's passwords.

## Production packaging

Pushing a version tag such as `v0.2.0` builds installer assets through the GitHub Actions workflow. The release packages bundle Node only as an internal runtime for the local helper; end users do not install Node. Before broad distribution, configure Windows code signing and macOS Developer ID signing/notarization. Thunderbird still shows its own add-on permission prompt by design.
