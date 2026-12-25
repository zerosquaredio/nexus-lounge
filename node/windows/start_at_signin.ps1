#  Start this node when you sign in to Windows, in a small window on the
#  taskbar, or stop doing so. A shortcut in your own Startup folder: it needs
#  no administrator, and Windows lists it under Settings > Apps > Startup.
#
#    powershell -ExecutionPolicy Bypass -File windows\start_at_signin.ps1
#    powershell -ExecutionPolicy Bypass -File windows\start_at_signin.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $PSScriptRoot
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'Cyberspace node.lnk'

if ($Remove) {
    if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link }
    Write-Output "Your node won't start with Windows. If it's running now, it goes on until you close its window."
    exit 0
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $node) { throw 'Node.js is not installed: get version 24 or newer from https://nodejs.org/' }
$version = & $node -p 'process.versions.node'
if ([int]($version.Split('.')[0]) -lt 24) { throw "This node needs Node.js 24 or newer; this computer has $version." }
if (-not (Test-Path -LiteralPath (Join-Path $here 'node.json'))) { throw "There is no node.json in $here yet: README.md says how to make it." }

$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = Join-Path $PSScriptRoot 'run_node.cmd'
$s.WorkingDirectory = $here
$s.WindowStyle = 7
$s.IconLocation = "$node,0"
$s.Description = 'Runs your Cyberspace node'
$s.Save()
Write-Output "Your node starts when you sign in to Windows, from now on: $link"
