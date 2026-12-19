/* Notes store + append-only logging. Pure Node, no Electron. */
const fs = require("fs"), path = require("path"), os = require("os");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

// 1x1 transparent PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdcnotes-"));
const notes = require("./electron/notes");
notes.init(tmp);

console.log("\n1) Adding notes");
const events = [];
notes.subscribe((e) => events.push(e));
const a = notes.add({ kind: "bug", text: "Send button clips\nonly in Priority layout", shot: PNG,
  target: { regionPath: "Chat > Composer > Send", selector: "div.composer > button", window: "main", rect: { x: 1, y: 2, w: 30, h: 30 } } });
const b = notes.add({ kind: "idea", text: "Pin favourite panels" });
const c = notes.add({ kind: "nonsense", text: "falls back to note" });
check("returns the created note", a.id && a.kind === "bug" && a.status === "open");
check("unknown kind falls back to note", c.kind === "note");
check("screenshot written to shots/", a.shot && fs.existsSync(path.join(tmp, "notes", "shots", a.shot)));
check("note without a screenshot has none", b.shot === null);
check("subscribers are told about every write", events.length === 3 && events[0].op === "add");
check("ids are unique", new Set([a.id, b.id, c.id]).size === 3);

console.log("\n2) Append-only history");
const file = path.join(tmp, "notes", "notes.jsonl");
const sizeBefore = fs.statSync(file).size;
const headBefore = fs.readFileSync(file, "utf8");
notes.update(a.id, { status: "done" });
notes.update(a.id, { text: "Send button clips in Priority layout (fixed in 1.4)" });
notes.remove(b.id);
const after = fs.readFileSync(file, "utf8");
check("file only grew", fs.statSync(file).size > sizeBefore);
check("earlier lines untouched byte-for-byte", after.startsWith(headBefore));
check("original text still present in history", after.includes("only in Priority layout"));
const got = notes.get(a.id);
check("current state reflects the edits", got.status === "done" && got.text.includes("fixed in 1.4") && got.revisions === 2);
check("update with nothing valid is a no-op", notes.update(a.id, { status: "bogus" }) === null);

console.log("\n3) Listing and filtering");
check("deleted notes are hidden...", !notes.list().some((n) => n.id === b.id));
check("...but kept and retrievable", notes.list({ includeDeleted: true }).some((n) => n.id === b.id && n.deleted));
check("restore brings it back", notes.restore(b.id).deleted === false && notes.list().some((n) => n.id === b.id));
check("filter by status", notes.list({ status: "done" }).length === 1 && notes.list({ status: "open" }).length === 2);
check("filter by kind", notes.list({ kind: "idea" }).length === 1);
check("newest first", notes.list()[0].createdAt >= notes.list()[1].createdAt);
check("thumbnail round-trips", (notes.shotDataUrl(a.shot) || "").startsWith("data:image/png;base64,"));

console.log("\n4) A torn last line does not hide earlier notes");
fs.appendFileSync(file, '{"op":"add","id":"broken","ki');
check("still lists everything", notes.list().length === 3);
const recovery = notes.add({ text: "Recovered after a torn line" });
check("the next append is independently readable", notes.get(recovery.id)?.text === recovery.text);

console.log("\n5) Export");
const md = notes.exportMarkdown();
const text = fs.readFileSync(md.file, "utf8");
check("markdown production list written to exports/", md.file.includes(path.join("notes", "exports")) && md.count === 4);
check("contains the region path", text.includes("Chat > Composer > Send"));
check("links the screenshot relative to exports/", text.includes(`../shots/${a.shot}`));
check("marks done items", /- \[x\] \*\*bug\*\*/.test(text) && /- \[ \] \*\*idea\*\*/.test(text));
const js = notes.exportJson();
const parsed = JSON.parse(fs.readFileSync(js.file, "utf8"));
check("json export carries notes and full event history", parsed.notes.length === 4 && parsed.events.length === 8);
const md2 = notes.exportMarkdown();
check("exports never overwrite each other", md2.file !== md.file && fs.readFileSync(md.file, "utf8") === text);

console.log("\n6) Logger is append-only");
const logger = require("./electron/logger");
const ltmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdcappend-"));
logger.init({ userDataPath: ltmp, level: "debug", appVersion: "1.0" });
logger.scoped("t").info("first.session.line");
const ldir = path.join(ltmp, "logs");
const firstSession = fs.readFileSync(path.join(ldir, "session-latest.log"), "utf8");
logger.init({ userDataPath: ltmp, level: "debug", appVersion: "1.0" }); // simulate relaunch
logger.scoped("t").info("second.session.line");
const archived = fs.readdirSync(path.join(ldir, "sessions"));
check("previous session log is kept, not overwritten", archived.length === 1 &&
  fs.readFileSync(path.join(ldir, "sessions", archived[0]), "utf8") === firstSession);
check("latest log is just the new session", !fs.readFileSync(path.join(ldir, "session-latest.log"), "utf8").includes("first.session.line"));
const jsonl = fs.readdirSync(ldir).filter((f) => f.endsWith(".jsonl"));
const day = fs.readFileSync(path.join(ldir, jsonl[0]), "utf8");
check("daily jsonl carries BOTH sessions", day.includes("first.session.line") && day.includes("second.session.line"));
logger.clear();
check("clear() empties the live folder", !fs.readdirSync(ldir).some((f) => f.endsWith(".jsonl")));
const cleared = fs.readdirSync(path.join(ldir, "archive"));
const inCleared = cleared.length && fs.readdirSync(path.join(ldir, "archive", cleared[0]));
check("...but the files are moved to archive/, not deleted", inCleared && inCleared.some((f) => f.endsWith(".jsonl")));

console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(ltmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
