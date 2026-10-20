const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    set: (patch) => ipcRenderer.invoke("settings:set", patch),
  },
  paths: () => ipcRenderer.invoke("app:paths"),
  info: () => ipcRenderer.invoke("app:info"),
  relaunch: () => ipcRenderer.invoke("app:relaunch"),

  dataDir: {
    get: () => ipcRenderer.invoke("dataDir:get"),
    pick: () => ipcRenderer.invoke("dataDir:pick"),
    set: (dir) => ipcRenderer.invoke("dataDir:set", dir),
    reset: () => ipcRenderer.invoke("dataDir:reset"),
  },

  providers: {
    list: () => ipcRenderer.invoke("providers:list"),
    save: (list) => ipcRenderer.invoke("providers:save", list),
    test: (cfg) => ipcRenderer.invoke("providers:test", cfg),
    openSite: (url) => ipcRenderer.invoke("providers:openSite", url),
  },

  models: {
    list: () => ipcRenderer.invoke("models:list"),
  },

  chat: {
    send: (payload) => ipcRenderer.invoke("chat:send", payload),
    stop: (requestId) => ipcRenderer.invoke("chat:stop", requestId),
    recover: () => ipcRenderer.invoke("chat:recover"),
    clearRecovery: () => ipcRenderer.invoke("chat:clearRecovery"),
    export: (chat, format) => ipcRenderer.invoke("chat:export", { chat, format }),
    onDelta: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("chat:delta", h);
      return () => ipcRenderer.removeListener("chat:delta", h);
    },
    onTool: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("chat:tool", h);
      return () => ipcRenderer.removeListener("chat:tool", h);
    },
  },

  plugins: {
    catalog: () => ipcRenderer.invoke("plugins:catalog"),
    status: () => ipcRenderer.invoke("plugins:status"),
    connect: (plugin) => ipcRenderer.invoke("plugins:connect", plugin),
    disconnect: (id) => ipcRenderer.invoke("plugins:disconnect", id),
    tools: () => ipcRenderer.invoke("plugins:tools"),
    addCustom: (plugin) => ipcRenderer.invoke("plugins:addCustom", plugin),
  },

  logs: {
    tail: (opts) => ipcRenderer.invoke("logs:tail", opts),
    stats: () => ipcRenderer.invoke("logs:stats"),
    open: () => ipcRenderer.invoke("logs:open"),
    openSession: () => ipcRenderer.invoke("logs:openSession"),
    sessionPath: () => ipcRenderer.invoke("logs:sessionPath"),
    copySession: () => ipcRenderer.invoke("logs:copySession"),
    clear: () => ipcRenderer.invoke("logs:clear"),
    record: (level, event, data) => ipcRenderer.invoke("logs:record", { level, event, data }),
    onRecord: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("log:record", h);
      return () => ipcRenderer.removeListener("log:record", h);
    },
  },

  usage: {
    summary: (days) => ipcRenderer.invoke("usage:summary", days),
    series: (days) => ipcRenderer.invoke("usage:series", days),
    exportCsv: (days) => ipcRenderer.invoke("usage:exportCsv", days),
    clear: () => ipcRenderer.invoke("usage:clear"),
  },

  diagnostics: {
    preview: () => ipcRenderer.invoke("diagnostics:preview"),
    save: () => ipcRenderer.invoke("diagnostics:save"),
    copy: () => ipcRenderer.invoke("diagnostics:copy"),
  },

  health: {
    check: () => ipcRenderer.invoke("health:check"),
  },

  metrics: {
    sample: (opts) => ipcRenderer.invoke("metrics:sample", opts),
    monitors: () => ipcRenderer.invoke("metrics:monitors"),
  },

  bench: {
    list: () => ipcRenderer.invoke("bench:list"),
    availability: () => ipcRenderer.invoke("bench:availability"),
    ping: () => ipcRenderer.invoke("bench:ping"),
    run: (opts) => ipcRenderer.invoke("bench:run", opts),
    save: (run) => ipcRenderer.invoke("bench:save", run),
    history: (limit) => ipcRenderer.invoke("bench:history", limit),
    baseline: () => ipcRenderer.invoke("bench:baseline"),
    setBaseline: (run) => ipcRenderer.invoke("bench:setBaseline", run),
    compare: (run) => ipcRenderer.invoke("bench:compare", run),
    openFolder: () => ipcRenderer.invoke("bench:openFolder"),
    onProgress: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("bench:progress", h);
      return () => ipcRenderer.removeListener("bench:progress", h);
    },
  },

  engines: {
    status: () => ipcRenderer.invoke("engines:status"),
    install: (id) => ipcRenderer.invoke("engines:install", id),
    start: (id, options) => ipcRenderer.invoke("engines:start", { id, options }),
    stop: (id) => ipcRenderer.invoke("engines:stop", id),
    saveOptions: (id, options) => ipcRenderer.invoke("engines:saveOptions", { id, options }),
    optionSpec: () => ipcRenderer.invoke("engines:optionSpec"),
    preview: (id, options) => ipcRenderer.invoke("engines:preview", { id, options }),
    openFolder: () => ipcRenderer.invoke("engines:openFolder"),
    onProgress: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("engines:progress", h);
      return () => ipcRenderer.removeListener("engines:progress", h);
    },
  },

  gguf: {
    pickFolder: () => ipcRenderer.invoke("gguf:pickFolder"),
    scan: (dir) => ipcRenderer.invoke("gguf:scan", dir),
    folder: () => ipcRenderer.invoke("gguf:folder"),
    import: (opts) => ipcRenderer.invoke("gguf:import", opts),
    onProgress: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("gguf:progress", h);
      return () => ipcRenderer.removeListener("gguf:progress", h);
    },
  },

  library: {
    installed: () => ipcRenderer.invoke("library:installed"),
    search: (query, tag) => ipcRenderer.invoke("library:search", { query, tag }),
    pull: (name) => ipcRenderer.invoke("library:pull", name),
    cancel: (name) => ipcRenderer.invoke("library:cancel", name),
    remove: (name) => ipcRenderer.invoke("library:remove", name),
    show: (name) => ipcRenderer.invoke("library:show", name),
    tags: (name) => ipcRenderer.invoke("library:tags", name),
    onProgress: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("library:progress", h);
      return () => ipcRenderer.removeListener("library:progress", h);
    },
  },

  ollama: {
    status: () => ipcRenderer.invoke("ollama:status"),
    start: () => ipcRenderer.invoke("ollama:start"),
    recommend: () => ipcRenderer.invoke("ollama:recommend"),
    installerInfo: () => ipcRenderer.invoke("ollama:installerInfo"),
    openDownload: () => ipcRenderer.invoke("ollama:openDownload"),
    canAutoInstall: () => ipcRenderer.invoke("ollama:canAutoInstall"),
    install: () => ipcRenderer.invoke("ollama:install"),
    setup: (model) => ipcRenderer.invoke("ollama:setup", { model }),
    onChanged: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("ollama:changed", h);
      return () => ipcRenderer.removeListener("ollama:changed", h);
    },
    onInstallOutput: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("ollama:installOutput", h);
      return () => ipcRenderer.removeListener("ollama:installOutput", h);
    },
    onSetupProgress: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("ollama:setupProgress", h);
      return () => ipcRenderer.removeListener("ollama:setupProgress", h);
    },
  },

  onboarding: {
    state: () => ipcRenderer.invoke("onboarding:state"),
    complete: (patch) => ipcRenderer.invoke("onboarding:complete", patch),
  },

  panels: {
    list: () => ipcRenderer.invoke("panels:list"),
    permissions: () => ipcRenderer.invoke("panels:permissions"),
    install: () => ipcRenderer.invoke("panels:install"),
    remove: (id) => ipcRenderer.invoke("panels:remove", id),
    openFolder: () => ipcRenderer.invoke("panels:openFolder"),
    request: (panelId, method, params) => ipcRenderer.invoke("panels:request", { panelId, method, params }),
  },

  gateway: {
    status: () => ipcRenderer.invoke("gateway:status"),
    start: () => ipcRenderer.invoke("gateway:start"),
    stop: () => ipcRenderer.invoke("gateway:stop"),
    regenerateToken: () => ipcRenderer.invoke("gateway:regenerateToken"),
    snippet: (kind) => ipcRenderer.invoke("integrations:snippet", kind),
  },

  privacy: {
    preview: (text) => ipcRenderer.invoke("privacy:preview", text),
  },

  router: {
    explain: (text) => ipcRenderer.invoke("router:explain", text),
  },

  spell: {
    apply: (settings) => ipcRenderer.invoke("spell:apply", settings),
    words: () => ipcRenderer.invoke("spell:words"),
    removeWord: (word) => ipcRenderer.invoke("spell:removeWord", word),
    languages: () => ipcRenderer.invoke("spell:languages"),
  },

  window: {
    openChat: (chatId) => ipcRenderer.invoke("window:openChat", chatId),
    openSurface: (surface, chatId) => ipcRenderer.invoke("window:openSurface", { surface, chatId }),
  },

  chrome: {
    setTheme: (dark) => ipcRenderer.invoke("chrome:setTheme", { dark }),
    platform: () => ipcRenderer.invoke("chrome:platform"),
    onMenuAction: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("menu:action", h);
      return () => ipcRenderer.removeListener("menu:action", h);
    },
  },

  debug: {
    screenshot: (target) => ipcRenderer.invoke("debug:screenshot", target),
    openScreenshots: () => ipcRenderer.invoke("debug:openScreenshots"),
  },

  // Read-only git for the Git panel. Parsing is in src/shared/gitCore.js.
  git: {
    run: (args) => ipcRenderer.invoke("git:run", args),
    getRepo: () => ipcRenderer.invoke("git:getRepo"),
    setRepo: (dir) => ipcRenderer.invoke("git:setRepo", dir),
    pickRepo: () => ipcRenderer.invoke("git:pickRepo"),
  },

  // Production / fine-tuning notes (append-only store in the main process).
  notes: {
    list: (opts) => ipcRenderer.invoke("notes:list", opts),
    shot: (file) => ipcRenderer.invoke("notes:shot", file),
    add: (payload) => ipcRenderer.invoke("notes:add", payload),
    update: (id, patch) => ipcRenderer.invoke("notes:update", id, patch),
    history: (id) => ipcRenderer.invoke("notes:history", id),
    remove: (id) => ipcRenderer.invoke("notes:remove", id),
    restore: (id) => ipcRenderer.invoke("notes:restore", id),
    capture: (rect) => ipcRenderer.invoke("notes:capture", rect),
    export: (format) => ipcRenderer.invoke("notes:export", format),
    openFolder: () => ipcRenderer.invoke("notes:openFolder"),
    onChanged: (cb) => {
      const h = (_e, d) => cb(d);
      ipcRenderer.on("notes:changed", h);
      return () => ipcRenderer.removeListener("notes:changed", h);
    },
  },

  files: {
    pick: () => ipcRenderer.invoke("files:pick"),
  },
});
