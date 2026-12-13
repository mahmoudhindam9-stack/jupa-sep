$InstallerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $InstallerDir
$ServerScript = Join-Path $InstallerDir "run-local-server.mjs"
$Port = 4173
$AppUrl = "http://127.0.0.1:$Port"

# Ensure PATH includes standard Node.js directory
if (Test-Path "C:\Program Files\nodejs") {
  $env:Path = "C:\Program Files\nodejs;" + $env:Path
}

function Test-RestocashServer {
  try {
    $resp = Invoke-WebRequest -Uri "$AppUrl/api/health" -UseBasicParsing -TimeoutSec 2
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

# Start offline local server silently if not already running
if (-not (Test-RestocashServer)) {
  Start-Process -FilePath "node" -ArgumentList "`"$ServerScript`"" -WorkingDirectory $RootDir -WindowStyle Hidden
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-RestocashServer) { break }
  }
} else {
  # Server already running: fire a non-blocking update check so latest GitHub updates arrive immediately
  try {
    Start-Job -ScriptBlock {
      param($u)
      try { Invoke-WebRequest -Uri "$u/api/check-update" -UseBasicParsing -TimeoutSec 5 | Out-Null } catch {}
    } -ArgumentList $AppUrl | Out-Null
  } catch {}
}

# 1. Preferred: Launch built-in standalone Electron desktop window (NO external browser required)
$DesktopShellDir = Join-Path $InstallerDir "desktop-shell"
$ElectronExe = Join-Path $DesktopShellDir "node_modules\electron\dist\electron.exe"
if (Test-Path $ElectronExe) {
  Start-Process -FilePath $ElectronExe -ArgumentList "`"$DesktopShellDir`"" -WorkingDirectory $RootDir
  exit 0
}

# 2. Fallback: Launch in standalone app window mode via Edge or Chrome if Electron is unavailable
$EdgePaths = @(
  "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$ChromePaths = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$BrowserExe = $null
foreach ($p in ($EdgePaths + $ChromePaths)) {
  if (Test-Path $p) { $BrowserExe = $p; break }
}

if ($BrowserExe) {
  Start-Process -FilePath $BrowserExe -ArgumentList "--app=$AppUrl --start-maximized"
} else {
  Start-Process $AppUrl
}
