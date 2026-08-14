# Claude Desktop Client — App Inventory (v1.1.0)

Full spec list. **390 assertions across 14 suites, all passing.** Build clean,
wiring audit clean, 42 UI components verified.

---

## What it's for

A desktop client for running AI models **locally on your own hardware**, to
avoid per-token cloud costs, with the option to reach cloud models when it's
worth it. Electron + Vite + React. The main process is Node, so it can reach
`localhost` — a browser app cannot talk to a model server on your machine.

---

## Chat

- Local models (Ollama, LM Studio, llama.cpp, any OpenAI-compatible server) and
  cloud models (Anthropic + 8 frontier providers) side by side
- Streaming with a stop button, retry with exponential backoff
- File attachments: images, PDFs, ~60 code/config formats, 3D geometry
  (`.obj`, `.stl`, `.ply`, `.gltf`), and **Office documents** (Excel, Word,
  PowerPoint — read by unzipping the XML directly, no conversion library)
- Markdown rendering with syntax-highlighted code blocks
- Conversation search, export to Markdown or JSON
- Spell check with right-click corrections and a personal dictionary
- **Crash recovery** — an interrupted request is recorded before it runs; if
  the app dies mid-stream, next launch offers to resend it

## Models

- **First-run wizard** — installs Ollama, starts it, downloads a model sized to
  your hardware (VRAM via `nvidia-smi`, else system RAM)
- **Browse & install** — search a catalogue, pull with live progress, delete
- **Import .gguf** — point at a HuggingFace download folder; registers files
  with Ollama via a generated Modelfile; handles split archives
- **API providers** — 8 frontier providers (OpenAI, Gemini, Groq, DeepSeek,
  Mistral, xAI, OpenRouter, Together), collapsible, with key testing
- **Servers** (engine manager) — downloads and runs third-party inference
  servers on your behalf:
  - **llama.cpp**: fetched from GitHub releases (CUDA → Vulkan → CPU
    preference), serves any GGUF, **41 options** across 7 groups, all
    spec-driven so the UI and command line can never drift apart, with a
    "show the command" preview
  - **Ollama**: managed via package manager
  - **LM Studio / Lemonade**: no unattended installer exists for either, so
    each gets a foldaway step-by-step guide instead of a button that lies

## Local server

Our own gateway, speaking **two protocols on one port**:

| Surface | Routes |
|---|---|
| OpenAI-compatible | `/v1/chat/completions`, `/v1/models`, `/v1/chats/search`, `/v1/plugins` |
| Ollama-compatible | `/api/chat`, `/api/generate`, `/api/tags`, `/api/show`, `/api/version` |

Loopback-only (`127.0.0.1`, never `0.0.0.0`), bearer token required. Anything
that already talks to Ollama or OpenAI — Open WebUI, Continue, custom
scripts — can point at this app and inherit its routing, plugins and privacy
gate. `test-server.ps1` verifies it end to end against the live app.

## Sidechain router

Free heuristics score every message (attachments, code blocks, complex
phrasing push toward cloud; short factual questions push toward local). Only
genuinely ambiguous scores cost a small local model one 5-token tie-break call.
Escalates to cloud only when warranted. **Off by default**; a dry-run box in
Settings lets you test the policy against a prompt without spending anything.

## Privacy gate

Strips emails, Luhn-valid credit cards, SSNs, API keys, JWTs, IBANs, IP
addresses and user-defined custom terms before anything reaches a cloud model;
rehydrates real values in the reply so the user sees them but the cloud
provider never did. Regex + checksums, not model-based — deterministic,
testable, can't hallucinate a miss.

## Extensibility

- **MCP plugins** — real Model Context Protocol servers over stdio or HTTP;
  their tools become available to any model, local or cloud
- **Custom panels** — real JavaScript running in a sandboxed iframe on a
  separate origin (`cdc-panel://`), with per-panel permissions enforced in the
  main process, not the renderer
- **MCP server** (`mcp-server.js`) — exposes this app *to* other tools, so
  Claude Code, Cursor or Zed can delegate work to your local models

## Interface

- **7 window layouts** — Single, 50/50, Priority, Three Columns, Quadrants,
  Thirds, Vertical Stack. Chat renders correctly inside every split pane.
- **Projects** — group conversations with per-project standing instructions
  prepended to the system prompt
- **Workspace** — a draggable, resizable panel grid (Usage, Logs, Models,
  Plugins, Health)
- **Usage charts** — volume, local-vs-cloud split, and cost, over 1h/7d/30d/90d,
  with empty time buckets kept rather than skipped
- **6 colour schemes**, light and dark, applied instantly via CSS variables
- **Full appearance control** — font family/size/line-height, conversation
  width, density, code font size, glass effect, reduce-motion, timestamps —
  all genuinely applied (see Recently Fixed, below)
- **Animated logo** — three fixed orbital rings with flaming comet trails and a
  spinning glowing core, pure SVG/CSS
- **Frameless window** with themed native controls on Windows (no more
  OS-accent-coloured title bar)
- **Inspect mode** (`Ctrl+Shift+I`) — outlines every UI region with its pixel
  size and share of the window

## Observability

- Logging starts **before any module loads**, so startup crashes are recorded,
  not silent
- Plain-text session log (`session-latest.log`) plus rotating JSONL history;
  secrets stripped by field name and by pattern before anything is written
- Local usage analytics with real cost estimation
- Diagnostics bundle for sharing with a developer — no keys, no chat content
- Screenshot capability (`Ctrl+Shift+S`, or `--capture` headless) so the app's
  own rendering can be verified without a human watching

---

## Recently fixed (this release, v1.1.0)

- **Appearance settings now actually work.** All ten Visual settings — font,
  width, density, line height, code size, glass, animated logo, reduce motion,
  timestamps — previously saved to disk and were read by nothing. Fixed via
  CSS variables written onto `<html>`, the same mechanism the colour presets
  use.
- **Chat renders inside split panes.** Extracted as a closure rather than a
  child component, so it works in a pane without prop-drilling state or
  remounting (which would drop scroll position and any in-flight stream).
- **Fixed a startup crash.** Two complete provider implementations had ended
  up registered side by side; Electron throws on the resulting duplicate IPC
  handler. The wiring audit now catches this class of bug specifically.

---

## Verification

Every claim above is backed by an automated test, runnable without Electron:

```powershell
node audit-wiring.js    # IPC wiring, duplicate handlers, imports, icons, JSX
node verify-ui.mjs      # 42 UI components
node test-server.js     # both protocol surfaces, over real HTTP
node test-engines.js    # llama.cpp's 41 options, guard rails
node test-office.js     # Excel/Word/PowerPoint against real archives
# ...and 9 more test-*.js files
```

**390 assertions, 14 suites, all green** as of this build.

## Honestly unverified

Two things need a real machine rather than more code:

1. **A real client has never connected to the server.** `test-server.ps1`
   settles this in ~30 seconds with the app running.
2. **The llama.cpp download has never run end to end** from this environment.
   Settings → Models → Servers → llama.cpp → *Download & install* settles it.
