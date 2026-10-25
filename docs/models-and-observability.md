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
