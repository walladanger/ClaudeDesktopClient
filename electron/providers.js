/**
 * Provider layer. Runs in the Electron main process, so it has full Node
 * network access — including localhost, which a browser tab cannot reach.
 *
 * Supported:
 *   anthropic  - api.anthropic.com (requires API key)
 *   ollama     - http://localhost:11434 (native /api/chat)
 *   openai     - any OpenAI-compatible server (LM Studio, llama.cpp,
 *                vLLM, LocalAI, text-generation-webui, OpenRouter...)
 */

const catalog = require("./provider-catalog");

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const CLOUD_MODELS = [
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
  { id: "claude-opus-4-1", name: "Claude Opus 4.1" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
];

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

/* ------------------------------------------------------------------ */
/* discovery                                                           */
/* ------------------------------------------------------------------ */

async function probe(url, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), opts.timeout || 1500);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: opts.headers });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Models that cannot answer a chat request, learned from real logs:
 *
 *  - Embedding models (nomic-embed, bge, e5...) return HTTP 400 on /chat.
 *  - Ollama's hosted ":cloud" models return HTTP 403 without a subscription.
 *
 * Both were selectable and both produced dead ends, so classify them here
 * rather than letting the user discover it by failing.
 */
function classify(id, extra = {}) {
  const name = String(id).toLowerCase();

  if (/embed|embedding|bge-|e5-|gte-|minilm/.test(name)) {
    return { usable: false, kind: "embedding", note: "Embedding model — cannot be used for chat" };
  }
  if (/(^|:)cloud$|-cloud$/.test(name)) {
    return { usable: false, kind: "hosted", note: "Ollama hosted model — needs an Ollama subscription" };
  }
  if (/reranker|rerank/.test(name)) {
    return { usable: false, kind: "reranker", note: "Reranking model — cannot be used for chat" };
  }
  if (extra.family && /bert/.test(String(extra.family).toLowerCase())) {
    return { usable: false, kind: "embedding", note: "Embedding model — cannot be used for chat" };
  }
  return { usable: true, kind: "chat", note: null };
}

/** Probe one OpenAI-compatible provider for its model list. */
async function probeOpenAI(cfg) {
  const url = `${String(cfg.baseUrl).replace(/\/$/, "")}/models`;
  const headers = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : undefined;
  const data = await probe(url, { headers, timeout: cfg.local ? 1500 : 6000 });
  if (!data?.data?.length) return [];
  return data.data.map((m) => {
    const c = classify(m.id);
    return {
      provider: cfg.id,
      kind: "openai",
      id: m.id,
      name: m.id,
      group: `${cfg.local ? "Local" : "Cloud"} · ${cfg.name}`,
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey || "",
      available: c.usable,
      modelKind: c.kind,
      note: c.note,
    };
  });
}

async function probeOllama(cfg) {
  const tags = await probe(`${String(cfg.baseUrl).replace(/\/$/, "")}/api/tags`);
  if (!tags?.models?.length) return [];
  return tags.models.map((m) => {
    const gb = m.size ? ` · ${(m.size / 1e9).toFixed(1)} GB` : "";
    const c = classify(m.name, { family: m.details?.family });
    return {
      provider: cfg.id,
      kind: "ollama",
      id: m.name,
      name: m.name,
      group: `Local · ${cfg.name}${gb}`,
      baseUrl: cfg.baseUrl,
      available: c.usable,
      modelKind: c.kind,
      note: c.note,
    };
  });
}

function anthropicModels(cfg) {
  const hasKey = Boolean(cfg.apiKey);
  return CLOUD_MODELS.map((m) => ({
    provider: cfg.id,
    kind: "anthropic",
    id: m.id,
    name: m.name,
    group: `Cloud · ${cfg.name}`,
    apiKey: cfg.apiKey || "",
    available: hasKey,
    modelKind: "chat",
    note: hasKey ? null : "Add an API key in Settings → Models → Providers",
  }));
}

/**
 * Ask every enabled provider what it can offer, in parallel. One unreachable
 * server must never delay or break the others.
 */
async function discoverModels(settings) {
  const started = Date.now();
  const configured = catalog.resolve(settings.providers || []).filter((p) => p.enabled);

  // Legacy settings predate the provider list; keep them working.
  if (!configured.length) {
    const legacy = [];
    // Always list Anthropic, keyed or not — showing it as "add a key" is how
    // someone discovers the option. Hiding it strands a new user.
    legacy.push({ ...catalog.byId("anthropic"), apiKey: settings.anthropicApiKey || "", enabled: true });
    legacy.push({ ...catalog.byId("ollama"), baseUrl: settings.endpoints?.ollama || "http://localhost:11434", enabled: true });
    legacy.push({ ...catalog.byId("lmstudio"), baseUrl: (settings.endpoints?.lmstudio || "http://localhost:1234") + "/v1", enabled: true });
    configured.push(...legacy);
  }

  // An API key set in the old top-level field still applies to Anthropic.
  for (const c of configured) {
    if (c.id === "anthropic" && !c.apiKey && settings.anthropicApiKey) c.apiKey = settings.anthropicApiKey;
  }

  const results = await Promise.allSettled(configured.map((cfg) => {
    if (cfg.kind === "anthropic") return Promise.resolve(anthropicModels(cfg));
    if (cfg.kind === "ollama") return probeOllama(cfg);
    return probeOpenAI(cfg);
  }));

  const out = [];
  const reached = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.length) {
      out.push(...r.value);
      reached.push(configured[i].id);
    } else if (r.status === "rejected") {
      log.warn("provider.probeFailed", { provider: configured[i].id, error: String(r.reason?.message || r.reason) });
    }
  });

  log.info("models.discovered", {
    count: out.length,
    usable: out.filter((m) => m.available).length,
    providersEnabled: configured.map((c) => c.id),
    providersReached: reached,
    ms: Date.now() - started,
  });
  return out;
}

/** Reachability check for one provider, for the settings UI. */
async function testProvider(cfg) {
  const t0 = Date.now();
  try {
    if (cfg.kind === "anthropic") {
      if (!cfg.apiKey) return { ok: false, error: "No API key set.", ms: 0 };
      const r = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": ANTHROPIC_VERSION },
        body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
      });
      if (r.status === 401) return { ok: false, error: "API key rejected.", ms: Date.now() - t0 };
      return { ok: r.ok || r.status === 400, ms: Date.now() - t0, models: null };
    }
    const models = cfg.kind === "ollama" ? await probeOllama(cfg) : await probeOpenAI(cfg);
    if (!models.length) {
      return { ok: false, ms: Date.now() - t0, error: cfg.local ? "Nothing responded — is the server running?" : "No models returned. Check the URL and key." };
    }
    return { ok: true, ms: Date.now() - t0, models: models.length };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: e.message };
  }
}

/* ------------------------------------------------------------------ */
/* message conversion                                                  */
/* ------------------------------------------------------------------ */

function toAnthropicMessages(messages) {
  return messages.map((m) => {
    if (m.raw) return m.raw;
    const blocks = [];
    for (const a of m.attachments || []) {
      if (a.kind === "image") blocks.push({ type: "image", source: { type: "base64", media_type: a.mediaType, data: a.data } });
      else if (a.kind === "pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data } });
      else if (a.kind === "text") blocks.push({ type: "text", text: `Attached file "${a.name}":\n\n${a.text}` });
    }
    if (m.content) blocks.push({ type: "text", text: m.content });
    return { role: m.role, content: blocks.length ? blocks : m.content || "" };
  });
}

function toOpenAIMessages(messages, systemPrompt) {
  const out = [];
  if (systemPrompt) out.push({ role: "system", content: systemPrompt });
  for (const m of messages) {
    if (m.raw) { out.push(m.raw); continue; }
    let text = m.content || "";
    const images = [];
    for (const a of m.attachments || []) {
      if (a.kind === "text") text = `Attached file "${a.name}":\n\n${a.text}\n\n${text}`;
      else if (a.kind === "image") images.push(`data:${a.mediaType};base64,${a.data}`);
      else if (a.kind === "pdf") text = `[A PDF named "${a.name}" was attached; this model cannot read PDFs directly.]\n\n${text}`;
    }
    out.push(images.length
      ? { role: m.role, content: [...images.map((url) => ({ type: "image_url", image_url: { url } })), { type: "text", text }] }
      : { role: m.role, content: text });
  }
  return out;
}

const toolsForAnthropic = (tools) => tools.map((t) => ({
  name: t.name, description: t.description || "",
  input_schema: t.inputSchema || { type: "object", properties: {} },
}));

const toolsForOpenAI = (tools) => tools.map((t) => ({
  type: "function",
  function: { name: t.name, description: t.description || "", parameters: t.inputSchema || { type: "object", properties: {} } },
}));

/* ------------------------------------------------------------------ */
/* transport helpers                                                   */
/* ------------------------------------------------------------------ */

async function* lines(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
    }
  }
  if (buf.trim()) yield buf.trim();
}

/**
 * Raw provider errors are accurate but unhelpful. These translations come from
 * failures seen in real logs — each one tells the user what to actually do.
 */
function humanise(status, detail) {
  const d = String(detail || "");

  if (status === 403 && /subscription|upgrade/i.test(d)) {
    return "This is one of Ollama's hosted models, which needs a paid Ollama subscription. Pick a model you've downloaded locally instead — Settings → Models → Browse & install.";
  }
  if (/unexpected endpoint or method/i.test(d)) {
    return "The server rejected the request path. Check the OpenAI-compatible endpoint in Settings \u2192 Models \u2014 it should be the server root (for LM Studio, http://localhost:1234), without a trailing /v1.";
  }
  if (/returned no content/i.test(d)) {
    return "The model server accepted the request but sent nothing back. If this is LM Studio, check a model is loaded on its Developer tab; otherwise check the endpoint in Settings \u2192 Models.";
  }
  if (status === 400 && /no models? loaded/i.test(d)) {
    return "LM Studio has no model loaded. Open LM Studio, load a model on its Developer tab, then try again.";
  }
  if (status === 400 && /embedding|not a chat|unsupported/i.test(d)) {
    return "That model can only produce embeddings, not chat replies. Choose a chat model in Settings → Models.";
  }
  if (status === 401) {
    return "The API key was rejected. Check it in Settings → Models.";
  }
  if (status === 404 && /model/i.test(d)) {
    return "That model isn't installed. Install it from Settings → Models → Browse & install.";
  }
  if (status === 429) {
    return "Rate limited by the provider. Waiting a moment and retrying usually clears it.";
  }
  return null;
}

async function readError(res) {
  let detail = "";
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.error || JSON.stringify(j).slice(0, 300);
  } catch {
    detail = await res.text().catch(() => "");
  }
  const friendly = humanise(res.status, detail);
  if (friendly) return friendly;
  return `HTTP ${res.status}${detail ? ` — ${detail}` : ""}`;
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);

/** POST with exponential backoff on transient failures. */
async function postWithRetry(url, options, { retries = 2, signal, label } = {}) {
  let attempt = 0;
  for (;;) {
    try {
      const res = await fetch(url, { ...options, signal });
      if (res.ok || !RETRYABLE.has(res.status) || attempt >= retries) return res;
      const wait = Math.min(8000, 500 * 2 ** attempt) + Math.random() * 250;
      log.warn("request.retry", { label, status: res.status, attempt: attempt + 1, waitMs: Math.round(wait) });
      await new Promise((r) => setTimeout(r, wait));
      attempt++;
    } catch (e) {
      if (e.name === "AbortError" || attempt >= retries) throw e;
      const wait = Math.min(8000, 500 * 2 ** attempt) + Math.random() * 250;
      log.warn("request.retry", { label, error: e.message, attempt: attempt + 1, waitMs: Math.round(wait) });
      await new Promise((r) => setTimeout(r, wait));
      attempt++;
    }
  }
}

const gen = (s) => ({
  maxTokens: Number(s.maxTokens) || 4096,
  temperature: s.temperature === undefined || s.temperature === null ? 1 : Number(s.temperature),
  systemPrompt: (s.systemPrompt || "").trim(),
  retries: Number.isInteger(s.retries) ? s.retries : 2,
});

/* ------------------------------------------------------------------ */
/* single-turn calls                                                   */
/* ------------------------------------------------------------------ */

async function callAnthropic({ settings, model, messages, tools, stream, onDelta, signal, apiKey }) {
  const key = apiKey || settings.anthropicApiKey;
  if (!key) throw new Error("No Anthropic API key set (Settings → Models → Providers).");
  const g = gen(settings);
  const body = {
    model,
    max_tokens: g.maxTokens,
    temperature: g.temperature,
    messages: toAnthropicMessages(messages),
  };
  if (g.systemPrompt) body.system = g.systemPrompt;
  if (tools?.length) body.tools = toolsForAnthropic(tools);
  if (stream) body.stream = true;

  const res = await postWithRetry(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
    },
    body: JSON.stringify(body),
  }, { retries: g.retries, signal, label: "anthropic" });

  if (!res.ok) throw new Error(await readError(res));

  if (!stream) {
    const data = await res.json();
    return {
      text: (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""),
      toolCalls: (data.content || []).filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, args: b.input })),
      rawAssistant: { role: "assistant", content: data.content },
      usage: { inputTokens: data.usage?.input_tokens || 0, outputTokens: data.usage?.output_tokens || 0 },
    };
  }

  let text = "";
  const usage = { inputTokens: 0, outputTokens: 0 };
  for await (const line of lines(res)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    let evt;
    try { evt = JSON.parse(payload); } catch { continue; }
    if (evt.type === "message_start") usage.inputTokens = evt.message?.usage?.input_tokens || 0;
    else if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
      text += evt.delta.text;
      onDelta?.(evt.delta.text);
    } else if (evt.type === "message_delta") usage.outputTokens = evt.usage?.output_tokens || usage.outputTokens;
  }
  return { text, toolCalls: [], usage };
}

async function callOpenAILike({ settings, baseUrl, apiKey, model, messages, tools, stream, onDelta, signal, ollama }) {
  const g = gen(settings);
  // Two conventions for `baseUrl` collided here. Model discovery treats it as
  // already containing the API root (it appends "/models"), and the provider
  // catalog stores "http://localhost:1234/v1" accordingly - but this function
  // appended "/v1/chat/completions" to the same value, producing
  // ".../v1/v1/chat/completions". LM Studio answers that with HTTP 200 and an
  // `{"error": ...}` body, so the !res.ok check never fired, the SSE loop
  // found no data: lines, and every chat returned empty in ~5ms while the UI
  // span forever. Normalise instead of assuming either shape.
  const root = String(baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "");
  const url = ollama ? `${root}/api/chat` : `${root}/v1/chat/completions`;
  const body = {
    model,
    messages: toOpenAIMessages(messages, g.systemPrompt),
    stream: Boolean(stream),
  };
  if (tools?.length) body.tools = toolsForOpenAI(tools);
  if (ollama) {
    body.options = { temperature: g.temperature, num_predict: g.maxTokens };
  } else {
    body.max_tokens = g.maxTokens;
    body.temperature = g.temperature;
    if (stream) body.stream_options = { include_usage: true };
  }

  const res = await postWithRetry(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify(body),
  }, { retries: g.retries, signal, label: ollama ? "ollama" : "openai" });

  if (!res.ok) throw new Error(await readError(res));

  if (!stream) {
    const data = await res.json();
    if (ollama) {
      const msg = data.message || {};
      return {
        text: msg.content || "",
        toolCalls: (msg.tool_calls || []).map((t, i) => ({
          id: t.id || `call_${i}`,
          name: t.function?.name,
          args: typeof t.function?.arguments === "string" ? safeJson(t.function.arguments) : t.function?.arguments || {},
        })),
        rawAssistant: { role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls },
        usage: { inputTokens: data.prompt_eval_count || 0, outputTokens: data.eval_count || 0 },
      };
    }
    const msg = data.choices?.[0]?.message || {};
    return {
      text: msg.content || "",
      toolCalls: (msg.tool_calls || []).map((t) => ({ id: t.id, name: t.function?.name, args: safeJson(t.function?.arguments) })),
      rawAssistant: msg,
      usage: { inputTokens: data.usage?.prompt_tokens || 0, outputTokens: data.usage?.completion_tokens || 0 },
    };
  }

  let text = "";
  let offProtocol = "";   // anything that wasn't an SSE frame
  const usage = { inputTokens: 0, outputTokens: 0 };
  for await (const line of lines(res)) {
    if (!line) continue;
    if (!ollama && !line.startsWith("data:")) offProtocol += line;
    if (ollama) {
      let evt;
      try { evt = JSON.parse(line); } catch { continue; }
      const piece = evt.message?.content || "";
      if (piece) { text += piece; onDelta?.(piece); }
      if (evt.done) {
        usage.inputTokens = evt.prompt_eval_count || usage.inputTokens;
        usage.outputTokens = evt.eval_count || usage.outputTokens;
      }
    } else {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let evt;
      try { evt = JSON.parse(payload); } catch { continue; }
      const piece = evt.choices?.[0]?.delta?.content || "";
      if (piece) { text += piece; onDelta?.(piece); }
      if (evt.usage) {
        usage.inputTokens = evt.usage.prompt_tokens || usage.inputTokens;
        usage.outputTokens = evt.usage.completion_tokens || usage.outputTokens;
      }
    }
  }

  // Some OpenAI-compatible servers (LM Studio among them) answer a bad route
  // with 200 and a JSON error body rather than a 4xx, so an empty stream is
  // the only symptom. Never resolve that as a successful empty reply - it
  // leaves the UI showing a loading indicator that never resolves.
  if (!text) {
    const stray = safeJson(offProtocol);
    const detail = typeof stray.error === "string" ? stray.error : stray.error?.message;
    if (detail) throw new Error(humanise(res.status, detail));
    throw new Error(humanise(res.status, "The server accepted the request but returned no content."));
  }

  return { text, toolCalls: [], usage };
}

function safeJson(s) {
  if (!s) return {};
  if (typeof s === "object") return s;
  try { return JSON.parse(s); } catch { return {}; }
}

/* ------------------------------------------------------------------ */
/* public entry: run a turn, looping through tool calls                */
/* ------------------------------------------------------------------ */

async function runTurn({ settings, target, messages, tools, callTool, onDelta, onToolEvent, signal, requestId }) {
  const { provider, id: model, baseUrl } = target;
  const useTools = Boolean(tools?.length);
  const convo = [...messages];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const started = Date.now();
  let finalText = "";
  let toolCallCount = 0;
  let hops = 0;

  log.info("chat.start", { requestId, provider, model, messages: messages.length, toolsAvailable: tools?.length || 0 });

  for (let hop = 0; hop < 6; hop++) {
    hops = hop + 1;
    const stream = !useTools;
    const args = { settings, model, messages: convo, tools, stream, onDelta, signal };

    // `kind` is the protocol; `provider` is which configured server it is.
    const kind = target.kind || (provider === "anthropic" ? "anthropic" : provider === "ollama" ? "ollama" : "openai");

    let result;
    if (kind === "anthropic") {
      result = await callAnthropic({ ...args, apiKey: target.apiKey });
    } else if (kind === "ollama") {
      result = await callOpenAILike({ ...args, ollama: true, baseUrl: baseUrl || settings.endpoints?.ollama || "http://localhost:11434" });
    } else {
      result = await callOpenAILike({
        ...args,
        baseUrl: baseUrl || settings.endpoints?.lmstudio || "http://localhost:1234",
        apiKey: target.apiKey,
      });
    }

    usage.inputTokens += result.usage?.inputTokens || 0;
    usage.outputTokens += result.usage?.outputTokens || 0;
    finalText = result.text || finalText;

    if (!result.toolCalls?.length) {
      if (useTools && result.text) onDelta?.(result.text);
      log.info("chat.done", { requestId, provider, model, hops, toolCalls: toolCallCount, ...usage, ms: Date.now() - started });
      return { text: finalText, usage, toolCalls: toolCallCount, hops, ms: Date.now() - started };
    }

    convo.push({ raw: result.rawAssistant });
    const resultsForAnthropic = [];

    for (const call of result.toolCalls) {
      toolCallCount++;
      const t0 = Date.now();
      onToolEvent?.({ phase: "start", name: call.name, args: call.args });
      log.info("tool.call", { requestId, tool: call.name, args: call.args });
      let output, ok = true;
      try {
        output = await callTool(call.name, call.args);
      } catch (e) {
        ok = false;
        output = `Tool error: ${e.message}`;
        log.error("tool.error", { requestId, tool: call.name, error: e.message });
      }
      if (ok) log.info("tool.result", { requestId, tool: call.name, ms: Date.now() - t0, bytes: String(output).length });
      // Truncated here, not in the renderer: some tools return megabytes
      // (a filesystem read, a big fetch) and there's no reason to ship that
      // whole thing over IPC just to show a collapsed preview.
      const outputStr = typeof output === "string" ? output : JSON.stringify(output);
      onToolEvent?.({
        phase: "done", name: call.name, ok, args: call.args, ms: Date.now() - t0,
        output: outputStr.length > 4000 ? outputStr.slice(0, 4000) + `\n… (${outputStr.length - 4000} more characters, truncated)` : outputStr,
      });

      if (provider === "anthropic") {
        resultsForAnthropic.push({
          type: "tool_result", tool_use_id: call.id,
          content: typeof output === "string" ? output : JSON.stringify(output),
        });
      } else {
        convo.push({ raw: { role: "tool", tool_call_id: call.id, name: call.name, content: typeof output === "string" ? output : JSON.stringify(output) } });
      }
    }

    if (provider === "anthropic") convo.push({ raw: { role: "user", content: resultsForAnthropic } });
  }

  log.warn("chat.hopLimit", { requestId, hops, toolCalls: toolCallCount });
  return { text: finalText || "(stopped after too many tool steps)", usage, toolCalls: toolCallCount, hops, ms: Date.now() - started };
}

module.exports = { discoverModels, runTurn, setLogger, classify, humanise, testProvider, probeOpenAI, probeOllama };
