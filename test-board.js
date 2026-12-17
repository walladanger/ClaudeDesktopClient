/* Board core + the Notes store's doing/branch support + gitCore.workBranches on a real repo. Pure Node. */
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

(async () => {
  const board = await import("./src/shared/boardCore.js");
  const core = await import("./src/shared/gitCore.js");
  const gitrun = require("./electron/gitrun");
  const notes = require("./electron/notes");

  console.log("\n1) columns");
  const it = (id, status, branch = null) => ({ id, status, branch });
  const items = [it("a", "open"), it("b", "open"), it("c", "doing", "feat-x"), it("d", "doing", "feat-y"), it("e", "doing", "feat-y"), it("f", "done"), it("g", "doing", "old-gone"), it("h", "doing")];
  const work = { base: "main", branches: [{ name: "feat-x", ahead: 3 }, { name: "feat-y", ahead: 1, current: true }, { name: "empty", ahead: 0 }] };
  const b = board.buildBoard({ items, work });
  const ids = b.columns.map((c) => c.id);
  check("two working branches give two in-progress columns, between Open and Done", ids.join() === "open,plan,doing,branch:feat-y,branch:feat-x,branch:old-gone,done", ids.join());
  check("current branch first", b.columns[3].branch === "feat-y" && b.columns[3].current);
  check("cards land in their column", b.columns.find((c) => c.id === "branch:feat-y").items.map((i) => i.id).join() === "d,e" && b.columns[0].items.length === 2 && b.columns.at(-1).items[0].id === "f");
  check("a branch with nothing ahead and no cards gets no column", !ids.includes("branch:empty"));
  check("card on a deleted branch keeps a (flagged) column - nothing disappears", b.columns.find((c) => c.id === "branch:old-gone").missing === true);
  check("doing card with no branch goes to the plain Doing column", b.columns[2].items.map((i) => i.id).join() === "h");
  const solo = board.buildBoard({ items: [it("a", "open")], work: { base: "main", branches: [] } });
  check("main-only workflow: Open / Doing / Done", solo.columns.map((c) => c.id).join() === "open,plan,doing,done");
  check("plain Doing column hidden once branches exist and it is empty", board.buildBoard({ items: [it("c", "doing", "feat-x")], work }).columns.every((c) => c.id !== "doing"));

  console.log("\n2) moving");
  check("to a branch column = doing on that branch", JSON.stringify(board.moveTo({ kind: "branch", branch: "feat-x" })) === '{"status":"doing","branch":"feat-x"}');
  check("to Open clears the branch", board.moveTo({ kind: "open" }).branch === null && board.moveTo({ kind: "open" }).status === "open");
  check("to Done keeps the branch it was done on", board.moveTo({ kind: "done" }).status === "done" && !("branch" in board.moveTo({ kind: "done" })));
  const idle = board.buildBoard({ items: [it("m", "doing", "merged-b"), it("w", "doing", "feat-x")], work: { base: "main", branches: [{ name: "merged-b", ahead: 0 }, { name: "feat-x", ahead: 2 }] } });
  check("finishable = cards on branches with nothing ahead", board.finishable(idle).join() === "m");
  check("columnOf", board.columnOf(b, "e").id === "branch:feat-y");

  const pb = board.buildBoard({ items: [it("p1", "plan"), it("o1", "open")], work });
  check("plan cards sit in their own Plan column, between Open and the work", pb.columns[1].id === "plan" && pb.columns[1].items.map((i) => i.id).join() === "p1" && pb.columns[0].items.map((i) => i.id).join() === "o1");
  check("moving to Plan = status plan, no branch", JSON.stringify(board.moveTo({ kind: "plan" })) === '{"status":"plan","branch":null}');

  console.log("\n3) notes store: doing + branch, append-only");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdcboard-"));
  notes.init(tmp);
  const n = notes.add({ kind: "bug", text: "Composer loses focus" });
  check("new notes start open with no branch", n.status === "open" && n.branch === null);
  const before = fs.readFileSync(path.join(tmp, "notes", "notes.jsonl"), "utf8");
  const d = notes.update(n.id, { status: "doing", branch: "feat-x" });
  check("update to doing on a branch", d.status === "doing" && d.branch === "feat-x");
  check("history only grew", fs.readFileSync(path.join(tmp, "notes", "notes.jsonl"), "utf8").startsWith(before));
  check("moving back to Open clears the branch", notes.update(n.id, { status: "open", branch: null }).branch === null);
  check("bad status ignored", notes.update(n.id, { status: "wat" }) === null);
  notes.update(n.id, { status: "doing", branch: "feat-x" });
  const md = fs.readFileSync(notes.exportMarkdown().file, "utf8");
  check("production list shows doing items and their branch", /## Doing/.test(md) && /\[~\]/.test(md) && /branch: feat-x/.test(md));
  console.log("\n3b) plan document: revisions, history, restore, export");
  const q = notes.add({ kind: "bug", text: "Panel flickers on resize" });
  check("a plain bug has no plan yet", q.plan === "" && q.planRevisions === 0);
  check("open -> plan", notes.update(q.id, { status: "plan" }).status === "plan");
  notes.update(q.id, { plan: "# Plan\n- [ ] debounce resize" });
  const q2 = notes.update(q.id, { plan: "# Plan\n- [ ] debounce resize\n- [ ] add test" });
  check("each save is a revision", q2.planRevisions === 2 && /add test/.test(q2.plan));
  const hist = notes.history(q.id).filter((e) => e.patch && typeof e.patch.plan === "string");
  check("every plan revision is still in the history", hist.length === 2 && /debounce resize$/.test(hist[0].patch.plan));
  const q3 = notes.update(q.id, { plan: hist[0].patch.plan });
  check("restoring an old revision is a new revision", q3.planRevisions === 3 && q3.plan === hist[0].patch.plan && notes.history(q.id).length >= hist.length + 1);
  const md2 = fs.readFileSync(notes.exportMarkdown().file, "utf8");
  check("production list has a Planning section with the plan", /## Planning/.test(md2) && /\[p\]/.test(md2) && /> - \[ \] debounce resize/.test(md2));
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log("\n4) workBranches on a real repo");
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "cdcwb-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "A", GIT_COMMITTER_EMAIL: "a@x" };
  const g = (...a) => execFileSync("git", a, { cwd: d2, env }).toString();
  const f = (n, t) => { fs.writeFileSync(path.join(d2, n), t); g("add", "."); g("commit", "-qm", t); };
  g("init", "-q", "-b", "main"); f("a", "base");
  g("checkout", "-q", "-b", "notes-panel"); f("b", "n1"); f("c", "n2");
  g("checkout", "-q", "main"); g("checkout", "-q", "-b", "git-panel"); f("d", "g1");
  g("checkout", "-q", "main"); g("checkout", "-q", "-b", "merged-one"); f("e", "m1"); g("checkout", "-q", "main"); g("merge", "-q", "--no-ff", "merged-one", "-m", "merge");
  g("checkout", "-q", "-b", "fresh");
  g("checkout", "-q", "git-panel");
  await gitrun.init(d2, d2);
  const src = core.createRunnerSource((a) => gitrun.run(a));
  const w = await src.workBranches();
  const by = Object.fromEntries(w.branches.map((x) => [x.name, x]));
  check("base detected as main and left out", w.base === "main" && !by.main);
  check("ahead counts per branch", by["notes-panel"].ahead === 2 && by["git-panel"].ahead === 1);
  check("merged and fresh branches are 0 ahead", by["merged-one"].ahead === 0 && by.fresh.ahead === 0);
  check("current branch flagged", by["git-panel"].current === true);
  const bb = board.buildBoard({ items: [it("x", "doing", "notes-panel"), it("y", "doing", "merged-one")], work: w });
  check("real repo: main + two working branches = two in-progress columns (+ the merged branch that still has a card)", bb.columns.filter((c) => c.kind === "branch").map((c) => c.title).sort().join() === "git-panel,merged-one,notes-panel");
  check("the card on the merged branch is offered for Done", board.finishable(bb).join() === "y");
  check("explicit base respected", (await src.workBranches({ base: "notes-panel" })).base === "notes-panel");
  fs.rmSync(d2, { recursive: true, force: true });

  console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
