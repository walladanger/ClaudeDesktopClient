@echo off
setlocal enabledelayedexpansion
title Carbon Desk Client
cd /d "%~dp0"

echo.
echo   Carbon Desk Client
echo   ==============
echo.

REM ---- Node present? -------------------------------------------------------
where node >nul 2>&1
if errorlevel 1 (
  echo   [X] Node.js is not installed, or not on your PATH.
  echo       Install the LTS build from https://nodejs.org and run this again.
  echo.
  pause
  exit /b 1
)

REM ---- Dependencies --------------------------------------------------------
if not exist "node_modules" (
  echo   [1/3] Installing dependencies. First run only, takes a minute...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :installfailed
) else (
  echo   [1/3] Dependencies present.
)

REM ---- Electron binary -----------------------------------------------------
REM The npm package is just a wrapper; the real binary is downloaded by a
REM postinstall script that often fails behind proxies or antivirus.
if not exist "node_modules\electron\dist\electron.exe" (
  echo   [2/3] Electron binary missing. Downloading...
  call node ".\node_modules\electron\install.js"
  if not exist "node_modules\electron\dist\electron.exe" (
    echo         Direct download failed. Retrying via mirror...
    set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
    call node ".\node_modules\electron\install.js"
  )
  if not exist "node_modules\electron\dist\electron.exe" goto :electronfailed
  echo         Electron installed.
) else (
  echo   [2/3] Electron ready.
)

REM ---- Local models (optional, non-fatal) ----------------------------------
where ollama >nul 2>&1
if not errorlevel 1 (
  curl -s -m 2 http://localhost:11434/api/tags >nul 2>&1
  if errorlevel 1 (
    echo   [+] Starting Ollama for local models...
    start "" /min ollama serve
  ) else (
    echo   [+] Ollama already running.
  )
)

REM ---- Build + launch ------------------------------------------------------
echo   [3/3] Building interface...
call npx vite build
if errorlevel 1 goto :buildfailed

echo.
echo   Starting. This window can be minimised, but closing it closes the app.
echo.
call npx electron .
exit /b 0

REM ---- Failure paths -------------------------------------------------------
:installfailed
echo.
echo   [X] npm install failed.
echo       Most common cause: a previous 'npm audit fix --force' upgraded Vite
echo       past what the React plugin supports. To repair:
echo.
echo         npm pkg set devDependencies.vite="^5.4.11"
echo         rmdir /s /q node_modules
echo         del package-lock.json
echo         npm install
echo.
pause
exit /b 1

:electronfailed
echo.
echo   [X] Electron's binary would not download.
echo       Usually a proxy, firewall or antivirus blocking GitHub releases.
echo       Try running fix-electron.bat, or set a proxy first:
echo.
echo         set HTTPS_PROXY=http://your-proxy:port
echo.
echo       The app logic still works without Electron. To verify:
echo         node test-panels.js
echo.
pause
exit /b 1

:buildfailed
echo.
echo   [X] The build failed. Scroll up for the first error line.
echo.
pause
exit /b 1
