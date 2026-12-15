@echo off
cd /d "%~dp0"
for %%F in ("%~dp0release\Restocash-ERP-Setup-*.exe") do (
  start "" "%%~fF"
  exit /b 0
)
for %%F in (package.json package-lock.json tsconfig.json vercel.json metadata.json .hidden .gitignore .env.example node_modules dist) do (
  if exist "%~dp0%%F" attrib +h "%~dp0%%F" >nul 2>&1
)
if exist "%~dp0app\installer\windows-installer.ps1" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0app\installer\windows-installer.ps1"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0installer\windows-installer.ps1"
)
exit /b 0
