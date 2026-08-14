@echo off
title Repair Electron
cd /d "%~dp0"

echo.
echo   Repairing the Electron installation
echo   ===================================
echo.
echo   Removing the broken install...
rmdir /s /q "node_modules\electron" 2>nul
if exist "%LOCALAPPDATA%\electron\Cache" rmdir /s /q "%LOCALAPPDATA%\electron\Cache"

echo   Making sure install scripts are enabled...
call npm config set ignore-scripts false

echo   Reinstalling Electron...
call npm install electron --save-dev --no-audit --no-fund

if not exist "node_modules\electron\dist\electron.exe" (
  echo   Retrying via mirror...
  set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
  call node ".\node_modules\electron\install.js"
)

echo.
if exist "node_modules\electron\dist\electron.exe" (
  echo   [OK] Electron is installed. Run start.bat.
) else (
  echo   [X] Still failing. This is almost always a proxy, firewall or
  echo       antivirus blocking the download from GitHub. Try:
  echo.
  echo         set HTTPS_PROXY=http://your-proxy:port
  echo         node .\node_modules\electron\install.js
  echo.
  echo       Then paste the error you get.
)
echo.
pause
