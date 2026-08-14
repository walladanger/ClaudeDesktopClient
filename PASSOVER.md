# Claude Desktop Client — passover

**Paste this whole document into a new conversation, attach the source zip, and
say what you want to work on.** It contains everything needed to pick up
without re-explaining.

---

## 1. What this project is

A desktop AI client built for **running models locally** to avoid token costs,
while still being able to reach cloud models when it's worth it.

Electron + Vite + React. The premise: the Electron main process is Node, so it
can reach `localhost` — a browser app cannot talk to a model server on your own
machine, which is why this exists.

**Owner:** Warwick. Windows, PowerShell, D: drive, 67.8 GB RAM, 16 cores,
NVIDIA GPU. GitHub: `Walladanger`.

---

## 2. Where the files live

| Thing | Location |
|---|---|
| Runnable app | `ClaudeDesktop-portable.zip` → extract → `ClaudeDesktop.exe` |
| Source | `claude-desktop.zip` (316 KB — attach this to the new thread) |
| User data | `%APPDATA%\Claude Desktop\` — settings, logs, usage, panels, engines |
| Models | `C:\Users\<you>\.ollama\models` |

The portable folder is disposable; **user data lives in `%APPDATA%`**, so
replacing the folder doesn't lose settings, chats or models.

---

## 3. Current state

**359 assertions across 13 suites, all passing.** Build clean, wiring audit
clean, 42 UI components verified.

### Working

- **Chat** — local (Ollama, LM Studio, llama.cpp, any OpenAI-compatible) and
  cloud models, streaming, stop, retry with backoff, attachments, markdown,
  search, export.
- **First-run wizard** — installs Ollama, starts it, downloads a model sized to
  the hardware (VRAM via `nvidia-smi`, else RAM, ~1.4× model size headroom).
- **Model management** — browse & install with progress, delete, **GGUF import**
  from a HuggingFace folder via generated Modelfile, **API providers** (17 in
  the catalog, editable base URLs).
- **Engine manager** — downloads **llama.cpp** from GitHub releases
  (CUDA → Vulkan → CPU preference), runs it headless with **41 options** across
  seven groups, all spec-driven. Ollama managed via package manager. LM Studio
  and Lemonade get foldaway setup guides (no unattended installer exists).
- **Local server** — one port, **two protocols**: OpenAI
  (`/v1/chat/completions`, `/v1/models`) and Ollama (`/api/chat`,
  `/api/generate`, `/api/tags`, `/api/show`, `/api/version`). Loopback-only,
  bearer token. Open WebUI or Continue can point at it.
- **Sidechain router** — free heuristics score every message; only genuinely
  ambiguous ones cost a small local model one 5-token call; escalates to cloud
  only when warranted. Off by default; dry-run box in Settings → Integrations.
- **Privacy gate** — strips emails, Luhn-valid cards, SSNs, API keys, JWTs,
  IBANs, IPs and custom terms before anything reaches the cloud, rehydrates in
  the reply. Regex + checksums, not model-based.
- **Files** — images, PDFs, ~60 code/config formats, geometry (`.obj`, `.stl`,
  `.ply`, `.gltf`), and **Office by unzipping the XML** (Excel → CSV per sheet,
  Word → markdown with tables, PowerPoint → slides + speaker notes).
- **MCP** — real plugin servers over stdio/HTTP whose tools reach any model;
  plus `mcp-server.js` exposing this app *to* Claude Code, Cursor, Zed.
- **Custom panels** — real JS in a sandboxed iframe on a separate origin
  (`cdc-panel://`), permissions enforced in the main process.
- **UI** — 7 window layouts (chat renders in split panes), Projects with
  standing instructions, Workspace panel grid, 6 colour schemes, animated atom
  logo, spell check with corrections and personal dictionary, inspect mode
  (`Ctrl+Shift+I`), frameless themed window, usage charts.
- **Observability** — logging starts before any module loads; plain-text
  session log + JSONL history, secrets stripped; usage analytics with cost;
  diagnostics bundle; crash recovery for interrupted requests.

### Not done

- **App icon** is Electron's default — needs `rcedit` on Windows.
- **Four settings panels** use inline styles, not the component set. Looks
  identical; code consistency only.
- **`dataDir` setting** — declared in the store but not wired. Would make the
  app fully self-contained (data beside the exe) rather than in `%APPDATA%`.
- **Panels v2** — see `PLAN.md`: actionable panels with range pickers, export,
  and per-panel actions; chat-side panel rail; system monitor with VU meters.
- **Review pass** — discussed but not built. See §6.
- **`ui-lab` reconciliation** — the panel manifest was designed without sight of
  Warwick's existing format at `github.com/Walladanger/ui-lab` (private or
  unindexed; I couldn't reach it).

### Never verified from my side

I have no display, so **I have never seen this app render.** These need a real
machine:

- **The server has never had a real client connect.** Run
  `test-server.ps1` from the portable folder — settles it in ~30 seconds.
- **llama.cpp download never run end to end.** Asset selection and argument
  building are tested; download → extract → launch needs a machine.

---

## 4. How to verify anything (no Electron needed)

```powershell
node audit-wiring.js    # IPC, duplicate handlers, imports, exports, icons, JSX
node verify-ui.mjs      # 42 components
node test-engines.js    # llama.cpp options, guard rails
node test-office.js     # Excel, Word, PowerPoint
node test-server.js     # both protocol surfaces
# ...and 10 more test-*.js
```

**Always run `node audit-wiring.js` after changing code.** It has caught five
bugs that a clean build missed, because Vite compiles undefined identifiers
fine — they only explode at runtime.

---

## 5. Hard-won lessons — read before editing

1. **Guarded patch scripts have silently skipped edits three times**, leaving
   two complete implementations side by side. This shipped a startup crash
   (duplicate `ipcMain.handle("providers:test")` — Electron throws) and a silent
   one (duplicate preload namespace, where the second shadows the first and
   methods vanish with no error). **If something looks duplicated, search for a
   second implementation before assuming the visible one is authoritative.**
2. **A clean `npm run build` proves almost nothing.** A missing import is a
   runtime `ReferenceError`, not a compile error. Two shipped that way.
3. **Back up `App.jsx` before structural edits.** A bad slice boundary deleted
   the entire chat markup once.
4. **Validators that can only report success are suspicious.** The lucide icon
   check silently passed for weeks because it read a file path that no longer
   existed.
5. **Don't run `npm audit fix --force`.** The advisories are in
   `electron-builder`'s dev-only tree. `--force` installs Vite 8, which
   `@vitejs/plugin-react` doesn't support, and the build dies.

---

## 6. Design decisions — don't "fix" these

- **Native `<select>`** in places — correct OS keyboard behaviour on desktop.
- **Non-streaming when MCP tools are active** — tool calls must be intercepted.
- **Regex + checksums for PII, not a model** — deterministic, testable, can't
  hallucinate a miss. Cards are Luhn-checked; phone matches inside longer digit
  runs are rejected, because over-redaction silently degrades prompts.
- **Panels get real JS in an iframe, not a JSON DSL** — power was the explicit
  requirement; the sandbox is what makes it safe.
- **Explicit traversal refusal, not clamping** — `path.normalize` would quietly
  rewrite `../../etc/passwd` into the panel folder.
- **Model sizing errs small** — a first experience that works beats one that
  swaps to disk.
- **Gateway binds `127.0.0.1` only, never `0.0.0.0`**, behind a bearer token.
- **The chat surface is a closure, not a child component** — so it renders in a
  split pane without prop-drilling state or remounting (which would drop scroll
  position and any in-flight stream).

---

## 7. Open thread — the "local writes, frontier checks" idea

Warwick asked whether local models can do the work while a paid frontier model
reviews the output cheaply. Conclusions reached:

- **A Claude Pro/Max subscription cannot be used** — that covers the chat apps;
  programmatic access is separate metered API billing.
- **Free tiers that do work:** Google Gemini Flash, Groq, OpenRouter `:free`
  variants, Cerebras. All already supported by the provider layer.
- **The pattern matters more than the price:** send the frontier model *only the
  artifact*, never the conversation. Reviewing 200 lines ≈ 2,500 input tokens +
  300 out ≈ **$0.004 on Haiku** (250 reviews per dollar), or free on Gemini
  Flash.
- **Four structures**, cheapest first: escalate only on failure (compile/test
  fails); critic pass on the diff only; confidence gate (local rates its own
  certainty); sampling (one turn in five).

**Not built.** The plan was to add a **Review pass** to the sidechain router:
after a local reply containing code, send just the code to a chosen reviewer
model and surface the verdict as an annotation under the message — with a hard
monthly budget cap and a visible counter so it can't quietly run up a bill.

---

## 8. Suggested next steps

1. **Verify the two unknowns** — `test-server.ps1`, and press *Download &
   install* on llama.cpp in Settings → Models → Servers. Both are minutes.
2. **Build the review pass** (§7) — directly serves the project's purpose.
3. **Panels v2** (`PLAN.md`) — actionable panels, chat-side rail, system monitor.
4. **Wire `dataDir`** if a fully portable install matters.
5. Cosmetics: app icon, four settings panels.

---

## 9. Documents in the source zip

| File | Contents |
|---|---|
| `STATE.md` | Feature inventory, what works and what doesn't |
| `HANDOVER.md` | Architecture map, bring-up checklist, risk ranking |
| `PLAN.md` | Panels v2, chat rail, settings parity, spell check |
| `COMPONENTS.md` | Every UI component, what to check, open design decisions |
| `RUNNING.md` | How to launch, known traps |
| `UI-KIT.md` | Reusing the component set via a shadcn registry |

---

## 10. Opening line for the new thread

> I'm continuing work on my Claude Desktop Client — an Electron app for running
> local models. The attached zip is the source; the passover doc explains where
> things stand. I want to work on **[X]**. Read the passover first, and run
> `node audit-wiring.js` after any change.
