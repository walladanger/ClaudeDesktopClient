/**
 * Exercises the real metrics module rather than reading its source.
 *
 * The two things worth guarding are the ones that are easy to get subtly
 * wrong and look plausible anyway: CPU percentages need two samples
 * differenced (a single os.cpus() read is cumulative since boot), and an
 * unmeasurable value must be null so the UI shows a dash - a zero would read
 * as a real measurement of an idle device.
 */
const metrics = require("./electron/metrics.js");
metrics.setLogger({ debug() {}, info() {}, warn() {}, error() {} });

let pass = 0, fail = 0;
const check = (n, ok, d = "") => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${n} ${d}`); ok ? pass++ : fail++; };
const burn = (ms) => { const t = Date.now(); while (Date.now() - t < ms) Math.sqrt(Math.random()); };

(async () => {
  console.log("\nShape and safety\n");
  const first = await metrics.sample();
  check("sample resolves with the documented shape",
    first && first.cpu && first.memory && Array.isArray(first.gpus) && first.gpu);
  check("first sample reports null CPU, not a fabricated number",
    first.cpu.percent === null, `got ${first.cpu.percent}`);
  check("core count is real", first.cpu.cores > 0, `${first.cpu.cores} cores`);

  console.log("\nMemory\n");
  const mem = first.memory;
  check("total memory is plausible", mem.totalGb > 0.1 && mem.totalGb < 4096, `${mem.totalGb} GB`);
  check("used + free reconciles with total",
    Math.abs(mem.usedGb + mem.freeGb - mem.totalGb) < 0.2);
  check("percent agrees with the byte figures",
    Math.abs(mem.percent - (mem.usedGb / mem.totalGb) * 100) < 1.5);

  console.log("\nCPU is differenced across two samples\n");
  burn(500);
  const second = await metrics.sample();
  check("second sample yields a real percentage",
    typeof second.cpu.percent === "number", `got ${second.cpu.percent}`);
  check("percentage is within 0-100", second.cpu.percent >= 0 && second.cpu.percent <= 100,
    `${second.cpu.percent}%`);
  check("busy CPU registers above idle", second.cpu.percent > 0, `${second.cpu.percent}%`);

  console.log("\nGPU degrades rather than failing\n");
  // This runs on machines with and without an NVIDIA driver, so assert the
  // invariant that holds either way: no card means nulls, never zeros.
  const g = second.gpu;
  if (g.available) {
    check("reported cards carry VRAM totals", second.gpus.every((x) => x.vramTotalGb > 0));
    check("aggregate VRAM equals the sum of the cards",
      Math.abs(g.vramTotalGb - second.gpus.reduce((a, x) => a + x.vramTotalGb, 0)) < 0.2);
    check("VRAM percent is within 0-100", g.vramPercent >= 0 && g.vramPercent <= 100);
  } else {
    check("no GPU means an empty list, not a fake entry", second.gpus.length === 0);
    check("unmeasurable VRAM is null, never 0", g.vramTotalGb === null && g.vramUsedGb === null);
    check("unmeasurable utilisation is null, never 0", g.utilPercent === null);
  }

  console.log("\nThe nvidia-smi subprocess is shared, not spawned per caller\n");
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 8 }, () => metrics.sample()));
  check("eight concurrent samples return promptly", Date.now() - t0 < 3000, `${Date.now() - t0}ms`);

  console.log("\nGPU power and clocks (1.3.7)\n");
  if (g.available) {
    // nvidia-smi reports [N/A] for these on some laptop and virtualised GPUs,
    // so the assertion is "null or sane", never "present".
    const sane = (v, hi) => v === null || (typeof v === "number" && v >= 0 && v < hi);
    check("power draw is null or plausible", second.gpus.every((x) => sane(x.powerW, 2000)));
    check("power percent is null or within 0-150",
      second.gpus.every((x) => x.powerPercent === null || (x.powerPercent >= 0 && x.powerPercent <= 150)));
    check("SM and memory clocks are null or plausible",
      second.gpus.every((x) => sane(x.clockSmMhz, 10000) && sane(x.clockMemMhz, 20000)));
  } else {
    check("no GPU means no fabricated power figure", second.gpu.powerW === null);
  }

  console.log("\nThis app's own footprint\n");
  const p = second.process;
  check("process section is present", Boolean(p));
  check("resident set size is real", p.rssMb > 1, `${p.rssMb} MB`);
  check("heap used does not exceed heap total", p.heapUsedMb <= p.heapTotalMb + 0.1);
  check("event-loop delay is measured, not guessed",
    typeof p.loop.meanMs === "number" && p.loop.meanMs >= 0, `${p.loop.meanMs} ms mean`);
  check("p99 is at least the mean", p.loop.p99Ms >= p.loop.meanMs - 0.01,
    `p99 ${p.loop.p99Ms} vs mean ${p.loop.meanMs}`);

  console.log("\nOptional monitors are opt-in\n");
  // The whole point of naming monitors is that unrequested ones cost nothing.
  // If this ever regresses, every Performance panel starts spawning tasklist
  // and hitting two HTTP endpoints twice a second.
  check("no monitors requested means no monitors returned",
    Object.keys(second.monitors || {}).length === 0);

  const withTokens = await metrics.sample({ monitors: ["tokens"] });
  check("requesting tokens returns exactly that monitor",
    Object.keys(withTokens.monitors).length === 1 && "tokens" in withTokens.monitors);
  check("an unavailable monitor says why rather than reporting zero",
    withTokens.monitors.tokens.available === false || withTokens.monitors.tokens.tokensPerSecond !== 0);

  const unreachable = await metrics.sample({
    monitors: ["ollama", "llamacpp"],
    endpoints: { ollama: "http://127.0.0.1:59999", llamacpp: "http://127.0.0.1:59998" },
  });
  check("an unreachable engine reports unavailable, not a fake reading",
    unreachable.monitors.ollama.available === false && unreachable.monitors.llamacpp.available === false);

  check("MONITORS is exported so the panel's toggles are derived",
    Array.isArray(metrics.MONITORS) && metrics.MONITORS.every((mo) => mo.id && mo.label));

  console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
