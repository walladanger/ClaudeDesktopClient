/**
 * MCP plugin manager.
 *
 * Connects to real Model Context Protocol servers — either spawned locally
 * over stdio (npx-style packages) or over HTTP — and exposes their tools to
 * whichever model is selected, cloud or local.
 */

const active = new Map(); // pluginId -> { client, transport, tools }

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let sdk = null;
async function loadSdk() {
  if (sdk) return sdk;
  // The SDK is ESM-only; main.js is CommonJS, so import it dynamically.
  const [{ Client }, { StdioClientTransport }, { StreamableHTTPClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/stdio.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]);
  sdk = { Client, StdioClientTransport, StreamableHTTPClientTransport };
  return sdk;
}

const safeId = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);

/** Built-in marketplace catalog. Everything here is a real MCP server. */
const CATALOG = [
  {
    id: "filesystem",
    name: "Filesystem",
    blurb: "Read and write files in folders you allow.",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "{{HOME}}"],
    needs: "Set the folder path in the args before connecting.",
  },
  {
    id: "memory",
    name: "Memory",
    blurb: "A persistent knowledge graph Claude can write to.",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
  },
  {
    id: "sequential",
    name: "Sequential Thinking",
    blurb: "Structured step-by-step reasoning scratchpad.",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
  },
  {
    id: "git",
    name: "Git",
    blurb: "Inspect repos, diffs, logs, and branches.",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-git", "--repository", "{{HOME}}"],
    needs: "Requires uv/uvx installed. Point --repository at a repo.",
  },
  {
    id: "fetch",
    name: "Fetch",
    blurb: "Retrieve and read web pages as markdown.",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-fetch"],
    needs: "Requires uv/uvx installed.",
  },
  {
    id: "sqlite",
    name: "SQLite",
    blurb: "Query and explore a local SQLite database.",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-sqlite", "--db-path", "{{HOME}}/data.db"],
    needs: "Requires uv/uvx. Point --db-path at your database file.",
  },
];

async function connect(plugin) {
  await disconnect(plugin.id).catch(() => {});
  const { Client, StdioClientTransport, StreamableHTTPClientTransport } = await loadSdk();

  let transport;
  if (plugin.transport === "http") {
    if (!plugin.url) throw new Error("No URL set for this plugin.");
    transport = new StreamableHTTPClientTransport(new URL(plugin.url));
  } else {
    if (!plugin.command) throw new Error("No command set for this plugin.");
    transport = new StdioClientTransport({
      command: plugin.command,
      args: plugin.args || [],
      env: { ...process.env, ...(plugin.env || {}) },
    });
  }

  const client = new Client(
    { name: "claude-desktop-client", version: "1.0.0" },
    { capabilities: {} }
  );

  await client.connect(transport);
  const listed = await client.listTools();
  const tools = (listed.tools || []).map((t) => ({
    name: `${safeId(plugin.id)}__${t.name}`.slice(0, 64),
    originalName: t.name,
    description: t.description || "",
    inputSchema: t.inputSchema || { type: "object", properties: {} },
    pluginId: plugin.id,
  }));

  transport.onerror = (err) => log.error("transport.error", { id: plugin.id, error: String(err?.message || err) });
  transport.onclose = () => log.warn("transport.closed", { id: plugin.id });

  active.set(plugin.id, { client, transport, tools });
  log.info("server.ready", { id: plugin.id, transport: plugin.transport || "stdio", tools: tools.length });
  return { id: plugin.id, toolCount: tools.length, tools: tools.map((t) => t.originalName) };
}

async function disconnect(pluginId) {
  const entry = active.get(pluginId);
  if (!entry) return;
  active.delete(pluginId);
  try { await entry.client.close(); } catch {}
  try { await entry.transport.close?.(); } catch {}
}

async function disconnectAll() {
  for (const id of [...active.keys()]) await disconnect(id);
}

function listTools() {
  const all = [];
  for (const { tools } of active.values()) all.push(...tools);
  return all;
}

function status() {
  const out = {};
  for (const [id, { tools }] of active.entries()) out[id] = { connected: true, toolCount: tools.length };
  return out;
}

async function callTool(qualifiedName, args, { timeoutMs = 30000 } = {}) {
  for (const [pluginId, entry] of active.entries()) {
    const tool = entry.tools.find((t) => t.name === qualifiedName);
    if (!tool) continue;

    // A hung plugin server previously blocked the whole chat request forever
    // — no error, no way to stop it, just an endless spinner. This bounds it.
    const call = entry.client.callTool({ name: tool.originalName, arguments: args || {} });
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Tool "${tool.originalName}" timed out after ${timeoutMs / 1000}s`)), timeoutMs)
    );
    const res = await Promise.race([call, timeout]);

    const text = (res.content || [])
      .map((b) => (b.type === "text" ? b.text : `[${b.type}]`))
      .join("\n");
    if (res.isError) throw new Error(text || "tool reported an error");
    return text || "(no output)";
  }
  throw new Error(`Unknown tool: ${qualifiedName}`);
}

module.exports = { CATALOG, connect, disconnect, disconnectAll, listTools, callTool, status, setLogger };
