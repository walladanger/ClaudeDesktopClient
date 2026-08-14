/**
 * Measurement harness shim. Must be imported BEFORE preview.jsx.
 *
 * The checked-in preview stub predates several api namespaces, so App.jsx
 * throws before it can mount. Everything unknown resolves to a "callable
 * namespace": simultaneously a no-op async function and an object whose every
 * property behaves the same way, so nested namespace calls resolve too. OVERRIDES supplies real-shaped data for the
 * calls whose results drive layout, so panels render with enough content to
 * actually overflow.
 */
const noop = () => {};

const OVERRIDES = {
  "settings.get": async () => ({
    windowLayout: "quadrants",
    paneAssignments: { "columns:a": "perf", "columns:b": "usage", "columns:c": "logs", "quadrants:a": "chat", "quadrants:b": "perf", "quadrants:c": "logs", "quadrants:d": "models", "quadrants:e": "health" },
    theme: "light", colorPreset: "ember", onboardingComplete: true, spellCheck: true,
  }),
  "usage.summary": async () => ({
    days: 30, total: 40, ok: 38, failed: 2, errorRate: 0.05, avgMs: 900,
    inputTokens: 1000000, outputTokens: 500000, toolCalls: 12, estimatedCostUsd: 1.2,
    byModel: Array.from({ length: 24 }, (_, i) => ({ provider: "ollama", model: `a-very-long-model-name-${i}`, requests: i, ms: i * 10, inTok: i * 100, outTok: i * 50, failed: 0, cost: 0, avgMs: i })),
    byDay: {}, topErrors: [],
  }),
  "usage.series": async (n = 7) => Array.from({ length: n }, (_, i) =>
    ({ day: `2026-08-${String(i + 1).padStart(2, "0")}`, requests: i, cloud: i, local: i, cost: 0.01 * i, inputTokens: 100 * i, outputTokens: 50 * i })),
  "logs.tail": async () => Array.from({ length: 200 }, (_, i) =>
    ({ ts: "2026-08-11T00:00:00Z", level: "info", scope: "main", event: `event.number.${i}`,
       message: "a reasonably long log line included purely to force vertical overflow" })),
  "logs.list": async () => [],
  "models.list": async () => ({ models: Array.from({ length: 40 }, (_, i) =>
    ({ provider: "ollama", id: `model-${i}`, name: `a-long-model-name-${i}`, group: "Local", available: true })) }),
  "plugins.tools": async () => Array.from({ length: 40 }, (_, i) =>
    ({ plugin: "filesystem", name: `tool_number_${i}`, description: "a description long enough to matter for layout" })),
  "metrics.sample": async () => ({
    at: Date.now(),
    cpu: { percent: 37.4, cores: 8, model: "AMD Ryzen 7 7800X3D 8-Core Processor" },
    memory: { totalGb: 67.8, usedGb: 22.4, freeGb: 45.4, percent: 33.0 },
    gpus: [
      { index: 0, name: "NVIDIA GeForce RTX 3090", vramTotalGb: 24.0, vramUsedGb: 2.2, vramPercent: 9.0, utilPercent: 12, tempC: 44 },
      { index: 1, name: "NVIDIA GeForce RTX 3090", vramTotalGb: 24.0, vramUsedGb: 0.1, vramPercent: 0.2, utilPercent: 0, tempC: 38 },
    ],
    gpu: { count: 2, vramTotalGb: 48.0, vramUsedGb: 2.3, vramPercent: 4.8, utilPercent: 6, available: true },
  }),
  "health.check": async () => Array.from({ length: 30 }, (_, i) => ({ name: `health check number ${i}`, ok: i % 3 !== 0 })),
};

// A value that works as a call, a nested call at any depth, or an event
// subscriber returning an unsubscribe function.
const callable = (ns) =>
  new Proxy(async () => ({}), {
    apply: () => Promise.resolve({}),
    get(_t, k) {
      if (k === "then" || typeof k === "symbol") return undefined;
      const key = `${ns}.${k}`;
      if (OVERRIDES[key]) return OVERRIDES[key];
      if (String(k).startsWith("on")) return () => noop;
      return callable(key);
    },
  });

const wrap = (real, ns = "") =>
  new Proxy(real ?? {}, {
    get(t, k) {
      if (k === "then" || typeof k === "symbol") return undefined;
      const key = ns ? `${ns}.${String(k)}` : String(k);
      if (OVERRIDES[key]) return OVERRIDES[key];
      if (k in t) {
        const v = t[k];
        return v && typeof v === "object" && !Array.isArray(v) ? wrap(v, key) : v;
      }
      if (String(k).startsWith("on")) return () => noop;
      return callable(key);
    },
  });

let held = wrap({});
Object.defineProperty(window, "api", {
  configurable: true,
  get: () => held,
  set: (v) => { held = wrap(v); },
});
