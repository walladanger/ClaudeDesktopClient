const mcp = require("./electron/mcp");
(async () => {
  console.log("\nConnecting to a real MCP server (server-memory) over stdio...");
  const info = await mcp.connect({
    id: "memory",
    transport: "stdio",
    command: "node",
    args: ["node_modules/@modelcontextprotocol/server-memory/dist/index.js"],
    env: { MEMORY_FILE_PATH: "/tmp/mem.json" },
  });
  console.log(`  connected — ${info.toolCount} tools exposed`);
  console.log("  tools:", info.tools.join(", "));

  const tools = mcp.listTools();
  console.log("\n  namespaced for the model:", tools.slice(0, 3).map(t => t.name).join(", "));

  console.log("\nCalling a tool for real...");
  const out = await mcp.callTool("memory__create_entities", {
    entities: [{ name: "Warwick", entityType: "person", observations: ["builds desktop UIs"] }],
  });
  console.log("  result:", String(out).slice(0, 120));

  const read = await mcp.callTool("memory__read_graph", {});
  console.log("  graph now contains:", String(read).slice(0, 160));

  await mcp.disconnectAll();
  console.log("\n  disconnected cleanly. MCP PATH VERIFIED\n");
  process.exit(0);
})().catch(e => { console.error("FAIL:", e.message); process.exit(1); });
