@echo off
setlocal
cd /d "%~dp0"
set LOG=%~dp0publish.log
echo CivicPulse - publishing to https://github.com/tejaskj78/civicpulse
echo ==== %date% %time% ==== > "%LOG%"

where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed. Installing it with winget...
  echo git missing, running winget >> "%LOG%"
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements >> "%LOG%" 2>&1
  set "PATH=%PATH%;C:\Program Files\Git\cmd"
)
where git >nul 2>nul
if errorlevel 1 (
  echo Git still not found. Close this window, open a new one, and run this file again.
  echo GIT_NOT_FOUND >> "%LOG%"
  pause
  exit /b 1
)
git --version >> "%LOG%" 2>&1

if not exist ".git" git init -b main >> "%LOG%" 2>&1

git config user.name >nul 2>nul || git config user.name "Tejas K J"
git config user.email >nul 2>nul || git config user.email "tejaskj78@users.noreply.github.com"

git add -A >> "%LOG%" 2>&1
if exist commit-message.txt (
  git reset -q commit-message.txt
  git commit -F commit-message.txt >> "%LOG%" 2>&1
  del commit-message.txt
) else (
  git commit -m "Update CivicPulse" >> "%LOG%" 2>&1
)
git branch -M main >> "%LOG%" 2>&1
git remote remove origin >nul 2>nul
git remote add origin https://github.com/tejaskj78/civicpulse.git >> "%LOG%" 2>&1

echo.
echo Pushing... if a GitHub sign-in window opens, choose "Sign in with your browser".
git push -u origin main >> "%LOG%" 2>&1
if errorlevel 1 (
  echo PUSH_FAILED >> "%LOG%"
  echo.
  echo Push failed - see publish.log
) else (
  echo PUSH_OK >> "%LOG%"
  echo.
  echo Done! https://github.com/tejaskj78/civicpulse
)
pause
