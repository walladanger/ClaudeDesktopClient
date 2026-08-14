# UI Component Inventory & Check List

Every component now in `src/components/ui/`, where it came from, what it's for,
and **what to look at when you check it**.

Pulled from the official shadcn/ui registry (`shadcn-ui/ui`, `new-york-v4`
style) on 3 Aug 2026. Files are byte-identical to upstream apart from two
mechanical rewrites the CLI does anyway:

- `@/registry/new-york-v4/ui/*` → `@/components/ui/*`
- `sonner.tsx` only: the `next-themes` import removed (that's a Next.js
  package; this app tracks its own theme and passes it as a prop)

**40 components. 0 hardcoded colours** — every one reads the CSS variables in
`src/index.css`, which map to the warm paper/ink/sienna palette. Nothing should
look like default grey shadcn.

Legend: **[LIVE]** in use now · **[READY]** installed, not yet wired in

---

## 1. Already wired in — check these first

These are on screen right now. If something looks wrong, it's here.

| Component | Where it appears | What to check |
|---|---|---|
| `dialog.tsx` **[LIVE]** | Settings window | Opens centred; **Esc closes it**; Tab cycles inside and can't escape to the app behind; no doubled close button (top-right ✕ is mine, `showCloseButton={false}`) |
| `tabs.tsx` + `tabs-rail.jsx` **[LIVE]** | Settings left rail | Six items; active one has a card background; **arrow keys move between tabs** |
| `scroll-area.tsx` **[LIVE]** | Settings body | Thin themed scrollbar, not the OS default; scrolls to the bottom of long panels |
| `button.tsx` **[LIVE]** | Everywhere | Sienna primary; `ghost` transparent until hover; focus ring only on **keyboard** focus, not mouse click |
| `input.tsx` **[LIVE]** | API key, endpoints, numbers | Border turns sienna on focus; placeholder is dimmer than typed text |
| `textarea.tsx` **[LIVE]** | System prompt | Resizes vertically by drag |
| `switch.tsx` **[LIVE]** | Dark mode, privacy toggles | Thumb slides; **flip dark mode and confirm the whole app re-themes**, including these components |
| `slider.tsx` **[LIVE]** | Temperature | Drags smoothly; arrow keys nudge it; value label tracks |
| `progress.tsx` **[LIVE]** | Model downloads | Fills left→right during a pull |
| `badge.tsx` **[LIVE]** | Tool counts, "broken", tags | Readable in both themes |
| `card.tsx` **[LIVE]** | Plugin cards, panels | Border and background sit slightly off the page colour |
| `label.tsx` **[LIVE]** | Field labels | Small, muted, doesn't wrap oddly |
| `separator.tsx` **[LIVE]** | Section dividers | Hairline, not a heavy rule |
| `sonner.tsx` **[LIVE]** | Toasts (bottom-right) | Save something in Advanced → toast appears, auto-dismisses, **matches the current theme** |
| `select.tsx` **[READY]** | — | ⚠️ **Now the real Radix select.** Settings still uses native `<select>` in places — see §4 |

---

## 2. Newly added, ready to use — the ones I'd wire up next

Installed and verified, not yet on screen. Roughly in order of value here.

| Component | Why I picked it for this app | Check by |
|---|---|---|
| `chart.tsx` **[READY]** | **Fills a known gap** — the usage panel is numbers only. Wraps Recharts with theme-aware tooltips and legends. | Wiring one line chart into Diagnostics → Usage |
| `table.tsx` **[READY]** | Usage-by-model, plugin tools, GGUF file lists — all currently hand-rolled flex rows | Replacing the by-model list |
| `alert-dialog.tsx` **[READY]** | **Destructive actions currently have no confirmation**: delete chat, clear logs, clear usage, remove panel, delete model | Wiring "Clear logs" to it |
| `tooltip.tsx` **[READY]** | Icon-only buttons in the title bar and workspace header rely on `title=` attributes, which are slow and unstyled | Hovering a workspace icon |
| `dropdown-menu.tsx` **[READY]** | Per-chat actions (rename, export, delete) and a model switcher in the title bar | Adding a ⋯ menu to sidebar chats |
| `command.tsx` **[READY]** | Command palette on `Ctrl+K` — currently that's just chat search. Would unify chats, models, settings, panels. | Building the palette |
| `resizable.tsx` **[READY]** | **Possible replacement for react-grid-layout** in the workspace — proper split panes with keyboard-resizable dividers | Comparing against the current grid |
| `alert.tsx` **[READY]** | Error and warning boxes are hand-styled divs in several places | Replacing the error box in Setup |
| `skeleton.tsx` **[READY]** | Loading states are "Loading…" text today | Usage panel first paint |
| `empty.tsx` **[READY]** | Empty states (no chats, no panels, no models) are ad-hoc | The no-search-results case |
| `sheet.tsx` **[READY]** | Slide-over for panel details or plugin config without a full dialog | — |
| `popover.tsx` **[READY]** | Model info on hover, quantisation explanations | — |
| `spinner.tsx` **[READY]** | Consistent spinner; several bespoke `Loader2` spinners exist | — |
| `kbd.tsx` **[READY]** | Shortcut hints (`Ctrl+N`, `Ctrl+K`) rendered properly | Composer footer |
| `accordion.tsx` / `collapsible.tsx` **[READY]** | Settings panels are long; advanced sections could collapse | — |
| `checkbox.tsx` / `radio-group.tsx` **[READY]** | Multi-select settings, e.g. which log levels to show | — |
| `toggle.tsx` / `toggle-group.tsx` **[READY]** | The tools wrench and theme switch are better as toggles | — |
| `item.tsx` **[READY]** | Standard list-row primitive — chats, models, plugins all reinvent this | — |
| `avatar.tsx` **[READY]** | Chat message avatars (currently a hand-drawn "C" square) | — |

---

## 3. Custom — mine, not upstream

Kept deliberately separate so upstream files stay pristine and re-pullable.

| File | What it is | Check |
|---|---|---|
| `tabs-rail.jsx` | Vertical sidebar tab variant. Official `tabs.tsx` only ships a horizontal pill row. | Settings rail looks like a sidebar, not pills |
| `settings-field.jsx` | `Field`, `SettingRow`, `SectionHeading` — the label/control/hint shapes settings needs. Renamed from `field.jsx` because upstream now ships its own different `field.tsx`. | Settings rows align consistently |
| `stat.jsx` | Metric tile for Diagnostics | Numbers align; red when the error rate is high |

---

## 4. Known inconsistencies — worth your attention

Honest list of what isn't finished:

1. **Native `<select>` still used** in Settings (Models tab, log level, routing mode, transport). The real Radix `select.tsx` is now installed but not swapped in. Native selects look different from everything else — most visible mismatch in the app.
2. **Four settings panels still use inline styles**: Models, Plugins, Integrations, Diagnostics. Appearance and Advanced are migrated. They *look* nearly identical because the palette is shared, but the code differs and small details (focus rings, hover states) won't match.
3. **`Setup.jsx` and `workspace/` are already on the new components**; `App.jsx` chat surface is deliberately still bespoke.
4. **Icon-only buttons use `title=`** rather than `tooltip.tsx`.
5. **No confirmation on destructive actions** — see `alert-dialog.tsx` above. This is the one I'd fix first for safety.

---

## 5. How to verify the whole set at once

```bash
node verify-ui.mjs      # parses every component, checks exports and palette use
node audit-wiring.js    # imports, IPC and cross-module calls resolve
npm run build           # must succeed
```

`verify-ui.mjs` specifically fails if any component contains a hardcoded
Tailwind colour (`bg-slate-800`, `text-gray-500`…), because that would bypass
the theme and drift toward default shadcn grey.

---

## 6. Pulling more components later

The registry is `github.com/shadcn-ui/ui` → `apps/v4/registry/new-york-v4/ui/`.
Normally:

```bash
npx shadcn@latest add <name>
```

If that host is blocked, copy the `.tsx` from the repo and apply the two
rewrites listed at the top. Then run `verify-ui.mjs`.

Components deliberately **not** taken, and why: `form` and `input-otp` (need
react-hook-form / input-otp, no use case here), `calendar` and `drawer` (heavy
deps, mobile-oriented), `carousel`, `menubar`, `navigation-menu`,
`breadcrumb`, `pagination`, `sidebar` (this app's sidebar is bespoke and
simpler), `context-menu`, `hover-card`, `aspect-ratio`, `combobox`,
`native-select`.

---

## 7. Inspect mode — see how much space each thing takes

Press **`Ctrl+Shift+I`** in the app.

Every labelled region gets a coloured outline and a tag showing its **name,
pixel size, and percentage of the window**. A panel bottom-right reports the
region count and window dimensions. Toggle it in chat, in the workspace, and
with Settings open — the regions differ per view.

It's diagnostic only: renders nothing when off, never intercepts clicks, and
adds no dependency (`src/InspectOverlay.jsx`, ~120 lines).

Regions currently labelled, largest first:

| Region | Roughly | What lives there |
|---|---|---|
| `Message list` | 55–65% of window | Chat transcript — **deliberately bespoke**, not component-library |
| `Panel grid` | full window when open | Workspace panels (react-grid-layout) |
| `Settings dialog` | 780×580 when open | `dialog.tsx` + `tabs.tsx` + `scroll-area.tsx` |
| `Sidebar` | 250px, ~18% width | Chat list, search, settings button |
| `Composer` | ~12% | Attachment chips, input row, hints |
| `Settings nav` | 186px | `tabs-rail.jsx` |
| `Title bar` | 40px, ~4% | Model name, export, workspace toggle |
| `Chat search` | ~2% | Sidebar filter box |
| `Input row` | ~6% | Paperclip, wrench, textarea, send |

To label more, add `data-region="Name"` to any element. Nothing else needed.

---

## 8. Decisions I'd make now — in priority order

These I'm confident about; everything's already installed, so it's wiring only.

1. **`alert-dialog` on destructive actions.** Delete chat, clear logs, clear
   usage, delete model, remove panel all fire instantly with no undo. Safety
   first, and it's the smallest change here.
2. **`tooltip` on icon-only buttons.** Title bar and workspace header rely on
   `title=`, which is slow, unstyled and invisible on touch.
3. **`select.tsx` replacing native `<select>`.** Four places still use the
   native element. This is the most visible visual mismatch in the app.
4. **`chart.tsx` in Usage/Diagnostics.** Closes the "numbers only" gap.
5. **`dropdown-menu` model switcher in the title bar.** Changing model
   currently means opening Settings.
6. **`kbd.tsx` in the composer footer.** "Ctrl+N" as text should be a key cap.

---

## 9. Open choices — your call

### C1. Charts: shadcn `chart.tsx` or Tremor?

I checked tremor.so directly (it's reachable; shadcn's site isn't, though its
GitHub registry is).

- **Option 1 — `chart.tsx`, already installed.** Wraps Recharts, reads our CSS
  variables, no new dependency, same ecosystem as everything else.
  **My recommendation.** It covers line/area/bar, which is what Usage needs.
- **Option 2 — add Tremor** for `BarList`, `Tracker` (30-day success/fail
  strip) and `ProgressCircle`. Genuinely nicer for dashboards, but it's a
  second component library with its own colour system assuming Tailwind's
  default palette — it would need mapping to the warm one.
- **Option 3 — both**: `chart.tsx` for graphs, Tremor purely for `Tracker`.
  Pragmatic, but two libraries for one panel is hard to justify.

*Leaning 1. Tremor is better at dashboards in general, but we'd be adopting it
for two or three widgets.*

### C2. Workspace layout engine

- **Option 1 — keep react-grid-layout.** Free-form drag anywhere, resize from a
  corner. Feels like a dashboard.
- **Option 2 — swap to `resizable.tsx`** (installed). Proper split panes,
  keyboard-resizable dividers, better accessibility. Feels like an IDE.
- **Option 3 — both**: resizable for the main split, grid inside one pane.

*Genuinely unsure. Depends whether you want VS Code or Grafana. Inspect mode
will help you judge — turn it on in the workspace and see how the space divides.*

### C3. Chat message avatars

- **Option 1 — keep the hand-drawn "C" square.** Distinctive, matches the app.
- **Option 2 — `avatar.tsx`** with a fallback letter. Consistent with the set,
  supports images if you ever want per-model icons.
- **Option 3 — no avatar**, just indentation and colour. Cleanest, most like a
  document.

*Leaning 1 or 3 — this is identity, not chrome.*

### C4. Sidebar chat rows

- **Option 1 — `dropdown-menu`** on a ⋯ button (rename, export, delete).
- **Option 2 — `context-menu`** on right-click. More natural on desktop, but
  it's one of the components deliberately **not** pulled, so it'd need adding.
- **Option 3 — both.** Standard for desktop apps; slightly more code.

*Leaning 3, but 1 alone is fine to start.*

### C5. Settings: long panels

- **Option 1 — leave as scrolling.** Simple, everything visible.
- **Option 2 — `accordion.tsx`** collapsing advanced sections.
- **Option 3 — `sheet.tsx`** slide-overs for sub-configuration (e.g. per-plugin
  settings) instead of growing the panels.

*Leaning 1 now, 3 later when plugins gain configuration.*

---

## 10. What I would NOT change

- **The chat surface.** It's the app's identity and the one place a component
  library adds least. Making it look like a dashboard would be a downgrade.
- **The markdown renderer.** Bespoke, ~90 lines, does exactly what's needed.
- **Native `<select>` → Radix is a visual win, but native gives correct OS
  keyboard behaviour.** Worth doing for consistency, worth knowing the tradeoff.

---

## 11. Icons — Lucide

Already the icon set throughout (`lucide-react`, same library as lucide.dev).
Upgraded **0.462.0 → 1.28.0**, which is **6,015 icons**. All 98 imports across
the app verified against the new version at runtime — nothing broke.

### Icons changed for better fit

| Where | Was | Now | Why |
|---|---|---|---|
| Title bar, export | `Download` | `FileDown` | It writes a file out; a download arrow implies bringing one in |
| Integrations tab | `Share2` | `Waypoints` | Network topology, not social sharing |
| Sidechain router | `GitBranch` | `Split` | The router splits traffic between local and cloud — literally what the icon shows |
| Privacy gate | `Shield` | `ShieldCheck` | It actively verifies and redacts, not just guards |
| Advanced tab | `Sliders` | `SlidersHorizontal` | Matches the horizontal controls in that panel |
| GGUF import rows | `Box` | `FileBox` | These are model *files* on disk |
| Setup hardware row | `Cpu` | `MemoryStick` | That row reports RAM and VRAM, not processor |
| Spinners | `Loader2` | `LoaderCircle` | `Loader2` is a deprecated alias in v1 |

### Icons deliberately kept

`Wrench` (tools), `Puzzle` (plugins), `Plug` (MCP servers), `HeartPulse`
(health), `Activity` (diagnostics), `Cloud` / `HardDrive` (cloud vs local
models), `LayoutGrid` (workspace), `Square` (stop — the filled square is the
universal convention), `Send`, `MessageSquare`, `Search`, `Trash2`.

### Worth knowing

The audit's icon check was **silently passing**: it read
`dist/lucide-react.js`, which v1 no longer ships, so the guard skipped the
whole check. It now resolves the real type declarations, and fails loudly if it
can't — verified by importing a fake icon and watching it flag.

```bash
node audit-wiring.js   # includes icon validation
```

Browse at https://lucide.dev/icons — anything there can be imported by name;
`verify-ui.mjs` and `audit-wiring.js` will confirm it resolves.
