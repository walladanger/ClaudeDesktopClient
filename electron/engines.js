/**
 * Engine manager.
 *
 * Inference engines are third-party programs. We don't bundle or vendor them —
 * we fetch the official release on the user's behalf, put it where they chose,
 * and run it headless when needed. Anything we can't automate gets a written
 * setup guide in its place rather than a dead button.
 *
 * llama.cpp is the important one: a single standalone binary that serves any
 * GGUF over an OpenAI-compatible API, with no installer. That's what turns a
 * folder of HuggingFace downloads into usable local inference.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

const running = new Map();   // engineId -> { child, port, model, startedAt }

/* ------------------------------ registry -------------------------------- */

const ENGINES = {
  llamacpp: {
    id: "llamacpp",
    label: "llama.cpp server",
    blurb: "Standalone binary that serves any GGUF over an OpenAI-compatible API. No installer, no account, runs from a folder.",
    protocol: "openai",
    defaultPort: 8080,
    managed: true,               // we download and run it ourselves
    repo: "ggml-org/llama.cpp",
    binary: process.platform === "win32" ? "llama-server.exe" : "llama-server",
    needsModelFile: true,        // must be pointed at a .gguf
    healthPath: "/health",
    docs: "https://github.com/ggml-org/llama.cpp",
    // Release assets are named by platform and accelerator.
    assetMatch: {
      win32: [/^llama-.*-bin-win-cuda-.*x64\.zip$/i, /^llama-.*-bin-win-vulkan-x64\.zip$/i, /^llama-.*-bin-win-cpu-x64\.zip$/i, /^llama-.*-bin-win-avx2-x64\.zip$/i],
      darwin: [/^llama-.*-bin-macos-arm64\.zip$/i, /^llama-.*-bin-macos-x64\.zip$/i],
      linux: [/^llama-.*-bin-ubuntu-x64\.zip$/i],
    },
  },

  ollama: {
    id: "ollama",
    label: "Ollama",
    blurb: "Model manager and server with its own registry. Easiest way to pull and run popular models.",
    protocol: "ollama",
    defaultPort: 11434,
    managed: true,
    installer: "package-manager",   // handled by electron/ollama.js
    healthPath: "/api/tags",
    docs: "https://ollama.com/download",
    manualSteps: [
      "Download the installer from ollama.com/download",
      "Run it and accept the defaults",
      "Return here and press Re-check",
    ],
  },

  lmstudio: {
    id: "lmstudio",
    label: "LM Studio",
    blurb: "Desktop app with a headless server mode. Good GPU offload controls and a wide model browser.",
    protocol: "openai",
    defaultPort: 1234,
    managed: false,               // GUI installer, no unattended path
    cli: "lms",
    healthPath: "/v1/models",
    docs: "https://lmstudio.ai/docs/cli",
    manualSteps: [
      "Install LM Studio from lmstudio.ai",
      "Open it once, then run `lms bootstrap` in a terminal to install the CLI",
      "Start the headless server with `lms server start`",
      "Load a model with `lms load <model>`",
      "Return here and press Re-check — the port defaults to 1234",
    ],
  },

  lemonade: {
    id: "lemonade",
    label: "Lemonade",
    blurb: "AMD's local server with NPU and iGPU acceleration on Ryzen AI hardware.",
    protocol: "openai",
    defaultPort: 8000,
    managed: false,
    healthPath: "/api/v1/health",
    docs: "https://lemonade-server.ai",
    manualSteps: [
      "Install from lemonade-server.ai (Windows installer, or `pip install lemonade-sdk`)",
      "Run `lemonade-server serve` to start it headless",
      "Return here and press Re-check — the port defaults to 8000",
    ],
  },
};

/* ------------------------------ paths ----------------------------------- */

let rootDir = null;
function init(dir) {
  rootDir = path.join(dir, "engines");
  try { fs.mkdirSync(rootDir, { recursive: true }); } catch { /* ignore */ }
  return rootDir;
}
const dir = () => rootDir;
const engineDir = (id) => path.join(rootDir, id);

/** Find an engine's executable inside its install folder. */
function findBinary(id) {
  const cfg = ENGINES[id];
  if (!cfg?.binary || !rootDir) return null;
  const base = engineDir(id);
  if (!fs.existsSync(base)) return null;

  const stack = [base];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.name.toLowerCase() === cfg.binary.toLowerCase()) return p;
    }
  }
  return null;
}

/* ---------------------------- release lookup ---------------------------- */

/**
 * Pick the best release asset for this platform.
 * Ordered by preference: CUDA, then Vulkan, then CPU — first match wins.
 */
function pickAsset(assets, platform = process.platform, cfg = ENGINES.llamacpp) {
  const patterns = cfg.assetMatch?.[platform] || [];
  for (const re of patterns) {
    const hit = assets.find((a) => re.test(a.name));
    if (hit) return hit;
  }
  return null;
}

async function latestRelease(repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "claude-desktop-client" },
  });
  if (!res.ok) throw new Error(`GitHub returned ${res.status} looking up ${repo} releases`);
  return res.json();
}

/* ------------------------------ install --------------------------------- */

/**
 * Download and unpack a managed engine. Reports progress in bytes so a long
 * download doesn't look like a hang.
 */
async function install(id, { onProgress } = {}) {
  const cfg = ENGINES[id];
  if (!cfg) return { ok: false, error: `Unknown engine: ${id}` };
  if (!cfg.managed || !cfg.repo) {
    return { ok: false, error: `${cfg.label} has no unattended installer.`, manual: cfg.manualSteps, docs: cfg.docs };
  }
  if (!rootDir) return { ok: false, error: "Engine directory not initialised." };

  try {
    onProgress?.({ phase: "lookup", message: "Finding the latest release…" });
    const release = await latestRelease(cfg.repo);
    const asset = pickAsset(release.assets || [], process.platform, cfg);
    if (!asset) {
      return { ok: false, error: `No ${process.platform} build in release ${release.tag_name}.`, manual: cfg.manualSteps, docs: cfg.docs };
    }

    log.info("engine.installStart", { id, tag: release.tag_name, asset: asset.name, bytes: asset.size });
    onProgress?.({ phase: "download", message: `Downloading ${asset.name}`, totalBytes: asset.size, completedBytes: 0 });

    const res = await fetch(asset.browser_download_url, { headers: { "User-Agent": "claude-desktop-client" } });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);

    const target = engineDir(id);
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    const zipPath = path.join(target, asset.name);

    const reader = res.body.getReader();
    const chunks = [];
    let done_ = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      done_ += value.length;
      onProgress?.({ phase: "download", totalBytes: asset.size, completedBytes: done_,
        percent: asset.size ? Math.round((done_ / asset.size) * 100) : null });
    }
    fs.writeFileSync(zipPath, Buffer.concat(chunks));

    onProgress?.({ phase: "extract", message: "Extracting…" });
    await unzip(zipPath, target);
    try { fs.unlinkSync(zipPath); } catch { /* keep going */ }

    const binary = findBinary(id);
    if (!binary) throw new Error("Extracted, but the server binary wasn't found in the archive.");
    if (process.platform !== "win32") { try { fs.chmodSync(binary, 0o755); } catch { /* ignore */ } }

    log.info("engine.installDone", { id, binary, tag: release.tag_name });
    onProgress?.({ phase: "done", message: "Installed", binary });
    return { ok: true, binary, version: release.tag_name };
  } catch (e) {
    log.error("engine.installFailed", { id, error: e.message });
    return { ok: false, error: e.message, manual: cfg.manualSteps, docs: cfg.docs };
  }
}

/** Unpack a zip using whatever the platform provides — no extra dependency. */
function unzip(zipPath, destDir) {
  return new Promise((resolve, reject) => {
    const cmd = process.platform === "win32"
      ? ["powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath "${zipPath}" -DestinationPath "${destDir}" -Force`]]
      : ["unzip", ["-o", "-q", zipPath, "-d", destDir]];
    execFile(cmd[0], cmd[1], { timeout: 180000 }, (err) => (err ? reject(new Error(`Extract failed: ${err.message}`)) : resolve()));
  });
}

/* ------------------------------- runtime -------------------------------- */

/**
 * Every llama-server option we expose, in one place.
 *
 * The UI renders from this spec and buildArgs() consumes it, so a control can
 * never exist without passing its flag, and a flag can never be passed without
 * a control to set it. Adding an option means one entry here.
 *
 *   kind: "text" | "number" | "bool" | "select"
 *   flag: the llama-server argument
 *   bare: true for boolean flags that take no value
 */
const LLAMA_OPTIONS = [
  /* ---- model ---- */
  { id: "modelPath", flag: "-m", kind: "path", group: "Model", label: "Model file",
    hint: "The .gguf to serve.", required: true },
  { id: "alias", flag: "-a", kind: "text", group: "Model", label: "Served name",
    hint: "What the model is called over the API. Defaults to the filename." },
  { id: "contextLength", flag: "-c", kind: "number", group: "Model", label: "Context size",
    hint: "Tokens of context. 0 uses the model's trained maximum.", placeholder: "4096" },
  { id: "chatTemplate", flag: "--chat-template", kind: "text", group: "Model", label: "Chat template",
    hint: "Override the built-in template, e.g. chatml, llama3, gemma." },
  { id: "mmproj", flag: "--mmproj", kind: "path", group: "Model", label: "Vision projector",
    hint: "mmproj .gguf for multimodal models. Enables image input." },
  { id: "lora", flag: "--lora", kind: "path", group: "Model", label: "LoRA adapter",
    hint: "Apply a LoRA on top of the base model." },

  /* ---- hardware ---- */
  { id: "gpuLayers", flag: "-ngl", kind: "number", group: "Hardware", label: "GPU layers",
    hint: "Layers to offload. 0 is CPU only; 99 pushes everything onto the GPU.", placeholder: "auto" },
  { id: "mainGpu", flag: "--main-gpu", kind: "number", group: "Hardware", label: "Main GPU",
    hint: "Which device to prefer when you have several.", placeholder: "0" },
  { id: "splitMode", flag: "--split-mode", kind: "select", group: "Hardware", label: "Multi-GPU split",
    options: ["", "none", "layer", "row"], hint: "How to divide the model across GPUs." },
  { id: "tensorSplit", flag: "--tensor-split", kind: "text", group: "Hardware", label: "Tensor split",
    hint: "Proportion per GPU, e.g. 3,1 to give the first card three quarters." },
  { id: "cpuMoe", flag: "--n-cpu-moe", kind: "number", group: "Hardware", label: "MoE layers on CPU",
    hint: "Keep this many mixture-of-experts layers in system RAM to save VRAM." },
  { id: "noKvOffload", flag: "--no-kv-offload", kind: "bool", bare: true, group: "Hardware",
    label: "Keep KV cache on CPU", hint: "Frees VRAM at the cost of speed." },

  /* ---- memory ---- */
  { id: "mlock", flag: "--mlock", kind: "bool", bare: true, group: "Memory", label: "Lock in RAM",
    hint: "Stop the OS swapping the model out. Needs enough free memory." },
  { id: "noMmap", flag: "--no-mmap", kind: "bool", bare: true, group: "Memory", label: "Disable mmap",
    hint: "Loads slower but can help on network drives or with mlock." },
  { id: "cacheTypeK", flag: "-ctk", kind: "select", group: "Memory", label: "K cache type",
    options: ["", "f32", "f16", "q8_0", "q5_1", "q5_0", "q4_1", "q4_0"],
    hint: "Quantising the KV cache saves VRAM on long contexts." },
  { id: "cacheTypeV", flag: "-ctv", kind: "select", group: "Memory", label: "V cache type",
    options: ["", "f32", "f16", "q8_0", "q5_1", "q5_0", "q4_1", "q4_0"],
    hint: "Usually matched to the K cache type." },

  /* ---- performance ---- */
  { id: "threads", flag: "-t", kind: "number", group: "Performance", label: "Threads",
    hint: "Generation threads. Physical cores is a good starting point.", placeholder: "auto" },
  { id: "threadsBatch", flag: "-tb", kind: "number", group: "Performance", label: "Batch threads",
    hint: "Threads for prompt processing. Often higher than generation threads." },
  { id: "batchSize", flag: "-b", kind: "number", group: "Performance", label: "Batch size",
    hint: "Logical batch for prompt processing.", placeholder: "2048" },
  { id: "ubatchSize", flag: "-ub", kind: "number", group: "Performance", label: "Micro-batch",
    hint: "Physical batch. Lower it if you run out of VRAM.", placeholder: "512" },
  { id: "parallel", flag: "-np", kind: "number", group: "Performance", label: "Parallel slots",
    hint: "Concurrent requests. Each slot gets its own slice of the context.", placeholder: "1" },
  { id: "flashAttention", flag: "-fa", kind: "bool", bare: true, group: "Performance",
    label: "Flash attention", hint: "Faster and lighter on memory where supported." },
  { id: "noContBatching", flag: "--no-cont-batching", kind: "bool", bare: true, group: "Performance",
    label: "Disable continuous batching", hint: "Only worth turning off for debugging." },

  /* ---- sampling defaults ---- */
  { id: "temp", flag: "--temp", kind: "number", step: 0.05, group: "Sampling", label: "Temperature",
    hint: "Default when a request doesn't specify one.", placeholder: "0.8" },
  { id: "topK", flag: "--top-k", kind: "number", group: "Sampling", label: "Top-K", placeholder: "40" },
  { id: "topP", flag: "--top-p", kind: "number", step: 0.01, group: "Sampling", label: "Top-P", placeholder: "0.95" },
  { id: "minP", flag: "--min-p", kind: "number", step: 0.01, group: "Sampling", label: "Min-P", placeholder: "0.05" },
  { id: "repeatPenalty", flag: "--repeat-penalty", kind: "number", step: 0.05, group: "Sampling",
    label: "Repeat penalty", placeholder: "1.1" },
  { id: "seed", flag: "--seed", kind: "number", group: "Sampling", label: "Seed",
    hint: "Fix for reproducible output. -1 is random." },

  /* ---- context extension ---- */
  { id: "ropeScaling", flag: "--rope-scaling", kind: "select", group: "Context extension",
    label: "RoPE scaling", options: ["", "none", "linear", "yarn"],
    hint: "Stretch the context beyond what the model was trained on." },
  { id: "ropeFreqBase", flag: "--rope-freq-base", kind: "number", group: "Context extension",
    label: "RoPE frequency base" },
  { id: "ropeFreqScale", flag: "--rope-freq-scale", kind: "number", step: 0.05, group: "Context extension",
    label: "RoPE frequency scale" },

  /* ---- server ---- */
  { id: "port", flag: "--port", kind: "number", group: "Server", label: "Port", placeholder: "8080" },
  { id: "host", flag: "--host", kind: "text", group: "Server", label: "Bind address",
    hint: "Leave as 127.0.0.1 unless you deliberately want it on the network." },
  { id: "apiKey", flag: "--api-key", kind: "password", group: "Server", label: "API key",
    hint: "Require this key from clients." },
  { id: "timeout", flag: "-to", kind: "number", group: "Server", label: "Request timeout (s)", placeholder: "600" },
  { id: "embedding", flag: "--embedding", kind: "bool", bare: true, group: "Server",
    label: "Embeddings endpoint", hint: "Serve /v1/embeddings. Some models are embedding-only." },
  { id: "reranking", flag: "--reranking", kind: "bool", bare: true, group: "Server", label: "Reranking endpoint" },
  { id: "metrics", flag: "--metrics", kind: "bool", bare: true, group: "Server",
    label: "Prometheus metrics", hint: "Exposes /metrics for monitoring." },
  { id: "slots", flag: "--slots", kind: "bool", bare: true, group: "Server",
    label: "Expose slots endpoint", hint: "Shows per-slot state at /slots." },
  { id: "verbose", flag: "-v", kind: "bool", bare: true, group: "Server", label: "Verbose logging" },
];

const LLAMA_GROUPS = [...new Set(LLAMA_OPTIONS.map((o) => o.group))];

/**
 * Command line for a managed engine. Pure, so it can be tested without
 * touching a filesystem or spawning anything.
 */
function buildArgs(id, opts = {}) {
  if (id !== "llamacpp") return [];
  const args = [];

  for (const spec of LLAMA_OPTIONS) {
    const raw = opts[spec.id];
    if (raw === undefined || raw === null || raw === "") continue;

    if (spec.kind === "bool" || spec.bare) {
      if (raw === true || raw === "true") args.push(spec.flag);
      continue;
    }
    args.push(spec.flag, String(raw));
  }

  // Sensible floors so a bare start still works.
  if (!args.includes("--port")) args.push("--port", String(opts.port || ENGINES.llamacpp.defaultPort));
  if (!args.includes("--host")) args.push("--host", "127.0.0.1");

  if (opts.extraArgs) args.push(...String(opts.extraArgs).split(/\s+/).filter(Boolean));
  return args;
}

async function probe(url, timeout = 1200) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

async function start(id, opts = {}) {
  const cfg = ENGINES[id];
  if (!cfg) return { ok: false, error: `Unknown engine: ${id}` };
  if (running.has(id)) return { ok: true, already: true, port: running.get(id).port };

  const port = opts.port || cfg.defaultPort;
  const base = `http://127.0.0.1:${port}`;
  if (await probe(base + cfg.healthPath)) return { ok: true, already: true, external: true, port };

  if (!cfg.managed) {
    return { ok: false, error: `${cfg.label} has to be started outside this app.`, manual: cfg.manualSteps, docs: cfg.docs };
  }

  const binary = findBinary(id);
  if (!binary) return { ok: false, error: `${cfg.label} isn't installed yet.` };
  if (cfg.needsModelFile && !opts.modelPath) return { ok: false, error: "Choose a .gguf model file first." };

  const args = buildArgs(id, { ...opts, port });
  log.info("engine.start", { id, binary, args: args.join(" ") });

  let child;
  try {
    child = spawn(binary, args, { windowsHide: true, cwd: path.dirname(binary) });
  } catch (e) {
    return { ok: false, error: `Could not launch: ${e.message}` };
  }

  let stderrTail = "";
  child.stderr?.on("data", (d) => { stderrTail = (stderrTail + d.toString()).slice(-3000); });
  child.on("exit", (code) => {
    log.warn("engine.exited", { id, code });
    running.delete(id);
  });
  running.set(id, { child, port, model: opts.modelPath, startedAt: Date.now() });

  // Loading a large model can take a while — wait generously before failing.
  const deadline = Date.now() + (opts.timeoutMs || 90000);
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 900));
    if (!running.has(id)) {
      return { ok: false, error: `${cfg.label} exited during startup.`, output: stderrTail.slice(-600) };
    }
    if (await probe(base + cfg.healthPath)) {
      log.info("engine.ready", { id, port, ms: Date.now() - running.get(id).startedAt });
      return { ok: true, port, baseUrl: base };
    }
  }

  stop(id);
  return { ok: false, error: `${cfg.label} didn't become ready in time.`, output: stderrTail.slice(-600) };
}

function stop(id) {
  const entry = running.get(id);
  if (!entry) return { ok: true, wasRunning: false };
  try { entry.child.kill(); } catch { /* already gone */ }
  running.delete(id);
  log.info("engine.stopped", { id });
  return { ok: true, wasRunning: true };
}

function stopAll() {
  for (const id of [...running.keys()]) stop(id);
}

async function status(settings = {}) {
  const out = [];
  for (const cfg of Object.values(ENGINES)) {
    const conf = settings.engines?.[cfg.id] || {};
    const port = conf.port || cfg.defaultPort;
    const reachable = await probe(`http://127.0.0.1:${port}${cfg.healthPath}`);
    const managedHere = running.has(cfg.id);
    out.push({
      id: cfg.id,
      label: cfg.label,
      blurb: cfg.blurb,
      protocol: cfg.protocol,
      port,
      docs: cfg.docs,
      managed: cfg.managed,
      installed: cfg.managed && cfg.repo ? Boolean(findBinary(cfg.id)) : null,
      running: reachable,
      startedByUs: managedHere,
      model: managedHere ? running.get(cfg.id).model : null,
      needsModelFile: Boolean(cfg.needsModelFile),
      manualSteps: cfg.manualSteps || null,
    });
  }
  return out;
}

module.exports = {
  ENGINES, LLAMA_OPTIONS, LLAMA_GROUPS, init, dir, engineDir, findBinary,
  install, start, stop, stopAll, status, buildArgs, pickAsset, setLogger,
};
