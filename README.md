# ClaudeDesktopClient
Desktop client for Claude with local model support and MCP plugins.

![JavaScript](https://img.shields.io/badge/Language-JavaScript-yellow)

<!-- SCREENSHOT PLACEHOLDER: hero image of the main chat interface -->
_Screenshot coming soon._

## Features
- **Local Model Support:** Run models locally on your own hardware via Ollama.
- **Custom MCP Servers:** Connect custom MCP servers via standard IO or HTTP.
- **Sidechain Router:** Routes simple requests to a local model instead of the cloud based on request complexity.
- **Privacy Gate:** Redact PII locally before anything reaches a cloud model.
- **Workspace Panels:** Dockable, resizable panels for usage, logs, models, and health.
- **Local API Gateway:** Exposes an OpenAI-compatible HTTP server on `127.0.0.1:8787`.

## Architecture

```mermaid
flowchart TD
    App[src/App.jsx] --> Preload[electron/preload.js]
    Preload --> Main[electron/main.js]
    Main --> Providers[electron/providers.js]
    Providers --> MCP[electron/mcp.js]
    Providers --> Router[electron/router.js]
    Providers --> Privacy[electron/privacy.js]
    Providers --> Ollama[electron/ollama.js]
    Main --> Gateway[electron/gateway.js]
    Main --> Panels[electron/panels.js]
    Panels --> SDK[public/panel-sdk.js]
```

The application runs on Electron with context isolation enabled. The React frontend (`src/App.jsx`) communicates with the backend exclusively through `electron/preload.js`. The main process (`electron/main.js`) handles model streaming via `electron/providers.js`, runs local routing rules via `electron/router.js`, and serves the local API using `electron/gateway.js`. Sandboxed panels run securely and communicate via `public/panel-sdk.js`.

## Quick start

Install dependencies:
```bash
npm install
```

Run the application:
```bash
npm run build && electron .
```

Run in dev-mode with hot reloading (requires two terminals):
```bash
npm run dev:renderer
npm run dev:electron
```

Build a distributable installer:
```bash
npm run package
```

Run tests:
```bash
node test-backend.js
node test-observability.js
node test-integrations.js
node test-library.js
node test-panels.js
node test-ollama.js
node test-mcp.js
```

## Configuration

| Variable | Purpose | Default |
| -------- | ------- | ------- |
| `CDC_TOKEN` | Bearer token for accessing the Local API gateway and MCP server. | `""` |
| `CDC_PORT` | Port for the local MCP server. | `8787` |
| `CDC_USER_DATA` | Overrides the Electron `userData` directory. | OS default |
| `VITE_DEV_SERVER` | URL of the Vite dev server for hot reloading. | `http://localhost:5173` |

## Screenshots

<!-- SCREENSHOT PLACEHOLDER: hero image of the settings and integrations panel -->
_Screenshot coming soon._

## Roadmap

- Support for `dataDir.json` to allow fully portable installations.
- Connect real clients to the local server in testing.
- End-to-end test the `llama.cpp` model download, extraction, and launch flow.
- Add a local review pass to check code outputs against a frontier model.
- Overhaul workspace panels with range pickers, actionable items, and system monitors.
- Refactor legacy settings panels to remove inline styles.

## License & credits

No license file yet.

---

## Detailed documentation

The legacy details on model setup, observability, and integration setup can be found in our comprehensive documentation:
- [Model setup, logs, and telemetry](docs/models-and-observability.md)
- [Writing custom panels and security model](docs/panels-and-security.md)
- [Connecting other apps via Local API or MCP](docs/integrations.md)
