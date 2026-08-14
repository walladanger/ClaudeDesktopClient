#!/usr/bin/env node
/**
 * Claude Desktop as an MCP server.
 *
 * Lets other MCP clients — Claude Code, Cursor, Zed, Claude Desktop — delegate
 * work down to this app: run a prompt on a local model, let the sidechain
 * router decide, or search your local chat history.
 *
 * It's a thin stdio adapter over the app's local gateway, so it inherits the
 * routing, privacy gate, plugins and logging rather than duplicating them.
 *
 * Register it in another tool's MCP config:
 *
 *   {
 *     "mcpServers": {
 *       "claude-desktop": {
 *         "command": "node",
 *         "args": ["/absolute/path/to/claude-desktop/mcp-server.js"],
 *         "env": { "CDC_TOKEN": "<token from Settings → Integrations>" }
 *       }
 *     }
 *   }
 */

const PORT = process.env.CDC_PORT || 8787;
const TOKEN = process.env.CDC_TOKEN || "";
const BASE = `http://127.0.0.1:${PORT}`;

async function call(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}`, ...(options.headers || {}) },
  });
  if (res.status === 401) throw new Error("Gateway rejected the token. Check CDC_TOKEN matches Settings → Integrations.");
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json())?.error?.message || ""; } catch { /* ignore */ }
    throw new Error(`Gateway returned ${res.status}${detail ? ` — ${detail}` : ""}`);
  }
  return res.json();
}

async function ensureUp() {
  try {
    const r = await fetch(`${BASE}/health`);
    if (!r.ok) throw new Error("unhealthy");
  } catch {
    throw new Error(`Claude Desktop's gateway isn't reachable on ${BASE}. Open the app and enable Settings → Integrations → Local API.`);
  }
}

const TOOLS = [
  {
    name: "chat",
    description:
      "Send a prompt to Claude Desktop. Use model 'auto' (default) to let the sidechain router pick between local and cloud models, or pass an explicit model id from list_models. Prefer this for bulk, private, or cost-sensitive work — it can run entirely on the user's local models.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The request to send." },
        model: { type: "string", description: "Model id, or 'auto' to let the router decide. Defaults to auto." },
        system: { type: "string", description: "Optional system prompt." },
        use_tools: { type: "boolean", description: "Allow the app's connected MCP plugins to be used. Defaults to false." },
      },
      required: ["prompt"],
    },
  },
  {
    name: "list_models",
    description: "List the models Claude Desktop can currently reach, both local and cloud, with which are available.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "search_chats",
    description: "Search the user's local Claude Desktop conversation history by keyword.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords to search for." },
        limit: { type: "number", description: "Max results (default 10)." },
      },
      required: ["query"],
    },
  },
  {
    name: "list_plugins",
    description: "List the MCP plugin tools currently connected inside Claude Desktop.",
    inputSchema: { type: "object", properties: {} },
  },
];

async function runTool(name, args) {
  await ensureUp();

  if (name === "chat") {
    const messages = [];
    if (args.system) messages.push({ role: "system", content: args.system });
    messages.push({ role: "user", content: args.prompt });
    const data = await call("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: args.model || "auto",
        messages,
        use_tools: Boolean(args.use_tools),
      }),
    });
    const text = data.choices?.[0]?.message?.content || "";
    const r = data.x_routing || {};
    const footer = r.model ? `\n\n---\nhandled by ${r.model}${r.reason ? ` (${r.reason})` : ""}` : "";
    return text + footer;
  }

  if (name === "list_models") {
    const data = await call("/v1/models");
    return (data.data || []).map((m) => `- ${m.id}${m.group ? ` — ${m.group}` : ""}`).join("\n") || "none";
  }

  if (name === "search_chats") {
    const q = encodeURIComponent(args.query || "");
    const data = await call(`/v1/chats/search?q=${q}&limit=${args.limit || 10}`);
    if (!data.data?.length) return "No matching conversations.";
    return data.data
      .map((c) => `## ${c.title} (${c.messages} messages)\n${(c.preview || []).join("\n")}`)
      .join("\n\n");
  }

  if (name === "list_plugins") {
    const data = await call("/v1/plugins");
    return (data.data || []).map((t) => `- ${t.plugin}/${t.name}: ${t.description}`).join("\n") || "no plugins connected";
  }

  throw new Error(`Unknown tool: ${name}`);
}

async function main() {
  const [{ Server }, { StdioServerTransport }, schemas] = await Promise.all([
    import("@modelcontextprotocol/sdk/server/index.js"),
    import("@modelcontextprotocol/sdk/server/stdio.js"),
    import("@modelcontextprotocol/sdk/types.js"),
  ]);

  const server = new Server(
    { name: "claude-desktop", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(schemas.ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(schemas.CallToolRequestSchema, async (req) => {
    try {
      const text = await runTool(req.params.name, req.params.arguments || {});
      return { content: [{ type: "text", text: String(text) }] };
    } catch (e) {
      return { content: [{ type: "text", text: e.message }], isError: true };
    }
  });

  await server.connect(new StdioServerTransport());
  console.error("claude-desktop MCP server ready on stdio");
}

main().catch((e) => {
  console.error("fatal:", e.message);
  process.exit(1);
});

module.exports = { TOOLS, runTool };
