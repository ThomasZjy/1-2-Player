@echo off
setlocal
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="
set "PT_REACT=0"
start "" "%~dp0runtime\playbacktool.exe" --no-sandbox
