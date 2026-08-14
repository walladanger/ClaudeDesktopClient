/**
 * Local usage analytics.
 *
 * Every model request appends one JSONL record to
 * <userData>/usage/usage-YYYY-MM.jsonl. Nothing leaves the machine — this
 * exists so you can answer "what happened?" and "what is this costing?"
 * without a backend.
 */

const fs = require("fs");
const path = require("path");

let dir = null;

/** USD per million tokens. Cloud only; local models are free to run. */
const PRICING = {
  "claude-opus-4-1": { in: 15, out: 75 },
  "claude-sonnet-4-6": { in: 3, out: 15 },
  "claude-haiku-4-5": { in: 1, out: 5 },
};

function init(userDataPath) {
  dir = path.join(userDataPath, "usage");
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
}

function file(d = new Date()) {
  return path.join(dir, `usage-${d.toISOString().slice(0, 7)}.jsonl`);
}

function record(entry) {
  if (!dir) return;
  const row = { ts: new Date().toISOString(), ...entry };
  try { fs.appendFileSync(file(), JSON.stringify(row) + "\n"); } catch { /* never throw */ }
}

function readAll(days = 30) {
  if (!dir) return [];
  const cutoff = Date.now() - days * 86400000;
  const rows = [];
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort(); } catch { return []; }
  for (const f of files) {
    let lines;
    try { lines = fs.readFileSync(path.join(dir, f), "utf8").split("\n"); } catch { continue; }
    for (const l of lines) {
      if (!l.trim()) continue;
      try {
        const r = JSON.parse(l);
        if (new Date(r.ts).getTime() >= cutoff) rows.push(r);
      } catch { /* skip malformed */ }
    }
  }
  return rows;
}

function costOf(model, inTok, outTok) {
  const p = PRICING[model];
  if (!p) return 0;
  return (inTok / 1e6) * p.in + (outTok / 1e6) * p.out;
}

/** Aggregate stats for the Diagnostics panel. */
function summary(days = 30) {
  const rows = readAll(days);
  const byModel = {};
  const byDay = {};
  const errors = {};
  let ok = 0, failed = 0, totalMs = 0, inTok = 0, outTok = 0, toolCalls = 0, cost = 0;

  for (const r of rows) {
    if (r.ok) ok++; else { failed++; if (r.error) errors[r.error] = (errors[r.error] || 0) + 1; }
    totalMs += r.ms || 0;
    inTok += r.inputTokens || 0;
    outTok += r.outputTokens || 0;
    toolCalls += r.toolCalls || 0;
    const c = r.provider === "anthropic" ? costOf(r.model, r.inputTokens || 0, r.outputTokens || 0) : 0;
    cost += c;

    const key = `${r.provider}:${r.model}`;
    byModel[key] = byModel[key] || { provider: r.provider, model: r.model, requests: 0, ms: 0, inTok: 0, outTok: 0, failed: 0, cost: 0 };
    const m = byModel[key];
    m.requests++; m.ms += r.ms || 0; m.inTok += r.inputTokens || 0; m.outTok += r.outputTokens || 0;
    m.cost += c;
    if (!r.ok) m.failed++;

    const day = r.ts.slice(0, 10);
    byDay[day] = (byDay[day] || 0) + 1;
  }

  const total = ok + failed;
  return {
    days,
    total,
    ok,
    failed,
    errorRate: total ? failed / total : 0,
    avgMs: total ? Math.round(totalMs / total) : 0,
    inputTokens: inTok,
    outputTokens: outTok,
    toolCalls,
    estimatedCostUsd: Number(cost.toFixed(4)),
    byModel: Object.values(byModel).map((m) => ({
      ...m,
      avgMs: m.requests ? Math.round(m.ms / m.requests) : 0,
      cost: Number(m.cost.toFixed(4)),
    })).sort((a, b) => b.requests - a.requests),
    byDay,
    topErrors: Object.entries(errors).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([message, count]) => ({ message, count })),
  };
}

/** Full CSV export for spreadsheet analysis. */
/**
 * Time series for charting.
 *
 * Buckets by hour for short ranges and by day for long ones, and — importantly
 * — emits empty buckets too. A chart that silently skips quiet periods
 * misleads about volume.
 */
function series(days = 30) {
  const rows = readAll(days);
  const byHour = days <= 2;
  const bucketMs = byHour ? 3600e3 : 86400e3;
  const now = Date.now();
  const buckets = new Map();

  const keyFor = (t) => Math.floor(t / bucketMs) * bucketMs;
  for (let t = keyFor(now - days * 86400e3); t <= keyFor(now); t += bucketMs) {
    buckets.set(t, { t, requests: 0, failed: 0, inputTokens: 0, outputTokens: 0, cost: 0, ms: 0, cloud: 0, local: 0 });
  }

  for (const r of rows) {
    const k = keyFor(new Date(r.ts).getTime());
    const b = buckets.get(k);
    if (!b) continue;
    b.requests++;
    if (!r.ok) b.failed++;
    b.inputTokens += r.inputTokens || 0;
    b.outputTokens += r.outputTokens || 0;
    b.ms += r.ms || 0;
    if (r.provider === "anthropic") {
      b.cloud++;
      b.cost += costOf(r.model, r.inputTokens || 0, r.outputTokens || 0);
    } else {
      b.local++;
    }
  }

  return [...buckets.values()].map((b) => ({
    ...b,
    label: byHour
      ? new Date(b.t).toISOString().slice(11, 16)
      : new Date(b.t).toISOString().slice(5, 10),
    avgMs: b.requests ? Math.round(b.ms / b.requests) : 0,
    cost: Number(b.cost.toFixed(4)),
  }));
}

function toCsv(days = 90) {
  const rows = readAll(days);
  const cols = ["ts", "provider", "model", "ok", "ms", "inputTokens", "outputTokens", "toolCalls", "attachments", "error"];
  const esc = (v) => {
    const s = v === undefined || v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

function clear() {
  if (!dir) return;
  try { for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ }
}

module.exports = { init, record, summary, series, toCsv, readAll, clear, PRICING };
