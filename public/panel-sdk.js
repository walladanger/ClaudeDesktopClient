/**
 * Panel SDK.
 *
 * Served to every panel at /panel-sdk.js. Panels run in a sandboxed iframe on
 * their own origin with no Node access; this is the only way to reach the host.
 *
 *   import { panel } from "/panel-sdk.js";
 *   const models = await panel.call("models.list");
 *   panel.onTheme(t => document.documentElement.dataset.theme = t);
 */

const pending = new Map();
let seq = 0;
let hostOrigin = "*";
const themeSubs = new Set();

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "host:init") {
    hostOrigin = msg.origin || "*";
    themeSubs.forEach((fn) => fn(msg.theme));
    return;
  }

  if (msg.type === "host:theme") {
    themeSubs.forEach((fn) => fn(msg.theme));
    return;
  }

  if (msg.type === "host:response") {
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else {
      const err = new Error(msg.error);
      err.code = msg.code;
      entry.reject(err);
    }
  }
});

function call(method, params) {
  const id = `r${++seq}`;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    parent.postMessage({ type: "panel:request", id, method, params: params || {} }, "*");
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`Timed out calling ${method}`));
      }
    }, 30000);
  });
}

export const panel = {
  /** Call a host method. Requires the matching permission in panel.json. */
  call,

  /** Tell the host the panel has rendered. */
  ready: () => parent.postMessage({ type: "panel:ready" }, "*"),

  /** Ask the host to resize this panel's grid cell. */
  resize: (w, h) => parent.postMessage({ type: "panel:resize", w, h }, "*"),

  /** React to light/dark changes. Fires immediately with the current theme. */
  onTheme: (fn) => { themeSubs.add(fn); return () => themeSubs.delete(fn); },

  // convenience wrappers
  models: () => call("models.list"),
  usage: (days = 30) => call("usage.summary", { days }),
  logs: (opts) => call("logs.tail", opts),
  chats: () => call("chats.list"),
  tools: () => call("plugins.tools"),
  callTool: (name, args) => call("plugins.callTool", { name, args }),
  complete: (prompt, opts = {}) => call("chat.complete", { prompt, ...opts }),
  get: (key) => call("storage.get", { key }),
  set: (key, value) => call("storage.set", { key, value }),
};

export default panel;
