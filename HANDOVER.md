
---

## 10. Visual verification without a display

The long-standing gap in this project was that UI changes could be built and
audited but never *seen*. Two mechanisms now close it.

### Screenshot from inside the app
`Ctrl+Shift+S` captures the window to
`%APPDATA%\Claude Desktop\screenshots\shot-<timestamp>.png` and toasts the
path and dimensions.

### Headless capture — for an agent with no display
```powershell
ClaudeDesktop.exe --capture                 # default screenshots folder
ClaudeDesktop.exe --capture="D:\shot.png"   # explicit path
ClaudeDesktop.exe --capture --capture-delay=6000
```
The app launches, renders, waits (2.5s by default), writes the PNG, prints
`CAPTURED <path> <w>x<h>` to stdout, and exits 0. From source, use
`npx electron . --capture`.

**Why this matters for a terminal agent:** Claude Code can't watch a live
window, but it *can read image files*. So the loop becomes:

```
1. make a change
2. npm run build
3. ClaudeDesktop.exe --capture="shot.png"
4. read shot.png   <- actually sees the result
5. iterate
```

Combine with `Ctrl+Shift+I` (inspect mode, labelled region boundaries with
sizes) for layout work, and capture before/after PNGs to diff a change.

Useful capture points: first launch (Setup wizard), chat with a reply,
Settings on each of the six tabs, the workspace, and dark mode.
