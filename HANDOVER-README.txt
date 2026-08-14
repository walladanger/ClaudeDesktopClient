CLAUDE DESKTOP CLIENT -- HANDOVER (V1.3.1)
=========================================

This supersedes every earlier handover-style doc in this project --
`HANDOVER.md`, `HANDOVER.txt`, `PASSOVER.md`, `STATE.md`, `INVENTORY.md`,
`TODO.md`. Those were written at earlier versions and are now stale in
places. This one is grounded in the actual code and actual test output as of
v1.3.1, verified immediately before writing this.

If you're an agent picking this up cold: read this file fully before
touching code. Section 6 lists mistakes that have already cost real time --
some more than once.

------------------------------------------------------------------------


1. What this is
---------------

A desktop AI client (Electron + Vite + React) built to run models locally
to avoid per-token cloud costs, while still reaching cloud models when
warranted. The Electron main process is Node, so it can talk to
`localhost` -- the entire reason this exists rather than being a web app.

505 assertions across 21 suites, all passing. Build clean, wiring audit
clean, 42 UI components verified -- confirmed immediately before this
document was written, not carried forward from memory.

------------------------------------------------------------------------


2. Where the files live
-----------------------

  Thing | Location

  Runnable app | `ClaudeDesktop-portable.zip` -> extract -> `ClaudeDesktop.exe`
  Source | `claude-desktop.zip`
  User data | `%APPDATA%\Claude Desktop\` -- settings, logs, usage, panels, engines
  Ollama models | `%USERPROFILE%\.ollama\models`

User data lives in `%APPDATA%`, not beside the exe -- replacing the portable
folder doesn't touch settings, chats, or downloaded models.

Important, discovered this session: the Electron main process has zero
npm runtime dependencies. It hand-rolls the MCP client over raw stdio
rather than depending on `@modelcontextprotocol/sdk` (which sits in
`package.json` but is unused by anything in `electron/*.js`). This means the
portable payload never needs `node_modules` copied into `resources/app` --
just `electron/`, `dist/`, `public/`, `mcp-server.js`, `package.json`. If a
future package step gets slow or bloated, check that nothing crept in.

------------------------------------------------------------------------


3. What's true right now -- verified, not assumed
------------------------------------------------


Fixed this session (v1.3.1)
- Settings dialog was accidentally glass -- the whole dialog, including
  every plugin card, inherited a translucent blur, because the CSS selector
  list for the glass effect included `[data-slot="dialog-content"]`. Glass is
  now scoped to genuinely transient layers only (dropdowns, popovers, hover
  cards); dialogs are fully opaque `--card`.
- Scrollbar was a near-invisible 10px hairline with no track colour.
  Widened, given a real track background and a higher-contrast thumb.
- ~36 inline-styled buttons across Settings.jsx had no press feedback --
  they predated the shared `Button` component's press-only restyle and never
  got it. Swept systematically via regex on the three style helpers
  (`primary(c)`, `ghost(c)`, `danger(c)`), plus one button using a ternary
  style expression that the regex correctly couldn't match and needed a
  manual fix.
- Plugin cards misaligned -- buttons on shorter cards sat higher than on
  cards with a longer description or a "requires X" line. Fixed with
  `flexDirection: column` + `marginTop: auto` on the button, so every button
  in a row lands on the same edge regardless of text length above it.
- Real data-loss bug: provider toggles silently reverted. Flipping a
  switch on the Providers tab only updated local React state -- nothing
  persisted until the separate "Save providers & rescan" button was clicked.
  Navigating to another settings tab unmounted the component and discarded
  that state with zero warning. Now persists the instant it's toggled,
  matching every other toggle in the app.
- Five buttons now animate correctly during real work (Save & scan, both
  local-scan Rescan buttons, Servers "Re-check", "Save providers & rescan").
  Two were already wired but finished so fast locally that React never got a
  frame to paint the spin. Every one of these now holds its icon spinning for
  a minimum ~450ms, guaranteed via `Date.now()` elapsed-time math, so the
  animation is always perceptible regardless of how fast the real work
  finishes. This pattern (`if (elapsed < 450) await new Promise(...)`) is
  reusable -- use it anywhere else an async action might complete too fast to
  see.


From v1.3.0, still true
- Open in a new window (`PictureInPicture2` icon, title bar) -- see ?4,
  this needs a redesign, not just a bugfix
- Version number stamped in the window title, custom title bar, log
  filename, session log header, and Settings -> Diagnostics
- Button press-only feedback (no hover colour shift anywhere in the shared
  components), softened corners (`rounded-lg`)
- Tool calls persist as expandable cards on their message, instead of a
  transient "Running X?" line that vanished
- Messages can be edited and regenerated (hover -> pencil icon -> edit ->
  truncates and resends from that point)
- Hovering any message shows its exact date/time, independent of the
  separate "always show timestamps" setting


From earlier releases, still true
Local + cloud chat side by side; auto-setup wizard; GGUF import; llama.cpp
engine manager with 41 spec-driven options; a gateway speaking both OpenAI
and Ollama protocols on one port; sidechain router (heuristics -> local
tie-break -> cloud); privacy gate (regex + checksums, not model-based); MCP
plugins; sandboxed custom panels; Office file reading via ZIP+XML; seven
window layouts with genuinely resizable split panes; Projects; six colour
schemes; spell check; crash recovery.

------------------------------------------------------------------------


4. Explicitly queued -- do not consider these "done"
---------------------------------------------------


4a. The pop-out window is the wrong scope -- redesign needed
Current behaviour: the `PictureInPicture2` button opens a second, full
instance of the entire app (sidebar, nav, everything), pointed at one
conversation.

What was actually wanted: each *pane* -- in split-view layouts and in the
Workspace panel grid -- should get its own small pop-out button that detaches
just that pane's surface (just the chat, or just Usage, or just Logs)
into a lightweight standalone window. No sidebar, no nav chrome, no other
panels.

Evidence this is a real problem, not just aesthetic preference: a user's
own session log showed that opening a pop-out caused all three MCP plugins
to disconnect and reconnect independently in the new window -- i.e. the
current implementation duplicates every plugin connection per window, which
is wasteful and will get worse as more plugins are added.

Where to start:
- `SplitView.jsx`'s `Pane` component already has a per-pane header with a
  surface-picker dropdown -- the pop-out button belongs right there
- `Workspace.jsx`'s panel headers need the same
- The renderer already detects `?surface=` style query params conceptually
  (see the existing `?popout=<chatId>` handling in `App.jsx`) -- extend that
  pattern to `?surface=usage` etc., and on that path, skip rendering the
  sidebar and nav entirely, showing only the requested surface filling the
  window
- The chat surface specifically needs full functionality in its own window
  (send, attachments, tool calls) -- not read-only -- since the stated purpose
  was "sometimes I want a large chat window." This means the popout still
  needs `target`/`models`/`tools` state, just not the surrounding chrome.


4b. Hover-info popups -- only tool counts are scoped, others aren't built
Done: nothing yet in this specific round -- this item was scoped in
detail but not implemented before the pop-out redesign took priority.

Wanted, from real screenshots:
- Plugin tool-count badges ("14 tools", "9 tools") -> hover shows the actual
  list of tools with descriptions, in a frosted-glass table (glass is
  correctly scoped now -- see ?3 -- so this is unblocked)
- Model tag filter pills (general/code/tools/reasoning/etc, in Browse &
  Install) -> hover explains what each tag means
- Ollama/OpenAI-compatible endpoint fields (Models -> Configured) -> hover
  explains what protocol/format is expected

Constraint to respect: don't fabricate data. For connected plugins,
real tool data already exists via `api.plugins.tools()` -- use it directly.
For unconnected plugins, there's no live tool list without actually
starting the server; either show the catalog blurb + declared permissions,
or build a cached "peek" (spawn briefly, list tools, disconnect, cache with
a timestamp) rather than guessing. The tag-pill and endpoint-field hovers are
static explanatory text -- cheap, no fabrication risk, safe to build first.


4c. Recurring Ollama pull failure -- flagged, not investigated
`model.pullFailed` for `llama3.3:70b` -- digest mismatch -- has occurred
twice across separate sessions, with two different bad hashes both
times. This is Ollama's own download verification failing, not something in
this app's code. If it's still happening: check disk space on the target
drive, and consider clearing Ollama's blob cache for that specific model.
Nobody has confirmed whether this is ongoing -- ask before spending time on
it.

------------------------------------------------------------------------


5. How to verify anything (no Electron needed)
----------------------------------------------


node audit-wiring.js    # IPC wiring, duplicate handlers, imports, icons, JSX
node verify-ui.mjs      # 42 UI components
node test-settings-polish.js   # this session's five fixes
node test-newwindow-version.js # the current (soon to be redesigned) popout
node test-splitview-resize.js  # the seven resizable layouts
...AND 16 MORE TEST-*.JS FILES, 21 TOTAL
========================================


Always run `node audit-wiring.js` after any change. It has caught real
production bugs a clean build missed -- including a duplicate IPC handler
that crashed startup, and duplicate preload namespaces where the second
silently shadowed the first.

------------------------------------------------------------------------


6. Hard-won lessons -- read before editing
-----------------------------------------

1. The working environment has reset mid-session before, without warning.
   If a fresh `ls` or `cd` fails on a path that should exist, don't assume
   corruption -- check whether the whole filesystem reset. If it has,
   `/mnt/user-data/outputs/` (the delivered zips) is the durable source of
   truth; re-extract from there rather than trying to reconstruct from
   memory. This happened once already this project and cost a full redo of
   an in-progress session.
2. A regex-based sweep across many call sites will correctly skip patterns
   it wasn't written for -- e.g. a button whose `style=` is a ternary
   expression rather than a bare function call. After any bulk sweep, grep
   for the same *semantic* pattern (buttons, not just the one syntax form)
   to catch what the regex structurally couldn't.
3. A clean `npm run build` proves very little. Vite compiles undefined
   identifiers and unused state variables without complaint -- they surface
   as runtime errors or silent no-ops. This is why `audit-wiring.js` exists
   and why every fix in this document has a corresponding test that checks
   the *actual compiled behaviour*, not just "does it parse."
4. Guarded patch scripts have silently skipped their own edit at least
   three times across this project's history, leaving two competing
   implementations side by side. If something looks duplicated, grep for a
   second implementation before assuming the visible one is authoritative.
5. The min-duration-spin pattern is now used in five places -- if you add
   a sixth loading button, use it:
   ```js
   const started = Date.now();
   await doTheWork();
   const elapsed = Date.now() - started;
   if (elapsed < 450) await new Promise(r => setTimeout(r, 450 - elapsed));
   ```
6. Don't run `npm audit fix --force`. The advisories are in
   `electron-builder`'s dev-only tree and never ship. `--force` installs a
   Vite major version `@vitejs/plugin-react` doesn't support, and the build
   breaks.
7. The main process has zero runtime npm dependencies (?2). Don't add one
   without a real reason -- it changes what has to be copied into the
   portable payload.

------------------------------------------------------------------------


7. Suggested order
------------------

1. ?4a, the pop-out redesign -- has concrete evidence it's actively
   wasteful (duplicate plugin connections), not just a UX preference
2. ?4b, hover-info popups -- start with the static ones (tag pills,
   endpoint fields), then the tool-count table for connected plugins
3. ?4c -- only if someone confirms the Ollama pull failure is still
   happening
4. Everything in the older `TODO.md` that predates this document and hasn't
   been mentioned above is either done or superseded -- don't trust it
   without cross-checking against the real code first

------------------------------------------------------------------------


8. Documents in the source zip
------------------------------

  File | Status

  This file | Current, authoritative
  `CHANGELOG.md` | Accurate, append-only, safe to trust
  `RUNNING.md` | How to launch, known setup traps -- still accurate
  `COMPONENTS.md` | Component inventory -- mostly accurate, wasn't updated for the newest additions
  `PLAN.md`, `UI-KIT.md` | Older planning docs, may be stale
  `HANDOVER.md`, `HANDOVER.txt`, `PASSOVER.md`, `STATE.md`, `INVENTORY.md`, `TODO.md` | Superseded by this file -- kept for history, don't treat as current

------------------------------------------------------------------------


9. Opening line for a new thread
--------------------------------

> I'm continuing work on Claude Desktop Client, currently at v1.3.1. The
> attached zip is the source; `HANDOVER-README.md` at its root is the current
> authoritative state -- read it before touching anything, especially ?6. I
> want to work on [X]. Run `node audit-wiring.js` after any change.
