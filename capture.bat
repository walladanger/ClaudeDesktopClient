@echo off
REM Render the app, screenshot it, exit. For visual verification without a human.
REM   capture.bat            -> saves into %APPDATA%\Claude Desktop\screenshots\
REM   capture.bat shot.png   -> saves to that path
cd /d "%~dp0"
if "%~1"=="" (
  ClaudeDesktop.exe --capture
) else (
  ClaudeDesktop.exe --capture="%~1"
)
