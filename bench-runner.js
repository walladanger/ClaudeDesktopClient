/**
 * Command-line benchmark runner.
 *
 *   node bench-runner.js                 # every benchmark that can run here
 *   node bench-runner.js --list          # what exists, and what would be skipped
 *   node bench-runner.js ollama.decode blender.cpu
 *   node bench-runner.js --iterations 10
 *   node bench-runner.js --baseline      # save this run as the comparison point
 *   node bench-runner.js --calibrate     # measure repeatability, don't compare
 *   node bench-runner.js --heavy         # include the whole-machine stress tests
 *
 * By default the heavy benchmarks — disk, CPU hashing, Blender, and anything
 * that loads a model — are left out. Together they are a sustained stress test
 * of every subsystem at once, and on hardware that is already marginal that is
 * enough to bring a machine down. Opt in deliberately, on a machine you are
 * willing to push.
 *
 * Runs without Electron, deliberately: the same property that lets every
 * test-*.js in this repo run means a benchmark can be taken on a machine that
 * cannot open a window, and compared against one that can.
 *
 * Renderer-side benchmarks (IPC round-trip, frame rate) are listed but never
 * run here — there is no renderer. The Benchmarks panel covers those.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const bench = require("./electron/bench");

/** Where the app keeps its data, without asking Electron for app.getPath. */
function userDataPath() {
  if (process.platform === "win32") return path.join(process.env.APPDATA || os.homedir(), "Claude Desktop");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Claude Desktop");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "Claude Desktop");
}

function readSettings(settingsPath) {
  try { return JSON.parse(fs.readFileSync(settingsPath, "utf8")); }
  catch { return {}; }
}

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name, fallback) => {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1];
};
const ids = argv.filter((a) => !a.startsWith("--") && !/^\d+$/.test(a));

const pad = (s, n) => String(s).padEnd(n);
const fixed = (v, unit) => (v === null || v === undefined ? "—" : `${v.toFixed(unit === "µs" || unit === "MB/s" || unit === "fps" ? 0 : 2)} ${unit}`);

async function main() {
  const userData = userDataPath();
  const settingsPath = path.join(userData, "settings.json");
  const settings = readSettings(settingsPath);

  bench.init(userData);
  bench.setLogger({
    debug() {}, info() {}, warn(e, d) { console.log(`  warn   ${e} ${JSON.stringify(d || {})}`); },
    error(e, d) { console.log(`  ERROR  ${e} ${JSON.stringify(d || {})}`); },
  });
  require("./electron/telemetry").init(userData);

  const ctx = {
    settingsPath,
    endpoints: {
      ollama: settings.endpoints?.ollama,
      llamacpp: settings.engines?.llamacpp?.port
        ? `http://127.0.0.1:${settings.engines.llamacpp.port}`
        : undefined,
    },
  };

  if (flag("--list")) {
    const avail = await bench.availability(ctx);
    console.log(`\n${pad("ID", 26)}${pad("GROUP", 11)}${pad("UNIT", 7)}STATUS`);
    for (const b of bench.list()) {
      const a = avail[b.id];
      const status = b.side === "renderer" ? "renderer only" : a.ok ? "ready" : `skip — ${a.reason}`;
      console.log(`${pad(b.id, 26)}${pad(b.group, 11)}${pad(b.unit, 7)}${status}`);
    }
    console.log("");
    return;
  }

  const iterations = value("--iterations") ? Number(value("--iterations")) : undefined;
  const heavy = flag("--heavy");
  console.log(`\nClaude Desktop benchmarks — ${bench.systemInfo().cpu}, ${bench.systemInfo().cores} cores\n`);

  if (heavy && !ids.length) {
    console.log("  Running the whole-machine stress benchmarks: sustained load on CPU, disk,");
    console.log("  GPU and memory, with pauses between. Stop other work first.\n");
  } else if (!ids.length) {
    console.log("  Light benchmarks only. Add --heavy for disk, CPU, Blender and inference.\n");
  }

  const run = await bench.run({
    ids: ids.length ? ids : undefined,
    iterations,
    includeHeavy: heavy,
    ctx,
    onProgress: (p) => {
      if (p.phase === "cooldown") process.stdout.write(`  ${pad("(cooling down)", 34)}\r`);
      if (p.phase === "running" && p.iteration === 1) process.stdout.write(`  ${pad(p.name, 34)}`);
      if (p.phase === "done") console.log(`ok`);
      if (p.phase === "skipped" || p.phase === "failed") console.log(`  ${pad(p.name, 34)}skip — ${p.reason}`);
    },
  });

  // Calibration answers a different question from comparison — "can this
  // benchmark detect a small change at all" rather than "did it change" — so
  // it prints its own table and stops rather than diffing against a baseline.
  if (flag("--calibrate")) {
    const cal = bench.calibration(run);
    console.log(`\n${pad("BENCHMARK", 34)}${pad("MEDIAN", 14)}${pad("SAMPLES", 9)}${pad("CV", 9)}${pad("FLOOR", 16)}VERDICT`);
    for (const c of cal) {
      const floor = `±${c.noiseFloor}% ${c.noiseFloorSource === "derived" ? "(measured)" : `(${c.noiseFloorSource})`}`;
      const verdict = c.trustworthy === null ? "single run"
        : c.trustworthy ? "usable" : "TOO NOISY — raise iterations";
      console.log(`${pad(c.name, 34)}${pad(fixed(c.median, c.unit), 14)}${pad(c.samples, 9)}${pad(c.cvPct === null ? "—" : `${c.cvPct}%`, 9)}${pad(floor, 16)}${verdict}`);
    }
    const noisy = cal.filter((c) => c.trustworthy === false);
    console.log(noisy.length
      ? `\n${noisy.length} benchmark(s) cannot resolve a change smaller than their own scatter.`
      : "\nEvery benchmark repeats tightly enough to trust its floor.");
    process.exit(0);
  }

  const diff = bench.compare(run);
  console.log(`\n${pad("BENCHMARK", 34)}${pad("MEDIAN", 14)}${pad("P95", 14)}VS BASELINE`);
  for (const r of run.results) {
    if (r.skipped) continue;
    const d = diff[r.id];
    // The floor is shown alongside the delta because "+4%" means nothing
    // without knowing whether this benchmark's own scatter is 1% or 12%.
    const arrow = !d ? "—" : d.verdict === "same" ? `~ ${d.deltaPct > 0 ? "+" : ""}${d.deltaPct}% (±${d.noiseFloor}%)`
      : `${d.verdict === "better" ? "▲ better" : "▼ WORSE"} ${d.deltaPct > 0 ? "+" : ""}${d.deltaPct}% (±${d.noiseFloor}%)`;
    console.log(`${pad(r.name, 34)}${pad(fixed(r.median, r.unit), 14)}${pad(fixed(r.p95, r.unit), 14)}${arrow}`);
  }

  const saved = bench.save(run);
  console.log(`\nSaved run ${run.runId}${saved.ok ? "" : ` (failed: ${saved.error})`} in ${(run.durationMs / 1000).toFixed(1)}s`);

  if (flag("--baseline")) {
    bench.setBaseline(run);
    console.log("This run is now the baseline.");
  }

  const worse = Object.values(diff).filter((d) => d.verdict === "worse").length;
  if (worse) console.log(`\n${worse} benchmark(s) regressed beyond their own measured noise floor.`);
  process.exit(worse ? 1 : 0);
}

main().catch((e) => {
  console.error("Benchmark run failed:", e);
  process.exit(2);
});
