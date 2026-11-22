@echo off
setlocal
cd /d "%~dp0"

rem Kill stale pre-fix processes so an old main process cannot keep the error dialog open.
taskkill /F /IM 1-2-Player.exe >nul 2>&1
taskkill /F /IM 1-2-Player-app.exe >nul 2>&1
taskkill /F /IM playbacktool.exe >nul 2>&1
set "ELECTRON_RUN_AS_NODE="

if exist "%~dp0dist\1-2-Player\1-2-Player.exe" (
  start "" "%~dp0dist\1-2-Player\1-2-Player.exe" --no-sandbox
  exit /b 0
)

set "ELECTRON_RUN_AS_NODE="
set "PT_REACT=1"
start "" "%~dp0runtime\playbacktool.exe" --no-sandbox
