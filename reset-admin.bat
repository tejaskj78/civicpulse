@echo off
rem CivicPulse - forgot the admin password? Double-click this.
rem Shows the admin account and lets you set a new password (typed hidden).
setlocal
title CivicPulse - reset admin password
cd /d "%~dp0server"
node scripts\wait-port.mjs 5433 1
if errorlevel 1 (
  echo Starting the local database...
  start "CivicPulse DB" /D "%~dp0server" cmd /k npm run db:local
  node scripts\wait-port.mjs 5433 120
  if errorlevel 1 (
    echo The database did not start. Check the CivicPulse DB window.
    pause
    exit /b 1
  )
)
echo.
call npm run --silent admin:reset
echo.
pause
