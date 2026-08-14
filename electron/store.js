const fs = require("fs");
const path = require("path");
const { app } = require("electron");

const DEFAULTS = {
  theme: "light",
  colorPreset: "ember",
  anthropicApiKey: "",
  providerKeys: {},
  selectedModel: { provider: "anthropic", id: "claude-sonnet-4-6" },
  endpoints: {
    ollama: "http://localhost:11434",
    lmstudio: "http://localhost:1234",
  },
  // Installed MCP plugins. Each: {id, name, transport:'stdio'|'http',
  //   command, args[], env{}, url, enabled}
  plugins: [],
  customPlugins: [],
  chats: [],
  inFlight: null,   // set while a request is running; survives a crash
  projects: [],

  // One large pane with two smaller ones stacked beside it. A fresh window
  // opening as a single full-width view meant the panels existed but were
  // never seen unless somebody went looking for the layout picker.
  windowLayout: "priority",
  // Optional Performance panel monitors. Tokens/sec only by default: the
  // others each cost an HTTP request or a process spawn per poll.
  perfMonitors: ["tokens"],

  onboardingComplete: false,
  autoStartOllama: true,
  ggufFolder: "",
  engines: {},
  dataDir: "",

  // inference providers (see provider-catalog.js)
  providers: [],

  // generation controls
  systemPrompt: "",
  temperature: 1,
  maxTokens: 4096,
  retries: 2,

  // integrations
  gateway: { enabled: false, port: 8787, token: "", allowTools: true },
  routing: {
    mode: "off",              // off | auto | local-only | cloud-only
    localModel: "", cloudModel: "", triageModel: "",
    useModelTriage: true, escalateAt: 3, keepLocalAt: -1, longContextChars: 6000,
  },
  privacy: { enabled: false, restoreInResponse: true, customTerms: [] },

  // observability
  logLevel: "info",
  logRetentionDays: 14,
  telemetryEnabled: true,

  // Logs live on D:, in a folder named after this app, so they survive a
  // Windows reinstall and are never confused with the half-dozen other
  // folders called "logs" or "debug". Both the live JSONL stream and every
  // export land here. Blank falls back to <userData>/logs, which is what
  // happens automatically if the drive is missing or not writable.
  logDir: "D:\\DEBUGGING LOGS\\ClaudeDesktopClient",
};

let cache = null;
let filePath = null;

function file() {
  if (!filePath) filePath = path.join(app.getPath("userData"), "settings.json");
  return filePath;
}

function load() {
  if (cache) return cache;
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

function save(patch) {
  cache = { ...load(), ...patch };
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
  } catch (e) {
    console.error("settings save failed:", e.message);
  }
  return cache;
}

module.exports = { load, save, DEFAULTS };
