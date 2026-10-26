## Workspace and custom panels

Press the grid icon in the title bar (or `Ctrl/Cmd+Shift+W`) for a dockable
workspace: drag, resize, add and remove panels, lock the layout, reset it.
Layouts persist across restarts.

Built-in panels: Usage, Logs (live tail), Models, Plugin tools, Health.

### Writing your own

A panel is a folder with `panel.json` and an entry HTML file. **Workspace →
Install** points at the folder; **Open folder** reveals where they live
(`<userData>/panels/`). See `examples/panels/` for a working sparkline panel and
the authoring guide.

```json
{
  "id": "my-panel",
  "name": "My Panel",
  "entry": "index.html",
  "permissions": ["usage.read"],
  "defaultSize": { "w": 4, "h": 6 }
}
```

```js
import { panel } from "/panel-sdk.js";
const usage = await panel.usage(30);
panel.onTheme(t => document.documentElement.dataset.theme = t);
panel.ready();
```

### The security model

Panels are real JS/JSX, sandboxed properly rather than trusted:

- They load from a `cdc-panel://` origin, separate from the renderer, in an
  iframe with `sandbox="allow-scripts"` — no Node, no `window.api`, no
  same-origin access to the app.
- CSP is `connect-src 'none'`, so a panel cannot phone home with your data.
- Every host call is authorised **in the main process** against the manifest's
  declared permissions. Undeclared calls fail with a message naming the missing
  permission; unknown methods are rejected outright rather than forwarded.
- File requests are checked for traversal and refused explicitly (including
  percent-encoded and backslash variants) rather than silently clamped.
- Storage is namespaced per panel.

Permissions: `models.read` `usage.read` `logs.read` `chat.read` `chat.send`
`plugins.read` `plugins.call` `storage`. The list a panel requests is shown in
the panel manager.

---
