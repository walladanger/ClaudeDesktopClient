<#
  deploy.ps1 — publish this build.

  Does three things, each independently skippable:
    1. Commits and pushes the source to GitHub
    2. Copies the portable app to your working folder on D:
    3. Puts a versioned shortcut on your Desktop

  Run from the source folder:
    powershell -ExecutionPolicy Bypass -File .\deploy.ps1

  Common variations:
    .\deploy.ps1 -SkipGit                     # local only
    .\deploy.ps1 -Message "fixed the router"  # custom commit message
    .\deploy.ps1 -WhatIf                      # show what would happen
#>
param(
  [string]$Repo        = "https://github.com/Walladanger/claude-desktop.git",
  [string]$TargetRoot  = "D:\CLAUDE and CLUADE CODE and DESKTOP OUTPUT\Claude CLI UI Wrapper",
  [string]$PortableSrc = "",
  [string]$Message     = "",
  [switch]$SkipGit,
  [switch]$SkipCopy,
  [switch]$SkipShortcut,
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"
function Step($m) { Write-Host "`n$m" -ForegroundColor Cyan }
function OK($m)   { Write-Host "  ok    $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  warn  $m" -ForegroundColor Yellow }
function Die($m)  { Write-Host "  fail  $m" -ForegroundColor Red; exit 1 }

$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
Set-Location $here

# --- version, read from package.json so it can never drift ----------------
if (-not (Test-Path "package.json")) { Die "No package.json here. Run this from the source folder." }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if (-not $version) { Die "package.json has no version." }

Write-Host ""
Write-Host "  Claude Desktop $version" -ForegroundColor White
Write-Host "  $here" -ForegroundColor DarkGray
if ($WhatIf) { Write-Host "  DRY RUN - nothing will be changed" -ForegroundColor Yellow }

# --- 1. verify before publishing anything ---------------------------------
Step "1. Verifying"
if (Get-Command node -ErrorAction SilentlyContinue) {
  $audit = & node audit-wiring.js 2>&1 | Out-String
  if ($audit -match "No wiring issues found") { OK "wiring audit clean" }
  else { Write-Host $audit; Die "wiring audit failed - fix before publishing" }

  & npm run build 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { Die "build failed" }
  OK "build succeeded"
} else {
  Warn "node not found - skipping verification"
}

# --- 2. git ---------------------------------------------------------------
if (-not $SkipGit) {
  Step "2. Publishing to GitHub"
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Warn "git not installed - skipping"
  } else {
    if (-not (Test-Path ".git")) {
      if (-not $WhatIf) {
        git init -q
        git branch -M main
        git remote add origin $Repo
      }
      OK "initialised repository -> $Repo"
    }

    # settings.json holds your API keys; logs and usage are personal.
    if (-not (Test-Path ".gitignore")) { Die "No .gitignore - refusing to push without one." }
    $ignore = Get-Content .gitignore -Raw
    foreach ($must in @("node_modules", "settings.json", "logs", "dist")) {
      if ($ignore -notmatch [regex]::Escape($must)) { Die ".gitignore is missing '$must' - refusing to push." }
    }
    OK ".gitignore covers secrets and build output"

    if (-not $Message) { $Message = "v$version" }
    if ($WhatIf) {
      OK "would commit: $Message"
      git status --short
    } else {
      git add -A
      $staged = git diff --cached --name-only
      if (-not $staged) {
        Warn "nothing to commit"
      } else {
        git commit -q -m $Message
        OK "committed $(($staged -split "`n").Count) file(s)"
      }

      if (git tag -l "v$version") {
        Warn "tag v$version already exists - not retagging"
      } else {
        git tag -a "v$version" -m "Release $version"
        OK "tagged v$version"
      }

      git push -u origin main --tags 2>&1 | Out-Null
      if ($LASTEXITCODE -eq 0) { OK "pushed to $Repo" }
      else { Warn "push failed - check credentials, then run: git push -u origin main --tags" }
    }
  }
}

# --- 3. copy the portable build ------------------------------------------
if (-not $SkipCopy) {
  Step "3. Copying the app"

  if (-not $PortableSrc) {
    # Look for a ClaudeDesktop folder near here or under the target root.
    $candidates = @(
      (Join-Path $here "ClaudeDesktop"),
      (Join-Path (Split-Path $here -Parent) "ClaudeDesktop"),
      (Join-Path $TargetRoot "ClaudeDesktop Portable"),
      (Join-Path $TargetRoot "ClaudeDesktop")
    )
    $PortableSrc = $candidates | Where-Object { Test-Path (Join-Path $_ "ClaudeDesktop.exe") } | Select-Object -First 1
  }

  if (-not $PortableSrc) {
    Warn "no portable build found - pass -PortableSrc 'path\to\ClaudeDesktop'"
  } else {
    $dest = Join-Path $TargetRoot "ClaudeDesktop-$version"
    OK "source: $PortableSrc"

    if ($WhatIf) {
      OK "would copy to: $dest"
    } else {
      if (-not (Test-Path $TargetRoot)) { New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null }

      # Refresh only the app payload if this version already exists, so any
      # engines downloaded into that folder survive.
      if (Test-Path $dest) {
        Warn "$dest exists - refreshing the app payload only"
        Copy-Item (Join-Path $PortableSrc "resources\app\*") (Join-Path $dest "resources\app") -Recurse -Force
      } else {
        Copy-Item $PortableSrc $dest -Recurse -Force
      }
      OK "copied to $dest"

      # A stable path that always points at the newest build.
      $current = Join-Path $TargetRoot "ClaudeDesktop-current"
      if (Test-Path $current) { Remove-Item $current -Force -Recurse -ErrorAction SilentlyContinue }
      try {
        New-Item -ItemType Junction -Path $current -Target $dest -ErrorAction Stop | Out-Null
        OK "ClaudeDesktop-current -> $version"
      } catch {
        Warn "couldn't create the 'current' junction (needs permission) - skipping"
      }
    }
    $script:AppExe = Join-Path $dest "ClaudeDesktop.exe"
  }
}

# --- 4. desktop shortcut --------------------------------------------------
if (-not $SkipShortcut) {
  Step "4. Desktop shortcut"

  if (-not $script:AppExe -or -not (Test-Path $script:AppExe)) {
    if ($WhatIf) { OK "would create a shortcut once the app is copied" }
    else { Warn "no app to point at - skipping" }
  } else {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $link = Join-Path $desktop "Claude Desktop $version.lnk"

    if ($WhatIf) {
      OK "would create: $link"
    } else {
      # Clear older shortcuts so the Desktop doesn't collect one per version.
      Get-ChildItem $desktop -Filter "Claude Desktop*.lnk" -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -ne (Split-Path $link -Leaf) } |
        ForEach-Object { Remove-Item $_.FullName -Force; Warn "removed old shortcut: $($_.Name)" }

      $shell = New-Object -ComObject WScript.Shell
      $sc = $shell.CreateShortcut($link)
      $sc.TargetPath       = $script:AppExe
      $sc.WorkingDirectory = Split-Path $script:AppExe -Parent
      $sc.Description      = "Claude Desktop $version - local and cloud models"
      $icon = Join-Path (Split-Path $script:AppExe -Parent) "icon.ico"
      if (Test-Path $icon) { $sc.IconLocation = $icon }
      $sc.Save()
      OK "created: $link"
    }
  }
}

Write-Host ""
Write-Host "  Done - v$version" -ForegroundColor Green
Write-Host ""
