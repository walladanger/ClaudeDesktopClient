/**
 * Local gateway.
 *
 * Serves an OpenAI-compatible API on 127.0.0.1 so any tool that already speaks
 * that protocol (n8n, Raycast, Obsidian, VS Code extensions, shell scripts,
 * CI jobs) can drive this app — inheriting its model routing, MCP plugins,
 * privacy gate and logging.
 *
 * Bound to loopback only and gated behind a bearer token: opening a port means
 * anything on the machine could otherwise spend your API budget.
 */

const http = require("http");
const crypto = require("crypto");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let server = null;
let deps = null;
let state = { running: false, port: null, requests: 0 };

function newToken() {
  return "cdc_" + crypto.randomBytes(24).toString("hex");
}

function authorised(req, token) {
  const header = req.headers.authorization || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : req.headers["x-api-key"] || "";
  if (!given || !token) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function json(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function oaiError(res, code, message, type = "invalid_request_error") {
  json(res, code, { error: { message, type } });
}

function readBody(req, limitBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (d) => {
      size += d.length;
      if (size > limitBytes) { reject(new Error("request body too large")); req.destroy(); return; }
      chunks.push(d);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch { reject(new Error("invalid JSON body")); }
    });
    req.on("error", reject);
  });
}

/** OpenAI message shape -> the app's internal shape. */
function fromOpenAI(messages) {
  const out = [];
  let system = "";
  for (const m of messages || []) {
    if (m.role === "system") { system += (system ? "\n\n" : "") + contentToText(m.content); continue; }
    const attachments = [];
    if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part.type === "image_url" && part.image_url?.url?.startsWith("data:")) {
          const [meta, data] = part.image_url.url.split(",");
          attachments.push({ kind: "image", mediaType: meta.slice(5).split(";")[0], data, name: "image" });
        }
      }
    }
    out.push({ role: m.role === "assistant" ? "assistant" : "user", content: contentToText(m.content), attachments });
  }
  return { messages: out, system };
}

function contentToText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
  return "";
}

function parseModel(requested, models) {
  if (!requested || requested === "auto") return null;
  const exact = models.find((m) => `${m.provider}:${m.id}` === requested);
  if (exact) return exact;
  return models.find((m) => m.id === requested) || null;
}

/* --------------------------- request handling --------------------------- */

async function handleChat(req, res, body) {
  const settings = deps.getSettings();
  const models = await deps.getModels();
  const { messages: internal, system } = fromOpenAI(body.messages);

  if (!internal.length) return oaiError(res, 400, "messages must contain at least one entry");

  const requested = parseModel(body.model, models);
  const wantsTools = body.use_tools !== false && (settings.gateway?.allowTools ?? true);
  const tools = wantsTools ? deps.mcp.listTools() : [];

  // 1. routing
  const decision = await deps.router.route({
    messages: internal,
    settings,
    models,
    requested: requested || models.find((m) => m.available),
    toolsActive: tools.length > 0,
    runOnce: deps.runTurn,
  });
  const target = decision.target;
  if (!target) return oaiError(res, 503, "no model available — configure one in the app", "server_error");

  // 2. privacy gate (only when the chosen model is remote)
  const pcfg = settings.privacy || {};
  const isRemote = target.provider === "anthropic";
  let outbound = internal;
  let privacyState = null;
  let redactionCount = 0;
  if (pcfg.enabled && isRemote) {
    const r = deps.privacy.redactMessages(internal, pcfg.customTerms || []);
    outbound = r.messages;
    privacyState = r.state;
    redactionCount = r.redactionCount;
    if (redactionCount) log.info("privacy.redacted", { count: redactionCount, counts: r.counts, model: target.id });
  }

  const requestId = crypto.randomUUID();
  const created = Math.floor(Date.now() / 1000);
  const modelLabel = `${target.provider}:${target.id}`;
  const restore = (t) => (privacyState && pcfg.restoreInResponse !== false ? deps.privacy.rehydrate(t, privacyState) : t);

  const effective = system ? { ...settings, systemPrompt: [settings.systemPrompt, system].filter(Boolean).join("\n\n") } : settings;

  log.info("gateway.chat", {
    requestId, model: modelLabel, routed: decision.mode, escalated: decision.escalated,
    reason: decision.reason, tools: tools.length, redactions: redactionCount, stream: Boolean(body.stream),
  });

  const ollamaShape = Boolean(body._ollama);
  const nowIso = () => new Date().toISOString();

  /* streaming */
  if (body.stream) {
    res.writeHead(200, {
      "Content-Type": body._ollama ? "application/x-ndjson" : "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Routed-Model": modelLabel,
      "X-Routing-Reason": encodeURIComponent(decision.reason || ""),
      "X-Redactions": String(redactionCount),
    });
    // Ollama streams newline-delimited JSON; OpenAI streams SSE.
    const send = ollamaShape
      ? (obj) => res.write(JSON.stringify(obj) + "\n")
      : (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    const chunkFor = (text) => ollamaShape
      ? (body._generate
          ? { model: modelLabel, created_at: nowIso(), response: text, done: false }
          : { model: modelLabel, created_at: nowIso(), message: { role: "assistant", content: text }, done: false })
      : chunk(requestId, created, modelLabel, text);
    let buffer = "";

    try {
      const out = await deps.runTurn({
        settings: effective, target, messages: outbound, tools, requestId,
        callTool: (n, a) => deps.mcp.callTool(n, a),
        onDelta: (piece) => {
          // Rehydration needs whole tokens, so buffer until a token can't span the boundary.
          buffer += piece;
          if (!privacyState) { send(chunkFor(piece)); buffer = ""; return; }
          const safe = buffer.lastIndexOf("[") > buffer.lastIndexOf("]") ? buffer.slice(0, buffer.lastIndexOf("[")) : buffer;
          if (safe) { send(chunkFor(restore(safe))); buffer = buffer.slice(safe.length); }
        },
      });
      if (buffer) send(chunkFor(restore(buffer)));
      if (ollamaShape) {
        send({
          model: modelLabel, created_at: nowIso(), done: true, done_reason: "stop",
          ...(body._generate ? { response: "" } : { message: { role: "assistant", content: "" } }),
          prompt_eval_count: out.usage.inputTokens, eval_count: out.usage.outputTokens,
        });
      } else {
        send({ id: requestId, object: "chat.completion.chunk", created, model: modelLabel, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
        res.write("data: [DONE]\n\n");
      }
      res.end();
      deps.record({ provider: target.provider, model: target.id, ok: true, ms: out.ms, ...out.usage, toolCalls: out.toolCalls, source: "gateway" });
    } catch (e) {
      log.error("gateway.streamFailed", { requestId, error: e.message });
      send({ error: { message: e.message } });
      res.end();
      deps.record({ provider: target.provider, model: target.id, ok: false, error: e.message, source: "gateway" });
    }
    return;
  }

  /* non-streaming */
  try {
    const out = await deps.runTurn({
      settings: effective, target, messages: outbound, tools, requestId,
      callTool: (n, a) => deps.mcp.callTool(n, a),
      onDelta: () => {},
    });
    deps.record({ provider: target.provider, model: target.id, ok: true, ms: out.ms, ...out.usage, toolCalls: out.toolCalls, source: "gateway" });

    if (ollamaShape) {
      return json(res, 200, {
        model: modelLabel, created_at: nowIso(), done: true, done_reason: "stop",
        ...(body._generate
          ? { response: restore(out.text) }
          : { message: { role: "assistant", content: restore(out.text) } }),
        prompt_eval_count: out.usage.inputTokens,
        eval_count: out.usage.outputTokens,
        total_duration: (out.ms || 0) * 1e6,
      });
    }

    json(res, 200, {
      id: requestId,
      object: "chat.completion",
      created,
      model: modelLabel,
      choices: [{ index: 0, message: { role: "assistant", content: restore(out.text) }, finish_reason: "stop" }],
      usage: {
        prompt_tokens: out.usage.inputTokens,
        completion_tokens: out.usage.outputTokens,
        total_tokens: out.usage.inputTokens + out.usage.outputTokens,
      },
      // non-standard, but useful for debugging what the sidechain decided
      x_routing: { model: modelLabel, mode: decision.mode, escalated: decision.escalated, reason: decision.reason, score: decision.score },
      x_privacy: { redactions: redactionCount },
    });
  } catch (e) {
    log.error("gateway.chatFailed", { requestId, error: e.message });
    deps.record({ provider: target.provider, model: target.id, ok: false, error: e.message, source: "gateway" });
    oaiError(res, 502, e.message, "server_error");
  }
}

const chunk = (id, created, model, content) => ({
  id, object: "chat.completion.chunk", created, model,
  choices: [{ index: 0, delta: { content }, finish_reason: null }],
});

/* ------------------------------ server ---------------------------------- */

async function handle(req, res) {
  const settings = deps.getSettings();
  const cfg = settings.gateway || {};
  const url = new URL(req.url, "http://localhost");

  res.setHeader("Access-Control-Allow-Origin", "http://localhost");
  res.setHeader("Access-Control-Allow-Headers", "authorization, content-type, x-api-key");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  if (url.pathname === "/health") {
    return json(res, 200, { ok: true, service: "claude-desktop-gateway", requests: state.requests });
  }

  if (!authorised(req, cfg.token)) {
    log.warn("gateway.unauthorised", { path: url.pathname, ua: req.headers["user-agent"] });
    return oaiError(res, 401, "Missing or invalid bearer token", "authentication_error");
  }

  state.requests++;

  try {
    if (url.pathname === "/v1/models" && req.method === "GET") {
      const models = await deps.getModels();
      return json(res, 200, {
        object: "list",
        data: [
          { id: "auto", object: "model", owned_by: "router", description: "let the sidechain router choose" },
          ...models.filter((m) => m.available).map((m) => ({
            id: `${m.provider}:${m.id}`, object: "model", owned_by: m.provider, group: m.group,
          })),
        ],
      });
    }

    if (url.pathname === "/v1/chat/completions" && req.method === "POST") {
      const body = await readBody(req);
      return await handleChat(req, res, body);
    }

    if (url.pathname === "/v1/chats/search" && req.method === "GET") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const limit = Number(url.searchParams.get("limit") || 10);
      const chats = deps.getSettings().chats || [];
      const hits = chats
        .filter((ch) => !q || ch.title.toLowerCase().includes(q) || (ch.messages || []).some((m) => (m.content || "").toLowerCase().includes(q)))
        .slice(0, limit)
        .map((ch) => ({
          id: ch.id, title: ch.title, messages: (ch.messages || []).length,
          preview: (ch.messages || []).map((m) => `${m.role}: ${(m.content || "").slice(0, 200)}`).slice(0, 6),
        }));
      return json(res, 200, { object: "list", data: hits });
    }

    /* ---- Ollama-compatible surface -------------------------------------
       Speaking Ollama's protocol as well as OpenAI's means tools that only
       know how to talk to Ollama (Open WebUI, Continue, dozens of scripts)
       can point at this app and get our routing, plugins and privacy gate. */

    if (url.pathname === "/api/tags" && req.method === "GET") {
      const models = await deps.getModels();
      return json(res, 200, {
        models: models.filter((m) => m.available).map((m) => ({
          name: `${m.provider}:${m.id}`,
          model: `${m.provider}:${m.id}`,
          modified_at: new Date().toISOString(),
          size: 0,
          digest: "",
          details: { family: m.provider, parameter_size: "", quantization_level: "" },
        })),
      });
    }

    if (url.pathname === "/api/show" && req.method === "POST") {
      const body = await readBody(req);
      const models = await deps.getModels();
      const m = parseModel(body.model || body.name, models);
      if (!m) return json(res, 404, { error: "model not found" });
      return json(res, 200, {
        details: { family: m.provider, parameter_size: "", quantization_level: "" },
        capabilities: ["completion"],
        model_info: {},
      });
    }

    if ((url.pathname === "/api/chat" || url.pathname === "/api/generate") && req.method === "POST") {
      const body = await readBody(req);
      const messages = url.pathname === "/api/generate"
        ? [{ role: "user", content: String(body.prompt || "") }]
        : (body.messages || []);
      return await handleChat(req, res, {
        model: body.model,
        messages,
        stream: body.stream !== false,
        use_tools: body.use_tools,
        _ollama: true,
        _generate: url.pathname === "/api/generate",
      });
    }

    if (url.pathname === "/api/version" && req.method === "GET") {
      return json(res, 200, { version: "1.0.0-claude-desktop" });
    }

    if (url.pathname === "/v1/plugins" && req.method === "GET") {
      return json(res, 200, { object: "list", data: deps.mcp.listTools().map((t) => ({ name: t.originalName, plugin: t.pluginId, description: t.description })) });
    }

    return oaiError(res, 404, `Unknown route ${req.method} ${url.pathname}`);
  } catch (e) {
    log.error("gateway.unhandled", { path: url.pathname, error: e.message });
    return oaiError(res, 500, e.message, "server_error");
  }
}

function start(dependencies) {
  deps = dependencies;
  const settings = deps.getSettings();
  const cfg = settings.gateway || {};
  if (server) return { ok: true, already: true, port: state.port };

  return new Promise((resolve) => {
    server = http.createServer((req, res) => handle(req, res));
    server.on("error", (e) => {
      log.error("gateway.listenFailed", { error: e.message, port: cfg.port });
      server = null;
      state = { running: false, port: null, requests: state.requests };
      resolve({ ok: false, error: e.code === "EADDRINUSE" ? `Port ${cfg.port} is already in use` : e.message });
    });
    // Loopback only. Never 0.0.0.0.
    server.listen(cfg.port || 8787, "127.0.0.1", () => {
      state = { running: true, port: server.address().port, requests: state.requests };
      log.info("gateway.started", { port: state.port });
      resolve({ ok: true, port: state.port });
    });
  });
}

function stop() {
  return new Promise((resolve) => {
    if (!server) return resolve({ ok: true });
    server.close(() => {
      log.info("gateway.stopped", {});
      server = null;
      state = { running: false, port: null, requests: state.requests };
      resolve({ ok: true });
    });
  });
}

const status = () => ({ ...state });

module.exports = { start, stop, status, setLogger, newToken, fromOpenAI, parseModel, authorised };
