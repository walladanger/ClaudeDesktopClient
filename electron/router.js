/**
 * Sidechain router.
 *
 * A cheap local model acts as the control signal; the expensive cloud model is
 * ducked in only when the signal says it's warranted. Two stages:
 *
 *   1. Heuristics — deterministic, free, catch the obvious cases.
 *   2. Local triage — only for genuinely ambiguous requests, one short call
 *      to a small local model returning SIMPLE or COMPLEX.
 *
 * Modes: off | auto | local-only | cloud-only
 */

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

const COMPLEX_HINTS = /\b(architect|refactor|prove|derive|optimi[sz]e|trade-?offs?|design a|strategy|analy[sz]e|critique|debug|why does|explain why|compare .* (and|vs)|edge cases?|security|migrate)\b/i;
const SIMPLE_HINTS = /\b(what is|who is|when (is|was|did)|define|spell|translate|convert|capital of|summari[sz]e briefly|tl;?dr|rephrase|shorter)\b/i;

/**
 * Deterministic first pass.
 * @returns {{verdict:'local'|'cloud'|'unsure', reason:string, score:number}}
 */
function heuristics(messages, opts = {}) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const text = typeof last?.content === "string" ? last.content : "";
  const atts = messages.reduce((n, m) => n + (m.attachments?.length || 0), 0);
  const hasPdfOrImage = messages.some((m) => (m.attachments || []).some((a) => a.kind === "pdf" || a.kind === "image"));
  const chars = messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
  const turns = messages.filter((m) => m.role === "user").length;

  let score = 0;
  const why = [];

  if (hasPdfOrImage) { score += 5; why.push("pdf/image attachment"); }
  if (atts > 0 && !hasPdfOrImage) { score += 1; why.push("attachment"); }
  if (chars > (opts.longContextChars || 6000)) { score += 3; why.push("long context"); }
  if (turns > 6) { score += 1; why.push("long thread"); }
  if (/```/.test(text)) { score += 2; why.push("code block"); }
  if (COMPLEX_HINTS.test(text)) { score += 3; why.push("complex phrasing"); }
  if (SIMPLE_HINTS.test(text)) { score -= 3; why.push("simple phrasing"); }
  if (text.length < 60) { score -= 2; why.push("very short prompt"); }
  if (opts.toolsActive) { score += 2; why.push("tools active"); }

  const escalateAt = opts.escalateAt ?? 3;
  const keepLocalAt = opts.keepLocalAt ?? -1;

  if (score >= escalateAt) return { verdict: "cloud", reason: why.join(", ") || "heuristic", score };
  if (score <= keepLocalAt) return { verdict: "local", reason: why.join(", ") || "heuristic", score };
  return { verdict: "unsure", reason: why.join(", ") || "no strong signal", score };
}

/** One short local call. Returns 'cloud' | 'local' | null when unavailable. */
async function triage({ messages, triageTarget, settings, runOnce, signal }) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const text = (typeof last?.content === "string" ? last.content : "").slice(0, 1500);
  if (!text) return null;

  const prompt = [
    { role: "user", content:
`Classify the difficulty of the request below. Answer with exactly one word: SIMPLE or COMPLEX.

SIMPLE = factual lookup, definition, translation, formatting, short rewrite.
COMPLEX = multi-step reasoning, code architecture, analysis, debugging, nuanced judgement, long synthesis.

Request:
"""
${text}
"""

Answer:` },
  ];

  try {
    const out = await runOnce({
      settings: { ...settings, maxTokens: 5, temperature: 0, systemPrompt: "" },
      target: triageTarget,
      messages: prompt,
      tools: [],
      signal,
    });
    const verdict = /COMPLEX/i.test(out.text || "") ? "cloud" : "local";
    return { verdict, raw: (out.text || "").trim().slice(0, 20), ms: out.ms, tokens: out.usage };
  } catch (e) {
    log.warn("triage.failed", { error: e.message });
    return null;
  }
}

/**
 * Decide which model handles this turn.
 * @returns {{target, mode, reason, escalated, triage?:object, score?:number}}
 */
async function route({ messages, settings, models, requested, toolsActive, runOnce, signal }) {
  const cfg = settings.routing || {};
  const mode = cfg.mode || "off";

  const cloudAvailable = models.some((m) => m.provider === "anthropic" && m.available);
  const localModels = models.filter((m) => m.provider !== "anthropic" && m.available);
  const pick = (id) => models.find((m) => `${m.provider}:${m.id}` === id && m.available);

  const cloudTarget = pick(cfg.cloudModel) || models.find((m) => m.provider === "anthropic" && m.available);
  const localTarget = pick(cfg.localModel) || localModels[0];
  const triageTarget = pick(cfg.triageModel) || localTarget;

  if (mode === "off") return { target: requested, mode, reason: "routing disabled", escalated: false };

  if (mode === "local-only") {
    if (!localTarget) return { target: requested, mode, reason: "no local model available", escalated: false };
    return { target: localTarget, mode, reason: "forced local", escalated: false };
  }

  if (mode === "cloud-only") {
    if (!cloudTarget) return { target: requested, mode, reason: "no cloud model available", escalated: false };
    return { target: cloudTarget, mode, reason: "forced cloud", escalated: true };
  }

  // auto
  if (!localTarget) return { target: cloudTarget || requested, mode, reason: "no local model to triage with", escalated: true };
  if (!cloudAvailable) return { target: localTarget, mode, reason: "no cloud key configured", escalated: false };

  const h = heuristics(messages, {
    toolsActive,
    escalateAt: cfg.escalateAt,
    keepLocalAt: cfg.keepLocalAt,
    longContextChars: cfg.longContextChars,
  });

  if (h.verdict !== "unsure") {
    const target = h.verdict === "cloud" ? cloudTarget : localTarget;
    log.info("route.heuristic", { verdict: h.verdict, score: h.score, reason: h.reason, model: target?.id });
    return { target, mode, reason: h.reason, score: h.score, escalated: h.verdict === "cloud", triage: null };
  }

  if (cfg.useModelTriage === false) {
    log.info("route.default", { score: h.score, model: localTarget?.id });
    return { target: localTarget, mode, reason: `ambiguous (${h.reason}), defaulted local`, score: h.score, escalated: false };
  }

  const t = await triage({ messages, triageTarget, settings, runOnce, signal });
  if (!t) {
    return { target: localTarget, mode, reason: "triage unavailable, defaulted local", score: h.score, escalated: false };
  }

  const target = t.verdict === "cloud" ? cloudTarget : localTarget;
  log.info("route.triage", { verdict: t.verdict, raw: t.raw, triageMs: t.ms, model: target?.id });
  return {
    target, mode, escalated: t.verdict === "cloud", score: h.score,
    reason: `local triage said ${t.raw || t.verdict}`,
    triage: { model: triageTarget?.id, ms: t.ms, verdict: t.verdict },
  };
}

module.exports = { route, heuristics, triage, setLogger };
