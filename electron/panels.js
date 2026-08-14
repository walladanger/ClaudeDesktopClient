/**
 * Custom panel registry.
 *
 * A panel is a folder containing panel.json plus its own HTML/JS. Panels run
 * in a sandboxed iframe on a separate origin with no Node access, and can only
 * reach the host through postMessage methods they've declared permissions for.
 *
 * <userData>/panels/
 *   my-panel/
 *     panel.json
 *     index.html
 */

const fs = require("fs");
const path = require("path");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let root = null;
function init(userDataPath) {
  root = path.join(userDataPath, "panels");
  try { fs.mkdirSync(root, { recursive: true }); } catch { /* ignore */ }
  return root;
}
const dir = () => root;

/**
 * Every capability a panel can request. Anything not listed here is
 * unreachable — the bridge rejects unknown methods outright rather than
 * forwarding them.
 */
const PERMISSIONS = {
  "models.read": { methods: ["models.list", "library.installed"], blurb: "See which models are available" },
  "usage.read": { methods: ["usage.summary"], blurb: "Read local usage statistics" },
  "logs.read": { methods: ["logs.tail"], blurb: "Read application logs" },
  "chat.read": { methods: ["chats.list", "chats.search"], blurb: "Read your conversation history" },
  "chat.send": { methods: ["chat.complete"], blurb: "Send prompts to a model (may incur cloud cost)" },
  "plugins.read": { methods: ["plugins.tools", "plugins.status"], blurb: "See connected MCP plugins" },
  "plugins.call": { methods: ["plugins.callTool"], blurb: "Run MCP plugin tools" },
  "storage": { methods: ["storage.get", "storage.set"], blurb: "Store its own settings" },
};

const ALWAYS_ALLOWED = ["panel.ready", "panel.resize", "panel.theme", "host.info"];

const ID_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/** Validate a manifest. Returns {ok, errors[], manifest}. */
function validate(raw, id) {
  const errors = [];
  const m = raw || {};

  if (!m.id) errors.push("missing 'id'");
  else if (!ID_RE.test(m.id)) errors.push("'id' must be lowercase letters, digits and dashes (3-40 chars)");
  else if (id && m.id !== id) errors.push(`'id' (${m.id}) must match the folder name (${id})`);

  if (!m.name) errors.push("missing 'name'");
  if (!m.entry) errors.push("missing 'entry' (e.g. \"index.html\")");
  else if (m.entry.includes("..") || path.isAbsolute(m.entry)) errors.push("'entry' must be a relative path inside the panel folder");

  const perms = m.permissions || [];
  if (!Array.isArray(perms)) errors.push("'permissions' must be an array");
  else for (const p of perms) if (!PERMISSIONS[p]) errors.push(`unknown permission '${p}'`);

  if (m.minWidth && typeof m.minWidth !== "number") errors.push("'minWidth' must be a number");

  return {
    ok: errors.length === 0,
    errors,
    manifest: {
      id: m.id,
      name: m.name,
      description: m.description || "",
      version: m.version || "0.0.0",
      author: m.author || "",
      entry: m.entry,
      permissions: perms.filter((p) => PERMISSIONS[p]),
      defaultSize: {
        w: Number(m.defaultSize?.w) || 4,
        h: Number(m.defaultSize?.h) || 6,
      },
    },
  };
}

/** Which host methods a manifest is allowed to call. */
function allowedMethods(manifest) {
  const set = new Set(ALWAYS_ALLOWED);
  for (const p of manifest.permissions || []) {
    for (const method of PERMISSIONS[p]?.methods || []) set.add(method);
  }
  return set;
}

function authorize(manifest, method) {
  return allowedMethods(manifest).has(method);
}

/** Read every installed panel, reporting broken ones rather than hiding them. */
function list() {
  if (!root) return [];
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }

  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const manifestPath = path.join(root, e.name, "panel.json");
    try {
      const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const res = validate(raw, e.name);
      if (!res.ok) {
        out.push({ id: e.name, broken: true, errors: res.errors });
        log.warn("panel.invalid", { id: e.name, errors: res.errors });
        continue;
      }
      const entryPath = path.join(root, e.name, res.manifest.entry);
      if (!fs.existsSync(entryPath)) {
        out.push({ id: e.name, broken: true, errors: [`entry file '${res.manifest.entry}' not found`] });
        continue;
      }
      out.push({ ...res.manifest, broken: false, path: path.join(root, e.name) });
    } catch (err) {
      out.push({ id: e.name, broken: true, errors: [`panel.json unreadable: ${err.message}`] });
    }
  }
  return out;
}

function get(id) {
  return list().find((p) => p.id === id && !p.broken) || null;
}

/** Copy a panel folder into the panels directory. */
function install(sourceDir) {
  if (!root) return { ok: false, error: "panel directory not initialised" };
  const manifestPath = path.join(sourceDir, "panel.json");
  if (!fs.existsSync(manifestPath)) return { ok: false, error: "No panel.json found in that folder." };

  let raw;
  try { raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
  catch (e) { return { ok: false, error: `panel.json is not valid JSON: ${e.message}` }; }

  const res = validate(raw);
  if (!res.ok) return { ok: false, error: `Invalid manifest — ${res.errors.join("; ")}` };

  const dest = path.join(root, res.manifest.id);
  try {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(sourceDir, dest, { recursive: true });
  } catch (e) {
    return { ok: false, error: `Copy failed: ${e.message}` };
  }

  log.info("panel.installed", { id: res.manifest.id, permissions: res.manifest.permissions });
  return { ok: true, manifest: res.manifest };
}

function remove(id) {
  if (!root || !ID_RE.test(id)) return { ok: false, error: "invalid panel id" };
  try {
    fs.rmSync(path.join(root, id), { recursive: true, force: true });
    log.info("panel.removed", { id });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Resolve a request path within a panel folder, refusing anything that escapes
 * it. This is the only place panel files are read from disk.
 */
function resolveFile(id, relPath) {
  if (!root || !ID_RE.test(id)) return null;
  const requested = relPath || "index.html";

  // normalize() would silently clamp "../../etc/passwd" to a path inside the
  // panel folder. At a security boundary an explicit, logged refusal is better
  // than quietly rewriting what was asked for.
  let decoded = requested;
  try { decoded = decodeURIComponent(requested); } catch { /* keep raw */ }
  if (/(^|[/\\])\.\.([/\\]|$)/.test(decoded) || /(^|[/\\])\.\.([/\\]|$)/.test(requested)) {
    log.warn("panel.traversalBlocked", { id, relPath: requested });
    return null;
  }

  const base = path.join(root, id);
  const target = path.resolve(base, "." + path.posix.normalize("/" + decoded));
  const rel = path.relative(base, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    log.warn("panel.traversalBlocked", { id, relPath: requested });
    return null;
  }
  return target;
}

module.exports = { init, dir, list, get, install, remove, validate, authorize, allowedMethods, resolveFile, setLogger, PERMISSIONS, ALWAYS_ALLOWED };
