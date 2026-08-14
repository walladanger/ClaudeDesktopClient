/**
 * Preview harness.
 *
 * Mounts the REAL App.jsx with window.api stubbed out and plausible sample
 * data, so the interface can be viewed without Electron. Nothing here is
 * used by the actual app.
 */
import React from "react";
import { createRoot } from "react-dom/client";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SAMPLE_CHATS = [
  {
    id: "a1",
    title: "Summarise the Q3 planning doc",
    messages: [
      { role: "user", content: "What's in this doc? Pull out the decisions.", attachments: [{ name: "q3-planning.pdf", kind: "pdf", mediaType: "application/pdf", data: "" }] },
      { role: "assistant", content: "Three decisions stand out:\n\n1. **Ship the desktop client first** — the browser build can't reach local model servers, so it was blocking the local-inference goal.\n2. **Defer the mobile port** to Q4.\n3. **Adopt MCP** rather than building bespoke integrations.\n\nThe budget section is unchanged from Q2, so I've skipped it. Want me to pull the headcount numbers out too?" },
      { role: "user", content: "Store that third decision in memory so I don't lose it." },
      { role: "assistant", content: "Done — saved to the knowledge graph as an entity linked to `Q3 Planning`.\n\n```json\n{\n  \"name\": \"Adopt MCP\",\n  \"entityType\": \"decision\",\n  \"observations\": [\"chosen over bespoke integrations\", \"Q3 2026\"]\n}\n```\n\nIt'll persist across restarts, so any future session can read it back." },
    ],
  },
  { id: "a2", title: "Debug the Electron preload bridge", messages: [] },
  { id: "a3", title: "Compare Llama 3.1 vs Qwen 2.5", messages: [] },
  { id: "a4", title: "Draft release notes", messages: [] },
];

const SAMPLE_MODELS = [
  { provider: "anthropic", id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", group: "Cloud · Anthropic", available: true },
  { provider: "anthropic", id: "claude-opus-4-1", name: "Claude Opus 4.1", group: "Cloud · Anthropic", available: true },
  { provider: "anthropic", id: "claude-haiku-4-5", name: "Claude Haiku 4.5", group: "Cloud · Anthropic", available: true },
  { provider: "ollama", id: "llama3.1:8b", name: "llama3.1:8b", group: "Local · Ollama · 4.9 GB", available: true },
  { provider: "ollama", id: "qwen2.5:14b", name: "qwen2.5:14b", group: "Local · Ollama · 9.0 GB", available: true },
  { provider: "ollama", id: "mistral:7b", name: "mistral:7b", group: "Local · Ollama · 4.1 GB", available: true },
  { provider: "openai", id: "qwen2.5-coder-32b-instruct", name: "qwen2.5-coder-32b-instruct", group: "Local · OpenAI-compatible", available: true, baseUrl: "http://localhost:1234" },
];

const CATALOG = [
  { id: "filesystem", name: "Filesystem", blurb: "Read and write files in folders you allow.", needs: "Set the folder path in the args before connecting." },
  { id: "memory", name: "Memory", blurb: "A persistent knowledge graph Claude can write to." },
  { id: "sequential", name: "Sequential Thinking", blurb: "Structured step-by-step reasoning scratchpad." },
  { id: "git", name: "Git", blurb: "Inspect repos, diffs, logs, and branches.", needs: "Requires uv/uvx installed." },
  { id: "fetch", name: "Fetch", blurb: "Retrieve and read web pages as markdown.", needs: "Requires uv/uvx installed." },
  { id: "sqlite", name: "SQLite", blurb: "Query and explore a local SQLite database.", needs: "Requires uv/uvx. Point --db-path at your database." },
];

const status = { memory: { connected: true, toolCount: 9 }, filesystem: { connected: true, toolCount: 11 } };
const deltaSubs = [];

window.api = {
  settings: {
    get: async () => ({
      theme: "light",
      anthropicApiKey: "sk-ant-preview-key",
      selectedModel: { provider: "ollama", id: "qwen2.5:14b" },
      endpoints: { ollama: "http://localhost:11434", lmstudio: "http://localhost:1234" },
      plugins: [],
      chats: SAMPLE_CHATS,
    }),
    set: async (patch) => ({ ...patch }),
  },
  paths: async () => ({ home: "C:\\Users\\Desktop", userData: "C:\\Users\\Desktop\\AppData" }),
  models: { list: async () => ({ ok: true, models: SAMPLE_MODELS }) },
  chat: {
    send: async ({ requestId }) => {
      const text = "This is the preview harness, so nothing is really being generated — but the streaming path, the tool loop, and attachment handling are all wired up in the actual app.";
      for (const word of text.split(" ")) {
        await wait(24);
        deltaSubs.forEach((cb) => cb({ requestId, piece: word + " " }));
      }
      return { ok: true, text };
    },
    stop: async () => true,
    onDelta: (cb) => { deltaSubs.push(cb); return () => deltaSubs.splice(deltaSubs.indexOf(cb), 1); },
    onTool: () => () => {},
  },
  plugins: {
    catalog: async () => CATALOG,
    status: async () => status,
    connect: async () => ({ ok: true, toolCount: 9 }),
    disconnect: async () => ({ ok: true }),
    tools: async () => new Array(20).fill({ name: "t" }),
  },
  files: { pick: async () => [] },
};

import("./App.jsx").then(({ default: App }) => {
  createRoot(document.getElementById("root")).render(<App />);
});
