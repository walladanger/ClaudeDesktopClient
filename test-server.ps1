<#
  Proves the local gateway works end to end.

  Reads the token from settings.json automatically, so there's nothing to
  paste. Run it with the app open and Settings > Integrations > Local API on.

    powershell -ExecutionPolicy Bypass -File .\test-server.ps1
    powershell -ExecutionPolicy Bypass -File .\test-server.ps1 -Model "ollama:qwen3:0.6b"
#>
param(
  [int]$Port = 0,
  [string]$Model = "",
  [string]$Prompt = "Reply with exactly: server works"
)

$ErrorActionPreference = "Stop"

function Say($msg, $colour = "Gray") { Write-Host $msg -ForegroundColor $colour }
function Pass($msg) { Write-Host "  PASS  $msg" -ForegroundColor Green }
function Fail($msg) { Write-Host "  FAIL  $msg" -ForegroundColor Red }

# --- locate settings ------------------------------------------------------
$settingsPath = Join-Path $env:APPDATA "Claude Desktop\settings.json"
if (-not (Test-Path $settingsPath)) {
  $settingsPath = Join-Path $env:APPDATA "claude-desktop-client\settings.json"
}
if (-not (Test-Path $settingsPath)) {
  Fail "Couldn't find settings.json. Run the app at least once."
  exit 1
}

$settings = Get-Content $settingsPath -Raw | ConvertFrom-Json
$token = $settings.gateway.token
if ($Port -eq 0) { $Port = if ($settings.gateway.port) { $settings.gateway.port } else { 8787 } }

if (-not $token) {
  Fail "No gateway token in settings. Open Settings > Integrations and start the Local API once."
  exit 1
}

$base = "http://127.0.0.1:$Port"
$headers = @{ Authorization = "Bearer $token" }

Say ""
Say "Testing $base" "Cyan"
Say ("token " + $token.Substring(0, [Math]::Min(12, $token.Length)) + "...")
Say ""

$failures = 0

# --- 1. health (no auth) --------------------------------------------------
Say "1) Health" "Cyan"
try {
  $r = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 5
  if ($r.ok) { Pass "server is up" } else { Fail "unexpected response"; $failures++ }
} catch {
  Fail "not reachable - is the Local API started in Settings > Integrations?"
  Say ""
  exit 1
}

# --- 2. auth is enforced --------------------------------------------------
Say ""
Say "2) Authentication" "Cyan"
try {
  Invoke-RestMethod -Uri "$base/v1/models" -TimeoutSec 5 | Out-Null
  Fail "unauthenticated request was allowed"; $failures++
} catch {
  if ($_.Exception.Response.StatusCode.value__ -eq 401) { Pass "rejects requests without a token" }
  else { Fail "expected 401, got $($_.Exception.Response.StatusCode.value__)"; $failures++ }
}

# --- 3. both protocol surfaces -------------------------------------------
Say ""
Say "3) Model listing" "Cyan"
$oa = Invoke-RestMethod -Uri "$base/v1/models" -Headers $headers -TimeoutSec 10
Pass "OpenAI /v1/models - $($oa.data.Count) entries"

$ol = Invoke-RestMethod -Uri "$base/api/tags" -Headers $headers -TimeoutSec 10
Pass "Ollama /api/tags - $($ol.models.Count) models"

$available = $ol.models | ForEach-Object { $_.name }
if ($available.Count -eq 0) { Fail "no models available - configure one in Settings > Models"; Say ""; exit 1 }
Say "     available: $($available -join ', ')" "DarkGray"

if (-not $Model) { $Model = $available | Where-Object { $_ -notlike "*embed*" } | Select-Object -First 1 }
Say "     using: $Model" "DarkGray"

# --- 4. a real completion, both protocols --------------------------------
Say ""
Say "4) Completion" "Cyan"

$body = @{ model = $Model; messages = @(@{ role = "user"; content = $Prompt }); stream = $false } | ConvertTo-Json -Depth 5

try {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $res = Invoke-RestMethod -Uri "$base/api/chat" -Headers $headers -Method Post -Body $body -ContentType "application/json" -TimeoutSec 300
  $sw.Stop()
  if ($res.message.content) {
    Pass "Ollama /api/chat replied in $([math]::Round($sw.Elapsed.TotalSeconds,1))s"
    Say "     `"$($res.message.content.Trim())`"" "White"
    Say "     tokens: $($res.prompt_eval_count) in / $($res.eval_count) out" "DarkGray"
  } else { Fail "empty reply"; $failures++ }
} catch {
  Fail "Ollama surface failed: $($_.Exception.Message)"; $failures++
}

try {
  $res2 = Invoke-RestMethod -Uri "$base/v1/chat/completions" -Headers $headers -Method Post -Body $body -ContentType "application/json" -TimeoutSec 300
  if ($res2.choices[0].message.content) {
    Pass "OpenAI /v1/chat/completions replied"
    Say "     routed to: $($res2.x_routing.model)" "DarkGray"
  } else { Fail "empty reply"; $failures++ }
} catch {
  Fail "OpenAI surface failed: $($_.Exception.Message)"; $failures++
}

# --- 5. streaming ---------------------------------------------------------
Say ""
Say "5) Streaming" "Cyan"
$streamBody = @{ model = $Model; messages = @(@{ role = "user"; content = "Count to three" }); stream = $true } | ConvertTo-Json -Depth 5
try {
  $r = Invoke-WebRequest -Uri "$base/api/chat" -Headers $headers -Method Post -Body $streamBody -ContentType "application/json" -TimeoutSec 300
  $lines = ($r.Content -split "`n") | Where-Object { $_.Trim() }
  Pass "received $($lines.Count) NDJSON chunks"
  $last = $lines[-1] | ConvertFrom-Json
  if ($last.done) { Pass "final chunk marks done" } else { Fail "stream never terminated"; $failures++ }
} catch {
  Fail "streaming failed: $($_.Exception.Message)"; $failures++
}

Say ""
if ($failures -eq 0) {
  Say "ALL GREEN - the server is working. Point Open WebUI or Continue at $base" "Green"
} else {
  Say "$failures check(s) failed" "Red"
}
Say ""
