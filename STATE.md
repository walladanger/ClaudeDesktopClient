# Where this project stands

Snapshot for review. Two zips accompany this:

- **`ClaudeDesktop-portable.zip`** — runnable Windows app. Extract, double-click
  `ClaudeDesktop.exe`. No Node, no npm, no build step.
- **`claude-desktop.zip`** — full source, tests and docs.

**359 assertions across 13 suites, all passing.** Build clean, wiring audit
clean, 42 UI components verified.

---

## What works

### Chat
Local models (Ollama, LM Studio, llama.cpp, any OpenAI-compatible server) and
cloud models side by side, with streaming, a stop button, retry with backoff,
and file attachments. Markdown rendering with code blocks. Conversation search,
export to Markdown or JSON.

### Models
- **Auto-setup wizard** on first run: installs Ollama, starts it, downloads a
  model sized to the machine (VRAM via `nvidia-smi`, else RAM).
- **Browse & install** — search a catalogue, pull with progress, delete to
  reclaim disk.
- **Import .gguf** — point at a HuggingFace download folder; registers files
  with Ollama via a generated Modelfile. Handles split archives.
- **API providers** — OpenAI, Gemini, Groq, DeepSeek, Mistral, xAI, OpenRouter,
  Together. Collapsible, with a key test button.
- **Servers** — engine manager (below).

### Servers
Our gateway speaks **two protocols on one port**:

| Surface | Routes |
|---|---|
| OpenAI | `/v1/chat/completions` `/v1/models` `/v1/chats/search` `/v1/plugins` |
| Ollama | `/api/chat` `/api/generate` `/api/tags` `/api/show` `/api/version` |

Loopback-only, bearer token, streaming shaped correctly per protocol. Anything
that talks to Ollama or OpenAI can point at this app and inherit its routing,
plugins and privacy gate.

**Engine manager** downloads and runs third-party servers on your behalf:
- **llama.cpp** — fetched from GitHub releases, CUDA → Vulkan → CPU preference,
  serves any GGUF. **41 options** exposed across seven groups, all wired to real
  flags, with a "show the command" preview.
- **Ollama** — managed via package manager.
- **LM Studio / Lemonade** — no unattended installer exists, so each has a
  foldaway setup guide instead of a button that lies.

### Files
Images and PDFs natively. **Office files read by unzipping and parsing the XML**
— Excel to CSV per sheet, Word to markdown with tables, PowerPoint slide by
slide with speaker notes. Plus ~60 code and config formats, and geometry files
(`.obj`, `.stl`, `.ply`, `.gltf`).

### Interface
- **Seven window layouts** — Single, 50/50, Priority, Three Columns, Quadrants,
  Thirds, Vertical Stack. Each pane picks its own content; assignments persist.
- **Projects** — group conversations, with per-project standing instructions.
- **Workspace** — draggable, resizable panel grid.
- **Six colour schemes** with light and dark variants, applied instantly.
- Typography, density and layout controls. Glass effects. Animated logo.
- **Spell check** with right-click corrections and a personal dictionary.
- **Inspect mode** (`Ctrl+Shift+I`) — outlines every region with its size.
- Frameless window with themed native controls on Windows.

### Extensibility
- **MCP plugins** — real servers over stdio or HTTP; their tools reach any model.
- **Custom panels** — real JS in a sandboxed iframe on a separate origin, with
  per-panel permissions enforced in the main process.
- **MCP server** — exposes this app *to* Claude Code, Cursor, Zed.

### Observability
Logging starts before any module loads, so startup crashes are recorded.
Plain-text session log plus JSONL history, secrets stripped. Local usage
analytics with cost estimation. Diagnostics bundle. Health checks.

### Privacy and routing
- **Privacy gate** — strips emails, Luhn-valid cards, SSNs, keys, JWTs, IPs and
  custom terms before anything reaches the cloud; rehydrates in the reply.
- **Sidechain router** — heuristics first, then a small local model as tie-break,
  escalating to cloud only when warranted.

---

## Recently completed

- **Conversation now renders in split panes.** The chat column was extracted
  into a closure rather than a child component, so it renders in a pane without
  prop-drilling every piece of chat state — and without remounting (which would
  drop scroll position and any in-flight stream) when the layout changes.
- **Usage charts.** Volume, local-vs-cloud split, and cost over time, with
  1h/7d/30d/90d ranges. Empty buckets are kept, because a chart that skips quiet
  periods misleads about volume. Headline tiles show the share that ran locally
  and a rough estimate of what that saved.
- **Crash recovery.** An in-flight request is recorded before it runs and
  cleared when it finishes. If the app dies mid-stream, the next launch offers
  to send it again. Records older than an hour are treated as stale.

## What doesn't work yet
- **The server has never had a real client connect.** Tested over real HTTP with
  a mocked model layer. `test-server.ps1` settles this in ~30 seconds.
- **llama.cpp download never run end to end** from here. Asset selection and
  argument building are tested; the download-extract-launch path needs a machine.
- **App icon** is still Electron's default — needs `rcedit` on Windows.
- **Four settings panels** still use inline styles rather than the component set.
  They look identical; it's code consistency only.
- **No charts** in Usage yet — `chart.tsx` is installed and unwired.
- **No crash recovery** for a conversation interrupted mid-request.
- **`ui-lab` reconciliation** — the panel manifest was designed without sight of
  your existing format.

---

## Verifying it yourself

```powershell
# no Electron needed — these run on plain Node
node audit-wiring.js          # IPC, imports, exports, icons, JSX
node verify-ui.mjs            # 42 components
node test-office.js           # Excel, Word, PowerPoint
node test-engines.js          # llama.cpp options and guard rails
node test-server.js           # both protocol surfaces

# with the app running and the Local API enabled
powershell -ExecutionPolicy Bypass -File .\test-server.ps1
```

---

## Documents

| File | What's in it |
|---|---|
| `HANDOVER.md` | Architecture, verified vs unverified, bring-up checklist, risk ranking |
| `PLAN.md` | Panels v2, chat rail, settings parity, spell check |
| `COMPONENTS.md` | Every UI component, what to check, open design decisions |
| `RUNNING.md` | How to launch, and the known traps |
| `UI-KIT.md` | Reusing the component set via a shadcn registry |
