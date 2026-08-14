/**
 * Ollama lifecycle management.
 *
 * The app should not assume Ollama is installed, running, or that the user
 * knows what a model is. This module finds it, starts it, sizes a model to the
 * machine, and reports precisely which step is missing when it can't.
 */

const { spawn, execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let serverProcess = null;

/* ------------------------------ discovery ------------------------------- */

/** Standard install locations, since PATH often isn't refreshed after install. */
function candidatePaths() {
  const home = os.homedir();
  if (process.platform === "win32") {
    return [
      path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Programs", "Ollama", "ollama.exe"),
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Ollama", "ollama.exe"),
      path.join(home, "AppData", "Local", "Ollama", "ollama.exe"),
    ];
  }
  if (process.platform === "darwin") {
    return ["/usr/local/bin/ollama", "/opt/homebrew/bin/ollama", "/Applications/Ollama.app/Contents/Resources/ollama"];
  }
  return ["/usr/local/bin/ollama", "/usr/bin/ollama", path.join(home, ".local", "bin", "ollama")];
}

function which(cmd) {
  return new Promise((resolve) => {
    const finder = process.platform === "win32" ? "where" : "which";
    execFile(finder, [cmd], { timeout: 3000 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const first = stdout.split(/\r?\n/).find(Boolean);
      resolve(first ? first.trim() : null);
    });
  });
}

/** Locate the ollama binary, or null. */
async function findBinary() {
  const onPath = await which("ollama");
  if (onPath && fs.existsSync(onPath)) return onPath;
  for (const p of candidatePaths()) {
    try { if (fs.existsSync(p)) return p; } catch { /* ignore */ }
  }
  return null;
}

async function isServerUp(baseUrl, timeout = 1200) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: ctl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Full picture of where the user is.
 * @returns {{state, installed, running, binary, modelCount, models}}
 *   state: 'ready' | 'no-models' | 'not-running' | 'not-installed'
 */
async function status(settings) {
  const baseUrl = settings?.endpoints?.ollama || "http://localhost:11434";
  const running = await isServerUp(baseUrl);
  const binary = await findBinary();

  if (running) {
    let models = [];
    try {
      const res = await fetch(`${baseUrl}/api/tags`);
      models = (await res.json()).models || [];
    } catch { /* treat as none */ }
    return {
      state: models.length ? "ready" : "no-models",
      installed: true,
      running: true,
      binary,
      modelCount: models.length,
      models: models.map((m) => m.name),
      baseUrl,
    };
  }

  return {
    state: binary ? "not-running" : "not-installed",
    installed: Boolean(binary),
    running: false,
    binary,
    modelCount: 0,
    models: [],
    baseUrl,
  };
}

/* ------------------------------- lifecycle ------------------------------ */

/** Start `ollama serve` in the background and wait until it answers. */
async function startServer(settings, { timeoutMs = 20000 } = {}) {
  const baseUrl = settings?.endpoints?.ollama || "http://localhost:11434";

  if (await isServerUp(baseUrl)) return { ok: true, alreadyRunning: true };

  const binary = await findBinary();
  if (!binary) return { ok: false, error: "Ollama isn't installed on this machine.", code: "not-installed" };

  try {
    serverProcess = spawn(binary, ["serve"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    serverProcess.unref();
    serverProcess.on("error", (e) => log.error("ollama.spawnError", { error: e.message }));
    log.info("ollama.serveSpawned", { binary });
  } catch (e) {
    return { ok: false, error: `Couldn't start Ollama: ${e.message}`, code: "spawn-failed" };
  }

  // Poll rather than guessing at a fixed delay; cold start varies a lot.
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
    if (await isServerUp(baseUrl)) {
      log.info("ollama.serveReady", { ms: timeoutMs - (deadline - Date.now()) });
      return { ok: true, started: true };
    }
  }

  return { ok: false, error: "Ollama was started but didn't become ready in time.", code: "timeout" };
}

/* ------------------------------- hardware ------------------------------- */

/** Best-effort NVIDIA VRAM in GB. Returns null when unavailable. */
function nvidiaVramGb() {
  return new Promise((resolve) => {
    execFile("nvidia-smi", ["--query-gpu=memory.total", "--format=csv,noheader,nounits"],
      { timeout: 4000 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const mb = parseInt(String(stdout).split(/\r?\n/)[0], 10);
        resolve(Number.isFinite(mb) ? Number((mb / 1024).toFixed(1)) : null);
      });
  });
}

async function hardware() {
  const ramGb = Number((os.totalmem() / 1e9).toFixed(1));
  const vramGb = await nvidiaVramGb();
  return {
    ramGb,
    vramGb,
    cpus: os.cpus()?.length || null,
    platform: process.platform,
    arch: process.arch,
    appleSilicon: process.platform === "darwin" && process.arch === "arm64",
  };
}

/**
 * Pick a model that will actually run well here.
 *
 * Budget is VRAM when we know it, otherwise roughly half of system RAM — the
 * OS and app need the rest, and a model that swaps is worse than a smaller one
 * that doesn't.
 */
function recommendFor({ ramGb, vramGb, appleSilicon }) {
  const budget = vramGb || (appleSilicon ? ramGb * 0.6 : ramGb * 0.5);

  // Thresholds are roughly 1.4x the model's on-disk size: weights plus KV
  // cache and context overhead. Demanding 2x was too conservative and handed
  // 16 GB laptops a 3B when they run a 7B comfortably.
  const tiers = [
    { min: 13, model: "qwen2.5:14b", label: "Qwen 2.5 14B", sizeGb: 9, why: "Best local tool-calling at a size this machine can handle." },
    { min: 7, model: "qwen2.5:7b", label: "Qwen 2.5 7B", sizeGb: 4.7, why: "Strong reasoning and reliable tool use for its size." },
    { min: 3.5, model: "llama3.2:3b", label: "Llama 3.2 3B", sizeGb: 2.0, why: "Fast and light — a good fit for this machine's memory." },
    { min: 0, model: "llama3.2:1b", label: "Llama 3.2 1B", sizeGb: 1.3, why: "Smallest option. Limited, but it will run." },
  ];

  const pick = tiers.find((t) => budget >= t.min) || tiers[tiers.length - 1];
  return {
    ...pick,
    budgetGb: Number(budget.toFixed(1)),
    basis: vramGb ? `${vramGb} GB VRAM` : `${ramGb} GB system RAM`,
    // A tiny second model makes the sidechain router worth enabling.
    triage: budget >= 3.5 ? { model: "phi3.5:3.8b", label: "Phi 3.5", sizeGb: 2.2 } : null,
  };
}

async function recommend() {
  const hw = await hardware();
  return { hardware: hw, recommendation: recommendFor(hw) };
}

/* ------------------------------- installer ------------------------------ */

function installerInfo() {
  if (process.platform === "win32") {
    return { url: "https://ollama.com/download/OllamaSetup.exe", kind: "installer",
      steps: ["Download and run OllamaSetup.exe", "Accept the defaults", "Come back here and press Re-check"] };
  }
  if (process.platform === "darwin") {
    return { url: "https://ollama.com/download/Ollama-darwin.zip", kind: "app",
      steps: ["Download and unzip", "Drag Ollama into Applications", "Open it once, then press Re-check"] };
  }
  return { url: "https://ollama.com/download/linux", kind: "script",
    steps: ["Run: curl -fsSL https://ollama.com/install.sh | sh", "Then press Re-check"] };
}

/** The package manager we can drive directly, so the user needn't leave the app. */
function autoInstallPlan() {
  if (process.platform === "win32") {
    return {
      tool: "winget",
      args: ["install", "--id", "Ollama.Ollama", "-e", "--accept-package-agreements", "--accept-source-agreements"],
      label: "Install automatically",
      note: "Uses Windows Package Manager, included with Windows 10 and 11.",
    };
  }
  if (process.platform === "darwin") {
    return { tool: "brew", args: ["install", "ollama"], label: "Install with Homebrew", note: "Requires Homebrew." };
  }
  return {
    tool: "sh",
    args: ["-c", "curl -fsSL https://ollama.com/install.sh | sh"],
    label: "Run the official install script",
    note: "Runs Ollama's published installer.",
  };
}

async function canAutoInstall() {
  const plan = autoInstallPlan();
  return { available: Boolean(await which(plan.tool)), plan };
}

/**
 * Drive the package manager, streaming output. Resolves ok when the binary
 * exists afterwards — some installers report odd exit codes but still succeed.
 */
async function install({ onOutput } = {}) {
  const plan = autoInstallPlan();
  if (!(await which(plan.tool))) {
    return { ok: false, error: `${plan.tool} isn't available on this system.`, plan, manual: installerInfo() };
  }

  log.info("ollama.installStart", { tool: plan.tool });
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(plan.tool, plan.args, { windowsHide: true });
    } catch (e) {
      return resolve({ ok: false, error: e.message, plan, manual: installerInfo() });
    }

    let tail = "";
    const push = (d) => {
      const text = d.toString();
      tail = (tail + text).slice(-4000);
      onOutput?.(text);
    };
    child.stdout?.on("data", push);
    child.stderr?.on("data", push);

    child.on("error", (e) => {
      log.error("ollama.installFailed", { error: e.message });
      resolve({ ok: false, error: e.message, plan, manual: installerInfo() });
    });

    child.on("close", async (code) => {
      const binary = await findBinary();
      if (binary) {
        log.info("ollama.installDone", { code, binary });
        return resolve({ ok: true, binary, plan });
      }
      log.warn("ollama.installNoBinary", { code });
      resolve({ ok: false, error: `Installer finished (exit ${code}) but Ollama still isn't detectable.`, output: tail, plan, manual: installerInfo() });
    });
  });
}

/** Stop the server only if we were the ones who started it. */
function stopServer() {
  if (!serverProcess) return { ok: true, wasManaged: false };
  try { serverProcess.kill(); } catch { /* already gone */ }
  serverProcess = null;
  log.info("ollama.serveStopped");
  return { ok: true, wasManaged: true };
}

module.exports = {
  status, findBinary, isServerUp, startServer, stopServer, hardware, recommend, recommendFor,
  installerInfo, autoInstallPlan, canAutoInstall, install, setLogger,
};
