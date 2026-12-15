@echo off
cd /d "%~dp0"
echo ============================================================
echo   Restocash ERP - Standalone Windows (.exe) Builder
echo ============================================================
where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  ) else (
    echo [ERROR] Node.js 22+ is required on the build PC to generate the .exe installer.
    echo Once generated, the .exe runs on any Windows PC WITHOUT Node.js.
    pause
    exit /b 1
  )
)
call node installer\build-windows-exe.mjs
if errorlevel 1 (
  echo.
  echo [FAILED] Could not build Windows EXE. Check the output above.
  pause
  exit /b 1
)
echo.
echo [SUCCESS] Standalone Windows EXE files are ready inside the "release" folder!
if exist "%~dp0release" start "" explorer "%~dp0release"
pause
