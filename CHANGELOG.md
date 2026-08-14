## 1.3.9

Changed
- **userData now lives in the project folder**, at
  `D:\CODING PROJECTS\ClaudeDesktopClient\ClaudeDesktopClient-userdata\`.
  Electron's default put it under `%APPDATA%` on C:, which split the project
  across two drives — source on D:, chats and settings on C:. Everything to do
  with the project is now in one folder space, and it survives a Windows
  reinstall along with the rest of D:.
- That folder is deliberately **not** versioned, unlike the app and data
  folders. Chats, settings, downloaded engines and imported GGUFs are
  continuous across releases; a version in this path would empty the app on
  every bump and need a fresh migration each time.
- Overridable with the `CDC_USER_DATA` environment variable, and falls back to
  the platform default if the drive is absent or not writable — verified by
  writing a probe file, not by trusting `mkdir`.

Fixed
- The 1.3.8 userData migration tested "does the directory exist", which
  relocating userData made permanently true — the directory is created before
  the check runs. It now tests for `settings.json`, which is what actually
  distinguishes a migrated directory from an empty one, and searches
  `%APPDATA%` explicitly rather than inferring the location from the current
  path.

## 1.3.8

Changed
- **One canonical name: ClaudeDesktopClient.** It was previously five things at
  once — `claude-desktop-client`, `Claude Desktop`, `ClaudeDesktop.exe`,
  `com.warwick.claudedesktop` and a `cdw-136-src` working folder. The repo,
  exe, appId, folders and zips now all read the same, and every artefact
  carries the version: folder, zip and git tag are all `v1.3.8`.
- Project lives at `D:\CODING PROJECTS\ClaudeDesktopClient\`, with the working
  tree in `ClaudeDesktopClient-v1.3.8\` and an adjacent
  `ClaudeDesktopClient-v1.3.8-data\` holding release zips, docs and previous
  portable builds.
- **Logs default to `D:\DEBUGGING LOGS\ClaudeDesktopClient\`** — live JSONL and
  every export, in one folder named after the app rather than a dozen called
  "logs" or "debug". Configurable via `logDir`; falls back to
  `<userData>/logs` if the drive is absent or not writable, verified by
  actually writing a probe file rather than trusting mkdir.

Added
- `userData` migration. Renaming the app moved Electron's data directory, which
  would have made every chat, setting and downloaded engine appear to vanish.
  On first launch under the new name the previous directory is copied across,
  and only when the new one does not already exist.
- Crash-safe startup logging. Records emitted before `logger.init()` were held
  in an in-memory buffer and flushed once the log directory existed — fine
  unless the process died first, which is precisely the crash worth having a
  log of. They now also append to a boot file in temp as they happen. A
  completed startup deletes it, so a leftover boot file is itself the signal
  that startup failed.
- Nine assertions in `test-logging.js` covering the configured log directory,
  the fallback, and the boot file's lifecycle.

## 1.3.7

Added
- Benchmark suite (`electron/bench.js`, 18 benchmarks): app, system and
  inference. Ollama and llama.cpp decode rate, prompt eval and time to first
  token; Blender Cycles on CPU and GPU; end-to-end inference through whichever
  local engine is live; CPU hashing, disk write, settings read, usage
  aggregation, metrics sampling, IPC round-trip and frame rate.
- Benchmarks panel, and a matching Benchmarks surface in split view. Runs the
  suite, streams progress, and diffs against a saved baseline.
- `bench-runner.js` and `npm run bench` — the same suite without Electron, so a
  run can be taken on a machine that cannot open a window. Exits non-zero on
  regression, which makes it usable from CI.
- `npm run bench -- --calibrate`: reports each benchmark's coefficient of
  variation and flags any that cannot resolve a change smaller than their own
  scatter.
- Performance panel: GPU power draw against the enforced limit, SM and memory
  clocks, this app's own resident set size and event-loop delay, and live
  tokens/sec from recorded requests.
- Performance panel monitors for Ollama (resident models and whether each is on
  GPU or CPU), llama.cpp (model, context, busy slots) and Blender (version, and
  whether a render is running). Opt-in per monitor and remembered, because each
  costs an HTTP request or a process spawn per poll.
- `test-bench.js`; `test-metrics.js` extended to cover the above.

Changed
- The default window layout is now Priority — one large pane with two smaller
  ones — rather than a single full-width view. Workspace's Reset button lands
  on the same shape instead of three equal tiles, which is a shape nobody had
  chosen and which lost the large pane every time.
- Regression thresholds are derived per benchmark from its own measured
  scatter (two sigma), not a single shared percentage. A flat ±3% flagged noise
  on the fast benchmarks and would have hidden real regressions on the slow
  ones.
- Sub-millisecond benchmarks are timed as a batch and divided, rather than one
  call at a time. Calibration showed three of them at 12-27% variation, none of
  which improved with more iterations, because a scheduler slice is larger than
  the thing being measured. Batching took the worst from 27.4% to 7.3%.
- The disk write benchmark writes 256 MB rather than 64 MB, which is past what
  the drive's own write cache will absorb. Variation fell from 39% to 9%.
- The Performance panel is now available as a workspace panel. It shipped in
  1.3.6 as a split-view surface only and was never added to `BUILTIN_PANELS`,
  so it could not be docked.

Fixed
- `electron/metrics.js` left its event-loop histogram enabled at exit, which
  aborts the process on Windows with a libuv assertion. Harmless in the app,
  which does not exit that way, but it printed a crash after every passing
  `node test-metrics.js` run.

## 1.3.6

Added
- Performance panel: live CPU, memory, GPU load and VRAM, per card.
- Compact CPU/RAM/GPU/VRAM readout in the title bar.
- test-metrics.js.

Changed
- audit-wiring.js now understands renamed bindings in destructured parameter
  lists, which it previously reported as undefined components.

## 1.3.5

Changed
- Pop-outs render a single surface instead of a second complete copy of the
  app, which means they no longer duplicate every MCP plugin connection.
- Every pane can be popped out, not just the conversation.
- Pane headers lost the surface-name label; controls are grouped at the
  trailing edge.
- The drag grip between panes was removed; the divider itself is draggable.
- Export moved from the title bar to the composer rail.

## 1.3.3

Fixed
- The Settings panel still could not be scrolled. DialogContent is a grid
  whose auto-sized row grew to fit content, so the dialog's height never
  propagated down and the scroll container was never bounded. Pinned the row
  to minmax(0,1fr).
- Nested split layouts (priority, quadrants) rendered as a flat row of
  columns with a pane missing. react-resizable-panels v4 renamed `direction`
  to `orientation`, and nested groups must be wrapped in a Panel.
- Native scrollbars were a near-invisible 9px hairline everywhere outside the
  Radix ScrollArea - which is most of the app.

Added
- A headless-browser layout harness (measure.cjs, run-panels.cjs) that reports
  whether each scroll container is actually bounded and overflowing.
- test-scroll-layout.js.

## 1.3.2

Fixed
- Typing in the composer only registered one character at a time in any split
  layout. `Pane` was declared inside `SplitView`'s render body, so React
  remounted the chat surface — and the `<textarea>` — on every keystroke.
  Hoisted to module scope.
- The same nested-component antipattern in the Models settings tab.
- The Settings panel could not be scrolled; long tabs were clipped. Replaced
  the Radix ScrollArea with a native overflow container.
- MCP plugins always failed with `Cannot find package
  '@modelcontextprotocol/sdk'`, because the portable payload shipped without
  `node_modules` while `electron/mcp.js` imports the SDK at runtime. The
  payload now includes the SDK's production dependency closure.

Added
- `test-remount.js`, which fails the build if any component is defined inside
  another component's render body and used as a JSX element.

Changed
- Settings dialog grown from a fixed 580×780 to `min(880px, 88vh)` tall.

# Changelog

## 1.1.0

**Fixed the settings that lied.** Every control in Settings → Visual saved its
value to disk and then did nothing. Ten of them. The controls moved, the value
persisted, the interface never changed — which reads as a broken app rather
than an unfinished one.

Now applied, via CSS variables written onto `<html>` (the same mechanism the
colour presets already use, so the two compose):

- Message font family, size and line height — across the transcript, the
  composer and markdown bodies
- Conversation width — narrow, comfortable, wide, full
- Density — message and block spacing
- Code block font size
- Glass — translucent blurred dialogs, dropdowns and popovers, with a real
  `.no-glass` opt-out. Deliberately never applied to the chat surface, where it
  costs text contrast
- Reduce motion — collapses animation and transitions everywhere
- Animated mark — now actually passed to all three logo instances
- Timestamps — messages carry one and render it when asked

CSS defaults live in `index.css` so first paint is correct before settings load.

### Also in this release

- **Chat renders in split panes.** Extracted as a closure rather than a child
  component, so it works in a pane without prop-drilling state or remounting
  (which would drop scroll position and any in-flight stream).
- **Usage charts** — volume, local-vs-cloud split, and cost over time, with
  1h/7d/30d/90d ranges. Empty buckets are kept, because a chart that skips quiet
  periods misleads about volume.
- **Crash recovery** — an in-flight request is recorded before it runs and
  cleared when it finishes. If the app dies mid-stream, the next launch offers
  to send it again. Records over an hour old are treated as stale.
- **Fixed a startup crash** — two complete provider implementations had ended up
  side by side, both registering `providers:test`. Electron throws on a
  duplicate `ipcMain.handle`, so the app died before a window appeared. The
  preload had a duplicate namespace too, where the second silently shadowed the
  first and its methods vanished with no error at all.
- **The audit now catches that class** — duplicate IPC handlers and duplicate
  preload namespaces both fail loudly. Both had shipped.

**372 assertions across 14 suites.**

## 1.0.0

Initial build.

## 1.2.0

Started the UI polish pass myself rather than waiting on a handover.

- **Fixed the settings dialog scroll bug.** Content below the fold was
  permanently unreachable. Root cause: Radix ScrollArea's viewport resolves
  `height: 100%` against a parent that had no resolved height of its own, so
  it grew to content instead of scrolling — the classic flexbox trap where a
  flex child won't shrink below its content without `min-height: 0`. Fixed at
  four levels: the dialog clips overflow, the Tabs row gets an explicit
  height, the content column gets `min-h-0`, and the ScrollArea component
  itself now clips its own overflow by default (so every future consumer is
  protected, not just this one).
- **Added an elevation ladder** (`.surface`, `.surface-sunken`,
  `.surface-raised`) so nested panels read as having depth instead of every
  surface being the same flat colour. The settings scroll body now uses it.
- **Buttons press.** A 1px downward displacement plus a 1.5% scale on
  `:active`, and a brief two-layer halo — a tight ring for edge definition,
  a wider soft bloom for the glow — that fires for ~420ms and respects
  Reduce Motion. Applied to the base Button component, IconButton, tab rail
  triggers, all seven settings view-switcher pills, and sidebar chat rows.

**411 assertions across 15 suites.**

## 1.2.1

Diagnosed from a real user session log — this is what fixed it.

- **Fixed a bug that broke every single chat message.** `chat:send` referenced
  `chatId` inside the handler without ever destructuring it from the IPC
  payload — a plain `ReferenceError`, thrown before the request even began.
  Every send failed instantly; the UI just showed it as a stuck "thinking"
  indicator, because the promise rejected with no visible surface for it.
  This was introduced by the crash-recovery feature in 1.1.0 and had been
  live since. Confirmed from the reporting user's own session log:
  `renderer.unhandledRejection ... ReferenceError: chatId is not defined`.
- **Fixed a genuine unbounded hang**, found while investigating the above: a
  stuck MCP plugin tool call had no timeout at all, so one bad tool among many
  active ones could freeze a request forever with no error and no way to
  cancel it. Now bounded to 30 seconds via `Promise.race`, with the timeout
  named in the resulting error.
- **Split-view panes are now genuinely resizable.** They previously used a
  fixed CSS grid with no drag mechanism at all — only the separate Workspace
  panel grid could be resized. All seven layouts (including the two-dimensional
  ones, Priority and Quadrants) are now built as nested `ResizablePanelGroup`
  trees with draggable handles; dragging persists per-layout via
  `react-resizable-panels`' own storage.
- **Fixed scrolling inside split-view panes** — a second occurrence of the
  exact flexbox trap fixed in Settings for 1.2.0: a flex column child without
  `min-height: 0` grows to its content height instead of respecting its
  constraint, so the inner scrollable region never gets a bounded box to
  scroll within. Affected the chat surface specifically when hosted inside a
  split pane rather than the normal single-pane layout.

**433 assertions across 18 suites.**

## 1.3.0

- **Open in a new window.** A conversation can be popped out into its own OS
  window — `PictureInPicture2` icon, top-right in the title bar. Implemented
  as a genuinely independent second window (not a rewrite of the primary
  window, which is referenced in over a dozen places elsewhere in the code):
  it boots the same app pointed at one conversation via a URL parameter, with
  its own preload and full context isolation. Both windows read and write the
  same settings.json, so they share data — not live, in-memory sync, but
  correct on refresh.
- **The version number is now stamped everywhere that matters:** the OS
  window title, the custom in-app title bar, the rotating log filename
  (`app-2026-08-10-v1.3.0.jsonl`), the plain-text session log header, and
  Settings → Diagnostics. The one place it can't be stamped from this build
  environment is the .exe's own Windows file-version resource, which needs
  `rcedit` — a native Windows binary. Run this once, on Windows, after
  extracting:
  `npx rcedit ClaudeDesktop.exe --set-file-version 1.3.0 --set-product-version 1.3.0`
- **Button feedback rebuilt around press only, not hover.** Every hover-based
  colour shift removed from the shared Button, IconButton and settings tab
  rail — resting and pressed are now the only two states, communicated
  entirely through displacement, scale, and a two-layer halo (a tight ring
  plus a soft bloom). The press itself was made more pronounced —
  1.5px/96.5% instead of the previous barely-there 1px/98.5% — specifically
  so a press is unmistakable. Corners softened from `rounded-md` to
  `rounded-lg`.
- **Tool calls now persist as expandable cards on the message they belong
  to**, instead of a one-line "Running X…" note that vanished the instant the
  next thing happened. Collapsed by default; expand to see the actual
  arguments and output, with failures visually distinguished. Required a real
  backend change: `providers.js` now sends tool output back over IPC
  (truncated at 4000 characters so a large file read doesn't flood the
  channel), where previously only success/failure crossed the wire.
- **Messages can be edited and regenerated.** Hover a sent message to reveal
  a pencil icon; editing truncates everything after that message and resends
  from that point — the standard "edit and regenerate" pattern. Enter saves,
  Escape cancels; suppressed while a request is already streaming so it can't
  race an in-flight response.
- **Hovering any message shows its exact date and time**, genuinely
  independent of the separate "always show timestamps" setting.

**480 assertions across 20 suites.**

## 1.3.1

- **Settings dialog is no longer see-through.** Glass/blur was scoped to
  every popover-style layer, including the dialog itself - meaning the
  entire Settings panel, plugin cards and all, inherited a translucent
  blurred background. Glass now applies only to genuinely transient
  layers (dropdowns, popovers, hover cards); dialogs are a fully opaque
  `--card` background, which is what a panel you read for a while actually
  needs.
- **Scrollbar is now visible.** The previous one was a 10px hairline with no
  track colour, easy to miss entirely against a dark background. Widened,
  given a real track and a higher-contrast thumb, matching the persistent
  style of a native Windows scrollbar rather than the thin macOS-style bar
  that fades in and out.
- **Every button in Settings now has press feedback**, not just the shared
  component library. ~36 inline-styled buttons across Models, Plugins,
  Engines, Providers, Diagnostics and Advanced were built before the button
  restyle existed and never got it. Swept systematically, including one
  button using a ternary style expression that a first-pass regex couldn't
  safely match on its own.
- **Plugin cards now align.** Buttons on shorter cards were sitting higher
  than buttons on cards with a longer description or a "requires X" note.
  Cards are flex columns now with the button pinned to the bottom via
  `margin-top: auto`, so every button in a row lands on the same edge
  regardless of how much text is above it.
- **Fixed a real data-loss bug: provider toggles silently reverted.**
  Flipping a switch on the Providers tab only updated local component
  state - nothing was written to disk until the separate "Save providers
  & rescan" button was clicked. Switching to another settings tab
  unmounted the component and discarded that state, so the switch appeared
  to reset itself with no warning. It now persists the instant it's
  toggled, matching how every other toggle in the app already behaves.
- **Five buttons now animate properly during their actual work**, not just
  visually claim to: Save & scan, both local-scan Rescan buttons, the
  Servers tab's Re-check, and Save providers & rescan (which had no icon
  at all before). Two were already wired but finished so fast locally that
  the spin never got a chance to paint a visible frame - every one of these
  now holds its icon spinning for a minimum ~450ms so the animation is
  always perceptible, regardless of how quickly the real work finishes.

**505 assertions across 21 suites.**
