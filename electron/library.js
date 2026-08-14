/**
 * Local model library.
 *
 * Wraps Ollama's management API so models can be browsed, pulled with live
 * progress, inspected and deleted from inside the app.
 *
 *   GET    /api/tags     installed models
 *   POST   /api/pull     download (NDJSON progress stream)
 *   POST   /api/show     model metadata
 *   DELETE /api/delete   remove
 */

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

const pulls = new Map(); // name -> AbortController

/**
 * Curated starting points. Ollama has no stable public search API, so this
 * ships in-app (works offline) and any other model can still be pulled by
 * name via the free-text field.
 */
const CATALOG = [
  { name: "llama3.2:3b", family: "Llama", params: "3B", size: 2.0, tags: ["general", "fast"], blurb: "Meta's small general model. Good default on modest hardware." },
  { name: "llama3.1:8b", family: "Llama", params: "8B", size: 4.9, tags: ["general", "tools"], blurb: "Reliable all-rounder with solid tool-calling." },
  { name: "llama3.3:70b", family: "Llama", params: "70B", size: 43, tags: ["general", "tools"], blurb: "Near-frontier quality. Needs serious RAM/VRAM." },
  { name: "qwen2.5:7b", family: "Qwen", params: "7B", size: 4.7, tags: ["general", "tools"], blurb: "Strong reasoning for its size; dependable tool use." },
  { name: "qwen2.5:14b", family: "Qwen", params: "14B", size: 9.0, tags: ["general", "tools"], blurb: "The sweet spot for local tool-calling." },
  { name: "qwen2.5-coder:7b", family: "Qwen", params: "7B", size: 4.7, tags: ["code"], blurb: "Code-specialised. Good for completion and review." },
  { name: "qwen2.5-coder:32b", family: "Qwen", params: "32B", size: 20, tags: ["code"], blurb: "Excellent local coding model if you have the VRAM." },
  { name: "mistral:7b", family: "Mistral", params: "7B", size: 4.1, tags: ["general", "fast"], blurb: "Fast, lean, well-behaved. A good triage model." },
  { name: "mistral-nemo:12b", family: "Mistral", params: "12B", size: 7.1, tags: ["general", "tools"], blurb: "Longer context with good instruction following." },
  { name: "gemma2:9b", family: "Gemma", params: "9B", size: 5.4, tags: ["general"], blurb: "Google's open model. Strong at summarising." },
  { name: "phi3.5:3.8b", family: "Phi", params: "3.8B", size: 2.2, tags: ["fast", "triage"], blurb: "Tiny and quick — ideal as the sidechain triage model." },
  { name: "deepseek-r1:8b", family: "DeepSeek", params: "8B", size: 4.9, tags: ["reasoning"], blurb: "Shows its reasoning. Slower but thorough." },
  { name: "deepseek-coder-v2:16b", family: "DeepSeek", params: "16B", size: 8.9, tags: ["code"], blurb: "Multi-language coding specialist." },
  { name: "llava:7b", family: "LLaVA", params: "7B", size: 4.7, tags: ["vision"], blurb: "Can read images — useful for local attachment handling." },
  { name: "nomic-embed-text", family: "Nomic", params: "137M", size: 0.27, tags: ["embedding"], blurb: "Embeddings, not chat. For search and RAG." },
  { name: "granite3.1-dense:8b", family: "Granite", params: "8B", size: 4.9, tags: ["general", "tools"], blurb: "IBM's model, tuned for tool use and RAG." },
];

const base = (settings) => settings.endpoints?.ollama || "http://localhost:11434";

async function installed(settings) {
  try {
    const res = await fetch(`${base(settings)}/api/tags`);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}`, models: [] };
    const data = await res.json();
    return {
      ok: true,
      models: (data.models || []).map((m) => ({
        name: m.name,
        sizeGb: m.size ? Number((m.size / 1e9).toFixed(2)) : null,
        params: m.details?.parameter_size || null,
        quant: m.details?.quantization_level || null,
        family: m.details?.family || null,
        modified: m.modified_at || null,
      })),
    };
  } catch (e) {
    return { ok: false, error: `Ollama not reachable at ${base(settings)}`, models: [] };
  }
}

/** Available tags for a model from Ollama's registry (Docker registry v2 API). */
async function tagsFor(name) {
  const repo = name.split(":")[0];
  const path = repo.includes("/") ? repo : `library/${repo}`;
  try {
    const res = await fetch(`https://registry.ollama.ai/v2/${path}/tags/list`);
    if (!res.ok) return { ok: false, error: `registry returned ${res.status}`, tags: [] };
    const data = await res.json();
    return { ok: true, tags: (data.tags || []).slice(0, 60) };
  } catch (e) {
    return { ok: false, error: e.message, tags: [] };
  }
}

/**
 * Pull a model, reporting progress.
 * Ollama streams NDJSON: {status, digest?, total?, completed?}
 */
async function pull({ settings, name, onProgress }) {
  if (pulls.has(name)) return { ok: false, error: "Already downloading this model." };
  const ctl = new AbortController();
  pulls.set(name, ctl);
  const started = Date.now();
  log.info("model.pullStart", { name });

  try {
    const res = await fetch(`${base(settings)}/api/pull`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name, stream: true }),
    });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.json())?.error || ""; } catch { /* ignore */ }
      throw new Error(detail || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let lastPct = -1;
    let total = 0;
    let failure = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let evt;
        try { evt = JSON.parse(line); } catch { continue; }

        if (evt.error) { failure = evt.error; continue; }
        if (evt.total) total = evt.total;

        const pct = evt.total && evt.completed
          ? Math.min(100, Math.round((evt.completed / evt.total) * 100))
          : null;

        if (pct === null || pct !== lastPct) {
          lastPct = pct ?? lastPct;
          onProgress?.({
            name,
            status: evt.status || "working",
            percent: pct,
            completedBytes: evt.completed || 0,
            totalBytes: evt.total || 0,
          });
        }
      }
    }

    if (failure) throw new Error(failure);

    const ms = Date.now() - started;
    log.info("model.pullDone", { name, ms, totalBytes: total });
    onProgress?.({ name, status: "complete", percent: 100, done: true });
    return { ok: true, name, ms };
  } catch (e) {
    const aborted = e.name === "AbortError";
    log[aborted ? "info" : "error"](aborted ? "model.pullCancelled" : "model.pullFailed", { name, error: e.message });
    onProgress?.({ name, status: aborted ? "cancelled" : "error", error: e.message, done: true });
    return { ok: false, error: aborted ? "Cancelled." : e.message, cancelled: aborted };
  } finally {
    pulls.delete(name);
  }
}

function cancel(name) {
  const ctl = pulls.get(name);
  if (!ctl) return { ok: false, error: "No download in progress for that model." };
  ctl.abort();
  return { ok: true };
}

async function remove({ settings, name }) {
  try {
    const res = await fetch(`${base(settings)}/api/delete`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name }),
    });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.json())?.error || ""; } catch { /* ignore */ }
      throw new Error(detail || `HTTP ${res.status}`);
    }
    log.info("model.deleted", { name });
    return { ok: true };
  } catch (e) {
    log.error("model.deleteFailed", { name, error: e.message });
    return { ok: false, error: e.message };
  }
}

async function show({ settings, name }) {
  try {
    const res = await fetch(`${base(settings)}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    return {
      ok: true,
      details: d.details || {},
      contextLength: d.model_info?.["general.context_length"] || d.model_info?.["llama.context_length"] || null,
      capabilities: d.capabilities || [],
      parameters: d.parameters || "",
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Filter the bundled catalog, marking what's already installed. */
function search({ query = "", tag = "", installedNames = [] }) {
  const q = query.trim().toLowerCase();
  return CATALOG
    .filter((m) => !tag || m.tags.includes(tag))
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.family.toLowerCase().includes(q) || m.blurb.toLowerCase().includes(q) || m.tags.some((t) => t.includes(q)))
    .map((m) => ({ ...m, installed: installedNames.some((n) => n === m.name || n.split(":")[0] === m.name.split(":")[0]) }));
}

const activePulls = () => [...pulls.keys()];

module.exports = { CATALOG, installed, pull, cancel, remove, show, search, tagsFor, activePulls, setLogger };
