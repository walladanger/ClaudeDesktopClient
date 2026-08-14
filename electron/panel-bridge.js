/**
 * Panel bridge.
 *
 * The single choke point between sandboxed panels and the host. Every request
 * is authorised against the panel's declared permissions before dispatch, and
 * unknown methods are rejected rather than forwarded — so adding a capability
 * requires adding it to panels.PERMISSIONS deliberately.
 */

const panels = require("./panels");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

/** Per-panel key/value storage lives in settings under panelStorage[id]. */
function storageFor(deps, id) {
  const all = deps.getSettings().panelStorage || {};
  return all[id] || {};
}

function buildHandlers(deps) {
  return {
    "host.info": async () => ({
      version: deps.appVersion,
      platform: process.platform,
      theme: deps.getSettings().theme || "light",
    }),

    "models.list": async () => (await deps.getModels()).map((m) => ({
      provider: m.provider, id: m.id, name: m.name, group: m.group, available: m.available,
    })),

    "library.installed": async () => (await deps.library.installed(deps.getSettings())).models,

    "usage.summary": async ({ days } = {}) => deps.telemetry.summary(Math.min(Number(days) || 30, 365)),

    "logs.tail": async ({ limit, level, search } = {}) =>
      deps.logger.tail({ limit: Math.min(Number(limit) || 100, 500), level: level || "info", search: search || "" }),

    "chats.list": async () => (deps.getSettings().chats || []).map((ch) => ({
      id: ch.id, title: ch.title, messages: (ch.messages || []).length,
    })),

    "chats.search": async ({ query, limit } = {}) => {
      const q = String(query || "").toLowerCase();
      return (deps.getSettings().chats || [])
        .filter((ch) => !q || ch.title.toLowerCase().includes(q) || (ch.messages || []).some((m) => (m.content || "").toLowerCase().includes(q)))
        .slice(0, Math.min(Number(limit) || 10, 50))
        .map((ch) => ({ id: ch.id, title: ch.title, messages: ch.messages || [] }));
    },

    "plugins.status": async () => deps.mcp.status(),

    "plugins.tools": async () => deps.mcp.listTools().map((t) => ({
      name: t.originalName, plugin: t.pluginId, description: t.description,
    })),

    "plugins.callTool": async ({ name, args } = {}) => {
      if (!name) throw new Error("tool name required");
      const qualified = deps.mcp.listTools().find((t) => t.name === name || t.originalName === name);
      if (!qualified) throw new Error(`unknown tool: ${name}`);
      return deps.mcp.callTool(qualified.name, args || {});
    },

    "chat.complete": async ({ prompt, model, system } = {}, ctx) => {
      if (!prompt) throw new Error("prompt required");
      const settings = deps.getSettings();
      const models = await deps.getModels();
      const target =
        models.find((m) => `${m.provider}:${m.id}` === model && m.available) ||
        models.find((m) => m.available);
      if (!target) throw new Error("no model available");

      log.info("panel.chat", { panel: ctx.panelId, model: `${target.provider}:${target.id}` });
      const out = await deps.runTurn({
        settings: system ? { ...settings, systemPrompt: system } : settings,
        target,
        messages: [{ role: "user", content: String(prompt) }],
        tools: [],
        callTool: async () => "",
        onDelta: () => {},
      });
      return { text: out.text, model: `${target.provider}:${target.id}`, usage: out.usage };
    },

    "storage.get": async ({ key } = {}, ctx) => {
      const store = storageFor(deps, ctx.panelId);
      return key ? store[key] ?? null : store;
    },

    "storage.set": async ({ key, value } = {}, ctx) => {
      if (!key) throw new Error("key required");
      const all = deps.getSettings().panelStorage || {};
      const mine = { ...(all[ctx.panelId] || {}), [key]: value };
      deps.saveSettings({ panelStorage: { ...all, [ctx.panelId]: mine } });
      return true;
    },

    "panel.ready": async () => true,
    "panel.resize": async () => true,
    "panel.theme": async () => ({ theme: deps.getSettings().theme || "light" }),
  };
}

/**
 * Handle one request from a panel.
 * @returns {{ok:true, result:any} | {ok:false, error:string, code:string}}
 */
async function dispatch({ panelId, method, params, deps, handlers }) {
  const manifest = panels.get(panelId);
  if (!manifest) return { ok: false, code: "unknown_panel", error: `No such panel: ${panelId}` };

  const table = handlers || buildHandlers(deps);
  if (!table[method]) return { ok: false, code: "unknown_method", error: `Unknown method: ${method}` };

  if (!panels.authorize(manifest, method)) {
    log.warn("panel.denied", { panel: panelId, method, permissions: manifest.permissions });
    return {
      ok: false,
      code: "permission_denied",
      error: `Panel "${panelId}" has not requested permission to call ${method}. Add the matching entry to its manifest permissions.`,
    };
  }

  try {
    const result = await table[method](params || {}, { panelId, manifest });
    return { ok: true, result };
  } catch (e) {
    log.error("panel.methodFailed", { panel: panelId, method, error: e.message });
    return { ok: false, code: "handler_error", error: e.message };
  }
}

module.exports = { dispatch, buildHandlers, setLogger };
