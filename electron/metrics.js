/**
 * Live system metrics: CPU, memory, GPU, VRAM.
 *
 * Node exposes CPU and memory but nothing at all for the GPU, so that half
 * shells out to `nvidia-smi`, which ships with the NVIDIA driver and is on
 * PATH on a normal Windows install. No native module, no extra dependency,
 * and if it isn't there we degrade to CPU and memory rather than failing.
 *
 * Deliberately NOT using WMI's Win32_VideoController for VRAM: its
 * `AdapterRAM` field is a signed 32-bit value, so anything above 4 GB wraps
 * and a 24 GB card reports 4 GB. nvidia-smi reports it correctly.
 */

const os = require("os");
const { execFile } = require("child_process");
const { monitorEventLoopDelay } = require("perf_hooks");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

/* ----------------------------- event loop ------------------------------- */

/**
 * Event-loop delay, sampled continuously by libuv rather than by a timer of
 * ours.
 *
 * The obvious implementation - setInterval, measure the drift - is itself a
 * task on the loop, so it under-reports exactly when the loop is busiest,
 * which is the only time the number matters. monitorEventLoopDelay is a
 * built-in histogram fed below the JavaScript layer and has neither problem.
 *
 * This is the earliest warning available that the UI is about to feel stuck:
 * the main process blocks long before a frame is visibly dropped.
 */
const loopDelay = monitorEventLoopDelay({ resolution: 10 });
loopDelay.enable();

// An enabled histogram holds a live libuv handle. Exiting with it still
// running aborts the process with "Assertion failed: !(handle->flags &
// UV_HANDLE_CLOSING)" on Windows - which turned a passing test run into
// something that looked like a crash, printed after the results. Disabling on
// the way out costs nothing and keeps the exit clean.
process.once("exit", () => { try { loopDelay.disable(); } catch { /* already gone */ } });

// Reported over a window rather than since boot. A 400ms stall during a model
// load should not sit in the maximum for the rest of the session.
let loopResetAt = Date.now();

function eventLoop() {
  const ms = (ns) => (Number.isFinite(ns) ? Number((ns / 1e6).toFixed(2)) : null);
  const out = {
    meanMs: ms(loopDelay.mean),
    p99Ms: ms(loopDelay.percentile(99)),
    maxMs: ms(loopDelay.max),
    windowSec: Math.round((Date.now() - loopResetAt) / 1000),
  };
  if (Date.now() - loopResetAt > 60000) { loopDelay.reset(); loopResetAt = Date.now(); }
  return out;
}

/* -------------------------- this app's own use -------------------------- */

/**
 * Machine-wide memory says nothing about whether THIS app is the thing eating
 * it. resident set size is the number to watch for a renderer leak.
 */
function processUsage() {
  const mem = process.memoryUsage();
  const mb = (b) => Number((b / 1024 ** 2).toFixed(1));
  return {
    rssMb: mb(mem.rss),
    heapUsedMb: mb(mem.heapUsed),
    heapTotalMb: mb(mem.heapTotal),
    externalMb: mb(mem.external),
    uptimeSec: Math.round(process.uptime()),
    loop: eventLoop(),
  };
}

/* --------------------------------- CPU ---------------------------------- */

/**
 * os.cpus() returns tick counts accumulated since boot, so a single read says
 * nothing about current load - it has to be differenced against a previous
 * read. We keep the last snapshot rather than sleeping inside the call, so
 * sampling stays non-blocking; the first call has no baseline and reports
 * null instead of a fabricated number.
 */
let prevCpu = null;

function cpuSnapshot() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type of Object.keys(cpu.times)) total += cpu.times[type];
    idle += cpu.times.idle;
  }
  return { idle, total, count: cpus.length, model: (cpus[0] && cpus[0].model || "").trim() };
}

function cpuUsage() {
  const now = cpuSnapshot();
  const prev = prevCpu;
  prevCpu = now;
  if (!prev) return { percent: null, cores: now.count, model: now.model };

  const idleDelta = now.idle - prev.idle;
  const totalDelta = now.total - prev.total;
  if (totalDelta <= 0) return { percent: null, cores: now.count, model: now.model };

  const percent = Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100));
  return { percent: Number(percent.toFixed(1)), cores: now.count, model: now.model };
}

/* -------------------------------- memory -------------------------------- */

function memory() {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  return {
    totalGb: Number((total / 1024 ** 3).toFixed(1)),
    usedGb: Number((used / 1024 ** 3).toFixed(1)),
    freeGb: Number((free / 1024 ** 3).toFixed(1)),
    percent: Number(((used / total) * 100).toFixed(1)),
  };
}

/* ---------------------------------- GPU --------------------------------- */

// Power and clocks are four extra columns on a query that was already being
// run, so they cost nothing beyond the parse. Power draw against the enforced
// limit is what tells you whether a card is thermally or power throttled -
// utilisation alone will happily read 100% while the clocks are on the floor.
const SMI_FIELDS = [
  "index", "name", "memory.total", "memory.used", "utilization.gpu", "temperature.gpu",
  "power.draw", "power.limit", "clocks.sm", "clocks.mem",
];

// Spawning a process costs 50-100ms, so a fast poller - or several popout
// windows polling at once - must not become a process per caller. Every
// request inside this window shares one result.
const GPU_CACHE_MS = 1500;
let gpuCache = { at: 0, value: null };
let gpuInFlight = null;
let smiMissing = false;

function runSmi() {
  return new Promise((resolve) => {
    execFile(
      "nvidia-smi",
      ["--query-gpu=" + SMI_FIELDS.join(","), "--format=csv,noheader,nounits"],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          // No NVIDIA driver is a normal machine configuration, not a fault.
          // Say so once rather than on every poll.
          if (!smiMissing) {
            smiMissing = true;
            log.info("metrics.noNvidiaSmi", { reason: err.code || err.message });
          }
          return resolve([]);
        }
        const num = (v) => (v === "" || v === "[N/A]" || Number.isNaN(Number(v)) ? null : Number(v));
        const gpus = String(stdout)
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [index, name, totalMb, usedMb, util, temp, powerW, powerCapW, smMhz, memMhz] =
              line.split(",").map((p) => p.trim());
            const total = num(totalMb);
            const used = num(usedMb);
            const draw = num(powerW);
            const cap = num(powerCapW);
            return {
              index: num(index),
              name,
              vramTotalGb: total === null ? null : Number((total / 1024).toFixed(1)),
              vramUsedGb: used === null ? null : Number((used / 1024).toFixed(1)),
              vramPercent: total ? Number(((used / total) * 100).toFixed(1)) : null,
              utilPercent: num(util),
              tempC: num(temp),
              powerW: draw === null ? null : Number(draw.toFixed(1)),
              powerCapW: cap === null ? null : Number(cap.toFixed(1)),
              // Against the enforced limit, not the card's rated maximum, so
              // the bar reflects the headroom the driver is actually allowing.
              powerPercent: draw !== null && cap ? Number(((draw / cap) * 100).toFixed(1)) : null,
              clockSmMhz: num(smMhz),
              clockMemMhz: num(memMhz),
            };
          });
        resolve(gpus);
      }
    );
  });
}

async function gpus() {
  const now = Date.now();
  if (gpuCache.value && now - gpuCache.at < GPU_CACHE_MS) return gpuCache.value;
  if (gpuInFlight) return gpuInFlight;

  gpuInFlight = runSmi()
    .then((value) => {
      gpuCache = { at: Date.now(), value };
      return value;
    })
    .finally(() => { gpuInFlight = null; });

  return gpuInFlight;
}

/* ------------------------------- monitors -------------------------------
 *
 * Optional readings, each behind its own cache and each requested by name.
 *
 * The Performance panel polls every 2s. If every monitor ran on every poll,
 * turning them all on would mean two HTTP requests and a process spawn twice a
 * second, forever - a monitor that degrades the thing it is monitoring. So the
 * renderer passes `monitors: [...]` and only names it is showing are read, and
 * each has a cache window sized to how fast that number can actually change.
 * ------------------------------------------------------------------------ */

function cached(ttlMs, fn) {
  let at = 0;
  let value = null;
  let inFlight = null;
  return async (...args) => {
    if (value && Date.now() - at < ttlMs) return value;
    if (inFlight) return inFlight;
    inFlight = Promise.resolve(fn(...args))
      .then((v) => { value = v; at = Date.now(); return v; })
      .catch((e) => ({ available: false, error: e.message }))
      .finally(() => { inFlight = null; });
    return inFlight;
  };
}

async function getJson(url, timeoutMs = 1500) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Ollama's /api/ps is the only honest answer to "what is resident right now" -
 * /api/tags lists what is on disk, which is a different question and the one
 * people usually answer by mistake.
 */
const ollamaMonitor = cached(2500, async (base) => {
  const url = (base || "http://localhost:11434").replace(/\/$/, "");
  const ps = await getJson(`${url}/api/ps`);
  if (!ps) return { available: false, reason: "Ollama is not responding." };
  const models = (ps.models || []).map((m) => ({
    name: m.name || m.model,
    vramGb: m.size_vram ? Number((m.size_vram / 1024 ** 3).toFixed(1)) : null,
    sizeGb: m.size ? Number((m.size / 1024 ** 3).toFixed(1)) : null,
    // A model with no VRAM footprint is running on the CPU, which is the
    // single most useful thing to notice when generation is unexpectedly slow.
    onGpu: Boolean(m.size_vram),
    expiresAt: m.expires_at || null,
  }));
  return {
    available: true,
    loaded: models.length,
    models,
    vramGb: Number(models.reduce((a, m) => a + (m.vramGb || 0), 0).toFixed(1)),
  };
});

/**
 * llama-server exposes Prometheus text at /metrics only when started with
 * --metrics, so /props (always present) is the reliable source and /metrics is
 * a bonus when the flag happens to be on.
 */
const llamacppMonitor = cached(2500, async (base) => {
  const url = (base || "http://127.0.0.1:8080").replace(/\/$/, "");
  const health = await getJson(`${url}/health`);
  if (!health) return { available: false, reason: "llama.cpp server is not running." };
  const props = await getJson(`${url}/props`);
  const slots = Array.isArray(props?.slots) ? props.slots : null;
  return {
    available: true,
    status: health.status || "ok",
    model: props?.model_path ? String(props.model_path).split(/[\\/]/).pop() : props?.default_generation_settings?.model || null,
    contextSize: props?.default_generation_settings?.n_ctx || props?.n_ctx || null,
    slotsTotal: slots ? slots.length : null,
    slotsBusy: slots ? slots.filter((s) => s.state !== 0).length : null,
  };
});

/**
 * Blender is checked for existence and for whether a render is currently
 * running. Both are process-level questions, and `blender --version` is slow
 * enough (it starts a full Python interpreter) to deserve a long cache.
 */
const blenderVersion = cached(300000, () => new Promise((resolve) => {
  execFile("blender", ["--version"], { timeout: 8000, windowsHide: true }, (err, stdout) => {
    if (err) return resolve({ available: false, reason: "Blender is not on PATH." });
    const line = String(stdout).split(/\r?\n/)[0] || "";
    resolve({ available: true, version: line.replace(/^Blender\s*/i, "").trim() || line.trim() });
  });
}));

const blenderProcesses = cached(4000, () => new Promise((resolve) => {
  const win = process.platform === "win32";
  const cmd = win ? "tasklist" : "ps";
  const args = win ? ["/FI", "IMAGENAME eq blender.exe", "/FO", "CSV", "/NH"] : ["-eo", "comm,rss"];
  execFile(cmd, args, { timeout: 5000, windowsHide: true }, (err, stdout) => {
    if (err) return resolve({ count: 0, rssMb: null });
    const lines = String(stdout).split(/\r?\n/).filter((l) => /blender/i.test(l));
    if (!lines.length) return resolve({ count: 0, rssMb: null });
    // tasklist reports "12,345 K"; ps reports kilobytes in the second column.
    const kb = lines.reduce((a, l) => {
      const m = win ? l.match(/"([\d,]+) K"\s*$/) : l.match(/(\d+)\s*$/);
      return a + (m ? Number(m[1].replace(/,/g, "")) : 0);
    }, 0);
    resolve({ count: lines.length, rssMb: kb ? Number((kb / 1024).toFixed(0)) : null });
  });
}));

async function blenderMonitor() {
  const v = await blenderVersion();
  if (!v.available) return v;
  const procs = await blenderProcesses();
  return { ...v, rendering: procs.count > 0, processes: procs.count, rssMb: procs.rssMb };
}

/**
 * Generation throughput, from what the app has actually done rather than from
 * a synthetic probe.
 *
 * Reads the same usage JSONL the Usage panel does and divides output tokens by
 * measured request time over a short window. Requests are counted only if they
 * completed inside the window, so a single long-running stream does not make
 * the rate collapse to zero while it is still in flight.
 */
const tokensMonitor = cached(3000, (windowMin = 15) => {
  let telemetry;
  try { telemetry = require("./telemetry"); }
  catch { return { available: false, reason: "telemetry unavailable" }; }

  const cutoff = Date.now() - windowMin * 60000;
  const rows = telemetry.readAll(1).filter((r) => new Date(r.ts).getTime() >= cutoff && r.ok);
  if (!rows.length) return { available: true, requests: 0, tokensPerSecond: null, lastTokensPerSecond: null, windowMin };

  const outTok = rows.reduce((a, r) => a + (r.outputTokens || 0), 0);
  const ms = rows.reduce((a, r) => a + (r.ms || 0), 0);
  const last = rows[rows.length - 1];
  return {
    available: true,
    requests: rows.length,
    outputTokens: outTok,
    windowMin,
    // Tokens per second of time actually spent generating - not per second of
    // wall clock, which would just report how idle the app has been.
    tokensPerSecond: ms ? Number((outTok / (ms / 1000)).toFixed(1)) : null,
    lastTokensPerSecond: last?.ms && last?.outputTokens
      ? Number((last.outputTokens / (last.ms / 1000)).toFixed(1)) : null,
    lastModel: last?.model || null,
  };
});

/* -------------------------------- sample -------------------------------- */

/**
 * One reading of everything. Shaped so the renderer never has to know which
 * parts were available - absent GPUs are an empty array, an unavailable
 * number is null, and null renders as a dash rather than a misleading zero.
 *
 * @param {object} [opts]
 * @param {string[]} [opts.monitors] which optional monitors to include
 * @param {object} [opts.endpoints] {ollama, llamacpp} base URLs from settings
 */
async function sample(opts = {}) {
  const want = new Set(opts.monitors || []);
  const endpoints = opts.endpoints || {};
  const list = await gpus();
  const vramTotalGb = list.reduce((a, g) => a + (g.vramTotalGb || 0), 0);
  const vramUsedGb = list.reduce((a, g) => a + (g.vramUsedGb || 0), 0);

  return {
    at: Date.now(),
    cpu: cpuUsage(),
    memory: memory(),
    gpus: list,
    // Aggregated across cards, for the title bar where there is room for one
    // number. No cards yields nulls, not zeros.
    gpu: {
      count: list.length,
      vramTotalGb: list.length ? Number(vramTotalGb.toFixed(1)) : null,
      vramUsedGb: list.length ? Number(vramUsedGb.toFixed(1)) : null,
      vramPercent: vramTotalGb ? Number(((vramUsedGb / vramTotalGb) * 100).toFixed(1)) : null,
      utilPercent: list.length
        ? Number((list.reduce((a, g) => a + (g.utilPercent || 0), 0) / list.length).toFixed(1))
        : null,
      powerW: list.length ? Number(list.reduce((a, g) => a + (g.powerW || 0), 0).toFixed(1)) : null,
      available: list.length > 0,
    },
    process: processUsage(),
    // Only what was asked for. An absent key means "not requested", which the
    // renderer distinguishes from a present key whose available is false.
    monitors: {
      ...(want.has("tokens") ? { tokens: await tokensMonitor() } : {}),
      ...(want.has("ollama") ? { ollama: await ollamaMonitor(endpoints.ollama) } : {}),
      ...(want.has("llamacpp") ? { llamacpp: await llamacppMonitor(endpoints.llamacpp) } : {}),
      ...(want.has("blender") ? { blender: await blenderMonitor() } : {}),
    },
  };
}

/** Which optional monitors exist, so the panel's toggle list is derived, not typed twice. */
const MONITORS = [
  { id: "tokens", label: "Tokens/sec", blurb: "Generation throughput from recorded requests." },
  { id: "ollama", label: "Ollama", blurb: "Models resident right now and their VRAM." },
  { id: "llamacpp", label: "llama.cpp", blurb: "Server health, loaded model and busy slots." },
  { id: "blender", label: "Blender", blurb: "Installed version and whether a render is running." },
];

module.exports = { sample, setLogger, MONITORS };
