# Creates a Carbon Desk Client shortcut on your Desktop pointing at start.bat.
# Run once:  powershell -ExecutionPolicy Bypass -File .\create-shortcut.ps1

$here     = Split-Path -Parent $MyInvocation.MyCommand.Definition
$target   = Join-Path $here "start.bat"
$desktop  = [Environment]::GetFolderPath("Desktop")
$linkPath = Join-Path $desktop "Carbon Desk Client.lnk"

if (-not (Test-Path $target)) {
  Write-Host "Could not find start.bat next to this script." -ForegroundColor Red
  exit 1
}

$shell    = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($linkPath)
$shortcut.TargetPath       = $target
$shortcut.WorkingDirectory = $here
$shortcut.Description      = "Carbon Desk Client - local and cloud models"
$shortcut.WindowStyle      = 7   # start minimised; the app window comes up separately

$icon = Join-Path $here "build\icon.ico"
if (Test-Path $icon) { $shortcut.IconLocation = $icon }

$shortcut.Save()

Write-Host ""
Write-Host "  Shortcut created: $linkPath" -ForegroundColor Green
Write-Host "  Double-click it to launch." -ForegroundColor Green
Write-Host ""
