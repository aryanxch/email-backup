#define MyAppName "Daily Email Backup"
#define MyAppVersion "0.2.0"
#define MyAppPublisher "aryanxch"
#define MyAppURL "https://github.com/aryanxch/email-backup"
#define HostName "com.local.daily_email_backup"

[Setup]
AppId={{8B1B6E93-B9C3-4E91-9A2B-FDD1E043BFFA}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={localappdata}\Daily Email Backup
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\release
OutputBaseFilename=DailyEmailBackup-windows-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
InfoAfterFile=SETUP.txt

[Files]
Source: "..\release\windows\node.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\windows\daily-email-backup-host.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\windows\daily-email-backup-host.cmd"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\windows\thunderbird-email-backup.xpi"; DestDir: "{app}"; DestName: "Install Thunderbird Add-on.xpi"; Flags: ignoreversion
Source: "SETUP.txt"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Mozilla\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\com.local.daily_email_backup.json"; Flags: uninsdeletekey

[UninstallRun]
Filename: "schtasks.exe"; Parameters: "/Delete /TN DailyEmailBackupWake-aryanxch /F"; Flags: runhidden

[UninstallDelete]
Type: files; Name: "{app}\com.local.daily_email_backup.json"

[Code]
function GetThunderbirdPath(Param: String): String;
var
  Version, Key: String;
begin
  Result := '';
  if RegQueryStringValue(HKLM, 'SOFTWARE\Mozilla\Mozilla Thunderbird', 'CurrentVersion', Version) then begin
    Key := 'SOFTWARE\Mozilla\Mozilla Thunderbird\' + Version + '\Main';
    RegQueryStringValue(HKLM, Key, 'PathToExe', Result);
  end;
  if (Result = '') and FileExists(ExpandConstant('{autopf}\Mozilla Thunderbird\thunderbird.exe')) then
    Result := ExpandConstant('{autopf}\Mozilla Thunderbird\thunderbird.exe');
  if (Result = '') and FileExists(ExpandConstant('{autopf32}\Mozilla Thunderbird\thunderbird.exe')) then
    Result := ExpandConstant('{autopf32}\Mozilla Thunderbird\thunderbird.exe');
end;

function QuoteForCommand(Value: String): String;
begin
  Result := '"' + Value + '"';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Manifest, Content, Thunderbird, Parameters: String;
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then begin
    Manifest := ExpandConstant('{app}\com.local.daily_email_backup.json');
    Content := '{' + #13#10 +
      '  "name": "com.local.daily_email_backup",' + #13#10 +
      '  "description": "Daily Email Backup local writer",' + #13#10 +
      '  "path": "' + StringChangeEx(ExpandConstant('{app}\daily-email-backup-host.cmd'), '\', '\\', True) + '",' + #13#10 +
      '  "type": "stdio",' + #13#10 +
      '  "allowed_extensions": ["daily-email-backup@local"]' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(Manifest, Content, False);
    Thunderbird := GetThunderbirdPath('');
    if FileExists(Thunderbird) then begin
      Parameters := '/Create /TN DailyEmailBackupWake-aryanxch /TR ' + QuoteForCommand(QuoteForCommand(Thunderbird)) + ' /SC DAILY /ST 02:00 /F';
      Exec(ExpandConstant('{sys}\schtasks.exe'), Parameters, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;
