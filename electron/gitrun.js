/**
 * Git runner for the Git panel (main process).
 *
 * This is the ONLY host-specific part of the git tracker: it executes a
 * read-only `git <args>` in the chosen repository and returns stdout. All
 * parsing and UI logic lives in src/shared/gitCore.js, which is identical in
 * every host app. Plain Node - no Electron - so it is unit-testable.
 *
 * Read-only: only an allowlist of inspection subcommands may run, and flags
 * that can write files or execute configured programs are refused.
 */
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const ALLOWED = new Set(["log", "show", "status", "rev-parse", "for-each-ref", "diff", "rev-list", "describe"]);
const BLOCKED_FLAG = /^(--output(=|$)|-o$|--ext-diff|--textconv|--exec-path|--git-dir|--work-tree|--upload-pack|-c$|--config)/;

let repo = null;
let stateFile = null;
let log = { debug() {}, info() {}, warn() {}, error() {} };
const setLogger = (l) => { log = l; };

function check(args) {
  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === "string")) throw new Error("Bad git arguments");
  if (!ALLOWED.has(args[0])) throw new Error(`git ${args[0]} is not allowed (read-only)`);
  for (const a of args.slice(1)) {
    if (a === "--") break; // everything after is a path
    if (BLOCKED_FLAG.test(a)) throw new Error(`git flag ${a} is not allowed`);
  }
}

function run(args, cwd = repo) {
  return new Promise((resolve, reject) => {
    try { check(args); } catch (e) { return reject(e); }
    if (!cwd) return reject(new Error("No repository selected"));
    execFile("git", args, {
      cwd, timeout: 20000, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
    }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message).trim().split("\n")[0] || "git failed"));
      resolve(stdout);
    });
  });
}

/** Top-level directory of the repo containing `dir`, or null. */
async function toplevel(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return null;
    return (await run(["rev-parse", "--show-toplevel"], dir)).trim() || null;
  } catch { return null; }
}

/** Load the saved repo (or fall back to `fallbackDir`'s repo). */
async function init(userDataPath, fallbackDir) {
  stateFile = path.join(userDataPath, "git-tracker.json");
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(stateFile, "utf8")).repo; } catch { /* first run */ }
  repo = (saved && (await toplevel(saved))) || (fallbackDir && (await toplevel(fallbackDir))) || null;
  log.info("git.init", { repo });
  return repo;
}

async function setRepo(dir) {
  const top = await toplevel(dir);
  if (!top) return { ok: false, error: "That folder is not inside a git repository." };
  repo = top;
  try { if (stateFile) fs.writeFileSync(stateFile, JSON.stringify({ repo })); } catch { /* best effort */ }
  log.info("git.repoSet", { repo });
  return { ok: true, repo };
}

const getRepo = () => repo;

module.exports = { run, check, init, setRepo, getRepo, toplevel, setLogger, ALLOWED };
