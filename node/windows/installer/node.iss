; The node's installer for Windows (plan H55), made by build.ts with Inno
; Setup. For one person's own account, so it asks for no administrator. The
; program goes in {userpf}\Cyberspace Node; what's the owner's own (settings,
; token, sign-ins) in {localappdata}\Cyberspace Node, which a newer version
; leaves alone.
;
; Without questions, for trying it: /VERYSILENT /CONFIG=node.json
; /TOKEN=node-token.txt /FOLDER=DIR [/DRIVE=N] [/ATSIGNIN=0]

#ifndef Stage
  #error Built by build.ts, which says where the files are
#endif

[Setup]
AppId={{6B1F0B52-6B7E-4C55-9C35-2B7B4B3C9E11}
AppName=Cyberspace Node
AppVersion={#Version}
AppVerName=Cyberspace Node {#Version}
AppPublisher=Nexus Lounge
AppPublisherURL=https://github.com/zerosquaredio/nexus-lounge
VersionInfoVersion={#Version}
PrivilegesRequired=lowest
DefaultDirName={userpf}\Cyberspace Node
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
SetupIconFile=node.ico
WizardImageFile=side.png
WizardSmallImageFile=small.png
UninstallDisplayIcon={app}\CyberspaceNode.exe
CloseApplications=no
OutputDir={#Out}
OutputBaseFilename=CyberspaceNodeSetup-{#Version}

[Messages]
WelcomeLabel1=Set up your Cyberspace node
FinishedHeadingLabel=Your node is ready
WelcomeLabel2=This sets up a node on your computer: a small program that shows the hub the folder you choose, so your files open in the shared world.%n%nYou'll need the two files your hub gives you: on its website, open Your node and press New token.
FinishedLabel=Look for its icon by the clock: it opens the node's settings, and stops it.

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[InstallDelete]
Type: filesandordirs; Name: "{app}\src"

[Icons]
Name: "{userprograms}\Cyberspace Node"; Filename: "{app}\CyberspaceNode.exe"; Comment: "Runs your node, and opens its settings"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "CyberspaceNode"; ValueData: """{app}\CyberspaceNode.exe"" --background"; Check: WantsAtSignIn
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "CyberspaceNode"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\CyberspaceNode.exe"; Description: "Start my node now, and open its settings"; Flags: nowait postinstall skipifsilent

[Code]
var
  FilesPage: TInputFileWizardPage;
  FolderPage: TInputDirWizardPage;
  HowPage: TWizardPage;
  AtSignIn: TNewCheckBox;
  Letters: TNewComboBox;

function GetLogicalDrives: Cardinal; external 'GetLogicalDrives@kernel32.dll stdcall';

function DataDir: String;
begin
  Result := ExpandConstant('{localappdata}\Cyberspace Node');
end;

function IsSetUp: Boolean;
begin
  Result := FileExists(DataDir + '\node.json');
end;

{ The newest of the files called Name*.Ext that was downloaded, a browser's
  "node (1).json" among them }
function Downloaded(Name, Ext: String): String;
var
  Dir: String;
  F: TFindRec;
  Best: Int64;
  T: Int64;
begin
  Result := '';
  Best := 0;
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders', '{374DE290-123F-4565-9164-39C4925E467B}', Dir) then
    Dir := ExpandConstant('{%USERPROFILE}\Downloads');
  if FindFirst(Dir + '\' + Name + '*' + Ext, F) then
  try
    repeat
      T := Int64(F.LastWriteTime.dwHighDateTime) * 4294967296 + F.LastWriteTime.dwLowDateTime;
      if (F.Attributes and FILE_ATTRIBUTE_DIRECTORY = 0) and (T > Best) and
         ((CompareText(F.Name, Name + Ext) = 0) or (Pos(Name + ' (', Lowercase(F.Name)) = 1)) then
      begin
        Best := T;
        Result := Dir + '\' + F.Name;
      end;
    until not FindNext(F);
  finally
    FindClose(F);
  end;
end;

function Letter: String;
begin
  Result := '';
  if WizardSilent then
    Result := ExpandConstant('{param:DRIVE|}')
  else if Letters.ItemIndex > 0 then
    Result := Copy(Letters.Items[Letters.ItemIndex], 1, 1);
end;

function WantsAtSignIn: Boolean;
begin
  Result := (not IsSetUp or (ExpandConstant('{param:ATSIGNIN|}') <> '')) and AtSignIn.Checked;
end;

procedure InitializeWizard;
var
  Words: TNewStaticText;
  Drives: Cardinal;
  I: Integer;
begin
  FilesPage := CreateInputFilePage(wpWelcome, 'The files from your hub',
    'Which files did your hub give you?',
    'On your hub''s website, open Your node and press New token. Save both files, then choose them here.');
  FilesPage.Add('The token (node-token.txt):', 'Text files|*.txt|All files|*.*', '.txt');
  FilesPage.Add('The settings (node.json):', 'JSON files|*.json|All files|*.*', '.json');
  FilesPage.Values[0] := ExpandConstant('{param:TOKEN|}');
  FilesPage.Values[1] := ExpandConstant('{param:CONFIG|}');
  if not WizardSilent then
  begin
    if FilesPage.Values[0] = '' then FilesPage.Values[0] := Downloaded('node-token', '.txt');
    if FilesPage.Values[1] = '' then FilesPage.Values[1] := Downloaded('node', '.json');
  end;

  FolderPage := CreateInputDirPage(FilesPage.ID, 'The folder to show',
    'Which folder should your node show?',
    'Everything in it can be opened from the shared world, by you alone until you share it.',
    False, 'Cyberspace');
  FolderPage.Add('');
  Words := TNewStaticText.Create(FolderPage);
  Words.Parent := FolderPage.Surface;
  Words.AutoSize := False;
  Words.WordWrap := True;
  Words.Width := FolderPage.SurfaceWidth;
  Words.Caption := 'A new folder is a good start: it''s made for you if it isn''t there. You can add more folders later, in the node''s settings.';
  Words.Top := FolderPage.Edits[0].Top + FolderPage.Edits[0].Height + ScaleY(16);
  Words.AdjustHeight;
  FolderPage.Values[0] := ExpandConstant('{param:FOLDER|{%USERPROFILE}\Cyberspace}');

  HowPage := CreateCustomPage(FolderPage.ID, 'How it runs', 'Two things to choose. You can change the first at any time.');
  AtSignIn := TNewCheckBox.Create(HowPage);
  AtSignIn.Parent := HowPage.Surface;
  AtSignIn.Width := HowPage.SurfaceWidth;
  AtSignIn.Height := ScaleY(20);
  AtSignIn.Caption := '&Start my node when I sign in to Windows';
  AtSignIn.Checked := ExpandConstant('{param:ATSIGNIN|1}') <> '0';

  Words := TNewStaticText.Create(HowPage);
  Words.Parent := HowPage.Surface;
  Words.Top := ScaleY(40);
  Words.Width := HowPage.SurfaceWidth;
  Words.WordWrap := True;
  Words.Caption := 'Give the folder a &drive letter, so it''s easy to find in File Explorer:';
  Letters := TNewComboBox.Create(HowPage);
  Letters.Parent := HowPage.Surface;
  Letters.Top := Words.Top + Words.Height + ScaleY(8);
  Letters.Width := ScaleX(160);
  Letters.Style := csDropDownList;
  Words.FocusControl := Letters;
  Letters.Items.Add('No drive letter');
  Drives := GetLogicalDrives;
  for I := 3 to 25 do
    if Drives and (Cardinal(1) shl I) = 0 then
      Letters.Items.Add(Chr(65 + I) + ':');
  Letters.ItemIndex := 0;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  if IsSetUp then
    Result := 'A newer version of the program. Your node''s settings stay as they are.'
  else
  begin
    Result := 'The folder to show:' + NewLine + Space + FolderPage.Values[0] + NewLine + NewLine + 'Drive letter:' + NewLine + Space;
    if Letter = '' then Result := Result + 'none' else Result := Result + Letter + ':';
    Result := Result + NewLine + NewLine + 'Starts when you sign in to Windows:' + NewLine + Space;
    if AtSignIn.Checked then Result := Result + 'yes' else Result := Result + 'no';
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := IsSetUp and ((PageID = FilesPage.ID) or (PageID = FolderPage.ID) or (PageID = HowPage.ID));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  I: Integer;
begin
  Result := True;
  if CurPageID = FilesPage.ID then
    for I := 0 to 1 do
      if Result and not FileExists(FilesPage.Values[I]) then
      begin
        MsgBox('Choose both files first. Your hub gives them to you: open Your node on its website, and press New token.', mbInformation, MB_OK);
        Result := False;
      end;
end;

{ The node's own check of what was chosen, or its setting up; what's wrong, or '' }
function SetUp(Dir: String; Checking: Boolean): String;
var
  Args, Said: String;
  Code: Integer;
  Words: AnsiString;
begin
  Result := '';
  Said := ExpandConstant('{tmp}\said.txt');
  DeleteFile(Said);
  Args := AddQuotes(Dir + '\src\setup.ts') + ' --data ' + AddQuotes(DataDir) + ' --config ' + AddQuotes(FilesPage.Values[1]) +
    ' --token ' + AddQuotes(FilesPage.Values[0]) + ' --folder ' + AddQuotes(RemoveBackslashUnlessRoot(FolderPage.Values[0])) + ' --say ' + AddQuotes(Said);
  if Letter <> '' then Args := Args + ' --drive ' + Letter;
  if Checking then Args := Args + ' --check';
  if not Exec(Dir + '\node.exe', Args, Dir, SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := 'The node''s program couldn''t be run: ' + SysErrorMessage(Code)
  else if Code <> 0 then
    if LoadStringFromFile(Said, Words) and (Length(Words) > 3) then
      Result := UTF8Decode(Copy(Words, 4, Length(Words)))
    else
      Result := 'It couldn''t be set up (' + IntToStr(Code) + ').';
end;

function StopIt: Boolean;
var
  Code: Integer;
begin
  Result := True;
  if FileExists(ExpandConstant('{app}\CyberspaceNode.exe')) then
    Result := Exec(ExpandConstant('{app}\CyberspaceNode.exe'), '--stop', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not IsSetUp then
  begin
    ExtractTemporaryFiles('{app}\node.exe');
    ExtractTemporaryFiles('{app}\package.json');
    ExtractTemporaryFiles('{app}\src\*');
    Result := SetUp(ExpandConstant('{tmp}') + '\{app}', True);
    if Result <> '' then
      Result := Result + #13#10#13#10 + 'Go back to choose again. Nothing has been installed.';
  end;
  if (Result = '') and not StopIt then
    Result := 'Your node is running and couldn''t be stopped. Stop it from its icon by the clock, then try again.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Why: String;
begin
  if (CurStep = ssPostInstall) and not IsSetUp then
  begin
    Why := SetUp(ExpandConstant('{app}'), False);
    if Why <> '' then
      SuppressibleMsgBox('Your node is installed, but not set up: ' + Why + #13#10#13#10 + 'Run this installer again to try once more.', mbError, MB_OK, IDOK);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    StopIt;
    Exec(ExpandConstant('{app}\CyberspaceNode.exe'), '--remove-drive', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  if (CurUninstallStep = usPostUninstall) and DirExists(DataDir) then
    if SuppressibleMsgBox('Remove your node''s settings, its token and its sign-ins too?' + #13#10#13#10 +
      'Choose No if you might install it again. The files in the folders it showed stay where they are either way.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(DataDir, True, True, True);
end;
