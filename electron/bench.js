/**
 * Benchmark suite.
 *
 * Answers "did this release get slower?" with numbers rather than impressions.
 * Every benchmark is defined once, in BENCHMARKS below, and the runner derives
 * everything else — the panel's list, the CLI's list, the result schema — from
 * that array, so a benchmark can never exist in one place and not the other.
 *
 * Deliberate constraints, all learned from the rest of this codebase:
 *
 * - Zero npm runtime dependencies, like every other module in electron/. The
 *   only requires are Node built-ins and sibling files.
 * - Nothing here requires "electron", so `node bench-runner.js` works with no
 *   Electron process at all — the same property that lets test-*.js run.
 * - An external tool that isn't installed is a SKIP with a stated reason, never
 *   a zero and never a failure. A fabricated number is worse than no number.
 * - Statistics are median and p95, not mean. One GC pause or one nvidia-smi
 *   spawn will wreck a mean and leave a median untouched, and the median is
 *   what actually describes the common case.
 *
 * Result schema is shaped after Phoronix Test Suite's — suite / profile / run /
 * value — so runs stay diffable against each other and stay legible to anyone
 * who has read a PTS result file before.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile, spawn } = require("child_process");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let dir = null;
function init(userDataPath) {
  dir = path.join(userDataPath, "bench");
  try { fs.mkdirSync(path.join(dir, "runs"), { recursive: true }); } catch { /* ignore */ }
  return dir;
}

/* ------------------------------- helpers -------------------------------- */

const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms, float

/**
 * Time a batch and report the per-operation cost.
 *
 * Anything that completes in well under a millisecond cannot be timed one call
 * at a time: a single GC pause or a scheduler slice is larger than the thing
 * being measured, so the samples scatter by tens of percent no matter how many
 * of them are taken. Calibration showed exactly this - three benchmarks sitting
 * between 0.1ms and 1.4ms, all reporting 15-27% coefficient of variation, and
 * all of them unchanged by raising the iteration count.
 *
 * Timing `ops` calls together and dividing spreads that noise across the batch
 * instead of letting it land on one reading. The number reported is still "cost
 * of one call"; it is just no longer measured by a stopwatch too coarse to see
 * it.
 */
async function perOp(ops, fn) {
  const t0 = now();
  for (let i = 0; i < ops; i++) await fn();
  return (now() - t0) / ops;
}

/** Median and p95 over a copy — sorting in place would corrupt the raw values. */
function stats(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return { median: null, p95: null, min: null, max: null, stddev: null };
  const at = (q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const variance = v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length;
  return {
    median: Number(at(0.5).toFixed(4)),
    p95: Number(at(0.95).toFixed(4)),
    min: Number(v[0].toFixed(4)),
    max: Number(v[v.length - 1].toFixed(4)),
    stddev: Number(Math.sqrt(variance).toFixed(4)),
  };
}

/**
 * fetch with a deadline. Node's fetch has no timeout of its own, so a
 * benchmark pointed at a hung llama-server would otherwise hang the whole run
 * rather than reporting one slow result.
 */
async function timedFetch(url, opts = {}, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function reachable(url, timeoutMs = 1200) {
  try {
    const r = await timedFetch(url, {}, timeoutMs);
    return r.ok;
  } catch {
    return false;
  }
}

/** Locate an executable without assuming a shell. Resolves to a path or null. */
function which(cmd) {
  return new Promise((resolve) => {
    const finder = process.platform === "win32" ? "where" : "which";
    execFile(finder, [cmd], { timeout: 4000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const first = String(stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
      resolve(first || null);
    });
  });
}

const ollamaBase = (ctx) => (ctx.endpoints?.ollama || "http://localhost:11434").replace(/\/$/, "");
const llamaBase = (ctx) => (ctx.endpoints?.llamacpp || "http://127.0.0.1:8080").replace(/\/$/, "");

/**
 * Prompts, at two context lengths.
 *
 * Decode rate is a function of how much context the model is attending over,
 * and a benchmark that only ever measures a near-empty context says nothing
 * about the case the app actually spends its time in - a conversation several
 * thousand tokens deep. Measuring both, and reading the gap, is the point.
 *
 * Length is targeted in tokens but built from characters, because tokenising
 * properly would mean shipping a tokeniser per model. Four characters per
 * token is the usual English approximation; it is close enough to land in the
 * right order of magnitude, and the exact figure does not matter as long as it
 * is the SAME every run, which it is.
 */
const SHORT_PROMPT = "Write a single paragraph explaining what a benchmark measures.";
const LONG_CONTEXT_TOKENS = 4096;

const FILLER =
  "A benchmark is a measurement taken under controlled conditions so that two " +
  "runs can be compared to each other. The conditions matter more than the " +
  "absolute number: the same scene, the same prompt, the same machine state. ";

function makePrompt(targetTokens) {
  if (!targetTokens) return SHORT_PROMPT;
  const targetChars = targetTokens * 4;
  const body = FILLER.repeat(Math.ceil(targetChars / FILLER.length)).slice(0, targetChars);
  return `${body}\n\nSummarise the passage above in one sentence.`;
}

const MAX_TOKENS = 128;

/* ------------------------------- Blender -------------------------------- */

/**
 * A scene built in-process rather than downloaded.
 *
 * PTS ships .blend files and fetches them on first run. That is a network
 * dependency, a licence question and ~100 MB, for a scene whose only job is to
 * take a predictable amount of time to render. Generating a subdivided Suzanne
 * under one sun lamp gives the same property, is byte-identical on every
 * machine, and needs nothing but Blender itself.
 *
 * Fixed at 480x270 and a low sample count on purpose: this measures relative
 * render throughput between runs of THIS app, not absolute Blender performance
 * against a public leaderboard.
 */
const BLENDER_SAMPLES = 24;

function blenderScript({ device, outPath }) {
  const gpu = device === "GPU";
  return [
    "import bpy, time",
    "bpy.ops.wm.read_factory_settings(use_empty=True)",
    "bpy.ops.mesh.primitive_monkey_add(location=(0,0,0))",
    "bpy.ops.object.modifier_add(type='SUBSURF')",
    "bpy.context.object.modifiers[0].render_levels = 2",
    "bpy.ops.object.light_add(type='SUN', location=(4,4,6))",
    "bpy.ops.object.camera_add(location=(0,-5,1.6), rotation=(1.35,0,0))",
    "s = bpy.context.scene",
    "s.camera = bpy.context.object",
    "s.render.engine = 'CYCLES'",
    `s.cycles.samples = ${BLENDER_SAMPLES}`,
    "s.render.resolution_x = 480",
    "s.render.resolution_y = 270",
    "s.render.image_settings.file_format = 'PNG'",
    `s.render.filepath = r"${outPath}"`,
    ...(gpu
      ? [
          "p = bpy.context.preferences.addons['cycles'].preferences",
          "picked = None",
          "for backend in ('OPTIX','CUDA','HIP','METAL','ONEAPI'):",
          "    try:",
          "        p.compute_device_type = backend",
          "        p.get_devices()",
          "        if any(d.type != 'CPU' for d in p.devices):",
          "            picked = backend",
          "            break",
          "    except Exception:",
          "        pass",
          "if picked is None:",
          "    print('BENCH_SKIP=no Cycles compute device available')",
          "    raise SystemExit(0)",
          "for d in p.devices:",
          "    d.use = (d.type != 'CPU')",
          "s.cycles.device = 'GPU'",
        ]
      : ["s.cycles.device = 'CPU'"]),
    "t = time.time()",
    "bpy.ops.render.render(write_still=True)",
    "print('BENCH_SECONDS=%.4f' % (time.time() - t))",
  ].join("\n");
}

/**
 * Blender writes progress to stdout and warnings to stderr, so the timing is
 * parsed out of a marker line the script prints itself rather than from wall
 * clock — wall clock would include Blender's own startup, which is not what
 * "render time" means to anyone.
 */
function runBlender(binary, device, timeoutMs = 600000) {
  const outPath = path.join(os.tmpdir(), `cdc-bench-blender-${process.pid}-`);
  const script = blenderScript({ device, outPath });
  return new Promise((resolve) => {
    const child = spawn(binary, ["-b", "--factory-startup", "--python-expr", script], { windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.stderr.on("data", (d) => { err = (err + d.toString()).slice(-2000); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, reason: e.message }); });
    child.on("close", () => {
      clearTimeout(timer);
      const skip = out.match(/BENCH_SKIP=(.+)/);
      if (skip) return resolve({ ok: false, reason: skip[1].trim() });
      const m = out.match(/BENCH_SECONDS=([\d.]+)/);
      if (!m) return resolve({ ok: false, reason: `Blender produced no timing. ${err.slice(-200) || "No stderr."}` });
      resolve({ ok: true, seconds: Number(m[1]) });
    });
  });
}

/* ------------------------------ inference ------------------------------- */

/**
 * Ollama reports its own timings in nanoseconds — eval_count over
 * eval_duration is the decode rate the engine actually achieved, excluding
 * model load and HTTP overhead. Preferring that over wall clock is the
 * difference between measuring the model and measuring the network.
 */
async function ollamaGenerate(ctx, model, contextTokens = 0) {
  const t0 = now();
  const r = await timedFetch(`${ollamaBase(ctx)}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [{ role: "user", content: makePrompt(contextTokens) }],
      // num_ctx has to be raised explicitly or Ollama silently truncates the
      // long prompt to its default window, and the "long context" benchmark
      // quietly becomes a second copy of the short one.
      options: {
        num_predict: MAX_TOKENS,
        temperature: 0,
        ...(contextTokens ? { num_ctx: Math.max(8192, contextTokens + 1024) } : {}),
      },
    }),
  }, 300000);
  if (!r.ok) throw new Error(`Ollama returned ${r.status}`);
  const j = await r.json();
  const wallMs = now() - t0;
  const tokens = j.eval_count || 0;
  return {
    decodeTps: j.eval_duration ? tokens / (j.eval_duration / 1e9) : null,
    promptTps: j.prompt_eval_duration ? j.prompt_eval_count / (j.prompt_eval_duration / 1e9) : null,
    promptTokens: j.prompt_eval_count || 0,
    loadMs: j.load_duration ? j.load_duration / 1e6 : null,
    // The same generation measured two ways. The engine figure is what the
    // model did; the wall figure is what the app got. Their difference is the
    // app's own cost, which is the only one this codebase can fix.
    wallTps: wallMs ? tokens / (wallMs / 1000) : null,
    tokens,
  };
}

/** Time to first token, which needs a stream — a whole response cannot show it. */
async function streamTtft(url, body, headers = {}) {
  const t0 = now();
  const r = await timedFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  }, 180000);
  if (!r.ok || !r.body) throw new Error(`Stream failed with ${r.status}`);
  const reader = r.body.getReader();
  let ttft = null;
  try {
    // The first chunk that carries any content is first-token; keep draining
    // afterwards so the server is not left with a half-read response.
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (ttft === null && value && value.length) {
        const text = Buffer.from(value).toString("utf8");
        if (/"content"\s*:\s*"[^"]/.test(text) || /"response"\s*:\s*"[^"]/.test(text)) ttft = now() - t0;
      }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  if (ttft === null) throw new Error("Stream produced no content chunk");
  return ttft;
}

/**
 * llama-server attaches a `timings` block to OpenAI-shaped responses. When it
 * is absent (an older build, or a different OpenAI-compatible server behind the
 * same endpoint) fall back to wall clock over reported completion tokens, and
 * say which was used so a reader knows how much overhead is baked in.
 */
async function openaiCompletion(base, model, contextTokens = 0) {
  const t0 = now();
  const r = await timedFetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: model || "local",
      stream: false,
      max_tokens: MAX_TOKENS,
      temperature: 0,
      messages: [{ role: "user", content: makePrompt(contextTokens) }],
    }),
  }, 300000);
  if (!r.ok) throw new Error(`Server returned ${r.status}`);
  const j = await r.json();
  const wallMs = now() - t0;
  const tokens = j.usage?.completion_tokens || 0;
  const wallTps = tokens && wallMs ? tokens / (wallMs / 1000) : null;
  if (j.timings?.predicted_per_second) {
    return {
      decodeTps: j.timings.predicted_per_second,
      promptTps: j.timings.prompt_per_second || null,
      promptTokens: j.usage?.prompt_tokens || 0,
      wallTps, tokens, source: "server timings",
    };
  }
  // No timings block means decode and wall clock are the same measurement, so
  // the overhead benchmark has nothing to compare and must say so rather than
  // reporting a confident 0%.
  return {
    decodeTps: wallTps, promptTps: null,
    promptTokens: j.usage?.prompt_tokens || 0,
    wallTps, tokens, source: "wall clock",
  };
}

/** First reachable local engine, so the end-to-end test follows the real setup. */
async function pickLocalEngine(ctx) {
  if (await reachable(`${llamaBase(ctx)}/health`)) {
    return { kind: "llamacpp", base: llamaBase(ctx), model: ctx.llamacppModel || "local" };
  }
  if (await reachable(`${ollamaBase(ctx)}/api/tags`)) {
    const model = await firstOllamaModel(ctx);
    if (model) return { kind: "ollama", base: ollamaBase(ctx), model };
  }
  return null;
}

async function firstOllamaModel(ctx) {
  if (ctx.ollamaModel) return ctx.ollamaModel;
  try {
    const r = await timedFetch(`${ollamaBase(ctx)}/api/tags`, {}, 4000);
    if (!r.ok) return null;
    const j = await r.json();
    // Smallest model first: a benchmark that quietly pulls a 70B into VRAM is
    // not a benchmark, it is an outage.
    const sorted = (j.models || []).slice().sort((a, b) => (a.size || 0) - (b.size || 0));
    return sorted[0]?.name || null;
  } catch {
    return null;
  }
}

/* ------------------------------ definitions ----------------------------- */

/**
 * The suite.
 *
 * `side` says who can run a benchmark. IPC round-trip and frame rate are
 * meaningless in the main process — there is no renderer to talk to and no
 * compositor to paint — so those two are marked "renderer" and executed by the
 * Benchmarks panel, which then hands its numbers back to be saved into the
 * same run. Everything else runs here.
 *
 * `check` decides SKIP versus RUN before any timing happens, so a missing
 * Blender costs one `where blender` and not a failed render.
 */
const BENCHMARKS = [
  {
    id: "app.settingsRead",
    name: "Settings read",
    group: "App",
    unit: "ms",
    higherIsBetter: false,
    iterations: 12,
    blurb: "Parse settings.json from disk, averaged over a batch. Runs on every window open.",
    side: "main",
    check: (ctx) => (ctx.settingsPath && fs.existsSync(ctx.settingsPath)
      ? { ok: true }
      : { ok: false, reason: "No settings.json yet — run the app once." }),
    run: (ctx) => perOp(100, () => { JSON.parse(fs.readFileSync(ctx.settingsPath, "utf8")); }),
  },
  {
    id: "app.usageSummary",
    name: "Usage summary",
    group: "App",
    unit: "ms",
    higherIsBetter: false,
    iterations: 12,
    blurb: "Aggregate 30 days of usage JSONL, averaged over a batch. Behind the Usage panel's 15s poll.",
    side: "main",
    check: () => (telemetryModule() ? { ok: true } : { ok: false, reason: "telemetry module unavailable" }),
    run: () => perOp(50, () => { telemetryModule().summary(30); }),
  },
  {
    id: "app.metricsSample",
    name: "Metrics sample",
    group: "App",
    unit: "ms",
    higherIsBetter: false,
    // The noisiest of the three: 19.5% CV at 12 iterations, 27.4% at 40, so
    // raising the count was clearly not the answer. The GPU half sits behind a
    // 1.5s cache, and at ~0.13ms per call a cache hit is smaller than the
    // scheduler slice used to time it. Batching is what fixed it.
    iterations: 12,
    blurb: "One CPU/memory/GPU reading on the cached path, averaged over a batch — what the Performance panel's 2s poll actually costs. The nvidia-smi spawn behind a cache miss lands in p95, not the median.",
    side: "main",
    check: () => (metricsModule() ? { ok: true } : { ok: false, reason: "metrics module unavailable" }),
    run: () => perOp(200, () => metricsModule().sample()),
  },
  {
    id: "ipc.roundtrip",
    name: "IPC round-trip",
    group: "App",
    unit: "µs",
    higherIsBetter: false,
    iterations: 200,
    blurb: "Renderer to main and back. Every api.* call pays this.",
    side: "renderer",
  },
  {
    id: "render.frameRate",
    name: "Frame rate",
    group: "App",
    unit: "fps",
    higherIsBetter: true,
    iterations: 3,
    blurb: "Frames the renderer paints per second while animating.",
    side: "renderer",
  },

  {
    id: "system.cpuHash",
    name: "CPU hashing",
    group: "System",
    unit: "MB/s",
    higherIsBetter: true,
    iterations: 5,
    blurb: "SHA-256 over 64 MB. A single-core throughput number with no external tool.",
    side: "main",
    check: () => ({ ok: true }),
    run: async () => {
      const buf = crypto.randomBytes(64 * 1024 * 1024);
      const t0 = now();
      crypto.createHash("sha256").update(buf).digest();
      return 64 / ((now() - t0) / 1000);
    },
  },
  {
    id: "system.diskWrite",
    name: "Disk write",
    group: "System",
    unit: "MB/s",
    higherIsBetter: true,
    // 64 MB calibrated at 27.7% CV — far too noisy to detect anything. An SSD
    // absorbs a write that size into its own cache, so the figure was really
    // reporting the drive's cache state at that instant. 256 MB is past what
    // the cache will swallow whole, which is what makes the number repeat.
    iterations: 7,
    blurb: "256 MB written and flushed. fsync included, or it would only measure the page cache; large enough to exceed the drive's own write cache, or it would only measure that.",
    side: "main",
    check: () => ({ ok: true }),
    run: async () => {
      const MB = 256;
      const buf = Buffer.alloc(MB * 1024 * 1024, 7);
      const file = path.join(os.tmpdir(), `cdc-bench-write-${process.pid}.bin`);
      const t0 = now();
      const fd = fs.openSync(file, "w");
      try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      const mbps = MB / ((now() - t0) / 1000);
      try { fs.unlinkSync(file); } catch { /* ignore */ }
      return mbps;
    },
  },
  {
    id: "blender.cpu",
    name: "Blender — Cycles CPU",
    group: "System",
    unit: "s",
    higherIsBetter: false,
    iterations: 1,
    // A single render yields no scatter to derive a floor from, so this one is
    // stated. Renders vary by a few percent with thermal state alone.
    noiseFloor: 6,
    blurb: `Renders a generated ${BLENDER_SAMPLES}-sample scene at 480x270 on the CPU.`,
    side: "main",
    check: async (ctx) => {
      const bin = await blenderBinary(ctx);
      return bin ? { ok: true } : { ok: false, reason: "Blender is not on PATH." };
    },
    run: async (ctx) => {
      const res = await runBlender(await blenderBinary(ctx), "CPU");
      if (!res.ok) throw new Error(res.reason);
      return res.seconds;
    },
  },
  {
    id: "blender.gpu",
    name: "Blender — Cycles GPU",
    group: "System",
    unit: "s",
    higherIsBetter: false,
    iterations: 1,
    noiseFloor: 6,
    blurb: "The same scene on the first available OPTIX/CUDA/HIP/METAL device.",
    side: "main",
    check: async (ctx) => {
      const bin = await blenderBinary(ctx);
      return bin ? { ok: true } : { ok: false, reason: "Blender is not on PATH." };
    },
    run: async (ctx) => {
      const res = await runBlender(await blenderBinary(ctx), "GPU");
      if (!res.ok) throw new Error(res.reason);
      return res.seconds;
    },
  },

  {
    id: "ollama.decode",
    name: "Ollama — decode",
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: "Generation rate from Ollama's own eval timings, so model load and HTTP are excluded.",
    side: "main",
    check: async (ctx) => {
      if (!(await reachable(`${ollamaBase(ctx)}/api/tags`))) return { ok: false, reason: "Ollama is not running." };
      return (await firstOllamaModel(ctx)) ? { ok: true } : { ok: false, reason: "Ollama has no models pulled." };
    },
    run: async (ctx) => {
      const r = await ollamaGenerate(ctx, await firstOllamaModel(ctx));
      if (!r.decodeTps) throw new Error("Ollama returned no eval timings");
      return r.decodeTps;
    },
  },
  {
    id: "ollama.prompt",
    name: "Ollama — prompt eval",
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: "How fast the prompt is ingested, which is what long-context latency is made of.",
    side: "main",
    check: async (ctx) => {
      if (!(await reachable(`${ollamaBase(ctx)}/api/tags`))) return { ok: false, reason: "Ollama is not running." };
      return (await firstOllamaModel(ctx)) ? { ok: true } : { ok: false, reason: "Ollama has no models pulled." };
    },
    run: async (ctx) => {
      const r = await ollamaGenerate(ctx, await firstOllamaModel(ctx));
      if (!r.promptTps) throw new Error("Ollama returned no prompt timings");
      return r.promptTps;
    },
  },
  {
    id: "ollama.ttft",
    name: "Ollama — time to first token",
    group: "Inference",
    unit: "ms",
    higherIsBetter: false,
    iterations: 3,
    blurb: "Wall clock to the first content chunk. This is the delay a user actually feels.",
    side: "main",
    check: async (ctx) => {
      if (!(await reachable(`${ollamaBase(ctx)}/api/tags`))) return { ok: false, reason: "Ollama is not running." };
      return (await firstOllamaModel(ctx)) ? { ok: true } : { ok: false, reason: "Ollama has no models pulled." };
    },
    run: async (ctx) => streamTtft(`${ollamaBase(ctx)}/api/chat`, {
      model: await firstOllamaModel(ctx),
      stream: true,
      messages: [{ role: "user", content: SHORT_PROMPT }],
      options: { num_predict: MAX_TOKENS, temperature: 0 },
    }),
  },
  {
    id: "ollama.decodeLong",
    name: `Ollama — decode at ${LONG_CONTEXT_TOKENS} ctx`,
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: `Decode rate with roughly ${LONG_CONTEXT_TOKENS} tokens of context — the regime a real conversation lives in, where attention cost actually shows.`,
    side: "main",
    check: async (ctx) => {
      if (!(await reachable(`${ollamaBase(ctx)}/api/tags`))) return { ok: false, reason: "Ollama is not running." };
      return (await firstOllamaModel(ctx)) ? { ok: true } : { ok: false, reason: "Ollama has no models pulled." };
    },
    run: async (ctx) => {
      const r = await ollamaGenerate(ctx, await firstOllamaModel(ctx), LONG_CONTEXT_TOKENS);
      if (!r.decodeTps) throw new Error("Ollama returned no eval timings");
      // A model whose window silently truncated the prompt is not measuring
      // long context at all, and would report a flattering short-context
      // number under a long-context name.
      if (r.promptTokens && r.promptTokens < LONG_CONTEXT_TOKENS * 0.5) {
        throw new Error(`Prompt was truncated to ${r.promptTokens} tokens — the model's context window is too small for this benchmark.`);
      }
      return r.decodeTps;
    },
  },
  {
    id: "llamacpp.decode",
    name: "llama.cpp — decode",
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: "Generation rate from llama-server's timings block, falling back to wall clock.",
    side: "main",
    check: async (ctx) => (await reachable(`${llamaBase(ctx)}/health`)
      ? { ok: true }
      : { ok: false, reason: "llama.cpp server is not running. Start it from Settings → Engines." }),
    run: async (ctx) => {
      const r = await openaiCompletion(llamaBase(ctx), ctx.llamacppModel);
      if (!r.decodeTps) throw new Error("llama.cpp returned no usable timings");
      return r.decodeTps;
    },
  },
  {
    id: "llamacpp.ttft",
    name: "llama.cpp — time to first token",
    group: "Inference",
    unit: "ms",
    higherIsBetter: false,
    iterations: 3,
    blurb: "Wall clock to the first streamed content chunk.",
    side: "main",
    check: async (ctx) => (await reachable(`${llamaBase(ctx)}/health`)
      ? { ok: true }
      : { ok: false, reason: "llama.cpp server is not running." }),
    run: async (ctx) => streamTtft(`${llamaBase(ctx)}/v1/chat/completions`, {
      model: ctx.llamacppModel || "local",
      stream: true,
      max_tokens: MAX_TOKENS,
      temperature: 0,
      messages: [{ role: "user", content: SHORT_PROMPT }],
    }),
  },
  {
    id: "llamacpp.decodeLong",
    name: `llama.cpp — decode at ${LONG_CONTEXT_TOKENS} ctx`,
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: `Decode rate with roughly ${LONG_CONTEXT_TOKENS} tokens of context. Compare against the short-context figure to see what attention is costing.`,
    side: "main",
    check: async (ctx) => (await reachable(`${llamaBase(ctx)}/health`)
      ? { ok: true }
      : { ok: false, reason: "llama.cpp server is not running." }),
    run: async (ctx) => {
      const r = await openaiCompletion(llamaBase(ctx), ctx.llamacppModel, LONG_CONTEXT_TOKENS);
      if (!r.decodeTps) throw new Error("llama.cpp returned no usable timings");
      if (r.promptTokens && r.promptTokens < LONG_CONTEXT_TOKENS * 0.5) {
        throw new Error(`Prompt was truncated to ${r.promptTokens} tokens — start llama-server with a larger -c.`);
      }
      return r.decodeTps;
    },
  },
  {
    id: "inference.overhead",
    name: "App overhead on inference",
    group: "Inference",
    unit: "%",
    higherIsBetter: false,
    iterations: 3,
    noiseFloor: 8,
    blurb: "How much of a generation is spent outside the model — HTTP, JSON and routing. The engine's own timings against wall clock, and the only part of the number this app can fix.",
    side: "main",
    check: async (ctx) => {
      const engine = await pickLocalEngine(ctx);
      if (!engine) return { ok: false, reason: "No local engine reachable — start Ollama or llama.cpp." };
      return { ok: true };
    },
    run: async (ctx) => {
      const engine = await pickLocalEngine(ctx);
      if (!engine) throw new Error("No local engine reachable");
      const r = engine.kind === "ollama"
        ? await ollamaGenerate(ctx, engine.model)
        : await openaiCompletion(engine.base, engine.model);
      if (r.source === "wall clock") {
        throw new Error("This server reports no internal timings, so engine and wall clock are the same measurement.");
      }
      if (!r.decodeTps || !r.wallTps) throw new Error("Engine returned no usable timings");
      // Positive means wall clock was slower than the engine, which is the
      // only direction this can go unless the clocks disagree.
      return Math.max(0, (1 - r.wallTps / r.decodeTps) * 100);
    },
  },
  {
    id: "inference.endToEnd",
    name: "Inference end-to-end",
    group: "Inference",
    unit: "tok/s",
    higherIsBetter: true,
    iterations: 3,
    blurb: "Whichever local engine is actually live, measured on wall clock including HTTP — the number the app itself experiences.",
    side: "main",
    check: async (ctx) => (await pickLocalEngine(ctx)
      ? { ok: true }
      : { ok: false, reason: "No local engine reachable — start Ollama or llama.cpp." }),
    run: async (ctx) => {
      const engine = await pickLocalEngine(ctx);
      if (!engine) throw new Error("No local engine reachable");
      const t0 = now();
      let tokens;
      if (engine.kind === "ollama") {
        const r = await ollamaGenerate(ctx, engine.model);
        tokens = r.tokens;
      } else {
        const r = await openaiCompletion(engine.base, engine.model);
        tokens = r.tokens;
      }
      const seconds = (now() - t0) / 1000;
      if (!tokens) throw new Error("Engine reported no completion tokens");
      return tokens / seconds;
    },
  },
];

/* --------------------------- lazy dependencies -------------------------- */

/**
 * Sibling modules are resolved on first use, not at require time. bench.js is
 * required by the CLI runner as well as by main.js, and a hard require here
 * would make a broken sibling take the benchmark tool down with it — exactly
 * the failure mode that makes a diagnostic tool useless when it is needed.
 */
function lazy(name) {
  let cached;
  let tried = false;
  return () => {
    if (!tried) {
      tried = true;
      try { cached = require(name); } catch (e) { log.warn("bench.moduleUnavailable", { name, error: e.message }); cached = null; }
    }
    return cached;
  };
}
const telemetryModule = lazy("./telemetry");
const metricsModule = lazy("./metrics");

let blenderPath;
async function blenderBinary(ctx) {
  if (ctx.blenderPath) return ctx.blenderPath;
  if (blenderPath !== undefined) return blenderPath;
  blenderPath = (await which("blender")) || null;
  return blenderPath;
}

/* -------------------------------- runner -------------------------------- */

/**
 * Benchmarks that put the whole machine under sustained load.
 *
 * This list exists because the suite crashed a machine. Not through a bug in
 * any one benchmark - the host had been bugchecking daily for a week with
 * eight different stop codes, on mismatched memory - but the suite ran GB of
 * fsync'd writes, saturated every core, drove a Cycles GPU render and then
 * loaded a language model, back to back with no pause. That is a hardware
 * stress test, and it found the hardware.
 *
 * A benchmark tool is allowed to be demanding. It is not allowed to be
 * demanding by surprise. These are opt-in, and the runner says so.
 */
const HEAVY = new Set([
  "system.cpuHash", "system.diskWrite",
  "blender.cpu", "blender.gpu",
  "ollama.decode", "ollama.prompt", "ollama.ttft", "ollama.decodeLong",
  "llamacpp.decode", "llamacpp.ttft", "llamacpp.decodeLong",
  "inference.overhead", "inference.endToEnd",
]);

const isHeavy = (id) => HEAVY.has(id);

function list() {
  return BENCHMARKS.map(({ id, name, group, unit, higherIsBetter, iterations, blurb, side }) =>
    ({ id, name, group, unit, higherIsBetter, iterations, blurb, side, heavy: isHeavy(id) }));
}

/** Ahead-of-time availability, so the panel can grey out what cannot run. */
async function availability(ctx = {}) {
  const out = {};
  for (const b of BENCHMARKS) {
    if (b.side === "renderer") { out[b.id] = { ok: true }; continue; }
    try { out[b.id] = await b.check(ctx); }
    catch (e) { out[b.id] = { ok: false, reason: e.message }; }
  }
  return out;
}

function systemInfo() {
  const cpus = os.cpus() || [];
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    cpu: (cpus[0]?.model || "unknown").trim(),
    cores: cpus.length,
    totalGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
  };
}

/**
 * Run a selection.
 *
 * Every benchmark gets one un-recorded warmup iteration first. Without it the
 * first value carries JIT compilation, a cold file cache and a cold model, and
 * a suite that reports that as a data point will show a "regression" any time
 * the machine was merely idle beforehand.
 */
async function run({ ids, iterations, ctx = {}, onProgress, includeHeavy = false } = {}) {
  // Naming a benchmark explicitly is consent to run it; a bare "run
  // everything" is not, so the heavy ones stay out unless asked for.
  const chosen = BENCHMARKS.filter((b) => b.side === "main"
    && (ids ? ids.includes(b.id) : includeHeavy || !isHeavy(b.id)));
  const results = [];
  const started = Date.now();

  for (let i = 0; i < chosen.length; i++) {
    const b = chosen[i];

    // Let the machine settle between sustained loads. Running a GPU render
    // straight into a model load measures thermal backlog as much as it
    // measures either one, quite apart from being hard on the hardware.
    if (i > 0 && isHeavy(b.id)) {
      onProgress?.({ id: b.id, name: b.name, index: i, total: chosen.length, phase: "cooldown" });
      await new Promise((r) => setTimeout(r, ctx.cooldownMs ?? 3000));
    }
    const emit = (phase, extra) => onProgress?.({ id: b.id, name: b.name, index: i, total: chosen.length, phase, ...extra });

    emit("checking");
    let gate;
    try { gate = await b.check(ctx); }
    catch (e) { gate = { ok: false, reason: e.message }; }

    if (!gate.ok) {
      results.push({ ...meta(b), skipped: true, reason: gate.reason, values: [], median: null, p95: null });
      emit("skipped", { reason: gate.reason });
      continue;
    }

    const n = Math.max(1, iterations || b.iterations || 5);
    const values = [];
    let failure = null;

    try {
      await b.run(ctx);           // warmup, discarded
      for (let k = 0; k < n; k++) {
        emit("running", { iteration: k + 1, iterations: n });
        values.push(await b.run(ctx));
      }
    } catch (e) {
      failure = e.message;
    }

    if (failure && !values.length) {
      results.push({ ...meta(b), skipped: true, reason: failure, values: [], median: null, p95: null });
      emit("failed", { reason: failure });
      continue;
    }

    results.push({ ...meta(b), skipped: false, reason: failure, samples: values.length, values, ...stats(values) });
    emit("done", { median: stats(values).median });
  }

  return {
    runId: `${new Date().toISOString().replace(/[:.]/g, "-")}`,
    at: new Date().toISOString(),
    durationMs: Date.now() - started,
    system: systemInfo(),
    results,
  };
}

const meta = (b) => ({
  id: b.id, name: b.name, group: b.group, unit: b.unit,
  higherIsBetter: b.higherIsBetter, blurb: b.blurb,
  // Carried into the result so a saved run stays self-describing: comparing
  // two old runs must not depend on what BENCHMARKS happens to say today.
  noiseFloor: b.noiseFloor ?? null,
});

/* ----------------------------- persistence ------------------------------ */

const runsDir = () => path.join(dir, "runs");
const baselineFile = () => path.join(dir, "baseline.json");

function save(run) {
  if (!dir) return { ok: false, error: "Benchmark storage is not initialised." };
  try {
    fs.mkdirSync(runsDir(), { recursive: true });
    fs.writeFileSync(path.join(runsDir(), `${run.runId}.json`), JSON.stringify(run, null, 2));
    // Keep the last 50. Runs are small, but an unbounded folder is still a
    // folder somebody eventually has to clean up by hand.
    const files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".json")).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 50))) {
      try { fs.unlinkSync(path.join(runsDir(), f)); } catch { /* ignore */ }
    }
    log.info("bench.saved", { runId: run.runId, results: run.results.length });
    return { ok: true, runId: run.runId };
  } catch (e) {
    log.error("bench.saveFailed", { error: e.message });
    return { ok: false, error: e.message };
  }
}

function history(limit = 20) {
  if (!dir) return [];
  let files;
  try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".json")).sort().reverse(); }
  catch { return []; }
  return files.slice(0, limit).map((f) => {
    try { return JSON.parse(fs.readFileSync(path.join(runsDir(), f), "utf8")); }
    catch { return null; }
  }).filter(Boolean);
}

function baseline() {
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(baselineFile(), "utf8")); }
  catch { return null; }
}

function setBaseline(run) {
  if (!dir) return { ok: false, error: "Benchmark storage is not initialised." };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(baselineFile(), JSON.stringify(run, null, 2));
    log.info("bench.baselineSet", { runId: run.runId });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * How big a change has to be before it means anything.
 *
 * A single threshold across every benchmark was the obvious first
 * implementation and it is wrong, because the benchmarks do not scatter
 * alike. `app.settingsRead` lands around 0.08 ms and wanders by a large
 * fraction of that from scheduling alone; a Blender render takes tens of
 * seconds and repeats to well under one percent. Judging both at ±3% flags
 * noise on one and hides real regressions on the other.
 *
 * So the floor is derived from each benchmark's own measured scatter: two
 * standard deviations, expressed as a percentage of its median. Two sigma
 * because roughly 95% of runs of an unchanged benchmark fall inside it, which
 * is the property wanted — cross this line and it is probably not chance.
 *
 * The baseline carries the scatter it was measured with, so no separate
 * calibration pass is needed and old runs stay comparable on their own terms.
 * Where scatter cannot be derived — a benchmark that runs once, like Blender —
 * the definition states a floor instead.
 */
const NOISE_FLOOR = 3;         // last-resort default
const MIN_NOISE_FLOOR = 1.5;   // below this, clock resolution dominates
const MAX_NOISE_FLOOR = 25;    // above this the benchmark is too noisy to trust
const MIN_SAMPLES_FOR_DERIVED = 5;

/**
 * @returns {{pct:number, source:"derived"|"declared"|"default"}}
 */
function noiseFloorFor(baselineResult = {}) {
  const { stddev, median, samples, noiseFloor } = baselineResult;
  if (samples >= MIN_SAMPLES_FOR_DERIVED && median && typeof stddev === "number") {
    const cv = (stddev / Math.abs(median)) * 100;
    return {
      pct: Number(Math.min(MAX_NOISE_FLOOR, Math.max(MIN_NOISE_FLOOR, cv * 2)).toFixed(1)),
      source: "derived",
    };
  }
  if (typeof noiseFloor === "number") return { pct: noiseFloor, source: "declared" };
  return { pct: NOISE_FLOOR, source: "default" };
}

/**
 * Percentage change against the baseline, with direction resolved per
 * benchmark. "Faster" is a smaller number for latency and a larger one for
 * throughput, and a diff that ignores that will call every improvement a
 * regression half the time.
 */
function compare(run, base = baseline()) {
  if (!base) return {};
  const byId = new Map(base.results.map((r) => [r.id, r]));
  const out = {};
  for (const r of run.results || []) {
    const b = byId.get(r.id);
    if (!b || r.median === null || b.median === null || !b.median) continue;
    const deltaPct = ((r.median - b.median) / b.median) * 100;
    const better = r.higherIsBetter ? deltaPct > 0 : deltaPct < 0;
    // Prefer the baseline's own scatter, but fall back to this run's if the
    // baseline predates the field - an older saved run has no stddev.
    const floor = noiseFloorFor({ ...r, ...b, noiseFloor: b.noiseFloor ?? r.noiseFloor });
    out[r.id] = {
      baseline: b.median,
      deltaPct: Number(deltaPct.toFixed(1)),
      noiseFloor: floor.pct,
      noiseFloorSource: floor.source,
      verdict: Math.abs(deltaPct) < floor.pct ? "same" : better ? "better" : "worse",
    };
  }
  return out;
}

/**
 * Repeatability, measured rather than assumed.
 *
 * Reports each benchmark's coefficient of variation and the noise floor that
 * follows from it. A benchmark whose CV is large is not necessarily broken,
 * but it cannot detect a small regression, and knowing that up front is worth
 * more than discovering it by chasing a phantom one.
 */
function calibration(run) {
  return (run.results || [])
    .filter((r) => !r.skipped && r.median)
    .map((r) => {
      const cv = typeof r.stddev === "number" ? (r.stddev / Math.abs(r.median)) * 100 : null;
      const floor = noiseFloorFor(r);
      return {
        id: r.id,
        name: r.name,
        samples: r.samples || 0,
        median: r.median,
        unit: r.unit,
        cvPct: cv === null ? null : Number(cv.toFixed(1)),
        noiseFloor: floor.pct,
        noiseFloorSource: floor.source,
        // Anything this noisy can only detect a change bigger than itself.
        trustworthy: cv === null ? null : cv * 2 <= MAX_NOISE_FLOOR,
      };
    });
}

module.exports = {
  BENCHMARKS, NOISE_FLOOR, MIN_NOISE_FLOOR, MAX_NOISE_FLOOR, BLENDER_SAMPLES, LONG_CONTEXT_TOKENS,
  HEAVY, isHeavy,
  init, setLogger, list, availability, run, save, history, baseline, setBaseline, compare,
  stats, systemInfo, noiseFloorFor, calibration, makePrompt,
};
