# Plan — panels, chat experience, settings parity

Written before your design screenshots arrive. Sections 1–4 are settled enough
to start; section 8 lists what I'm holding until I see the new look.

---

## 1. What panels are now, and what's wrong with them

**Today:** a panel is a rectangle in the Workspace grid (`Ctrl+Shift+W`) that
*shows* something — usage numbers, a log tail, a model list. There are five
built-in ones plus a sandboxed format for custom panels.

Three real problems:

1. **They're read-only.** You can look at the log tail but not filter it, look
   at the model list but not switch model. Every panel is a dead end — you read
   it, then go somewhere else to act.
2. **They live on a separate screen.** The Workspace replaces the chat view, so
   using panels means leaving the conversation. That's the flip-flopping you
   described.
3. **They show a single moment.** No history, no trend, no range selection, no
   export. "42 requests" tells you nothing about whether that's normal.

Everything below is fixing those three things.

---

## 2. Panels v2 — actionable and informational

Every panel gets a consistent three-part anatomy:

```
┌─ header ────────────────────────────────────┐
│ ▣ Usage          [24h ▾]  [⤓]  [⋯]  [✕]     │   ← range, export, actions
├─ body ──────────────────────────────────────┤
│  1,284          ▁▂▄▇▆▃▅▇█▆▄▂                │   ← headline + sparkline
│  requests       ───────────────────────      │
│  ▲ 12% vs previous 24h                       │
├─ detail (expandable) ───────────────────────┤
│  full line graph, per-model table, filters   │   ← collapsed by default
└─────────────────────────────────────────────┘
```

- **Range dropdown** on every time-series panel: 1h / 24h / 7d / 30d / all.
- **Export** on every data panel: CSV, JSON, or copy-to-clipboard. The
  telemetry layer already stores per-request rows, so this is plumbing.
- **Overflow menu (⋯)** holds the panel's *actions*, which is the key change:

| Panel | Was (read-only) | Becomes (actionable) |
|---|---|---|
| Usage | four numbers | range picker, per-model drill-down, export CSV, "reset counters" |
| Logs | scrolling tail | level filter, text filter, pause/resume, jump-to-error, copy, open folder |
| Models | list | **click to switch model**, pull, delete, show details |
| Plugins | tool list | connect/disconnect inline, run a tool, view its schema |
| Health | status dots | re-test, restart Ollama, open the failing endpoint |

**Expandable detail** is the answer to "needs more information, lots more":
collapsed the panel stays glanceable; expanded it becomes a full view with the
chronological line graph, the data table, and the filters. One panel, two
densities.

Implementation: a `Panel` shell component providing header, range state, export
and overflow menu, so each panel only supplies its body. Built-ins and custom
panels use the same shell, and the panel SDK gains `panel.setRange()`,
`panel.exportData()` and `panel.registerAction()`.

---

## 3. System monitor panel — the boombox

A first-class built-in, because it's the one you described most specifically.

- **VU-style meters** for CPU and GPU: segmented bars that pulse with load,
  peak-hold marker that decays. Numbers count up and down rather than jumping.
- **Rolling line graphs** — CPU %, GPU %, VRAM, RAM, over the selected range.
- **Per-model attribution**: which model was resident, how much VRAM it held,
  tokens/sec during generation. This is the genuinely useful bit — it ties
  system load to *what the app was doing*.
- **Live during generation**: the meters move while a local model is running,
  so you can see a 14B saturating VRAM in real time.

Data sources, honestly assessed:
- CPU and RAM: Node's `os` module. Easy, reliable, cross-platform.
- NVIDIA GPU/VRAM: `nvidia-smi` polling. Already used for model sizing.
- AMD/Intel GPU: no clean cross-platform route. Will degrade gracefully with
  the panel saying so rather than showing zeros.
- Tokens/sec: already in telemetry.

Sampling in the main process on a ring buffer (say 1s resolution, 1h retained),
pushed to the renderer over IPC — not polled from the UI.

---

## 4. Chat-side panel rail — no more flip-flopping

The bigger structural change: panels stop being a separate screen.

```
┌────────┬──────────────────────────┬──────────────┐
│ chat   │                          │  panel rail  │
│ list   │      conversation        │  ┌────────┐  │
│        │                          │  │ system │  │
│        │                          │  ├────────┤  │
│        │                          │  │ files  │  │
│        │                          │  ├────────┤  │
│        │                          │  │ usage  │  │
└────────┴──────────────────────────┴──────────────┘
```

- Right-hand rail, collapsible, resizable, remembers width.
- **"Add panel" at the bottom of the rail** — that's your "section to plan or
  arrange or add extra panels to the general chat experience".
- Per-conversation panel sets, optionally: a coding chat keeps the system
  monitor and recent files; a writing chat keeps none.
- The full-screen Workspace stays for when you want the big grid. Same panels,
  two homes.

**Recent files tray** as a rail panel: everything attached recently, with
thumbnails, re-attachable in one click. Directly solves "keeping them handy
rather than flip-flopping between screens".

---

## 5. Settings — parity, then improvement

From your screenshot, the taxonomy to mirror (and where we differ):

| Their section | Ours |
|---|---|
| General | **General** — startup, window, language, updates |
| Account / Billing | *(not applicable — no accounts here)* |
| Privacy | **Privacy** — merge our privacy gate in here |
| Usage | **Usage** — already have it, gains graphs |
| Capabilities | **Models** — ours is richer (local + cloud + import) |
| Claude Code / Cowork / Chrome | *(not applicable)* |
| Desktop app → General | fold into General |
| Desktop app → Extensions | **Plugins** (MCP) |
| Desktop app → Developer | **Diagnostics** — already ahead of theirs |
| Customize → Skills | *(future)* |
| Customize → Connectors | **Integrations** |
| Customize → Plugins | **Plugins** |
| Customize → Memory | *(future — worth discussing)* |

**New section: Chat & Appearance** — the one you asked for:

- **Font**: family (system / serif / mono / a curated list), size, line height.
- **Chat width**: comfortable / wide / full.
- **Density**: compact / normal / relaxed.
- **Message style**: bubbles vs flat document.
- **Code blocks**: theme, wrap, line numbers, font size independent of prose.
- **Timestamps**: off / relative / absolute.
- **Streaming**: token-by-token vs paragraph reveal.
- **Panels**: default rail set, rail width, glass on/off.
- **Spell check**: on/off, language, custom dictionary.
- **Motion**: reduce animations.

---

## 6. Spell check — mandatory, and genuinely easy

Electron ships Chromium's spellchecker. It's not a library we add:

```js
webPreferences: { spellcheck: true }
session.defaultSession.setSpellCheckerLanguages(["en-GB", "en-US"])
```

Then a `context-menu` handler offers `params.dictionarySuggestions`, plus
"Add to dictionary" wired to `session.addWordToSpellCheckerDictionary`.

Result: red squiggles in the composer, right-click for corrections, a personal
dictionary that persists. Language and custom words exposed in Settings.

Roughly an hour's work. It should have been there already.

---

## 7. Look and feel

Keeping what you like — dark greys and blacks, large monotone panels, small
line-drawn icons (Lucide, already the same family) — while staying our own
thing rather than a copy.

- **Glass panels**: `backdrop-filter: blur(20px) saturate(140%)` over a
  translucent near-black, with a 1px top highlight so edges catch light. Used
  on the rail, dropdowns and dialogs — **not** the chat surface, where it hurts
  text contrast. Toggleable, because it costs GPU.
- **Elevation ladder**: page → panel → popover, each a step lighter, so depth
  reads without borders everywhere.
- **Our differentiator**: the warm sienna accent stays. A monotone greyscale
  with one warm accent is distinct from a pure-grey palette, and it's already
  wired through every component's CSS variables.
- **Motion**: numbers tween rather than snap; meters have decay. Small, but
  it's what makes the boombox feel alive.

---

## 8. Waiting on your screenshots

Not designing these until I see what you want:

- Overall layout and proportions of the new look
- Whether the chat list stays left or moves
- Title bar / window chrome treatment
- How far the glass effect goes
- Any specific panel arrangements

---

## 9. Order of work

1. **Spell check** — mandatory, small, self-contained
2. **Settings → Chat & Appearance** — fonts, density, width, message style
3. **Panel shell** — header, range picker, export, overflow actions
4. **Make the five built-ins actionable** using that shell
5. **System monitor panel** — meters and rolling graphs
6. **Chat-side rail** — the structural change
7. **Recent files tray**
8. **Glass treatment and elevation pass**
9. **Settings parity sweep** against your screenshots

1 and 2 are safe to do now. 3–5 are the substance. 6 is the biggest structural
change and I'd want your screenshots first.

---

## 10. One practical note

This is a large body of work and each round of it needs a build, a package and
a verification pass. Doing it in the order above means every stage leaves you
with a working app rather than a half-migrated one — worth it given the app now
runs and I still can't see it without a capture.
