const fs = require("fs"), path = require("path"), os = require("os");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdc-"));
const logger = require("./electron/logger");
const telemetry = require("./electron/telemetry");

let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

logger.init({ userDataPath: tmp, level: "info" });
telemetry.init(tmp);
const log = logger.scoped("test");

console.log("\n1) Logging + redaction");
log.info("chat.start", { model: "claude-sonnet-4-6", anthropicApiKey: "sk-ant-SUPERSECRET123456789" });
log.debug("should.not.appear", {});
log.error("tool.error", { tool: "fs__read", error: "ENOENT", note: "key sk-ant-INLINE9876543210 inside text" });

const file = fs.readdirSync(path.join(tmp, "logs"))[0];
const raw = fs.readFileSync(path.join(tmp, "logs", file), "utf8");
check("writes JSONL to logs dir", raw.trim().split("\n").length === 2, `got ${raw.trim().split("\n").length} lines`);
check("redacts secret-named keys", raw.includes('"anthropicApiKey":"[redacted]"'));
check("redacts inline key patterns", !raw.includes("INLINE9876543210") && raw.includes("[redacted]"));
check("respects log level (debug filtered)", !raw.includes("should.not.appear"));
check("every line is valid JSON", raw.trim().split("\n").every(l => { try { JSON.parse(l); return true } catch { return false } }));

console.log("\n2) Log querying");
const errs = logger.tail({ level: "error" });
check("filters by level", errs.length === 1 && errs[0].event === "tool.error", JSON.stringify(errs.map(e=>e.event)));
const found = logger.tail({ search: "fs__read" });
check("full-text search works", found.length === 1);
check("newest first ordering", logger.tail({})[0].event === "tool.error");
check("stats report size", logger.stats().files === 1 && logger.stats().bytes > 0);

console.log("\n3) Usage telemetry + cost");
telemetry.record({ type:"chat", provider:"anthropic", model:"claude-sonnet-4-6", ok:true, ms:1200, inputTokens:1_000_000, outputTokens:1_000_000, toolCalls:2 });
telemetry.record({ type:"chat", provider:"ollama", model:"llama3.1:8b", ok:true, ms:800, inputTokens:500, outputTokens:900, toolCalls:0 });
telemetry.record({ type:"chat", provider:"anthropic", model:"claude-sonnet-4-6", ok:false, ms:300, error:"HTTP 429 — rate limit" });

const s = telemetry.summary(30);
check("counts requests", s.total === 3 && s.ok === 2 && s.failed === 1);
check("computes error rate", Math.abs(s.errorRate - 1/3) < 0.001, String(s.errorRate));
check("sums tokens", s.inputTokens === 1000500 && s.outputTokens === 1000900);
check("estimates cloud cost ($3 in + $15 out per Mtok)", Math.abs(s.estimatedCostUsd - 18) < 0.01, "$" + s.estimatedCostUsd);
check("local model costs nothing", s.byModel.find(m => m.provider === "ollama").cost === 0);
check("breaks down per model", s.byModel.length === 2);
check("surfaces top errors", s.topErrors[0].message.includes("429"));
check("tracks tool calls", s.toolCalls === 2);

console.log("\n4) CSV export");
const csv = telemetry.toCsv(30);
check("has header row", csv.split("\n")[0] === "ts,provider,model,ok,ms,inputTokens,outputTokens,toolCalls,attachments,error");
check("one row per request", csv.trim().split("\n").length === 4);
check("escapes commas in errors", csv.includes('"HTTP 429 — rate limit"') || !csv.includes("rate limit,"));

console.log("\n5) Diagnostics bundle");
const diag = require("./electron/diagnostics");
const b = diag.build({
  app: { getName:()=> "test", getVersion:()=> "1.0.0", isPackaged:false },
  settings: { anthropicApiKey:"sk-ant-LEAK", theme:"dark", chats:[{id:1}], endpoints:{ollama:"http://localhost:11434"} },
  pluginStatus: { memory: { connected:true, toolCount:9 } },
  models: [{ provider:"ollama", id:"llama3.1:8b", available:true }],
});
check("never leaks the API key", !JSON.stringify(b).includes("sk-ant-LEAK"));
check("reports key as set without value", b.settings.anthropicApiKey === "[set]");
check("omits conversation content", b.settings.chats === undefined && b.chatCount === 1);
check("includes system info", b.system.platform === process.platform && b.app.node === process.versions.node);
check("includes usage summary", b.usage.total === 3);
check("includes recent logs", b.logs.recent.length >= 2);

console.log("\n6) Retention (archive, never delete)");
const old = path.join(tmp, "logs", "app-2020-01-01.jsonl");
fs.writeFileSync(old, '{"ts":"2020-01-01"}\n');
fs.utimesSync(old, new Date("2020-01-01"), new Date("2020-01-01"));
logger.prune();
check("moves logs past retention out of the live folder", !fs.existsSync(old));
check("...into archive/, intact", fs.readFileSync(path.join(tmp, "logs", "archive", "app-2020-01-01.jsonl"), "utf8").includes("2020-01-01"));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
