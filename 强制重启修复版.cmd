@echo off
setlocal
cd /d "%~dp0"

echo [1/3] Closing old 1-2-Player / playbacktool processes...
taskkill /F /IM 1-2-Player.exe >nul 2>&1
taskkill /F /IM 1-2-Player-app.exe >nul 2>&1
taskkill /F /IM playbacktool.exe >nul 2>&1
set "ELECTRON_RUN_AS_NODE="

echo [2/3] Starting latest build...
if exist "%~dp0dist\1-2-Player\1-2-Player.exe" (
  start "" "%~dp0dist\1-2-Player\1-2-Player.exe" --no-sandbox
  exit /b 0
)

echo [3/3] Packaged build not found, starting dev build...
set "ELECTRON_RUN_AS_NODE="
set "PT_REACT=1"
start "" "%~dp0runtime\playbacktool.exe" --no-sandbox
