## Connecting other apps

Four integration surfaces, all off by default. Enable them in
**Settings → Integrations**.

### Local API (OpenAI-compatible)

Starts an HTTP server on `127.0.0.1:8787` speaking the OpenAI protocol, so
anything that already talks to OpenAI can drive this app instead — n8n, Raycast,
Obsidian, VS Code extensions, shell scripts, CI jobs — inheriting the routing,
plugins, privacy gate and logging.

```bash
curl http://127.0.0.1:8787/v1/chat/completions \
  -H "Authorization: Bearer <token from Settings>" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"hello"}]}'
```

Or point any OpenAI SDK at it:

```
OPENAI_BASE_URL=http://127.0.0.1:8787/v1
OPENAI_API_KEY=<token>
```

Routes: `/v1/chat/completions` (streaming and not), `/v1/models`,
`/v1/chats/search`, `/v1/plugins`, `/health`. Model `auto` hands the decision to
the sidechain router. Responses carry a non-standard `x_routing` field showing
what was chosen and why.

**Security:** bound to loopback only — never `0.0.0.0` — and gated behind a
bearer token you can rotate. Opening a port means anything on the machine could
otherwise spend your API budget.

### MCP server

`mcp-server.js` exposes this app *to* other MCP clients (Claude Code, Cursor,
Zed), so they can delegate work down to your local models:

```json
{
  "mcpServers": {
    "claude-desktop": {
      "command": "node",
      "args": ["/absolute/path/to/claude-desktop/mcp-server.js"],
      "env": { "CDC_TOKEN": "<token>" }
    }
  }
}
```

Tools: `chat`, `list_models`, `search_chats`, `list_plugins`. Requires the local
API to be running — the MCP server is a thin stdio adapter over it.

### Sidechain router

A cheap local model is the control signal; the cloud model is ducked in only
when warranted.

1. **Heuristics** (free, deterministic) — attachments, long context, code
   blocks and complex phrasing push a score up; short factual questions push it
   down. Clear verdicts skip stage two entirely.
2. **Local triage** — only for genuinely ambiguous requests, one short call to a
   small local model returning SIMPLE or COMPLEX.

Modes: `off`, `auto`, `local-only`, `cloud-only`. Tune the escalation threshold
and dry-run any prompt against the policy without spending tokens.

### Privacy gate

Strips emails, phone numbers, Luhn-valid cards, SSNs, API keys, JWTs, IBANs,
IPs and postcodes — plus your own custom terms — before anything reaches a
cloud model. Each value becomes a stable token (`[EMAIL_1]`), and the mapping
stays local so the reply is rehydrated with real values for you.

Local models are never filtered; the data isn't leaving the machine anyway.
Detection is regex plus checksums rather than model-based, so it can't
hallucinate a miss and is unit tested. Card numbers are Luhn-checked and phone
matches embedded in longer digit runs are rejected — over-redaction silently
degrades the prompt, so precision matters as much as recall.

---
