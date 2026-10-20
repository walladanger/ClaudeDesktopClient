/**
 * Notes / annotations store.
 *
 * Production and fine-tuning notes: bugs, ideas and plain notes, each optionally
 * pinned to the part of the app they are about (a region chain, DOM path, size
 * and position) and a screenshot.
 *
 * APPEND-ONLY. <userData>/notes/notes.jsonl is only ever appended to. An edit,
 * a status change or a delete is a new event on the end of the file; the current
 * state of a note is the fold of its events. Nothing is rewritten and nothing is
 * removed, so the history of every note survives. Screenshots live beside it in
 * shots/ and exports are written to exports/ under a fresh timestamped name.
 *
 * This module is plain Node - no Electron - so it is unit-testable.
 */

const fs = require("fs");
const path = require("path");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

let root = null;
let listener = null;

const KINDS = ["bug", "idea", "note"];
const STATUSES = ["open", "plan", "doing", "done"];

function init(userDataPath) {
  root = path.join(userDataPath, "notes");
  for (const d of ["", "shots", "exports"]) {
    try { fs.mkdirSync(path.join(root, d), { recursive: true }); } catch { /* ignore */ }
  }
  return root;
}

const dir = () => root;
const eventsFile = () => path.join(root, "notes.jsonl");
const subscribe = (fn) => { listener = fn; };

let counter = 0;
function newId() {
  counter = (counter + 1) % 1296;
  return "n" + Date.now().toString(36) + counter.toString(36).padStart(2, "0");
}

function append(event) {
  if (!root) throw new Error("notes not initialised");
  const rec = { ts: new Date().toISOString(), ...event };
  fs.appendFileSync(eventsFile(), JSON.stringify(rec) + "\n");
  try { listener?.(rec); } catch { /* a subscriber must not break the write */ }
  return rec;
}

/** Decode a data: URL (PNG) to a Buffer, or null. */
function decodeDataUrl(url) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/s.exec(url || "");
  if (!m) return null;
  return { ext: m[1] === "jpeg" ? "jpg" : "png", buf: Buffer.from(m[2], "base64") };
}

/**
 * Add a note.
 * @param {object} n
 * @param {"bug"|"idea"|"note"} [n.kind]
 * @param {string} [n.text]
 * @param {object} [n.target]  where in the app it is about (region chain, selector, rect, window...)
 * @param {string} [n.shot]    data: URL of a screenshot
 * @param {object} [n.context] app version, view, etc.
 */
function add(n = {}) {
  const id = newId();
  const kind = KINDS.includes(n.kind) ? n.kind : "note";
  let shot = null;
  const img = decodeDataUrl(n.shot);
  if (img) {
    shot = `${id}.${img.ext}`;
    fs.writeFileSync(path.join(root, "shots", shot), img.buf);
  }
  const rec = append({
    op: "add", id, kind,
    text: String(n.text || "").slice(0, 20000),
    target: n.target || null,
    context: n.context || null,
    shot,
  });
  log.info("notes.added", { id, kind, region: n.target?.regionPath, hasShot: Boolean(shot) });
  return fold([rec])[0];
}

/** Edit text/kind/status/branch. Appends an event; the earlier state stays in the file. */
function update(id, patch = {}) {
  const clean = {};
  if (typeof patch.text === "string") clean.text = patch.text.slice(0, 20000);
  if (KINDS.includes(patch.kind)) clean.kind = patch.kind;
  // The plan: a markdown document. Every save is a new event, so every revision stays in the history.
  if (typeof patch.plan === "string") clean.plan = patch.plan.slice(0, 100000);
  // Which working branch the note is being done on (null = none). Set when a card is dragged onto a branch column.
  if (patch.branch === null || typeof patch.branch === "string") clean.branch = patch.branch ? patch.branch.slice(0, 200) : null;
  if (STATUSES.includes(patch.status)) clean.status = patch.status;
  if (!Object.keys(clean).length) return null;
  append({ op: "update", id, patch: clean });
  log.info("notes.updated", { id, ...clean, text: clean.text !== undefined ? "(edited)" : undefined });
  return get(id);
}

/** Hide a note. It stays in the file and can be restored. */
function remove(id) {
  append({ op: "delete", id });
  log.info("notes.hidden", { id });
  return true;
}
function restore(id) {
  append({ op: "restore", id });
  log.info("notes.restored", { id });
  return get(id);
}

function readEvents() {
  if (!root) return [];
  let raw = "";
  try { raw = fs.readFileSync(eventsFile(), "utf8"); } catch { return []; }
  const out = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a torn last line must not hide the rest */ }
  }
  return out;
}

/** Fold the event log into current note states, oldest first. */
function fold(events) {
  const byId = new Map();
  for (const e of events) {
    if (e.op === "add") {
      byId.set(e.id, {
        id: e.id, kind: e.kind, text: e.text, target: e.target, context: e.context,
        shot: e.shot, status: "open", branch: null, plan: "", planRevisions: 0, planUpdatedAt: null, deleted: false, createdAt: e.ts, updatedAt: e.ts, revisions: 0,
      });
    } else {
      const n = byId.get(e.id);
      if (!n) continue;
      n.updatedAt = e.ts;
      if (e.op === "update") {
        Object.assign(n, e.patch); n.revisions += 1;
        if (typeof e.patch.plan === "string") { n.planRevisions += 1; n.planUpdatedAt = e.ts; }
      }
      else if (e.op === "delete") n.deleted = true;
      else if (e.op === "restore") n.deleted = false;
    }
  }
  return [...byId.values()];
}

function list({ status, kind, includeDeleted = false } = {}) {
  return fold(readEvents())
    .filter((n) => includeDeleted || !n.deleted)
    .filter((n) => !status || n.status === status)
    .filter((n) => !kind || n.kind === kind)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); // newest first
}

/** Every event for one note, oldest first - plan revisions are the "plan" patches. Nothing is ever dropped. */
function history(id) {
  return readEvents().filter((e) => e.id === id).map((e) => ({ ts: e.ts, op: e.op, patch: e.patch || null }));
}

function get(id) { return fold(readEvents()).find((n) => n.id === id) || null; }

function shotPath(file) { return file ? path.join(root, "shots", path.basename(file)) : null; }

/** Read a screenshot back as a data: URL (for thumbnails in the panel). */
function shotDataUrl(file) {
  try {
    const p = shotPath(file);
    const ext = path.extname(p).slice(1) === "jpg" ? "jpeg" : "png";
    return `data:image/${ext};base64,${fs.readFileSync(p).toString("base64")}`;
  } catch { return null; }
}

/* ------------------------------- export -------------------------------- */

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

function whereLine(n) {
  const t = n.target;
  if (!t) return "";
  const bits = [];
  if (t.regionPath) bits.push(t.regionPath);
  if (t.selector) bits.push("`" + t.selector + "`");
  return bits.join(" - ");
}

/**
 * Write a production list: open items first, grouped bugs -> ideas -> notes,
 * with each screenshot linked. Written to exports/ with a fresh name every time.
 */
function exportMarkdown({ includeDone = true } = {}) {
  const all = list({}).slice().reverse(); // oldest first reads like a backlog
  const rows = all.filter((n) => includeDone || n.status !== "done");
  const lines = [
    "# Production list",
    "",
    `Generated ${new Date().toISOString()} - ${rows.filter((n) => n.status === "open").length} open, ${rows.filter((n) => n.status === "plan").length} planning, ` +
      `${rows.filter((n) => n.status === "doing").length} doing, ${rows.filter((n) => n.status === "done").length} done`,
    "",
  ];
  const section = (title, items) => {
    if (!items.length) return;
    lines.push(`## ${title}`, "");
    for (const n of items) {
      const box = n.status === "done" ? "[x]" : n.status === "doing" ? "[~]" : n.status === "plan" ? "[p]" : "[ ]";
      const first = (n.text || "(no text)").split("\n")[0];
      lines.push(`- ${box} **${n.kind}** ${first}  _(${n.id}, ${n.createdAt.slice(0, 16).replace("T", " ")})_`);
      const rest = (n.text || "").split("\n").slice(1).filter(Boolean);
      for (const r of rest) lines.push(`  ${r}`);
      const where = whereLine(n);
      if (where) lines.push(`  - where: ${where}`);
      if (n.target?.window && n.target.window !== "main") lines.push(`  - window: ${n.target.window}`);
      if (n.branch) lines.push(`  - branch: ${n.branch}`);
      if (n.plan) { lines.push("  - plan:"); for (const l of n.plan.split("\n")) lines.push(`    > ${l}`); }
      if (n.shot) lines.push(`  - screenshot: ![](../shots/${n.shot})`);
    }
    lines.push("");
  };
  section("Open", rows.filter((n) => n.status === "open"));
  section("Planning", rows.filter((n) => n.status === "plan"));
  section("Doing", rows.filter((n) => n.status === "doing"));
  section("Done", rows.filter((n) => n.status === "done"));
  const file = path.join(root, "exports", `production-list-${stamp()}.md`);
  fs.writeFileSync(file, lines.join("\n"));
  log.info("notes.exported", { format: "md", file, count: rows.length });
  return { file, count: rows.length };
}

/** Full-fidelity export: every note's current state, plus the whole event history. */
function exportJson() {
  const file = path.join(root, "exports", `notes-${stamp()}.json`);
  const data = { exportedAt: new Date().toISOString(), notes: list({ includeDeleted: true }), events: readEvents() };
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  log.info("notes.exported", { format: "json", file, count: data.notes.length });
  return { file, count: data.notes.length };
}

module.exports = {
  init, dir, setLogger, subscribe,
  add, update, remove, restore, list, get, history,
  shotPath, shotDataUrl, exportMarkdown, exportJson,
  KINDS, STATUSES,
};
