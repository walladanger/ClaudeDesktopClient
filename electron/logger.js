/**
 * Structured logger.
 *
 * Writes newline-delimited JSON to <userData>/logs/app-YYYY-MM-DD.jsonl so
 * logs are both human-readable and machine-parseable. Rotates on size,
 * prunes on age, and redacts secrets before anything touches disk.
 */

const fs = require("fs");
const path = require("path");

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const MAX_BYTES = 5 * 1024 * 1024; // rotate at 5 MB

let dir = null;
let minLevel = LEVELS.info;
let retentionDays = 14;
let onRecord = null;   // optional live subscriber (renderer log viewer)
let plainFile = null;  // human-readable mirror of the current session
let sessionId = null;
let sessionVersion = "";
const preInit = [];    // records emitted before init(), flushed on init

/**
 * Where pre-init records go the moment they happen.
 *
 * Buffering them in an array and flushing on init() is fine right up until the
 * process dies BEFORE init() - which is precisely the crash worth having a log
 * of. The buffer is memory, and memory does not survive a hard exit.
 *
 * So every pre-init record is also appended straight to a boot file in the
 * system temp directory, which needs no configuration and no Electron. If
 * startup completes normally these get folded into the real log and the boot
 * file is removed; if it doesn't, the file is sitting there afterwards.
 */
const bootFile = path.join(
  require("os").tmpdir(),
  `claudedesktopclient-boot-${process.pid}.log`,
);

function bootWrite(rec) {
  try {
    fs.appendFileSync(bootFile, `${rec.ts} ${rec.level} ${rec.scope} ${rec.event} ` +
      `${rec.data ? JSON.stringify(rec.data) : ""}\n`);
  } catch { /* a logger that throws is worse than one that misses a line */ }
}

/**
 * @param {string} [opts.logDir] absolute path to log into. Falls back to
 *   <userData>/logs when blank, unset, or not writable - a configured drive
 *   that isn't present must not stop the app from logging at all.
 */
function init({ userDataPath, level = "info", retention = 14, appVersion = "", logDir = "" } = {}) {
  const fallback = path.join(userDataPath, "logs");
  dir = fallback;

  if (logDir) {
    try {
      fs.mkdirSync(logDir, { recursive: true });
      // mkdir succeeding is not proof of writability on Windows shares and
      // removable drives, so prove it before committing to the location.
      const probe = path.join(logDir, ".write-test");
      fs.writeFileSync(probe, "");
      fs.unlinkSync(probe);
      dir = logDir;
    } catch (e) {
      dir = fallback;
      preInit.push({
        ts: new Date().toISOString(), level: "warn", scope: "logger",
        event: "logDirUnusable", data: { logDir, error: e.message, using: fallback },
      });
    }
  }
  minLevel = LEVELS[level] ?? LEVELS.info;
  retentionDays = retention;
  sessionId = new Date().toISOString().replace(/[:.]/g, "-");
  sessionVersion = appVersion || "";

  try {
    fs.mkdirSync(dir, { recursive: true });
    prune();

    // A plain-text mirror of this session only, so "send me your log" is one
    // small, readable file rather than a haystack. The PREVIOUS session's copy
    // is moved into sessions/ before this one starts - logs are only ever
    // added to, never replaced or deleted.
    plainFile = path.join(dir, "session-latest.log");
    archivePreviousSession(plainFile);
    fs.writeFileSync(plainFile,
      `ClaudeDesktopClient v${appVersion || "?"} — session log\nstarted ${new Date().toISOString()}\n` +
      `${"=".repeat(60)}\n`);
  } catch (e) {
    console.error("logger init failed:", e.message);
  }

  // Anything logged before the logger was ready still gets written.
  const buffered = preInit.splice(0, preInit.length);
  for (const rec of buffered) persist(rec);
  if (buffered.length) {
    write("info", "logger", "flushedPreInitRecords", { count: buffered.length, dir });
  }

  // Startup got far enough to have a real log, so the emergency copy is now
  // redundant. Anything left in tmp is therefore a startup that did NOT get
  // this far, which is exactly what makes a stray boot file meaningful.
  try { fs.unlinkSync(bootFile); } catch { /* never existed, or already gone */ }
}

function setLevel(level) { minLevel = LEVELS[level] ?? LEVELS.info; }
function subscribe(fn) { onRecord = fn; }
function logDir() { return dir; }

/* ----------------------------- redaction ----------------------------- */

const SECRET_KEY = /(api[-_]?key|secret|token|password|authorization|bearer)/i;
const SECRET_VALUE = /\b(sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})\b/g;

function redact(value, depth = 0) {
  if (depth > 6) return "[deep]";
  if (typeof value === "string") return value.replace(SECRET_VALUE, "[redacted]");
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

/* ------------------------------ writing ------------------------------ */

function currentFile() {
  const day = new Date().toISOString().slice(0, 10);
  const v = sessionVersion ? `-v${sessionVersion}` : "";
  return path.join(dir, `app-${day}${v}.jsonl`);
}

function rotateIfNeeded(file) {
  try {
    const { size } = fs.statSync(file);
    if (size < MAX_BYTES) return;
    fs.renameSync(file, file.replace(/\.jsonl$/, `.${Date.now()}.jsonl`));
  } catch { /* file may not exist yet */ }
}

/**
 * Logs are append-only: nothing here ever deletes a log file. "Retention" now
 * means "move out of the live folder into archive/", so the viewer and
 * tail() stay fast while the full history is still on disk.
 */
function moveInto(subdir, file) {
  const destDir = path.join(dir, subdir);
  fs.mkdirSync(destDir, { recursive: true });
  let dest = path.join(destDir, path.basename(file));
  if (fs.existsSync(dest)) {
    // Never overwrite something already archived.
    dest = path.join(destDir, `${Date.now()}-${path.basename(file)}`);
  }
  fs.renameSync(file, dest);
}

function archivePreviousSession(file) {
  try {
    const st = fs.statSync(file);
    if (!st.size) return;
    const stamp = st.mtime.toISOString().replace(/[:.]/g, "-");
    const dest = path.join(dir, "sessions");
    fs.mkdirSync(dest, { recursive: true });
    let target = path.join(dest, `session-${stamp}.log`);
    if (fs.existsSync(target)) target = path.join(dest, `session-${stamp}-${Date.now()}.log`);
    fs.renameSync(file, target);
  } catch { /* first launch: nothing to archive */ }
}

function prune() {
  if (!dir || !(retentionDays > 0)) return;
  const cutoff = Date.now() - retentionDays * 86400000;
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isFile() && f !== "session-latest.log" && st.mtimeMs < cutoff) moveInto("archive", p);
    }
  } catch { /* best effort */ }
}

/** Write one already-built record to disk, in both formats. */
function persist(record) {
  if (!dir) return;
  const file = currentFile();
  rotateIfNeeded(file);
  try { fs.appendFileSync(file, JSON.stringify(record) + "\n"); } catch { /* never throw from logging */ }

  if (plainFile) {
    const extra = Object.entries(record)
      .filter(([k]) => !["ts", "level", "scope", "event"].includes(k))
      .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`)
      .join(" ");
    const line = `${record.ts.slice(11, 23)}  ${record.level.toUpperCase().padEnd(5)} ${record.scope.padEnd(9)} ${record.event}${extra ? "  " + extra : ""}\n`;
    try { fs.appendFileSync(plainFile, line); } catch { /* ignore */ }
  }
}

function write(level, scope, event, data) {
  if (LEVELS[level] < minLevel) return;
  const record = {
    ts: new Date().toISOString(),
    level,
    scope,
    event,
    ...(data ? redact(data) : {}),
  };

  // Always mirror to stdout so a terminal launch shows activity live.
  const tag = `[${level}] ${scope}: ${event}`;
  if (level === "error") console.error(tag, data?.error || "");
  else if (level === "warn") console.warn(tag);
  else console.log(tag);

  // Before init() there is no configured destination yet. Hold the record for
  // the real log, but also put it on disk immediately — the buffer alone would
  // vanish with the process if startup is what crashed.
  if (!dir) {
    preInit.push(record);
    if (preInit.length > 500) preInit.shift();
    bootWrite(record);
    return;
  }

  persist(record);
  try { onRecord?.(record); } catch { /* ignore */ }
}

const scoped = (scope) => ({
  debug: (event, data) => write("debug", scope, event, data),
  info: (event, data) => write("info", scope, event, data),
  warn: (event, data) => write("warn", scope, event, data),
  error: (event, data) => write("error", scope, event, data),
});

/* ------------------------------ reading ------------------------------ */

/** Most recent entries, newest first. */
function tail({ limit = 300, level = "debug", search = "" } = {}) {
  if (!dir) return [];
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort().reverse();
  } catch { return []; }

  const min = LEVELS[level] ?? 0;
  const needle = search.toLowerCase();
  const out = [];

  for (const f of files) {
    let lines;
    try { lines = fs.readFileSync(path.join(dir, f), "utf8").split("\n"); } catch { continue; }
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i].trim();
      if (!l) continue;
      let rec;
      try { rec = JSON.parse(l); } catch { continue; }
      if ((LEVELS[rec.level] ?? 0) < min) continue;
      if (needle && !l.toLowerCase().includes(needle)) continue;
      out.push(rec);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Path of the readable single-session log, for "send me your log". */
function sessionLogPath() { return plainFile; }

function stats() {
  if (!dir) return { files: 0, bytes: 0 };
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl"));
    const bytes = files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
    return { files: files.length, bytes };
  } catch { return { files: 0, bytes: 0 }; }
}

/**
 * "Clear" empties the live log folder, but the files are moved to
 * archive/cleared-<time>/ rather than deleted.
 */
function clear() {
  if (!dir) return;
  try {
    const batch = `archive/cleared-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isFile() && p !== plainFile) moveInto(batch, p);
    }
  } catch { /* ignore */ }
}

module.exports = { init, setLevel, subscribe, scoped, tail, stats, clear, prune, logDir, sessionLogPath, redact, LEVELS };
