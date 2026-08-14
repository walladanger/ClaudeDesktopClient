# Writing a custom panel

A panel is a folder with a `panel.json` and an entry HTML file. Copy one of
these, or point **Workspace → Install** at your own folder.

## panel.json

```json
{
  "id": "my-panel",            // lowercase, dashes; must equal the folder name
  "name": "My Panel",
  "entry": "index.html",
  "permissions": ["usage.read"],
  "defaultSize": { "w": 4, "h": 6 }
}
```

## The sandbox

Panels run in an iframe with `sandbox="allow-scripts"` on the `cdc-panel://`
origin. That means **no** Node, no `window.api`, no access to the renderer, and
a CSP of `connect-src 'none'` — a panel cannot phone home. Everything it can do
goes through the SDK, and every call is authorised in the main process against
the permissions in your manifest. Ask for something you didn't declare and you
get a `permission_denied` error naming the permission you need.

## The SDK

```js
import { panel } from "/panel-sdk.js";

const models = await panel.models();          // needs "models.read"
const usage  = await panel.usage(30);         // needs "usage.read"
const logs   = await panel.logs({ limit: 50 });// needs "logs.read"
const tools  = await panel.tools();           // needs "plugins.read"
await panel.callTool("store", { note: "hi" });// needs "plugins.call"
const reply  = await panel.complete("Summarise today's errors"); // needs "chat.send"

await panel.set("key", value);                // needs "storage"
const v = await panel.get("key");

panel.onTheme(t => document.documentElement.dataset.theme = t);
panel.ready();                                // hides the loading spinner
```

`/panel-theme.css` gives you the host's palette as CSS variables, so panels
match light and dark automatically.

## Permissions

| Permission | Grants |
|---|---|
| `models.read` | list available models |
| `usage.read` | local usage statistics |
| `logs.read` | application logs |
| `chat.read` | conversation titles and content |
| `chat.send` | run prompts (may incur cloud cost) |
| `plugins.read` | list connected MCP tools |
| `plugins.call` | execute MCP tools |
| `storage` | per-panel key/value storage |

Request the minimum — the permission list is shown to the user in the panel
manager.
