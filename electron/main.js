const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, protocol, net, Menu, nativeTheme, session } = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");

/* ---------------------------------------------------------------------------
 * Logging starts HERE, before anything that can fail.
 *
 * app.getPath("userData") is valid before app-ready, so the log file exists
 * from the first millisecond. A module that throws while loading, a bad path
 * in a packaged build, a missing dependency — all of it lands on disk instead
 * of vanishing into a window that never opens.
 * ------------------------------------------------------------------------- */

const logger = require("./logger");

let bootFailure = null;

/* ---------------------------------------------------------------------------
 * Keep the whole project in one place: userData lives beside the source.
 *
 * Electron's default is %APPDATA%\<productName>, which scatters the project
 * across two drives - source on D:, chats and settings on C:. Pointing it at
 * the project folder means one directory holds everything, and it survives a
 * Windows reinstall along with the rest of D:.
 *
 * Deliberately NOT versioned, unlike the app and data folders. Chats,
 * settings, downloaded engines and imported GGUFs are continuous across
 * versions - putting a version in this path would empty the app on every
 * release and need a fresh migration each time.
 *
 * This must run before ANY call to app.getPath("userData"), including the
 * logger's, which is why it sits above everything else.
 * ------------------------------------------------------------------------- */
// The user's chosen data location. It lives OUTSIDE userData on purpose:
// settings.json is inside userData, so it cannot hold the answer to "where is
// userData?" - a chicken-and-egg this bootstrap file sidesteps. It is stored
// in a product-specific directory under app.getPath("appData") rather than
// next to the executable, because the exe directory is read-only on a Linux
// AppImage and unreliable inside a macOS .app bundle, so persisting the
// choice (and reset) would fail on packaged builds. app.getPath("appData")
// is always writable and stays outside the relocated userData. Read before
// logger.init() so the very first log line lands in the right place.
const DATA_DIR_JSON = path.join(app.getPath("appData"), "ClaudeDesktopClient", "dataDir.json");

function readDataDirConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_DIR_JSON, "utf8"));
    if (typeof parsed.dataDir === "string" && parsed.dataDir.trim()) {
      return {
        dataDir: parsed.dataDir.trim(),
        migrateFrom: typeof parsed.migrateFrom === "string" ? parsed.migrateFrom : null,
        setAt: typeof parsed.setAt === "string" ? parsed.setAt : null,
      };
    }
  } catch { /* no dataDir.json yet, or unreadable - fall through to the default */ }
  return null;
}

// Atomic write: write to a temp file in the same directory, then rename over
// the target. A crash mid-write leaves either the old file or the new one,
// never a truncated dataDir.json that would break the next launch.
function writeDataDirJson(obj) {
  const tmp = DATA_DIR_JSON + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, DATA_DIR_JSON);
}

// Canonicalize a path for cross-platform comparison:
//  - resolve symlinks/junctions with realpath (lexical resolve misses an
//    alias that points inside the other folder), where the path exists;
//  - case-fold ONLY on case-insensitive filesystems (Windows, and macOS's
//    default APFS). On case-sensitive Linux volumes, /data/Foo and
//    /data/foo are distinct and must not be treated as the same folder.
function normPath(p) {
  let r = p;
  try { r = fs.realpathSync(r); } catch { /* not on disk yet - keep as-is */ }
  if (process.platform === "win32" || process.platform === "darwin") r = r.toLowerCase();
  return r;
}

// Precedence: the user's explicit choice, then the env override, then the
// owner default. Whichever wins is what userData is relocated to below.
const _cfg = readDataDirConfig();
const USER_DATA_DIR = (_cfg && _cfg.dataDir)
  || process.env.CDC_USER_DATA
  || "D:\\CODING PROJECTS\\ClaudeDesktopClient\\ClaudeDesktopClient-userdata";

let userDataRelocation = null;
try {
  const previous = app.getPath("userData");
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  // mkdir succeeding does not prove the location is writable on a removable
  // or network drive, so prove it before committing the app to living there.
  // Use a uniquely-named probe created with the exclusive flag (O_CREAT|O_EXCL)
  // so it can never truncate or delete a pre-existing file.
  const probe = path.join(USER_DATA_DIR, ".write-test-" + require("crypto").randomUUID());
  const fd = fs.openSync(probe, "wx");
  fs.writeSync(fd, "probe");
  fs.closeSync(fd);
  fs.unlinkSync(probe);
  app.setPath("userData", USER_DATA_DIR);
  userDataRelocation = { from: previous, to: USER_DATA_DIR };
} catch (e) {
  // A missing D: drive must not stop the app starting. Fall back to the
  // platform default and say so once the logger exists.
  userDataRelocation = { to: USER_DATA_DIR, error: e.message, using: app.getPath("userData") };
}

/* ---------------------------------------------------------------------------
 * Carry forward the previous name's data directory.
 *
 * Electron derives userData from productName, so renaming the app to
 * ClaudeDesktopClient in 1.3.8 pointed it at a brand new empty folder — every
 * chat, setting, downloaded engine and imported GGUF would have silently
 * appeared to be gone. They were never deleted, just orphaned under the old
 * name, which is arguably worse: it looks like data loss.
 *
 * Copy once, on first launch under the new name, and only when the new
 * directory does not already exist so this can never clobber newer data.
 * ------------------------------------------------------------------------- */
function migrateUserData() {
  const current = app.getPath("userData");

  // "Already exists" is no longer the right test: relocating userData creates
  // the directory before this runs, so it always exists and is usually empty.
  // Settings being present is what actually means "already migrated".
  if (fs.existsSync(path.join(current, "settings.json"))) return null;

  // Look where Electron would have put it under each name this app has had,
  // rather than inferring from the current path — which now points at the
  // project folder, not %APPDATA%.
  const roaming = app.getPath("appData");
  const legacy = ["ClaudeDesktopClient", "claudedesktopclient", "claude-desktop-client", "Claude Desktop"]
    .map((n) => path.join(roaming, n))
    .find((p) => p !== current && fs.existsSync(path.join(p, "settings.json")));
  if (!legacy) return null;

  try {
    // Copy, never move. If this turns out to have picked the wrong source,
    // the original is still sitting there intact.
    fs.cpSync(legacy, current, { recursive: true, force: false, errorOnExist: false });
    return { from: legacy, to: current };
  } catch (e) {
    return { from: legacy, to: current, error: e.message };
  }
}

const migration = migrateUserData();

/* ---------------------------------------------------------------------------
 * Deferred data migration.
 *
 * When the user picks a new data location, dataDir:set records the choice and
 * the source to migrate from (migrateFrom) but does NOT copy - a live copy
 * would block the UI, be slow for large data, and risk a half-finished move if
 * the app is closed mid-copy. The copy happens here, on the next launch,
 * before the UI, so the app is fully migrated by the time the user sees it.
 *
 * Copy, never move, never clobber: anything already in the new location wins,
 * and the original stays intact until this succeeds. If the copy fails,
 * migrateFrom is left set so the next launch retries - nothing is lost.
 * ------------------------------------------------------------------------- */
function migrateDataDir() {
  const cfg = readDataDirConfig();
  if (!cfg || !cfg.migrateFrom) return null;
  const from = cfg.migrateFrom;
  const to = app.getPath("userData");
  if (normPath(from) === normPath(to)) {
    // Already in the right place - just clear the pending migration.
    writeDataDirJson({ dataDir: cfg.dataDir, setAt: cfg.setAt });
    return null;
  }
  try {
    if (fs.existsSync(from)) {
      fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false });
    }
    // The copy succeeded - clear the pending migration so it runs only once.
    writeDataDirJson({ dataDir: cfg.dataDir, setAt: cfg.setAt });
    return { from, to };
  } catch (e) {
    // Keep migrateFrom set so the next launch retries. The original data is
    // still intact in `from`, so nothing is lost.
    return { from, to, error: e.message };
  }
}

const dataDirMigration = migrateDataDir();

/**
 * The log directory has to be known before the first log line, which is before
 * store.js is loaded. So settings.json is read directly here rather than
 * through the store — a few lines of duplication to avoid a module-load order
 * dependency in the one path that has to work when module loading is broken.
 */
function configuredLogDir() {
  try {
    const raw = fs.readFileSync(path.join(app.getPath("userData"), "settings.json"), "utf8");
    const parsed = JSON.parse(raw);
    if (typeof parsed.logDir === "string") return parsed.logDir;
  } catch { /* no settings yet, or unreadable - fall through to the default */ }
  // Matches DEFAULTS.logDir in store.js. Stated in both places on purpose:
  // this one has to work before store.js exists.
  return "D:\\DEBUGGING LOGS\\ClaudeDesktopClient";
}

try {
  logger.init({
    userDataPath: app.getPath("userData"),
    logDir: configuredLogDir(),
    level: "debug",
    retention: 14,
    appVersion: app.getVersion(),
  });
} catch (e) {
  // Absolute last resort: if even the logger can't start, leave a breadcrumb.
  try {
    fs.appendFileSync(
      path.join(os.tmpdir(), "claudedesktopclient-boot-failure.log"),
      `${new Date().toISOString()} logger.init failed: ${e.stack}\n`
    );
  } catch { /* nothing more we can do */ }
}

let log = logger.scoped("main");

// Reported now rather than at migration time, because the logger did not exist
// yet when it happened. A silent successful migration is fine; a failed one
// means the user's chats are still under the old name and need attention.
if (userDataRelocation?.error) log.error("userData.relocationFailed", userDataRelocation);
else if (userDataRelocation) log.info("userData.relocated", userDataRelocation);

if (migration) {
  if (migration.error) log.error("userData.migrationFailed", migration);
  else log.info("userData.migrated", migration);
}

if (dataDirMigration) {
  if (dataDirMigration.error) log.error("dataDir.migrationFailed", dataDirMigration);
  else log.info("dataDir.migrated", dataDirMigration);
}

log.info("boot.begin", {
  logDir: logger.logDir(),
  appVersion: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  v8: process.versions.v8,
  platform: process.platform,
  arch: process.arch,
  packaged: app.isPackaged,
  execPath: process.execPath,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
  userData: app.getPath("userData"),
  cwd: process.cwd(),
  argv: process.argv.slice(1),
  locale: app.getLocale?.(),
  totalMemGb: Number((os.totalmem() / 1e9).toFixed(1)),
  cpus: os.cpus()?.length,
});

/** Require a module noisily — a load failure is otherwise a silent blank window. */
function need(name) {
  try {
    const m = require(name);
    log.debug("boot.moduleLoaded", { module: name });
    return m;
  } catch (e) {
    log.error("boot.moduleFailed", { module: name, error: e.message, stack: e.stack });
    bootFailure = bootFailure || { module: name, error: e.message };
    throw e;
  }
}

const store = need("./store");
const telemetry = need("./telemetry");
const providers = need("./providers");
const mcp = need("./mcp");
const diagnostics = need("./diagnostics");
const gateway = need("./gateway");
const router = need("./router");
const privacy = need("./privacy");
const library = need("./library");
const panels = need("./panels");
const ollama = need("./ollama");
const panelBridge = need("./panel-bridge");
const gguf = need("./gguf");
const engines = need("./engines");
const metrics = need("./metrics");
const bench = need("./bench");
const office = need("./office");
const providerCatalog = need("./provider-catalog");
const notes = need("./notes");
const gitrun = need("./gitrun");

log.info("boot.modulesReady", { count: 15 });

// Panels load from their own origin so they can never touch the renderer's
// context. Registered before app-ready, as Electron requires.
protocol.registerSchemesAsPrivileged([
  { scheme: "cdc-panel", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let win = null;
const inflight = new Map(); // requestId -> AbortController
let lastModels = [];

/* --------------------------- bootstrap logging -------------------------- */

function initObservability() {
  const settings = store.load();
  // Logging already started at boot in debug; drop to the user's preference
  // now that settings are readable. Boot detail is on disk either way.
  logger.setLevel(settings.logLevel || "info");
  telemetry.init(app.getPath("userData"));
  // Optional-chained: a module that predates the logger interface should
  // degrade to silent, not throw during startup.
  providers.setLogger?.(logger.scoped("provider"));
  gateway.setLogger?.(logger.scoped("gateway"));
  router.setLogger?.(logger.scoped("router"));
  library.setLogger?.(logger.scoped("library"));
  panels.setLogger?.(logger.scoped("panels"));
  ollama.setLogger?.(logger.scoped("ollama"));
  gguf.setLogger?.(logger.scoped("gguf"));
  engines.setLogger?.(logger.scoped("engines"));
  metrics.setLogger?.(logger.scoped("metrics"));
  bench.setLogger?.(logger.scoped("bench"));
  bench.init(app.getPath("userData"));
  // Engines live in the relocated userData, wherever the user pointed it.
  engines.init(app.getPath("userData"));
  panelBridge.setLogger?.(logger.scoped("panels"));
  panels.init(app.getPath("userData"));
  notes.setLogger(logger.scoped("notes"));
  notes.init(app.getPath("userData"));
  gitrun.setLogger(logger.scoped("git"));
  gitrun.init(app.getPath("userData"), app.getAppPath()).catch(() => {});
  // Every window (main + pop-outs) hears about note changes, so a panel popped
  // out to its own window stays live.
  notes.subscribe((rec) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("notes:changed", { id: rec.id, op: rec.op });
    }
  });
  mcp.setLogger?.(logger.scoped("mcp"));

  // Stream new log records to the renderer's live viewer.
  logger.subscribe((rec) => {
    if (win && !win.isDestroyed()) win.webContents.send("log:record", rec);
  });

  log.info("app.start", {
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
  });
}

/* ------------------------------ providers ------------------------------- */

ipcMain.handle("providers:list", () => {
  const s = store.load();
  const resolved = providerCatalog.resolve(s.providers || []);
  // Surface the legacy top-level key so the UI can show Anthropic as configured.
  for (const p of resolved) {
    if (p.id === "anthropic" && !p.apiKey && s.anthropicApiKey) p.apiKey = s.anthropicApiKey;
  }
  return resolved;
});

ipcMain.handle("providers:save", async (_e, list) => {
  const clean = (list || []).map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind || "openai",
    baseUrl: (p.baseUrl || "").trim(),
    apiKey: (p.apiKey || "").trim(),
    enabled: Boolean(p.enabled),
  }));
  store.save({ providers: clean });
  const anth = clean.find((p) => p.id === "anthropic");
  if (anth) store.save({ anthropicApiKey: anth.apiKey });
  lastModels = await providers.discoverModels(store.load());
  log.info("providers.saved", { enabled: clean.filter((p) => p.enabled).map((p) => p.id) });
  return { ok: true, models: lastModels.length };
});

ipcMain.handle("providers:test", (_e, cfg) => providers.testProvider(cfg));

ipcMain.handle("providers:openSite", (_e, url) => {
  if (/^https:\/\//.test(url || "")) shell.openExternal(url);
  return true;
});

/* ------------------------------- ollama --------------------------------- */

/**
 * If Ollama is installed but not running, start it quietly at launch. Users
 * shouldn't have to know that a background server is a prerequisite.
 */
async function autoStartOllama() {
  const settings = store.load();
  if (settings.autoStartOllama === false) return;
  try {
    const st = await ollama.status(settings);
    if (st.state === "not-running") {
      log.info("ollama.autoStarting");
      const res = await ollama.startServer(settings);
      if (res.ok) {
        lastModels = await providers.discoverModels(store.load());
        win?.webContents.send("ollama:changed", await ollama.status(store.load()));
      } else {
        log.warn("ollama.autoStartFailed", { error: res.error });
      }
    }
  } catch (e) {
    log.warn("ollama.autoStartError", { error: e.message });
  }
}

ipcMain.handle("ollama:status", () => ollama.status(store.load()));
ipcMain.handle("ollama:recommend", () => ollama.recommend());
ipcMain.handle("ollama:installerInfo", () => ollama.installerInfo());
ipcMain.handle("ollama:openDownload", () => shell.openExternal(ollama.installerInfo().url));

ipcMain.handle("ollama:start", async () => {
  const res = await ollama.startServer(store.load());
  if (res.ok) lastModels = await providers.discoverModels(store.load());
  return res;
});

ipcMain.handle("ollama:canAutoInstall", () => ollama.canAutoInstall());

ipcMain.handle("ollama:install", async (evt) => {
  const res = await ollama.install({
    onOutput: (chunk) => evt.sender.send("ollama:installOutput", chunk),
  });
  if (res.ok) {
    await ollama.startServer(store.load()).catch(() => {});
    lastModels = await providers.discoverModels(store.load());
    evt.sender.send("ollama:changed", await ollama.status(store.load()));
  }
  return res;
});

/**
 * One call that takes a machine from nothing to a working local model:
 * install if needed, start the server, pull a fitted model, select it.
 * Each stage reports separately so the wizard can show real progress.
 */
ipcMain.handle("ollama:setup", async (evt, { model } = {}) => {
  const send = (step, state, detail) => evt.sender.send("ollama:setupProgress", { step, state, detail });
  send("check", "running");
  let st = await ollama.status(store.load());

  if (!st.installed) {
    send("install", "running");
    const inst = await ollama.install({ onOutput: (c) => send("install", "running", c) });
    if (!inst.ok) { send("install", "error", inst.error); return { ok: false, step: "install", ...inst }; }
    send("install", "done");
    st = await ollama.status(store.load());
  } else send("install", "skipped");

  if (!st.running) {
    send("serve", "running");
    const started = await ollama.startServer(store.load());
    if (!started.ok) { send("serve", "error", started.error); return { ok: false, step: "serve", ...started }; }
    send("serve", "done");
  } else send("serve", "skipped");

  const target = model || (await ollama.recommend()).recommendation.model;
  send("model", "running", target);
  const pulled = await library.pull({
    settings: store.load(),
    name: target,
    onProgress: (p) => evt.sender.send("library:progress", p),
  });
  if (!pulled.ok) { send("model", "error", pulled.error); return { ok: false, step: "model", ...pulled }; }
  send("model", "done", target);

  lastModels = await providers.discoverModels(store.load());
  if (lastModels.some((m) => m.provider === "ollama" && m.id === target)) {
    store.save({ selectedModel: { provider: "ollama", id: target } });
  }
  store.save({ onboardingComplete: true });
  log.info("ollama.setupComplete", { model: target });
  send("done", "done", target);
  evt.sender.send("ollama:changed", await ollama.status(store.load()));
  return { ok: true, model: target };
});

/** Everything the first-run wizard needs in one round trip. */
ipcMain.handle("onboarding:state", async () => {
  const settings = store.load();
  const [st, rec] = await Promise.all([ollama.status(settings), ollama.recommend()]);
  return {
    ollama: st,
    ...rec,
    hasCloudKey: Boolean(settings.anthropicApiKey),
    installer: ollama.installerInfo(),
    completed: Boolean(settings.onboardingComplete),
  };
});

ipcMain.handle("onboarding:complete", async (_e, patch) => {
  store.save({ onboardingComplete: true, ...(patch || {}) });
  lastModels = await providers.discoverModels(store.load());
  log.info("onboarding.completed", { keys: Object.keys(patch || {}) });
  return { ok: true, models: lastModels };
});

/* ------------------------------- panels --------------------------------- */

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".woff2": "font/woff2",
};

function registerPanelProtocol() {
  protocol.handle("cdc-panel", async (request) => {
    const url = new URL(request.url);
    const panelId = url.hostname;
    const rel = decodeURIComponent(url.pathname);

    // The SDK and shared stylesheet are served to every panel.
    if (rel === "/panel-sdk.js" || rel === "/panel-theme.css") {
      const file = path.join(__dirname, "..", "public", rel.slice(1));
      try {
        return new Response(fs.readFileSync(file), {
          headers: { "content-type": rel.endsWith(".css") ? "text/css" : "text/javascript" },
        });
      } catch {
        return new Response("not found", { status: 404 });
      }
    }

    const manifest = panels.get(panelId);
    if (!manifest) return new Response("unknown panel", { status: 404 });

    const target = panels.resolveFile(panelId, rel === "/" ? manifest.entry : rel);
    if (!target) return new Response("forbidden", { status: 403 });

    try {
      const body = fs.readFileSync(target);
      return new Response(body, {
        headers: {
          "content-type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream",
          // Panels are local-only: no remote code, no remote calls.
          "content-security-policy": "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'",
        },
      });
    } catch {
      return new Response("not found", { status: 404 });
    }
  });
}

function panelDeps() {
  return {
    appVersion: app.getVersion(),
    getSettings: () => store.load(),
    saveSettings: (patch) => store.save(patch),
    getModels: async () => {
      if (!lastModels.length) lastModels = await providers.discoverModels(store.load());
      return lastModels;
    },
    runTurn: (o) => providers.runTurn(o),
    mcp, telemetry, logger, library,
  };
}

ipcMain.handle("panels:list", () => panels.list());
ipcMain.handle("panels:permissions", () => panels.PERMISSIONS);
ipcMain.handle("panels:remove", (_e, id) => panels.remove(id));
ipcMain.handle("panels:openFolder", () => shell.openPath(panels.dir()));

ipcMain.handle("panels:install", async () => {
  const res = await dialog.showOpenDialog(win, {
    title: "Choose a panel folder",
    properties: ["openDirectory"],
    message: "Select the folder containing panel.json",
  });
  if (res.canceled) return { ok: false, canceled: true };
  return panels.install(res.filePaths[0]);
});

ipcMain.handle("panels:request", (_e, { panelId, method, params }) =>
  panelBridge.dispatch({ panelId, method, params, deps: panelDeps() })
);

/* ------------------------------ gateway --------------------------------- */

function gatewayDeps() {
  return {
    getSettings: () => store.load(),
    getModels: async () => {
      if (!lastModels.length) lastModels = await providers.discoverModels(store.load());
      return lastModels;
    },
    runTurn: (opts) => providers.runTurn(opts),
    mcp, privacy, router,
    record: (row) => telemetry.record({ type: "chat", ...row }),
  };
}

async function startGateway() {
  const s = store.load();
  if (!s.gateway?.token) store.save({ gateway: { ...s.gateway, token: gateway.newToken() } });
  return gateway.start(gatewayDeps());
}

/* ----------------------------- crash capture ---------------------------- */

process.on("uncaughtException", (err) => {
  log.error("process.uncaughtException", { error: err.message, stack: err.stack });
  // A crash before the window exists would otherwise be completely silent.
  if (!win) {
    try {
      dialog.showErrorBox(
        "Claude Desktop crashed during startup",
        `${err.message}\n\nFull details: ${logger.sessionLogPath() || logger.logDir()}`
      );
    } catch { /* dialog may not be available yet */ }
  }
});

app.on("child-process-gone", (_e, details) => log.error("process.childGone", details));
app.on("gpu-process-crashed", (_e, killed) => log.error("process.gpuCrashed", { killed }));
app.on("render-process-gone", (_e, _wc, details) => log.error("process.rendererGone", details));
process.on("unhandledRejection", (reason) => {
  log.error("process.unhandledRejection", { error: String(reason?.message || reason), stack: reason?.stack });
});

/**
 * Secondary chat windows ("open in a new window").
 *
 * Deliberately NOT a rewrite of the main window into a multi-window model —
 * `win` is referenced in over a dozen places (screenshot capture, menu
 * actions, dialogs) and touching every one of those to support an array of
 * windows would be real risk for a feature that doesn't need it. Both windows
 * read and write the same settings.json, so they share data — just not live,
 * in-memory sync.
 *
 * A popout carries `?surface=<id>` and the renderer draws ONLY that surface -
 * no sidebar, no nav. Previously it drew a complete second copy of the app,
 * which meant every popout re-connected every MCP plugin independently; a
 * real session log showed all three reconnecting in the new window.
 */
const popouts = new Set();

function createChatWindow(chatId, surface = "chat") {
  const popout = new BrowserWindow({
    title: `Claude Desktop v${app.getVersion()}`,
    width: 860, height: 720, minWidth: 560, minHeight: 420,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    ...(process.platform !== "darwin"
      ? { titleBarOverlay: { color: "#00000000", symbolColor: "#8A8A8A", height: 40 } }
      : {}),
    backgroundColor: store.load().theme === "dark" ? "#1B1917" : "#FAF8F4",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  popouts.add(popout);
  popout.on("closed", () => popouts.delete(popout));
  installContextMenu(popout.webContents);

  const indexPath = path.join(__dirname, "..", "dist", "index.html");
  const devUrl = process.env.VITE_DEV_SERVER;
  const query = { surface, ...(chatId ? { popout: chatId } : {}) };
  if (devUrl) popout.loadURL(`${devUrl}?${new URLSearchParams(query)}`);
  else popout.loadFile(indexPath, { query });

  popout.setMenuBarVisibility(false);
  log.info("window.popoutOpened", { chatId, surface });
  return popout;
}

ipcMain.handle("window:openSurface", (_e, payload = {}) => {
  const surface = payload.surface || "chat";
  // Only the chat surface needs a conversation; a panel popout is standalone.
  if (surface === "chat" && !payload.chatId) {
    return { ok: false, error: "No conversation to open." };
  }
  createChatWindow(payload.chatId || null, surface);
  return { ok: true };
});

ipcMain.handle("window:openChat", (_e, chatId) => {
  if (!chatId) return { ok: false, error: "No conversation to open." };
  createChatWindow(chatId, "chat");
  return { ok: true };
});

/* -------------------------------- window -------------------------------- */

function createWindow() {
  win = new BrowserWindow({
    title: `Claude Desktop v${app.getVersion()}`,
    width: 1180, height: 800, minWidth: 760, minHeight: 520,
    // Frameless everywhere. On Windows/Linux the native bar would otherwise
    // inherit the OS accent colour (that purple), which fights the app theme.
    // titleBarOverlay keeps real minimise/maximise/close buttons, drawn in
    // our colours over our own title bar.
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    ...(process.platform !== "darwin"
      ? { titleBarOverlay: { color: "#00000000", symbolColor: "#8A8A8A", height: 40 } }
      : {}),
    backgroundColor: store.load().theme === "dark" ? "#1B1917" : "#FAF8F4",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER;
  const indexPath = path.join(__dirname, "..", "dist", "index.html");
  const loadTarget = devUrl || indexPath;
  const windowStarted = Date.now();

  if (!devUrl && !fs.existsSync(indexPath)) {
    // Catch the packaging mistake that produces a permanently blank window.
    log.error("window.missingRenderer", { indexPath, appPath: app.getAppPath() });
    dialog.showErrorBox(
      "Claude Desktop is missing files",
      `The interface build was not found at:\n${indexPath}\n\n` +
      `If this is a portable copy, the folder may be incomplete — try extracting the zip again.\n\n` +
      `Log: ${logger.sessionLogPath() || logger.logDir()}`
    );
  }

  log.info("window.creating", { target: loadTarget, dev: Boolean(devUrl) });
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(indexPath);

  const wc = win.webContents;

  /* Every way a window can fail to appear, logged. A blank window with no
     explanation is the worst possible failure mode to debug remotely. */
  wc.on("did-start-loading", () => log.debug("window.loadStart", { url: loadTarget }));
  wc.on("dom-ready", () => log.info("window.domReady"));
  wc.on("did-finish-load", async () => {
    log.info("window.loaded", { ms: Date.now() - windowStarted });

    // --capture[=path] : render, screenshot, exit. Lets an agent with no
    // display verify the UI actually drew, and diff it across changes.
    const capArg = process.argv.find((a) => a.startsWith("--capture"));
    if (capArg) {
      const target = capArg.includes("=") ? capArg.split("=").slice(1).join("=") : null;
      const delay = Number((process.argv.find((a) => a.startsWith("--capture-delay=")) || "").split("=")[1]) || 2500;
      log.info("capture.scheduled", { delayMs: delay, target });
      setTimeout(async () => {
        try {
          const res = await captureWindow(target);
          console.log(`CAPTURED ${res.file} ${res.width}x${res.height}`);
        } catch (e) {
          console.error("CAPTURE FAILED", e.message);
        }
        app.exit(0);
      }, delay);
    }
  });

  wc.on("did-fail-load", (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    log.error("window.loadFailed", { errorCode, errorDescription, validatedURL, isMainFrame });
    if (isMainFrame) {
      dialog.showErrorBox(
        "Claude Desktop could not start",
        `The interface failed to load.\n\n${errorDescription} (${errorCode})\n${validatedURL}\n\n` +
        `A full log has been written to:\n${logger.sessionLogPath() || logger.logDir()}\n\n` +
        `Sending that file is usually enough to identify the cause.`
      );
    }
  });

  wc.on("preload-error", (_e, preloadPath, error) => {
    log.error("window.preloadError", { preloadPath, error: error?.message, stack: error?.stack });
  });

  wc.on("render-process-gone", (_e, details) => log.error("renderer.gone", details));
  wc.on("unresponsive", () => log.warn("renderer.unresponsive"));
  wc.on("responsive", () => log.info("renderer.responsive"));

  // Capture ALL renderer console output, not just warnings — a React error
  // boundary or a failed fetch shows up here and nowhere else.
  wc.on("console-message", (_e, level, message, line, sourceId) => {
    const map = { 0: "debug", 1: "info", 2: "warn", 3: "error" };
    log[map[level] || "info"]("renderer.console", { message, line, source: sourceId });
  });

  wc.on("certificate-error", (_e, url, error) => log.error("network.certificateError", { url, error }));

  win.on("ready-to-show", () => log.info("window.readyToShow"));
  win.on("closed", () => log.info("window.closed"));

  installContextMenu(wc);

  // Menu roles keep Ctrl+C/V/Z and devtools shortcuts working, but the bar
  // itself is hidden — File/Edit/View/Window/Help was pure Electron default.
  buildAppMenu();
  win.setMenuBarVisibility(false);
  win.autoHideMenuBar = true;

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  // A fault in observability wiring must never stop the app from starting.
  // Losing a log subscriber is survivable; a window that never opens is not.
  try {
    initObservability();
  } catch (e) {
    log.error("boot.observabilityFailed", { error: e.message, stack: e.stack });
  }
  registerPanelProtocol();
  createWindow();
  applySpellCheck(store.load());
  autoStartOllama();
  if (store.load().gateway?.enabled) startGateway();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", async () => {
  log.info("app.windowsClosed");
  await mcp.disconnectAll();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", async () => {
  log.info("app.quit", { uptimeMinutes: Number((process.uptime() / 60).toFixed(1)) });
  await gateway.stop();
  await mcp.disconnectAll();
});

/* ------------------------------ settings ------------------------------ */

ipcMain.handle("settings:get", () => store.load());
ipcMain.handle("settings:set", (_e, patch) => {
  const next = store.save(patch);
  if (patch.logLevel) logger.setLevel(patch.logLevel);
  const audit = { ...patch };
  delete audit.chats; // too noisy
  if (Object.keys(audit).length) log.info("settings.changed", { keys: Object.keys(audit) });
  return next;
});
ipcMain.handle("app:paths", () => ({
  home: os.homedir(),
  userData: app.getPath("userData"),
  logs: logger.logDir(),
}));
ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
}));

/* --------------------------- data location ------------------------------ */
/*
 * Where all app data lives. The choice is persisted in dataDir.json under
 * app.getPath("appData") (see readDataDirJson above) and applied on the NEXT
 * launch,
 * because app.setPath("userData", ...) only takes effect before the app is
 * running - by the time the user changes it, every module has already cached
 * the old path. So a change migrates the data, records the choice, and asks
 * for a restart.
 */

ipcMain.handle("dataDir:get", () => {
  const cfg = readDataDirConfig();
  return {
    current: app.getPath("userData"),
    custom: cfg ? cfg.dataDir : null,
    pendingMigration: cfg ? cfg.migrateFrom : null,
    relocationError: userDataRelocation && userDataRelocation.error ? userDataRelocation.error : null,
    jsonPath: DATA_DIR_JSON,
  };
});

ipcMain.handle("dataDir:pick", async () => {
  const res = await dialog.showOpenDialog(win, {
    title: "Choose where ClaudeDesktopClient stores its data",
    properties: ["openDirectory", "createDirectory"],
    defaultPath: app.getPath("userData"),
  });
  if (res.canceled) return { ok: false, canceled: true };
  return { ok: true, dir: res.filePaths[0] };
});

ipcMain.handle("dataDir:set", (_e, dir) => {
  if (typeof dir !== "string" || !dir.trim()) return { ok: false, error: "No folder chosen." };
  dir = dir.trim();
  const from = app.getPath("userData");

  // Canonicalize both paths before comparing (see normPath above): resolve
  // symlinks/junctions where the path exists, and case-fold only on
  // case-insensitive filesystems so /data/Foo and /data/foo stay distinct on
  // a case-sensitive Linux volume.
  const a = normPath(from), b = normPath(dir);

  // Picking the same folder is a no-op, not an error.
  if (a === b) {
    return { ok: true, changed: false, dir, restart: false };
  }
  // Copying a folder into itself (or its ancestor) would recurse forever or
  // clobber the source, so refuse both directions up front.
  const sep = path.sep.toLowerCase();
  if (b.startsWith(a + sep) || a.startsWith(b + sep)) {
    return { ok: false, error: "The new location can't be inside - or contain - the current data folder." };
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
    // mkdir succeeding does not prove writability on a removable or network
    // drive, so prove it before committing the app to living there. Use a
    // uniquely-named probe created with the exclusive flag (O_CREAT|O_EXCL)
    // so it can never truncate or delete a pre-existing file.
    const probe = path.join(dir, ".write-test-" + require("crypto").randomUUID());
    const fd = fs.openSync(probe, "wx");
    fs.writeSync(fd, "probe");
    fs.closeSync(fd);
    fs.unlinkSync(probe);

    // Record the choice and the source to migrate from, but do NOT copy now.
    // A live copy here would block the UI, be slow for large data, and risk a
    // half-finished copy if the app is closed mid-move. Instead the copy is
    // deferred to the next launch (see migrateDataDir below), where it runs
    // before the UI and the original stays intact until it succeeds.
    fs.mkdirSync(path.dirname(DATA_DIR_JSON), { recursive: true });
    writeDataDirJson({ dataDir: dir, migrateFrom: from, setAt: new Date().toISOString() });
    log.info("dataDir.changed", { from, to: dir, deferred: true });
    return { ok: true, changed: true, dir, restart: true };
  } catch (e) {
    log.error("dataDir.setFailed", { from, to: dir, error: e.message });
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("dataDir:reset", () => {
  try {
    if (fs.existsSync(DATA_DIR_JSON)) fs.unlinkSync(DATA_DIR_JSON);
    log.info("dataDir.reset");
    return { ok: true, restart: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("app:relaunch", () => {
  log.info("app.relaunch");
  app.relaunch();
  app.quit();
});

/* ------------------------------ models -------------------------------- */

ipcMain.handle("models:list", async () => {
  try {
    lastModels = await providers.discoverModels(store.load());
    return { ok: true, models: lastModels };
  } catch (e) {
    log.error("models.listFailed", { error: e.message });
    return { ok: false, error: e.message, models: [] };
  }
});

/* ------------------------------ chat ---------------------------------- */

ipcMain.handle("chat:send", async (evt, { requestId, target, messages, useTools, chatId }) => {
  const settings = store.load();
  const ctl = new AbortController();
  inflight.set(requestId, ctl);

  const tools = useTools ? mcp.listTools() : [];
  const sender = evt.sender;
  const started = Date.now();

  // Recorded before the request runs and cleared after. If the app dies
  // mid-stream this record survives, so the next launch can tell the user
  // what was lost instead of silently dropping it.
  store.save({
    inFlight: {
      requestId,
      startedAt: new Date().toISOString(),
      provider: target.provider,
      model: target.id,
      chatId: chatId || null,
      preview: String(messages[messages.length - 1]?.content || "").slice(0, 200),
    },
  });
  const attachments = messages.reduce((n, m) => n + (m.attachments?.length || 0), 0);

  try {
    const out = await providers.runTurn({
      settings, target, messages, tools, requestId,
      signal: ctl.signal,
      callTool: (name, args) => mcp.callTool(name, args),
      onDelta: (piece) => sender.send("chat:delta", { requestId, piece }),
      onToolEvent: (info) => sender.send("chat:tool", { requestId, ...info }),
    });

    telemetry.record({
      type: "chat", provider: target.provider, model: target.id, ok: true,
      ms: out.ms ?? Date.now() - started,
      inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens,
      toolCalls: out.toolCalls, hops: out.hops, attachments,
    });

    return { ok: true, text: out.text, usage: out.usage, ms: out.ms, toolCalls: out.toolCalls };
  } catch (e) {
    const aborted = e.name === "AbortError";
    if (!aborted) log.error("chat.failed", { requestId, provider: target.provider, model: target.id, error: e.message });

    telemetry.record({
      type: "chat", provider: target.provider, model: target.id, ok: false,
      ms: Date.now() - started, error: aborted ? "aborted" : e.message, attachments,
    });

    return aborted
      ? { ok: false, aborted: true, error: "Stopped." }
      : { ok: false, error: e.message };
  } finally {
    inflight.delete(requestId);
    store.save({ inFlight: null });
  }
});

/** What was running when the app last died, if anything. */
ipcMain.handle("chat:recover", () => {
  const s = store.load();
  if (!s.inFlight) return null;
  const age = Date.now() - new Date(s.inFlight.startedAt).getTime();
  // Anything older than an hour is stale rather than interrupted.
  if (age > 3600e3) { store.save({ inFlight: null }); return null; }
  log.warn("chat.interrupted", { requestId: s.inFlight.requestId, model: s.inFlight.model, ageSeconds: Math.round(age / 1000) });
  return { ...s.inFlight, ageSeconds: Math.round(age / 1000) };
});

ipcMain.handle("chat:clearRecovery", () => { store.save({ inFlight: null }); return { ok: true }; });

ipcMain.handle("chat:stop", (_e, requestId) => {
  log.info("chat.stopped", { requestId });
  inflight.get(requestId)?.abort();
  return true;
});

/* ------------------------------ plugins / MCP -------------------------- */

ipcMain.handle("plugins:catalog", () => {
  const home = os.homedir();
  return mcp.CATALOG.map((p) => ({ ...p, args: (p.args || []).map((a) => a.replace("{{HOME}}", home)) }));
});

ipcMain.handle("plugins:status", () => mcp.status());

ipcMain.handle("plugins:connect", async (_e, plugin) => {
  const t0 = Date.now();
  try {
    const info = await mcp.connect(plugin);
    const settings = store.load();
    const plugins = settings.plugins.filter((p) => p.id !== plugin.id);
    plugins.push({ ...plugin, enabled: true });
    store.save({ plugins });
    log.info("plugin.connected", { id: plugin.id, tools: info.toolCount, ms: Date.now() - t0 });
    return { ok: true, ...info };
  } catch (e) {
    log.error("plugin.connectFailed", { id: plugin.id, error: e.message, ms: Date.now() - t0 });
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("plugins:disconnect", async (_e, pluginId) => {
  await mcp.disconnect(pluginId);
  const settings = store.load();
  store.save({ plugins: settings.plugins.map((p) => (p.id === pluginId ? { ...p, enabled: false } : p)) });
  log.info("plugin.disconnected", { id: pluginId });
  return { ok: true };
});

ipcMain.handle("plugins:tools", () =>
  mcp.listTools().map((t) => ({ name: t.originalName, plugin: t.pluginId, description: t.description }))
);

/** Add a custom MCP server by command or URL. */
ipcMain.handle("plugins:addCustom", async (_e, plugin) => {
  try {
    const info = await mcp.connect(plugin);
    const settings = store.load();
    const custom = (settings.customPlugins || []).filter((p) => p.id !== plugin.id);
    custom.push(plugin);
    const plugins = settings.plugins.filter((p) => p.id !== plugin.id);
    plugins.push({ ...plugin, enabled: true });
    store.save({ customPlugins: custom, plugins });
    log.info("plugin.customAdded", { id: plugin.id, transport: plugin.transport, tools: info.toolCount });
    return { ok: true, ...info };
  } catch (e) {
    log.error("plugin.customFailed", { id: plugin.id, error: e.message });
    return { ok: false, error: e.message };
  }
});

/* ------------------------------ logs ---------------------------------- */

ipcMain.handle("logs:tail", (_e, opts) => logger.tail(opts || {}));
ipcMain.handle("logs:stats", () => logger.stats());
ipcMain.handle("logs:open", () => shell.openPath(logger.logDir()));
ipcMain.handle("logs:openSession", () => shell.openPath(logger.sessionLogPath() || logger.logDir()));
ipcMain.handle("logs:sessionPath", () => logger.sessionLogPath());
ipcMain.handle("logs:copySession", () => {
  try {
    clipboard.writeText(fs.readFileSync(logger.sessionLogPath(), "utf8").slice(-100000));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle("logs:clear", () => { logger.clear(); log.info("logs.cleared"); return true; });
ipcMain.handle("logs:record", (_e, { level, event, data }) => {
  logger.scoped("renderer")[level === "error" ? "error" : level === "warn" ? "warn" : "info"](event, data);
  return true;
});

/* ------------------------------ usage --------------------------------- */

ipcMain.handle("usage:series", (_e, days) => telemetry.series(days || 30));
ipcMain.handle("usage:summary", (_e, days) => telemetry.summary(days || 30));
ipcMain.handle("usage:clear", () => { telemetry.clear(); log.info("usage.cleared"); return true; });
ipcMain.handle("usage:exportCsv", async (_e, days) => {
  const res = await dialog.showSaveDialog(win, {
    title: "Export usage data",
    defaultPath: `claude-usage-${new Date().toISOString().slice(0, 10)}.csv`,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  if (res.canceled) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, telemetry.toCsv(days || 90));
  log.info("usage.exported", { path: res.filePath });
  return { ok: true, path: res.filePath };
});

/* --------------------------- diagnostics ------------------------------ */

function bundle() {
  return diagnostics.build({
    app,
    settings: store.load(),
    pluginStatus: mcp.status(),
    models: lastModels,
  });
}

ipcMain.handle("diagnostics:preview", () => {
  const b = bundle();
  return { ...b, logs: { ...b.logs, recent: b.logs.recent.slice(0, 40) } };
});

ipcMain.handle("diagnostics:copy", () => {
  clipboard.writeText(JSON.stringify(bundle(), null, 2));
  log.info("diagnostics.copied");
  return true;
});

ipcMain.handle("diagnostics:save", async () => {
  const res = await dialog.showSaveDialog(win, {
    title: "Save diagnostics bundle",
    defaultPath: `claude-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (res.canceled) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, JSON.stringify(bundle(), null, 2));
  log.info("diagnostics.saved", { path: res.filePath });
  return { ok: true, path: res.filePath };
});

/**
 * One system reading. The renderer names which optional monitors it is
 * actually showing; endpoints come from settings here rather than in
 * metrics.js, which deliberately requires nothing from Electron so it stays
 * runnable under plain node in test-metrics.js.
 */
ipcMain.handle("metrics:sample", (_e, opts) => metrics.sample({ ...opts, endpoints: benchEndpoints() }));

ipcMain.handle("metrics:monitors", () => metrics.MONITORS);

/** Base URLs for the local engines, derived once and shared by metrics and bench. */
function benchEndpoints() {
  const s = store.load();
  const llamaPort = s.engines?.llamacpp?.port || 8080;
  return {
    ollama: s.endpoints?.ollama || "http://localhost:11434",
    llamacpp: `http://127.0.0.1:${llamaPort}`,
  };
}

const benchContext = () => ({
  settingsPath: path.join(app.getPath("userData"), "settings.json"),
  endpoints: benchEndpoints(),
});

/* ------------------------------ benchmarks ------------------------------ */

ipcMain.handle("bench:list", () => bench.list());
ipcMain.handle("bench:availability", () => bench.availability(benchContext()));

/**
 * A no-op the renderer can time.
 *
 * IPC round-trip cannot be measured from this side - there is nothing here to
 * measure against - so the panel invokes this in a loop and times it. Kept
 * empty on purpose: anything it did would be counted as transport cost.
 */
ipcMain.handle("bench:ping", () => 1);

ipcMain.handle("bench:run", async (_e, { ids, iterations, includeHeavy } = {}) => {
  log.info("bench.runStarted", {
    ids: ids || "all",
    iterations: iterations || "default",
    includeHeavy: Boolean(includeHeavy),
  });
  const run = await bench.run({
    ids,
    iterations,
    includeHeavy,
    ctx: benchContext(),
    onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send("bench:progress", p); },
  });
  log.info("bench.runFinished", { runId: run.runId, ms: run.durationMs });
  return run;
});

// The renderer saves rather than the runner, because renderer-side benchmarks
// (IPC round-trip, frame rate) are merged in after bench.run has returned.
ipcMain.handle("bench:save", (_e, run) => bench.save(run));
ipcMain.handle("bench:history", (_e, limit) => bench.history(limit));
ipcMain.handle("bench:baseline", () => bench.baseline());
ipcMain.handle("bench:setBaseline", (_e, run) => bench.setBaseline(run));
ipcMain.handle("bench:compare", (_e, run) => bench.compare(run));
ipcMain.handle("bench:openFolder", () => {
  const dir = path.join(app.getPath("userData"), "bench");
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  shell.openPath(dir);
  return dir;
});

/** Live connectivity check for every configured backend. */
ipcMain.handle("health:check", async () => {
  const s = store.load();
  const out = [];
  const timed = async (name, fn) => {
    const t0 = Date.now();
    try { const ok = await fn(); out.push({ name, ok, ms: Date.now() - t0 }); }
    catch (e) { out.push({ name, ok: false, ms: Date.now() - t0, error: e.message }); }
  };

  await timed("Anthropic API", async () => {
    if (!s.anthropicApiKey) throw new Error("no API key configured");
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": s.anthropicApiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
    });
    if (r.status === 401) throw new Error("API key rejected");
    return r.ok || r.status === 400;
  });

  await timed("Ollama", async () => {
    const r = await fetch(`${s.endpoints?.ollama || "http://localhost:11434"}/api/tags`);
    return r.ok;
  });

  await timed("OpenAI-compatible server", async () => {
    const r = await fetch(`${s.endpoints?.lmstudio || "http://localhost:1234"}/v1/models`);
    return r.ok;
  });

  const plugins = mcp.status();
  out.push({ name: "MCP plugins", ok: Object.keys(plugins).length > 0, ms: 0, detail: `${Object.keys(plugins).length} connected` });

  log.info("health.checked", { results: out.map((r) => `${r.name}:${r.ok}`) });
  return out;
});

/* ------------------------------ engines --------------------------------- */

ipcMain.handle("engines:status", () => engines.status(store.load()));

ipcMain.handle("engines:install", async (evt, id) => {
  const res = await engines.install(id, {
    onProgress: (p) => evt.sender.send("engines:progress", { id, ...p }),
  });
  if (res.ok) lastModels = await providers.discoverModels(store.load());
  return res;
});

ipcMain.handle("engines:start", async (_e, { id, options }) => {
  const s = store.load();
  const res = await engines.start(id, { ...(s.engines?.[id] || {}), ...(options || {}) });
  if (res.ok) {
    // A freshly started engine should show up in the model picker immediately.
    lastModels = await providers.discoverModels(store.load());
  }
  return res;
});

ipcMain.handle("engines:stop", (_e, id) => engines.stop(id));

ipcMain.handle("engines:saveOptions", (_e, { id, options }) => {
  const s = store.load();
  store.save({ engines: { ...(s.engines || {}), [id]: { ...(s.engines?.[id] || {}), ...options } } });
  return { ok: true };
});

ipcMain.handle("engines:optionSpec", () => ({
  options: engines.LLAMA_OPTIONS,
  groups: engines.LLAMA_GROUPS,
}));

/** Show the exact command line before running it — no hidden behaviour. */
ipcMain.handle("engines:preview", (_e, { id, options }) => {
  const s = store.load();
  const merged = { ...(s.engines?.[id] || {}), ...(options || {}) };
  const binary = engines.findBinary(id);
  return {
    binary: binary || `<${id} not installed>`,
    args: engines.buildArgs(id, merged),
  };
});

ipcMain.handle("engines:openFolder", () => shell.openPath(engines.dir()));

/* ------------------------ local GGUF import ----------------------------- */

ipcMain.handle("gguf:pickFolder", async () => {
  const res = await dialog.showOpenDialog(win, {
    title: "Choose the folder holding your .gguf files",
    properties: ["openDirectory"],
    defaultPath: store.load().ggufFolder || app.getPath("downloads"),
  });
  if (res.canceled) return { ok: false, canceled: true };
  const dir = res.filePaths[0];
  store.save({ ggufFolder: dir });
  return { ok: true, dir, ...gguf.scan(dir) };
});

ipcMain.handle("gguf:scan", (_e, dir) => {
  const target = dir || store.load().ggufFolder;
  if (!target) return { ok: false, error: "No folder chosen yet.", models: [] };
  return { dir: target, ...gguf.scan(target) };
});

ipcMain.handle("gguf:folder", () => store.load().ggufFolder || null);

ipcMain.handle("gguf:import", async (evt, { ggufPath, name, contextLength, system }) => {
  const binary = await ollama.findBinary();
  const res = await gguf.importModel({
    ggufPath, name, contextLength, system,
    ollamaBinary: binary || "ollama",
    onOutput: (chunk) => evt.sender.send("gguf:progress", { name, chunk }),
  });
  if (res.ok) {
    lastModels = await providers.discoverModels(store.load());
    evt.sender.send("gguf:progress", { name, done: true });
  }
  return res;
});

/* --------------------------- model library ------------------------------ */

ipcMain.handle("library:installed", () => library.installed(store.load()));

ipcMain.handle("library:search", async (_e, { query, tag }) => {
  const inst = await library.installed(store.load());
  return {
    ok: inst.ok,
    error: inst.error,
    results: library.search({ query, tag, installedNames: inst.models.map((m) => m.name) }),
    installed: inst.models,
  };
});

ipcMain.handle("library:pull", async (evt, name) => {
  const res = await library.pull({
    settings: store.load(),
    name,
    onProgress: (p) => evt.sender.send("library:progress", p),
  });
  if (res.ok) lastModels = await providers.discoverModels(store.load());
  return res;
});

ipcMain.handle("library:cancel", (_e, name) => library.cancel(name));

ipcMain.handle("library:remove", async (_e, name) => {
  const res = await library.remove({ settings: store.load(), name });
  if (res.ok) lastModels = await providers.discoverModels(store.load());
  return res;
});

ipcMain.handle("library:show", (_e, name) => library.show({ settings: store.load(), name }));
ipcMain.handle("library:tags", (_e, name) => library.tagsFor(name));

/* --------------------------- integrations ------------------------------ */

ipcMain.handle("gateway:status", () => {
  const s = store.load();
  return { ...gateway.status(), token: s.gateway?.token || "", configured: s.gateway || {} };
});

ipcMain.handle("gateway:start", async () => {
  const s = store.load();
  store.save({ gateway: { ...s.gateway, enabled: true } });
  const res = await startGateway();
  if (!res.ok) store.save({ gateway: { ...store.load().gateway, enabled: false } });
  return res;
});

ipcMain.handle("gateway:stop", async () => {
  const s = store.load();
  store.save({ gateway: { ...s.gateway, enabled: false } });
  return gateway.stop();
});

ipcMain.handle("gateway:regenerateToken", () => {
  const s = store.load();
  const token = gateway.newToken();
  store.save({ gateway: { ...s.gateway, token } });
  log.info("gateway.tokenRotated");
  return { token };
});

/** Preview what the privacy gate would strip, without sending anything. */
ipcMain.handle("privacy:preview", (_e, text) => {
  const s = store.load();
  const r = privacy.redactMessages([{ role: "user", content: text }], s.privacy?.customTerms || []);
  return { redacted: r.messages[0].content, count: r.redactionCount, counts: r.counts };
});

/** Dry-run the router on a prompt so the policy can be tuned without spending tokens. */
ipcMain.handle("router:explain", async (_e, text) => {
  const s = store.load();
  const models = lastModels.length ? lastModels : await providers.discoverModels(s);
  const messages = [{ role: "user", content: text }];
  const h = router.heuristics(messages, {
    escalateAt: s.routing?.escalateAt, keepLocalAt: s.routing?.keepLocalAt,
    longContextChars: s.routing?.longContextChars,
  });
  const decision = await router.route({
    messages, settings: s, models,
    requested: models.find((m) => m.available),
    toolsActive: false,
    runOnce: (o) => providers.runTurn(o),
  });
  return {
    heuristic: h,
    target: decision.target ? `${decision.target.provider}:${decision.target.id}` : null,
    escalated: decision.escalated, reason: decision.reason, mode: decision.mode, triage: decision.triage,
  };
});

ipcMain.handle("integrations:snippet", (_e, kind) => {
  const s = store.load();
  const port = s.gateway?.port || 8787;
  const token = s.gateway?.token || "<token>";
  const serverPath = path.join(__dirname, "..", "mcp-server.js");
  if (kind === "mcp") {
    return JSON.stringify({
      mcpServers: {
        "claude-desktop": { command: "node", args: [serverPath], env: { CDC_TOKEN: token, CDC_PORT: String(port) } },
      },
    }, null, 2);
  }
  if (kind === "curl") {
    return `curl http://127.0.0.1:${port}/v1/chat/completions \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"auto","messages":[{"role":"user","content":"hello"}]}'`;
  }
  return `OPENAI_BASE_URL=http://127.0.0.1:${port}/v1\nOPENAI_API_KEY=${token}`;
});

/* ---------------------------- context menu ------------------------------- */

/**
 * Right-click menu, including spelling.
 *
 * Electron's spellchecker underlines misspellings on its own, but the
 * suggestions only exist on the context-menu event — without this handler you
 * get a red squiggle and no way to act on it.
 */
function installContextMenu(wc) {
  wc.on("context-menu", (_event, params) => {
    const items = [];

    if (params.misspelledWord) {
      const suggestions = params.dictionarySuggestions || [];
      if (suggestions.length) {
        for (const word of suggestions.slice(0, 6)) {
          items.push({
            label: word,
            click: () => wc.replaceMisspelling(word),
          });
        }
      } else {
        items.push({ label: "No suggestions", enabled: false });
      }
      items.push({ type: "separator" });
      items.push({
        label: `Add "${params.misspelledWord}" to dictionary`,
        click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      items.push({ type: "separator" });
    }

    if (params.isEditable) {
      items.push(
        { role: "undo" }, { role: "redo" }, { type: "separator" },
        { role: "cut", enabled: params.editFlags.canCut },
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { role: "selectAll" }
      );
    } else if (params.selectionText) {
      items.push({ role: "copy" });
      items.push({
        label: "Search the web",
        click: () => shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(params.selectionText.slice(0, 200))}`),
      });
    }

    if (params.linkURL) {
      if (items.length) items.push({ type: "separator" });
      items.push({ label: "Open link", click: () => shell.openExternal(params.linkURL) });
      items.push({ label: "Copy link", click: () => clipboard.writeText(params.linkURL) });
    }

    if (!items.length) return;
    Menu.buildFromTemplate(items).popup({ window: win });
  });
}

/** Apply spellcheck preferences to the session. */
function applySpellCheck(settings) {
  const ses = session.defaultSession;
  const enabled = settings.spellCheck !== false;
  try {
    ses.setSpellCheckerEnabled(enabled);
    if (enabled) {
      const lang = settings.spellLanguage || "en-GB";
      const available = ses.availableSpellCheckerLanguages || [];
      // Fall back rather than throwing if the platform lacks that dictionary.
      const chosen = available.includes(lang) ? [lang] : available.includes("en-US") ? ["en-US"] : [];
      if (chosen.length) ses.setSpellCheckerLanguages(chosen);
      log.info("spellcheck.configured", { enabled, requested: lang, using: chosen[0] || "platform default" });
    } else {
      log.info("spellcheck.configured", { enabled: false });
    }
  } catch (e) {
    log.warn("spellcheck.configureFailed", { error: e.message });
  }
}

ipcMain.handle("spell:apply", (_e, settings) => {
  applySpellCheck(settings || store.load());
  return { ok: true };
});

ipcMain.handle("spell:words", () => {
  try { return session.defaultSession.listWordsInSpellCheckerDictionary(); }
  catch { return []; }
});

ipcMain.handle("spell:removeWord", (_e, word) => {
  try { return { ok: session.defaultSession.removeWordFromSpellCheckerDictionary(word) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle("spell:languages", () => {
  try { return session.defaultSession.availableSpellCheckerLanguages || []; }
  catch { return []; }
});

/* ------------------------------- chrome ---------------------------------- */

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New chat", accelerator: "CmdOrCtrl+N", click: () => win?.webContents.send("menu:action", "new-chat") },
        { label: "Export conversation", accelerator: "CmdOrCtrl+E", click: () => win?.webContents.send("menu:action", "export") },
        { type: "separator" },
        { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => win?.webContents.send("menu:action", "settings") },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Workspace", accelerator: "CmdOrCtrl+Shift+W", click: () => win?.webContents.send("menu:action", "workspace") },
        { label: "Inspect layout", accelerator: "CmdOrCtrl+Shift+I", click: () => win?.webContents.send("menu:action", "inspect") },
        { label: "Screenshot window", accelerator: "CmdOrCtrl+Shift+S", click: () => captureWindow().catch(() => {}) },
        { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Open logs folder", click: () => shell.openPath(logger.logDir()) },
        { label: "Save diagnostics…", click: () => win?.webContents.send("menu:action", "diagnostics") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Recolour the native window buttons when the theme changes. */
ipcMain.handle("chrome:setTheme", (_e, { dark }) => {
  if (!win || win.isDestroyed() || process.platform === "darwin") return { ok: true, skipped: true };
  try {
    win.setTitleBarOverlay({
      color: "#00000000",
      symbolColor: dark ? "#A29A8E" : "#78736B",
      height: 40,
    });
    nativeTheme.themeSource = dark ? "dark" : "light";
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("chrome:platform", () => process.platform);

/* ---------------------------- screenshots -------------------------------- */

/**
 * Capture the window to a PNG.
 *
 * Exists so a terminal-based agent (or a human sending a file) can actually
 * see what rendered — otherwise UI verification depends entirely on someone
 * describing it in words.
 */
async function captureWindow(targetPath) {
  if (!win || win.isDestroyed()) throw new Error("no window to capture");
  const image = await win.webContents.capturePage();
  const dir = targetPath ? path.dirname(targetPath) : path.join(app.getPath("userData"), "screenshots");
  fs.mkdirSync(dir, { recursive: true });
  const file = targetPath || path.join(dir, `shot-${new Date().toISOString().replace(/[:.]/g, "-")}.png`);
  fs.writeFileSync(file, image.toPNG());
  const { width, height } = image.getSize();
  log.info("debug.screenshot", { file, width, height });
  return { ok: true, file, width, height };
}

ipcMain.handle("debug:screenshot", async (_e, targetPath) => {
  try { return await captureWindow(targetPath); }
  catch (e) { log.error("debug.screenshotFailed", { error: e.message }); return { ok: false, error: e.message }; }
});

ipcMain.handle("debug:openScreenshots", () => shell.openPath(path.join(app.getPath("userData"), "screenshots")));

/* ------------------------------- notes ---------------------------------- */
/*
 * Production / fine-tuning notes. The capture handler screenshots whichever
 * window ASKED (so a popped-out panel captures itself, not the main window),
 * optionally cropped to a rect in CSS pixels.
 */

ipcMain.handle("notes:list", (_e, opts) => notes.list(opts || {}));

ipcMain.handle("notes:shot", (_e, file) => notes.shotDataUrl(file));

ipcMain.handle("notes:add", (_e, payload = {}) => {
  try {
    const note = notes.add({
      ...payload,
      context: { version: app.getVersion(), platform: process.platform, ...(payload.context || {}) },
    });
    return { ok: true, note };
  } catch (e) {
    log.error("notes.addFailed", { error: e.message });
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("notes:update", (_e, id, patch) => notes.update(id, patch || {}));
ipcMain.handle("notes:history", (_e, id) => notes.history(String(id || "")));
ipcMain.handle("notes:remove", (_e, id) => notes.remove(id));
ipcMain.handle("notes:restore", (_e, id) => notes.restore(id));

ipcMain.handle("notes:capture", async (e, rect) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w || w.isDestroyed()) return { ok: false, error: "no window to capture" };
    const r = rect && rect.width > 0 && rect.height > 0
      ? { x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)),
          width: Math.round(rect.width), height: Math.round(rect.height) }
      : undefined;
    const image = await w.webContents.capturePage(r);
    const { width, height } = image.getSize();
    return { ok: true, dataUrl: `data:image/png;base64,${image.toPNG().toString("base64")}`, width, height };
  } catch (err) {
    log.error("notes.captureFailed", { error: err.message });
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("notes:export", (_e, format) => {
  try {
    const out = format === "json" ? notes.exportJson() : notes.exportMarkdown();
    shell.showItemInFolder(out.file);
    return { ok: true, ...out };
  } catch (err) {
    log.error("notes.exportFailed", { error: err.message });
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("notes:openFolder", () => shell.openPath(notes.dir()));

/* ------------------------------- git ------------------------------------ */
/** Read-only git for the Git panel; parsing lives in src/shared/gitCore.js. */
ipcMain.handle("git:run", (_e, args) => gitrun.run(args));
ipcMain.handle("git:getRepo", () => gitrun.getRepo());
ipcMain.handle("git:setRepo", (_e, dir) => gitrun.setRepo(String(dir || "")));
ipcMain.handle("git:pickRepo", async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender) || win;
  const res = await dialog.showOpenDialog(w, { title: "Choose a git repository", properties: ["openDirectory"] });
  if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
  return gitrun.setRepo(res.filePaths[0]);
});

/* ------------------------------ files --------------------------------- */

ipcMain.handle("files:pick", async () => {
  const res = await dialog.showOpenDialog(win, {
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "All supported", extensions: [
        "png","jpg","jpeg","gif","webp","bmp","svg",
        "pdf",
        "txt","md","markdown","rst","log","csv","tsv","json","jsonl","yaml","yml","toml","ini","cfg","env","xml","html","htm",
        "xlsx","xlsm","xltx","docx","docm","dotx","pptx","pptm","potx",
        "js","jsx","ts","tsx","mjs","cjs","py","rb","rs","go","java","kt","swift","c","h","cpp","hpp","cs","php","sh","ps1","bat","sql","r","lua","pl","scala","dart","vue","svelte",
        "css","scss","less",
        "obj","stl","ply","gltf","mtl",
      ] },
      { name: "Images", extensions: ["png","jpg","jpeg","gif","webp","bmp","svg"] },
      { name: "Documents", extensions: ["pdf","docx","txt","md","rtf","html"] },
      { name: "Spreadsheets", extensions: ["xlsx","xlsm","csv","tsv"] },
      { name: "Presentations", extensions: ["pptx"] },
      { name: "Code", extensions: ["js","jsx","ts","tsx","py","rs","go","java","c","cpp","cs","rb","php","sh","sql"] },
      { name: "3D models", extensions: ["obj","stl","ply","gltf","mtl"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (res.canceled) return [];

  const out = [];
  for (const p of res.filePaths) {
    const name = path.basename(p);
    const ext = path.extname(p).toLowerCase();
    const buf = fs.readFileSync(p);
    if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
      out.push({ name, kind: "image", mediaType: ext === ".jpg" ? "image/jpeg" : `image/${ext.slice(1)}`, data: buf.toString("base64") });
    } else if (ext === ".pdf") {
      out.push({ name, kind: "pdf", mediaType: "application/pdf", data: buf.toString("base64") });
    } else if (office.SUPPORTED.includes(ext.slice(1))) {
      // Office files are ZIP+XML — unzip and read the XML rather than
      // guessing at binary content.
      const res = office.extract(buf, ext);
      out.push(res.ok
        ? { name, kind: "text", text: `[${res.kind} "${name}"]\n\n${res.text}` }
        : { name, kind: "text", text: `[Could not read "${name}": ${res.error}]` });
      log.info("file.office", { name, ext, ok: res.ok, chars: res.text?.length || 0 });
    } else if ([".xls", ".doc", ".ppt"].includes(ext)) {
      out.push({ name, kind: "text",
        text: `[“${name}” is the legacy binary Office format, which can't be read directly. Re-save it as .${ext.slice(1)}x and attach it again.]` });
    } else if ([".obj", ".stl", ".ply", ".gltf", ".mtl"].includes(ext)) {
      // Geometry: ASCII formats read as text; binary STL gets summarised so the
      // model gets something useful instead of a wall of bytes.
      const isBinary = buf.length > 84 && buf.slice(0, 5).toString("utf8").toLowerCase() !== "solid";
      if (ext === ".stl" && isBinary) {
        const triangles = buf.readUInt32LE(80);
        out.push({ name, kind: "text",
          text: `[Binary STL: ${triangles.toLocaleString()} triangles, ${(buf.length / 1e6).toFixed(1)} MB. Geometry is binary, so only this summary is included.]` });
      } else {
        const text = buf.toString("utf8");
        const lines = text.split("\n");
        const head = lines.slice(0, 400).join("\n");
        out.push({ name, kind: "text",
          text: lines.length > 400
            ? `${head}\n\n[…truncated: ${lines.length.toLocaleString()} lines total]`
            : text });
      }
    } else {
      out.push({ name, kind: "text", text: buf.toString("utf8").slice(0, 200000) });
    }
    log.info("file.attached", { name, ext, bytes: buf.length });
  }
  return out;
});

/** Export one conversation as Markdown or JSON. */
ipcMain.handle("chat:export", async (_e, { chat, format }) => {
  const stamp = new Date().toISOString().slice(0, 10);
  const safe = (chat.title || "chat").replace(/[^\w -]/g, "").slice(0, 40) || "chat";
  const res = await dialog.showSaveDialog(win, {
    title: "Export conversation",
    defaultPath: `${safe}-${stamp}.${format === "json" ? "json" : "md"}`,
    filters: format === "json" ? [{ name: "JSON", extensions: ["json"] }] : [{ name: "Markdown", extensions: ["md"] }],
  });
  if (res.canceled) return { ok: false, canceled: true };

  let body;
  if (format === "json") {
    body = JSON.stringify(chat, null, 2);
  } else {
    body = `# ${chat.title}\n\n_Exported ${new Date().toLocaleString()}_\n\n`;
    for (const m of chat.messages || []) {
      body += `## ${m.role === "user" ? "You" : "Claude"}\n\n`;
      for (const a of m.attachments || []) body += `> Attached: \`${a.name}\`\n\n`;
      body += `${m.content || ""}\n\n`;
    }
  }
  fs.writeFileSync(res.filePath, body);
  log.info("chat.exported", { format, messages: chat.messages?.length || 0 });
  return { ok: true, path: res.filePath };
});
