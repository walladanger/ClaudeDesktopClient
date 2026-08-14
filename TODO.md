# Outstanding work — v1.1.0

Grounded in a scan of the actual code. Nothing here is a crash — the app runs,
390 assertions pass. This is what's left.

---

## A. Broken — UI promises not fully kept

### A1. `dataDir` is declared and dead
Present in `store.js` defaults, read by nothing. Meant to let the user put all
app data (settings, logs, models, engines) beside the exe or on a chosen drive,
instead of always `%APPDATA%`.

**Fix:** read a small `dataDir.json` next to the executable before
`logger.init()` in `main.js`, call `app.setPath("userData", …)` accordingly.
Needs a migration path for existing data and a Settings control. ~half a day.

---

## B. Unverified — needs a real machine, not more code

Both are minutes, and remove the two largest open questions in the project.

### B1. The server has never had a real client connect
Tested over real HTTP with a mocked model layer. Run `test-server.ps1` from the
app folder with the app open and Settings → Integrations → Local API started.

### B2. llama.cpp download never run end to end
Asset selection and argument building are tested; download → extract → launch
is not. Settings → Models → Servers → llama.cpp → *Download & install*.

---

## C. Missing features already designed

### C1. Review pass — "local writes, frontier checks"
The idea most aligned with the project's purpose: local models do the work,
a cheap or free frontier model reviews just the output. Reviewing 200 lines of
code costs ≈$0.004 on Haiku, or nothing on Gemini Flash / Groq / OpenRouter
`:free`. Not built. Plan: add a Review pass to the sidechain router — after a
local reply containing code, send just the code to a chosen reviewer model,
surface the verdict as an annotation under the message, with a hard monthly
budget cap and a visible counter so it can't quietly run up a bill. 1–2 days.

### C2. Panels v2
Panels are currently read-only, live on a separate screen from chat, and show
a single moment with no history. Planned:
- Panel shell: range picker (1h/24h/7d/30d), export, per-panel action menu
- Make the built-ins actionable — click a model to switch to it, filter logs,
  restart Ollama from Health
- Chat-side panel rail, so panels sit beside the conversation instead of
  replacing it
- System monitor panel — VU-style CPU/GPU meters with peak-hold decay, rolling
  graphs, per-model VRAM and tokens/sec

### C3. Recent files tray
Everything attached recently, re-attachable in one click.

---

## D. Code consistency — invisible to users, real to maintain

### D1. Eight settings panels still use inline styles
`Models`, `ModelLibrary`, `Providers`, `Engines`, `EngineOptions`, `GgufImport`,
`Plugins`, `Integrations`, `Diagnostics`. They look identical to the migrated
ones because the palette is mapped onto the same CSS variables either way —
this is purely code consistency, not a visual bug. Mechanical, low risk.

### D2. Twenty-one installed components never imported
`accordion` `alert` `avatar` `card` `chart` `checkbox` `collapsible` `command`
`empty` `item` `kbd` `popover` `radio-group` `resizable` `separator` `sheet`
`skeleton` `spinner` `table` `toggle-group` `toggle`

Genuinely useful now: `accordion` for the Models page as expandable per-model
panels, `command` for a ⌘K palette, `table` for a sortable log viewer, `kbd`
for key caps in the composer footer, `resizable` for split-pane dragging.

---

## E. Cosmetic

- **App icon** is still Electron's default. Needs `rcedit` on Windows to set a
  real `.ico`, which needs the atom mark rasterised at 16/32/48/256.
- **Window drag regions** should be spot-checked — if dragging feels dead
  anywhere along the title bar, the `WebkitAppRegion` boundaries need
  adjusting.

---

## F. Blocked on the owner

- **UI polish pass** (handed to a local agent separately) — settings dialog
  scroll fix, panel colour depth, button press/halo feedback, frosted-glass
  hover cards for plugins, the full MCP plugin/connector catalogue, resizable
  panes throughout, and a real composer capabilities menu (web search,
  research mode). See the separate `IMPLEMENTATION-BRIEF.md` handover for
  full detail on these.
- **`ui-lab` reconciliation** — the custom-panel manifest was designed without
  sight of the owner's existing panel format at `github.com/Walladanger/ui-lab`
  (private or unindexed). Worth reconciling before many panels are authored
  against either format.

---

## Suggested order

1. **B1 + B2** — minutes, remove the biggest unknowns
2. **C1** — the review pass; most aligned with why this app exists
3. **A1** — `dataDir`, if a fully portable install matters
4. **C2** — Panels v2
5. **D1 / D2**, then **E**

---

## Before changing anything

```powershell
node audit-wiring.js
```

Has caught five bugs a clean build missed — including two runtime crashes and
a duplicate IPC handler that killed startup before a window appeared. A green
`npm run build` proves very little on its own.
