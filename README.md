# ClaudeDesktopClient
Desktop client for Claude with local model support and MCP plugins.

![JavaScript](https://img.shields.io/badge/Language-JavaScript-yellow)

<!-- SCREENSHOT PLACEHOLDER: hero image of the main chat interface -->
_Screenshot coming soon._

## Features
- **Local Model Support:** Run models locally on your own hardware via Ollama.
- **Custom MCP Servers:** Connect custom MCP servers via standard IO or HTTP.
- **Sidechain Router:** Automatically duck cloud models for local models based on request complexity.
- **Privacy Gate:** Redact PII locally before anything reaches a cloud model.
- **Workspace Panels:** Dockable, resizable panels for usage, logs, models, and health.
- **Local API Gateway:** Exposes an OpenAI-compatible HTTP server on `127.0.0.1:8787`.

## Architecture

```mermaid
flowchart TD
    App[src/App.jsx] --> Preload[electron/preload.js]
    Preload --> Main[electron/main.js]
    Main --> Providers[electron/providers.js]
    Providers --> MCP[electron/mcp.js]
    Providers --> Router[electron/router.js]
    Providers --> Privacy[electron/privacy.js]
    Providers --> Ollama[electron/ollama.js]
    Main --> Gateway[electron/gateway.js]
    Main --> Panels[electron/panels.js]
    Panels --> SDK[public/panel-sdk.js]
```

The application runs on Electron with context isolation enabled. The React frontend (`src/App.jsx`) communicates with the backend exclusively through `electron/preload.js`. The main process (`electron/main.js`) handles model streaming via `electron/providers.js`, runs local routing rules via `electron/router.js`, and serves the local API using `electron/gateway.js`. Sandboxed panels run securely and communicate via `public/panel-sdk.js`.

## Quick start

Install dependencies:
`npm install`

Run the application:
`npm start`

Run tests:
```bash
node test-backend.js
node test-observability.js
node test-integrations.js
node test-library.js
node test-panels.js
node test-ollama.js
node test-mcp.js
```

## Configuration

| Variable | Purpose | Default |
| -------- | ------- | ------- |
| `CDC_TOKEN` | Bearer token for accessing the Local API gateway and MCP server. | `""` |
| `CDC_PORT` | Port for the local MCP server. | `8787` |
| `CDC_USER_DATA` | Overrides the Electron `userData` directory. | OS default |
| `VITE_DEV_SERVER` | URL of the Vite dev server for hot reloading. | `http://localhost:5173` |

## Screenshots

<!-- SCREENSHOT PLACEHOLDER: hero image of the settings and integrations panel -->
_Screenshot coming soon._

## Roadmap

- Support for `dataDir.json` to allow fully portable installations.
- Connect real clients to the local server in testing.
- End-to-end test the `llama.cpp` model download, extraction, and launch flow.
- Add a local review pass to check code outputs against a frontier model.
- Overhaul workspace panels with range pickers, actionable items, and system monitors.
- Refactor legacy settings panels to remove inline styles.

## License & credits

[MIT License](LICENSE)
Based on walladanger/ClaudeDesktopClient.

---

## Setting up models

Open **Settings → Models**.

**Cloud (Claude).** Paste an Anthropic API key, hit *Save & scan*. The key is stored in `settings.json` in Electron's userData dir, never in the renderer.

### First run: guided setup

On first launch, if no model is reachable, the app opens a setup screen instead
of an unusable chat box. It reports exactly which of the three things is
missing — Ollama installed, server running, model downloaded — and a single
button fixes all of them:

1. Installs Ollama via the platform package manager (winget on Windows,
   Homebrew on macOS, the official script on Linux), falling back to a download
   link if that isn't available.
2. Starts the local server and waits for it to answer.
3. Downloads a model sized to the machine, with progress, then selects it.

Sizing uses GPU VRAM when detectable (`nvidia-smi`), otherwise half of system
RAM — 60% on Apple Silicon, where memory is unified. Thresholds allow roughly
1.4x a model's size for weights plus context. A 24 GB GPU gets Qwen 2.5 14B; a
16 GB laptop gets the 7B; a 4 GB machine gets Llama 3.2 1B rather than something
that would swap.

The app also starts Ollama automatically on launch when it's installed
(`autoStartOllama`, on by default) and shuts down only the server it started.

### Browsing and installing models

**Settings → Models → Browse & install** is a full model manager for Ollama:
search a curated catalog by name, family or tag (code, tools, vision, reasoning,
fast, embedding), install with a live progress bar and byte counts, cancel
mid-download, and delete models to reclaim disk. Installed models are marked,
and total disk usage is shown.

Ollama has no stable public search API, so the catalog ships in-app (it works
offline). Anything else in Ollama's library can still be installed by typing its
name — `codellama:13b`, `deepseek-r1:32b`, whatever — in the free-text field.

Requires Ollama running. LM Studio manages its own downloads in its own app.

**Ollama.** Just have it running:
```bash
ollama serve
ollama pull llama3.1:8b
```
Hit *Rescan* — every installed model appears automatically, with its size.

**LM Studio / llama.cpp / vLLM / LocalAI / any OpenAI-compatible server.** Start its local server and point the endpoint field at it (default `http://localhost:1234`). Rescan.

Switching models is instant and per-message — the same conversation can hop between Claude and a local model.

---

## Plugins (MCP)

**Settings → Plugins** ships a catalog of real MCP servers: Filesystem, Memory, Sequential Thinking, Git, Fetch, SQLite.

Hitting *Connect* actually spawns the server over stdio, performs the MCP handshake, and lists its tools. Those tools are namespaced (`memory__read_graph`) and handed to whichever model you've selected — **including local models**, via their tool-calling API. When the model calls one, the app executes it and feeds the result back, looping up to 6 hops.

The wrench icon in the composer toggles tools on and off per message. Connected plugins reconnect automatically on next launch.

Servers using `uvx` need [uv](https://docs.astral.sh/uv/) installed; `npx` ones need Node (you already have it).

---

## Observability

Nothing leaves the machine. All of this is local files you own.

Logging starts **before any other module loads**, so a crash during startup is
recorded rather than producing a silent blank window. Two formats:
`session-latest.log` (plain text, this launch only — the one to send someone)
and `app-YYYY-MM-DD.jsonl` (machine-readable history).

**Logs** — `<userData>/logs/app-YYYY-MM-DD.jsonl`, one JSON object per line.
Rotates at 5 MB, pruned after `logRetentionDays` (default 14). Every request,
tool call, plugin connect, retry, settings change, renderer crash and main
process exception is recorded. **API keys are stripped before anything is
written** — both by key name and by matching key-shaped strings in free text.

View them in **Settings → Diagnostics → Logs**: filter by level, full-text
search, live tail as events happen, and a button to open the folder.

```bash
# logs are plain JSONL, so jq works
cat app-2026-07-30.jsonl | jq 'select(.level=="error")'
cat app-2026-07-30.jsonl | jq 'select(.event=="chat.done") | .ms'
```

**Usage analytics** — `<userData>/usage/usage-YYYY-MM.jsonl`, one row per
request: provider, model, latency, input/output tokens, tool calls, success or
error. **Settings → Diagnostics → Usage** aggregates it: request counts, error
rate, average latency, token totals, per-model breakdown, most common errors,
and an estimated cloud spend (local models are counted as free). Export to CSV
for spreadsheet analysis.

**Diagnostics bundle** — one JSON file with app and OS versions, redacted
config, plugin state, usage summary and the last 400 log entries. Save it or
copy it to the clipboard and send it to whoever is debugging. It never contains
API keys or conversation content.

**Health check** — *Settings → Models → Test connections* pings the Anthropic
API, Ollama, your OpenAI-compatible server and the MCP layer, reporting
per-target latency. First thing to run when something isn't working.

---

## Other production features

- **System prompt, temperature, max tokens** — Settings → Advanced, applied to
  every provider.
- **Automatic retry** with exponential backoff on 429s, 5xx and dropped
  connections. Configurable; each attempt is logged.
- **Custom MCP servers** — Settings → Plugins → *Add a custom MCP server*, by
  command (stdio) or URL (HTTP). Persisted and reconnected on launch.
- **Chat search** across titles and message content.
- **Export conversations** as Markdown or JSON.
- **Stop button** to abort a running request mid-stream.
- **Keyboard shortcuts** — `Ctrl/Cmd+N` new chat, `+K` search, `+,` settings,
  `+E` export, `Esc` close.

---

## Workspace and custom panels

Press the grid icon in the title bar (or `Ctrl/Cmd+Shift+W`) for a dockable
workspace: drag, resize, add and remove panels, lock the layout, reset it.
Layouts persist across restarts.

Built-in panels: Usage, Logs (live tail), Models, Plugin tools, Health.

### Writing your own

A panel is a folder with `panel.json` and an entry HTML file. **Workspace →
Install** points at the folder; **Open folder** reveals where they live
(`<userData>/panels/`). See `examples/panels/` for a working sparkline panel and
the authoring guide.

```json
{
  "id": "my-panel",
  "name": "My Panel",
  "entry": "index.html",
  "permissions": ["usage.read"],
  "defaultSize": { "w": 4, "h": 6 }
}
```

```js
import { panel } from "/panel-sdk.js";
const usage = await panel.usage(30);
panel.onTheme(t => document.documentElement.dataset.theme = t);
panel.ready();
```

### The security model

Panels are real JS/JSX, sandboxed properly rather than trusted:

- They load from a `cdc-panel://` origin, separate from the renderer, in an
  iframe with `sandbox="allow-scripts"` — no Node, no `window.api`, no
  same-origin access to the app.
- CSP is `connect-src 'none'`, so a panel cannot phone home with your data.
- Every host call is authorised **in the main process** against the manifest's
  declared permissions. Undeclared calls fail with a message naming the missing
  permission; unknown methods are rejected outright rather than forwarded.
- File requests are checked for traversal and refused explicitly (including
  percent-encoded and backslash variants) rather than silently clamped.
- Storage is namespaced per panel.

Permissions: `models.read` `usage.read` `logs.read` `chat.read` `chat.send`
`plugins.read` `plugins.call` `storage`. The list a panel requests is shown in
the panel manager.

---

## Connecting other apps

Four integration surfaces, all off by default. Enable them in
**Settings → Integrations**.

### Local API (OpenAI-compatible)

Starts an HTTP server on `127.0.0.1:8787` speaking the OpenAI protocol, so
anything that already talks to OpenAI can drive this app instead — n8n, Raycast,
Obsidian, VS Code extensions, shell scripts, CI jobs — inheriting the routing,
plugins, privacy gate and logging.

```bash
curl http://127.0.0.1:8787/v1/chat/completions \
  -H "Authorization: Bearer <token from Settings>" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"hello"}]}'
```

Or point any OpenAI SDK at it:

```
OPENAI_BASE_URL=http://127.0.0.1:8787/v1
OPENAI_API_KEY=<token>
```

Routes: `/v1/chat/completions` (streaming and not), `/v1/models`,
`/v1/chats/search`, `/v1/plugins`, `/health`. Model `auto` hands the decision to
the sidechain router. Responses carry a non-standard `x_routing` field showing
what was chosen and why.

**Security:** bound to loopback only — never `0.0.0.0` — and gated behind a
bearer token you can rotate. Opening a port means anything on the machine could
otherwise spend your API budget.

### MCP server

`mcp-server.js` exposes this app *to* other MCP clients (Claude Code, Cursor,
Zed), so they can delegate work down to your local models:

```json
{
  "mcpServers": {
    "claude-desktop": {
      "command": "node",
      "args": ["/absolute/path/to/claude-desktop/mcp-server.js"],
      "env": { "CDC_TOKEN": "<token>" }
    }
  }
}
```

Tools: `chat`, `list_models`, `search_chats`, `list_plugins`. Requires the local
API to be running — the MCP server is a thin stdio adapter over it.

### Sidechain router

A cheap local model is the control signal; the cloud model is ducked in only
when warranted.

1. **Heuristics** (free, deterministic) — attachments, long context, code
   blocks and complex phrasing push a score up; short factual questions push it
   down. Clear verdicts skip stage two entirely.
2. **Local triage** — only for genuinely ambiguous requests, one short call to a
   small local model returning SIMPLE or COMPLEX.

Modes: `off`, `auto`, `local-only`, `cloud-only`. Tune the escalation threshold
and dry-run any prompt against the policy without spending tokens.

### Privacy gate

Strips emails, phone numbers, Luhn-valid cards, SSNs, API keys, JWTs, IBANs,
IPs and postcodes — plus your own custom terms — before anything reaches a
cloud model. Each value becomes a stable token (`[EMAIL_1]`), and the mapping
stays local so the reply is rehydrated with real values for you.

Local models are never filtered; the data isn't leaving the machine anyway.
Detection is regex plus checksums rather than model-based, so it can't
hallucinate a miss and is unit tested. Card numbers are Luhn-checked and phone
matches embedded in longer digit runs are rejected — over-redaction silently
degrades the prompt, so precision matters as much as recall.

---

## Architecture

```
electron/main.js       window + IPC handlers
electron/preload.js    contextBridge — the only renderer↔main surface
electron/providers.js  model discovery, streaming, tool-call loop
electron/mcp.js        MCP client manager + plugin catalog
electron/store.js      JSON settings persistence
electron/logger.js     rotating JSONL logs + secret redaction
electron/telemetry.js  local usage metrics + cost estimation
electron/diagnostics.js support bundle builder
electron/gateway.js    loopback OpenAI-compatible API
electron/router.js     sidechain routing policy
electron/privacy.js    PII detection + rehydration
electron/library.js    Ollama model browse / pull / delete
electron/ollama.js     detection, auto-start, guided install, model sizing
src/Setup.jsx          first-run wizard
electron/panels.js     panel registry, manifest validation, permissions
electron/panel-bridge.js authorised dispatch for sandboxed panels
src/workspace/         dock grid, panel iframe host, built-in panels
public/panel-sdk.js    the API panels are given
mcp-server.js          stdio MCP adapter for other tools
src/App.jsx            UI
```

`contextIsolation` is on and `nodeIntegration` is off; the renderer has no direct Node or network access and can only call the explicit methods in `preload.js`.

**Streaming:** responses stream token-by-token when no tools are active. When tools are enabled the request runs non-streamed so tool calls can be intercepted — text appears when the loop finishes.

**Attachments** are read natively (no browser FileReader). Images and PDFs go to Claude as proper content blocks; text and code files are inlined. Local models get images only if the model is vision-capable, and PDFs are noted rather than parsed.

---

## Verifying

```bash
node test-backend.js        # discovery, streaming, token accounting, tool loop
node test-observability.js  # logging, redaction, telemetry, cost math, diagnostics
node test-integrations.js   # privacy gate, router, gateway, MCP adapter
node test-library.js        # model search, pull progress, cancel, delete
node test-panels.js         # manifest validation, traversal defence, permissions
node test-ollama.js         # hardware sizing, installer plans, detection
node test-mcp.js            # spawns a real MCP server, lists tools, executes one
```

179 assertions across the seven suites, all passing.

---

## Known edges

- Local model tool-calling depends on the model. Small models are unreliable at it; Qwen 2.5, Llama 3.1+, and Mistral-family instruct models do best.
- The tool loop caps at 6 hops to prevent runaway chains.
- Filesystem and Git plugins need their path arguments edited before connecting — they default to your home directory.
