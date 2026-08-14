/**
 * Privacy gate.
 *
 * Strips identifying data out of messages before they leave the machine,
 * replacing each hit with a stable token ([EMAIL_1], [CARD_2]...). The
 * mapping stays local, so the model's reply can be rehydrated afterwards and
 * the user still sees real values.
 *
 * Detection is deterministic (regex + checksums) rather than model-based, so
 * it cannot hallucinate a miss and can be unit tested. An optional local-model
 * pass can catch names and addresses that regexes can't.
 */

function luhn(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** Order matters: most specific first, so a key isn't caught as something else. */
const RULES = [
  { type: "AWSKEY", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { type: "APIKEY", re: /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g },
  { type: "JWT", re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { type: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "IBAN", re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g },
  {
    type: "CARD",
    re: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: (m) => {
      const d = m.replace(/\D/g, "");
      return d.length >= 13 && d.length <= 19 && luhn(d);
    },
  },
  { type: "SSN", re: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  {
    type: "PHONE",
    re: /(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?|\d{2,4}[ .-])\d{3,4}[ .-]?\d{3,4}/g,
    // Reject anything that is really a slice of a longer digit run (order
    // numbers, serials). Over-redaction quietly degrades the prompt, so
    // precision matters as much as recall here.
    validate: (m, ctx) => {
      const digits = m.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 15) return false;
      if (ctx) {
        const after = ctx.full.slice(ctx.offset + m.length);
        const before = ctx.full.slice(0, ctx.offset);
        if (/^[ .-]?\d/.test(after)) return false;
        if (/\d[ .-]?$/.test(before)) return false;
      }
      return true;
    },
  },
  { type: "IPV4", re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  { type: "POSTCODE_UK", re: /\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/g },
];

/**
 * @param {string} text
 * @param {object} state  shared across a conversation so the same value always
 *                        maps to the same token
 */
function redactText(text, state) {
  if (typeof text !== "string" || !text) return text;
  const st = state;
  let out = text;

  for (const rule of RULES) {
    out = out.replace(rule.re, (match, ...rest) => {
      const offset = rest[rest.length - 2];
      const full = rest[rest.length - 1];
      if (rule.validate && !rule.validate(match, { offset, full })) return match;
      const key = `${rule.type}:${match}`;
      if (!st.map.has(key)) {
        st.counts[rule.type] = (st.counts[rule.type] || 0) + 1;
        const token = `[${rule.type}_${st.counts[rule.type]}]`;
        st.map.set(key, token);
        st.reverse.set(token, match);
      }
      return st.map.get(key);
    });
  }

  // User-supplied terms (project codenames, client names, internal hostnames)
  for (const term of st.customTerms) {
    if (!term) continue;
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    out = out.replace(re, (match) => {
      const key = `TERM:${match.toLowerCase()}`;
      if (!st.map.has(key)) {
        st.counts.TERM = (st.counts.TERM || 0) + 1;
        const token = `[TERM_${st.counts.TERM}]`;
        st.map.set(key, token);
        st.reverse.set(token, match);
      }
      return st.map.get(key);
    });
  }

  return out;
}

function newState(customTerms = []) {
  return { map: new Map(), reverse: new Map(), counts: {}, customTerms: customTerms.filter(Boolean) };
}

/** Redact an entire message array. Attachments are handled too. */
function redactMessages(messages, customTerms = []) {
  const state = newState(customTerms);
  const out = messages.map((m) => {
    if (m.raw) return m;
    const next = { ...m, content: redactText(m.content, state) };
    if (m.attachments?.length) {
      next.attachments = m.attachments.map((a) =>
        a.kind === "text" ? { ...a, text: redactText(a.text, state) } : a
      );
    }
    return next;
  });

  const total = [...state.map.keys()].length;
  return { messages: out, state, redactionCount: total, counts: { ...state.counts } };
}

/** Put the real values back into the model's reply. */
function rehydrate(text, state) {
  if (!text || !state?.reverse?.size) return text;
  let out = text;
  for (const [token, original] of state.reverse.entries()) {
    out = out.split(token).join(original);
  }
  return out;
}

/** Anything that still looks sensitive after redaction — a safety net for logs. */
function scan(text) {
  const full = String(text);
  const hits = [];
  for (const rule of RULES) {
    // Same validation path as redaction, including positional context, so the
    // safety net can never disagree with the gate that just ran.
    const re = new RegExp(rule.re.source, rule.re.flags);
    let count = 0;
    for (const m of full.matchAll(re)) {
      if (rule.validate && !rule.validate(m[0], { offset: m.index, full })) continue;
      count++;
    }
    if (count) hits.push({ type: rule.type, count });
  }
  return hits;
}

module.exports = { redactText, redactMessages, rehydrate, newState, scan, luhn, RULES };
