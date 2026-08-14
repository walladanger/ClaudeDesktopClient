/**
 * Exercises the real benchmark harness.
 *
 * The failure modes worth guarding here are the ones that would make the
 * numbers quietly wrong rather than obviously broken:
 *
 * - A missing external tool must SKIP with a reason. If it ever returns 0
 *   instead, the results table shows "Blender: 0.00 s" and somebody believes
 *   it.
 * - Regression direction is per benchmark. Latency going down is good and
 *   throughput going down is bad, and a comparator that forgets which is which
 *   is wrong half the time while looking entirely plausible.
 * - The renderer-only benchmarks must have an implementation in the panel.
 *   Declaring one in bench.js and forgetting to implement it there produces a
 *   row that silently never runs.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const bench = require("./electron/bench.js");

bench.setLogger({ debug() {}, info() {}, warn() {}, error() {} });

let pass = 0, fail = 0;
const check = (n, ok, d = "") => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${n} ${d}`); ok ? pass++ : fail++; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdc-bench-test-"));
bench.init(tmp);

(async () => {
  console.log("\nSuite definition\n");
  const defs = bench.list();
  check("the suite is not empty", defs.length > 0, `${defs.length} benchmarks`);
  check("every benchmark has the fields the panel renders",
    defs.every((d) => d.id && d.name && d.group && d.unit && typeof d.higherIsBetter === "boolean"));
  check("ids are unique", new Set(defs.map((d) => d.id)).size === defs.length);
  check("every side is main or renderer",
    defs.every((d) => d.side === "main" || d.side === "renderer"));

  const groups = new Set(defs.map((d) => d.group));
  check("the four asked-for areas are covered",
    ["ollama.decode", "llamacpp.decode", "blender.cpu", "inference.endToEnd"]
      .every((id) => defs.some((d) => d.id === id)),
    [...groups].join(", "));

  console.log("\nRenderer-side benchmarks are actually implemented\n");
  // A static read of the panel source rather than a runtime check, because
  // there is no renderer here to run them in.
  const panelSrc = fs.readFileSync("src/workspace/panels/builtin.jsx", "utf8");
  const rendererIds = defs.filter((d) => d.side === "renderer").map((d) => d.id);
  check("at least one renderer benchmark is declared", rendererIds.length > 0, rendererIds.join(", "));
  for (const id of rendererIds) {
    check(`"${id}" has an entry in RENDERER_BENCHMARKS`, panelSrc.includes(`"${id}":`));
  }

  console.log("\nStatistics\n");
  const s = bench.stats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  check("median is the middle value", s.median === 6, `got ${s.median}`);
  check("p95 is near the top", s.p95 === 10, `got ${s.p95}`);
  check("min and max are the extremes", s.min === 1 && s.max === 10);
  check("an empty series yields nulls, not zeros",
    bench.stats([]).median === null && bench.stats([]).p95 === null);
  // A single outlier is exactly what a mean would swallow and a median ignores.
  const withSpike = bench.stats([10, 10, 10, 10, 10, 10, 10, 10, 10, 900]);
  check("one spike does not move the median", withSpike.median === 10, `got ${withSpike.median}`);

  console.log("\nAvailability explains itself\n");
  const avail = await bench.availability({ settingsPath: path.join(tmp, "nope.json") });
  check("every benchmark reports availability", Object.keys(avail).length === defs.length);
  check("unavailable benchmarks give a reason, not just false",
    Object.values(avail).every((a) => a.ok || (a.reason && a.reason.length > 5)));
  check("a missing settings.json is reported as such",
    avail["app.settingsRead"].ok === false && /settings/i.test(avail["app.settingsRead"].reason));

  console.log("\nRunning a real benchmark\n");
  const settingsPath = path.join(tmp, "settings.json");
  fs.writeFileSync(settingsPath, JSON.stringify({ theme: "light", chats: [] }));
  const run = await bench.run({ ids: ["app.settingsRead"], iterations: 5, ctx: { settingsPath } });
  const r = run.results.find((x) => x.id === "app.settingsRead");
  check("the run carries an id and a timestamp", Boolean(run.runId && run.at));
  check("system info is recorded with the run", run.system.cores > 0 && Boolean(run.system.cpu));
  check("the benchmark produced the requested number of samples", r.samples === 5, `got ${r.samples}`);
  check("median is a real number", typeof r.median === "number" && r.median >= 0, `${r.median} ms`);
  check("raw values are kept, not just the summary", r.values.length === 5);
  check("only the requested benchmark ran", run.results.length === 1);

  console.log("\nA missing external tool skips rather than scoring zero\n");
  const missing = await bench.run({
    ids: ["ollama.decode", "llamacpp.decode"],
    ctx: { endpoints: { ollama: "http://127.0.0.1:59999", llamacpp: "http://127.0.0.1:59998" } },
  });
  check("both unreachable engines were skipped", missing.results.every((x) => x.skipped));
  check("skipped results carry a reason", missing.results.every((x) => x.reason && x.reason.length > 5));
  check("a skipped benchmark has a null median, never 0",
    missing.results.every((x) => x.median === null), JSON.stringify(missing.results.map((x) => x.median)));

  console.log("\nPersistence\n");
  check("the run was saved", bench.save(run).ok);
  const hist = bench.history(5);
  check("history returns the saved run", hist.length === 1 && hist[0].runId === run.runId);
  check("there is no baseline until one is set", bench.baseline() === null);
  check("setting a baseline succeeds", bench.setBaseline(run).ok);
  check("the baseline reads back", bench.baseline().runId === run.runId);

  console.log("\nRegression direction is per benchmark\n");
  const base = {
    runId: "base",
    results: [
      { id: "lower.better", median: 100, higherIsBetter: false },
      { id: "higher.better", median: 100, higherIsBetter: true },
    ],
  };
  const later = {
    results: [
      { id: "lower.better", median: 50, higherIsBetter: false },    // halved latency
      { id: "higher.better", median: 50, higherIsBetter: true },    // halved throughput
    ],
  };
  const diff = bench.compare(later, base);
  check("halved latency is an improvement", diff["lower.better"].verdict === "better",
    JSON.stringify(diff["lower.better"]));
  check("halved throughput is a regression", diff["higher.better"].verdict === "worse",
    JSON.stringify(diff["higher.better"]));
  check("the percentage is reported signed", diff["lower.better"].deltaPct === -50);

  const noise = bench.compare(
    { results: [{ id: "lower.better", median: 101, higherIsBetter: false }] },
    base,
  );
  check(`a ${bench.NOISE_FLOOR}% default floor keeps small drift from crying wolf`,
    noise["lower.better"].verdict === "same", JSON.stringify(noise["lower.better"]));

  console.log("\nThe noise floor is derived per benchmark, not shared\n");
  // The whole reason for this: a benchmark that repeats to 0.5% and one that
  // wanders by 10% cannot share a threshold without the threshold being wrong
  // for one of them.
  const tight = bench.noiseFloorFor({ median: 100, stddev: 0.5, samples: 10 });
  const loose = bench.noiseFloorFor({ median: 100, stddev: 6, samples: 10 });
  check("a tight benchmark gets a tight floor", tight.pct < 2 && tight.source === "derived",
    `±${tight.pct}%`);
  check("a noisy benchmark gets a wider floor", loose.pct > 10 && loose.source === "derived",
    `±${loose.pct}%`);
  check("the two floors genuinely differ", loose.pct > tight.pct * 3);
  check("floors never go below the clock-resolution minimum",
    bench.noiseFloorFor({ median: 100, stddev: 0, samples: 10 }).pct === bench.MIN_NOISE_FLOOR);
  check("floors are capped so one wild benchmark cannot mask everything",
    bench.noiseFloorFor({ median: 1, stddev: 99, samples: 10 }).pct === bench.MAX_NOISE_FLOOR);
  check("too few samples falls back to the declared floor",
    bench.noiseFloorFor({ median: 10, stddev: 1, samples: 1, noiseFloor: 6 }).source === "declared");
  check("no declared floor and no samples falls back to the default",
    bench.noiseFloorFor({ median: 10, samples: 1 }).pct === bench.NOISE_FLOOR);

  // Same delta, different scatter, opposite verdicts — the point of the change.
  const scattered = {
    results: [{ id: "x", median: 100, stddev: 6, samples: 10, higherIsBetter: false }],
  };
  const steady = {
    results: [{ id: "x", median: 100, stddev: 0.4, samples: 10, higherIsBetter: false }],
  };
  const later5 = { results: [{ id: "x", median: 105, higherIsBetter: false }] };
  check("a 5% change is noise for a scattered benchmark",
    bench.compare(later5, scattered).x.verdict === "same");
  check("the same 5% change is a real regression for a steady one",
    bench.compare(later5, steady).x.verdict === "worse");
  check("the floor used is reported alongside the verdict",
    typeof bench.compare(later5, steady).x.noiseFloor === "number"
      && bench.compare(later5, steady).x.noiseFloorSource === "derived");

  console.log("\nCalibration flags benchmarks that cannot resolve small changes\n");
  const cal = bench.calibration({
    results: [
      { id: "steady", name: "Steady", median: 100, stddev: 0.5, samples: 10, unit: "ms", skipped: false },
      { id: "wild", name: "Wild", median: 100, stddev: 40, samples: 10, unit: "ms", skipped: false },
      { id: "gone", name: "Gone", median: null, skipped: true },
    ],
  });
  check("skipped benchmarks are left out of calibration", cal.length === 2);
  check("coefficient of variation is reported", cal.find((c) => c.id === "steady").cvPct === 0.5);
  check("a steady benchmark is marked usable", cal.find((c) => c.id === "steady").trustworthy === true);
  check("a wild benchmark is marked untrustworthy", cal.find((c) => c.id === "wild").trustworthy === false);

  console.log("\nContext sweep and overhead\n");
  const ids = defs.map((d) => d.id);
  check("long-context decode exists for both engines",
    ids.includes("ollama.decodeLong") && ids.includes("llamacpp.decodeLong"));
  check("the app's own inference overhead is measured",
    ids.includes("inference.overhead"));
  const short = bench.makePrompt(0);
  const long = bench.makePrompt(bench.LONG_CONTEXT_TOKENS);
  check("the long prompt is substantially longer than the short one",
    long.length > short.length * 50, `${short.length} vs ${long.length} chars`);
  check("prompt generation is deterministic across calls",
    bench.makePrompt(bench.LONG_CONTEXT_TOKENS) === long);
  check("the long prompt lands near its token target",
    Math.abs(long.length / 4 - bench.LONG_CONTEXT_TOKENS) < bench.LONG_CONTEXT_TOKENS * 0.1,
    `~${Math.round(long.length / 4)} tokens`);

  const missingBaseline = bench.compare({ results: [{ id: "brand.new", median: 5, higherIsBetter: true }] }, base);
  check("a benchmark absent from the baseline is simply not compared",
    Object.keys(missingBaseline).length === 0);

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }

  console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
