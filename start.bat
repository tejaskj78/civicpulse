@echo off
rem CivicPulse - double-click to set up and start everything (Windows).
rem Safe to run again: finished steps are skipped.
setlocal EnableExtensions EnableDelayedExpansion
title CivicPulse setup
cd /d "%~dp0"
set "ROOT=%~dp0"
set "SERVER=%ROOT%server"
set "CLIENT=%ROOT%client"
set "LOG=%ROOT%setup.log"
echo CivicPulse setup log %DATE% %TIME%> "%LOG%"

echo.
echo CivicPulse local setup
echo.
echo ==^> Checking Node.js (need 20.19 or newer)
where node >nul 2>nul || goto :installnode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)" || goto :installnode
for /f %%v in ('node -v') do echo     Node.js %%v found

echo.
echo ==^> Preparing configuration
if not exist "%SERVER%\.env" (
  for /f %%s in ('node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"') do set "SECRET=%%s"
  > "%SERVER%\.env" (
    echo DATABASE_URL=postgresql://postgres:postgres@localhost:5433/civicpulse
    echo JWT_SECRET=!SECRET!
    echo PORT=4000
    echo CORS_ORIGINS=http://localhost:5180
  )
  echo     Created server\.env
) else (
  echo     server\.env already exists
)
if not exist "%CLIENT%\.env.local" (
  echo.
  echo     Optional: a Google Maps API key and Map ID - see docs\GOOGLE_CLOUD_SETUP.md
  echo     Press Enter twice to use the free OpenStreetMap instead. You can add a key later in client\.env.local
  set "GKEY="
  set "GMAPID="
  set /p "GKEY=    Google Maps API key: "
  set /p "GMAPID=    Google Maps Map ID: "
  > "%CLIENT%\.env.local" (
    echo VITE_GOOGLE_MAPS_API_KEY=!GKEY!
    echo VITE_GOOGLE_MAPS_MAP_ID=!GMAPID!
    echo VITE_API_URL=
    echo VITE_DEFAULT_CENTER=12.9716,77.5946
    echo VITE_DEFAULT_ZOOM=12
    echo VITE_PLACES_REGION_CODES=in
  )
  echo     Created client\.env.local
) else (
  echo     client\.env.local already exists
)

echo.
echo ==^> Installing/updating packages - slow the first time, quick after that
pushd "%SERVER%"
call npm install --no-audit --no-fund --loglevel=error || goto :fail
popd
pushd "%CLIENT%"
call npm install --no-audit --no-fund --loglevel=error || goto :fail
popd

echo.
echo ==^> Starting the local database (window: CivicPulse DB)
node "%SERVER%\scripts\wait-port.mjs" 5433 1 || start "CivicPulse DB" /D "%SERVER%" cmd /k npm run db:local
node "%SERVER%\scripts\wait-port.mjs" 5433 120 || (echo     The database did not start. Check the CivicPulse DB window. & goto :fail)
echo     Database running on port 5433

echo.
echo ==^> Creating tables
pushd "%SERVER%"
echo     (details are saved in setup.log)
call npm run db:migrate >> "%LOG%" 2>&1 || goto :fail
call npm run db:seed >> "%LOG%" 2>&1 || goto :fail
call npm run db:remove-demo >> "%LOG%" 2>&1 || goto :fail
echo     Database ready - departments set up, no demo complaints
popd

echo.
echo ==^> Starting the API and the website
node "%SERVER%\scripts\wait-port.mjs" 4000 1 || start "CivicPulse API" /D "%SERVER%" cmd /k npm run dev
node "%SERVER%\scripts\wait-port.mjs" 5180 1 || start "CivicPulse Web" /D "%CLIENT%" cmd /k npm run dev
node "%SERVER%\scripts\wait-port.mjs" 4000 90 || (echo     The API did not start. Check the CivicPulse API window. & goto :fail)
node "%SERVER%\scripts\wait-port.mjs" 5180 90 || (echo     The website did not start. Check the CivicPulse Web window. & goto :fail)

start "" http://localhost:5180
echo.
echo CivicPulse is running at http://localhost:5180
echo First time? Click "Report issue" and create an account - the first account becomes the admin.
echo To stop everything, close the three CivicPulse windows.
echo.
pause
exit /b 0

:installnode
where winget >nul 2>nul || goto :nodemanual
echo     Installing Node.js LTS with winget. Approve the Windows prompt if one appears.
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
echo.
echo     Node.js is installed. Close this window and double-click start.bat again.
pause
exit /b 0

:nodemanual
start "" https://nodejs.org/en/download
echo     Please install Node.js LTS from the page that just opened, then double-click start.bat again.
pause
exit /b 1

:fail
echo.
if exist "%LOG%" (
  echo ---- last lines of setup.log ----
  powershell -NoProfile -Command "Get-Content -Tail 25 -LiteralPath $env:LOG"
)
echo.
echo Setup stopped because of the error above.
pause
exit /b 1
