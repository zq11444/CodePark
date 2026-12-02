@echo off
title DRIVE LAND Server
cd /d "%~dp0"

echo.
echo  Starting DRIVE LAND local server...
echo  URL: http://localhost:3000/driving-world/index.html
echo  Keep this window open. Press Ctrl+C to stop.
echo.

start "" "http://localhost:3000/driving-world/index.html"

set "NODE_EXE=C:\Users\11836\.workbuddy\binaries\node\versions\22.22.2-3\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
"%NODE_EXE%" server.mjs

pause
