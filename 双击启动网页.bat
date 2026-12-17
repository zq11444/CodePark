@echo off
title CODEPARK Server
cd /d "%~dp0"
setlocal EnableDelayedExpansion

set "URL=http://localhost:3000/index.html"

rem Locate Node.exe: prefer PATH, then the standard install location
set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"
)

echo.
echo  Starting CODEPARK local server...
echo  URL: !URL!
echo  The server runs in a minimized window. Close that window to stop it.
echo.

start "CODEPARK Server" /min "%NODE_EXE%" "%~dp0tools\server.mjs"

rem Wait for the server to respond before opening the browser
set /a TRIES=0
:wait
"%NODE_EXE%" -e "require('http').get('!URL!',function(r){process.exit(r.statusCode===200?0:1)}).on('error',function(){process.exit(1)})" >nul 2>&1
if not errorlevel 1 goto :open
set /a TRIES+=1
if !TRIES! GEQ 20 goto :failed
timeout /t 1 /nobreak >nul
goto :wait

:open
start "" "!URL!"
echo  Browser opened.
echo.
pause
exit /b 0

:failed
echo  ERROR: server did not respond within 20 seconds.
echo  Check that port 3000 is free and Node.js is installed.
echo.
pause
exit /b 1
