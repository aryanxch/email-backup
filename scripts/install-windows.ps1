$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Node = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $Node) { throw 'Node.js 20+ is required. Install it, then run this script again.' }
$Host = Join-Path $Root 'native-host\daily-email-backup-host.js'
$ManifestDir = Join-Path $env:LOCALAPPDATA 'DailyEmailBackup'
$Manifest = Join-Path $ManifestDir 'com.local.daily_email_backup.json'
$Launcher = Join-Path $ManifestDir 'daily-email-backup-host.cmd'
New-Item -ItemType Directory -Force -Path $ManifestDir | Out-Null
$launcherContent = "@echo off`r`n`"$Node`" `"$Host`"`r`n"
[System.IO.File]::WriteAllText($Launcher, $launcherContent, [System.Text.UTF8Encoding]::new($false))
$manifestObject = [ordered]@{
    name = 'com.local.daily_email_backup'
    description = 'Daily Email Backup local writer'
    path = $Launcher
    type = 'stdio'
    allowed_extensions = @('daily-email-backup@local')
}
[System.IO.File]::WriteAllText($Manifest, ($manifestObject | ConvertTo-Json -Compress), [System.Text.UTF8Encoding]::new($false))
$key = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.local.daily_email_backup'
New-Item -Path $key -Force | Out-Null
Set-ItemProperty -Path $key -Name '(Default)' -Value $Manifest
$Thunderbird = (Get-Command thunderbird.exe -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $Thunderbird) {
    $candidates = @(
        (Join-Path ${env:ProgramFiles} 'Mozilla Thunderbird\thunderbird.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Mozilla Thunderbird\thunderbird.exe')
    ) | Where-Object { $_ -and (Test-Path $_) }
    $Thunderbird = $candidates | Select-Object -First 1
}
if ($Thunderbird) {
    $action = New-ScheduledTaskAction -Execute $Thunderbird
    $trigger = New-ScheduledTaskTrigger -Daily -At 2:00AM
    Register-ScheduledTask -TaskName 'DailyEmailBackupWake-aryanxch' -Action $action -Trigger $trigger -Description 'Starts Thunderbird so Daily Email Backup can run.' -Force | Out-Null
    Write-Host 'Registered a 2:00 AM Thunderbird wake task.'
} else {
    Write-Warning 'Thunderbird was not found, so no wake task was registered. Open Thunderbird daily or create the task after installing Thunderbird.'
}
Write-Host "Installed native helper registration at $Manifest"
