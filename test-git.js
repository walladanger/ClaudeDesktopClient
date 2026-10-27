/* Git tracker: shared core (src/shared/gitCore.js) + main-process runner (electron/gitrun.js). Pure Node. */
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");
let pass = 0, fail = 0;
const check = (n, c, x = "") => c ? (console.log("  PASS  " + n), pass++) : (console.log("  FAIL  " + n + " " + x), fail++);

(async () => {
  const core = await import("./src/shared/gitCore.js");
  const gitrun = require("./electron/gitrun");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdcgit-"));
  const g = (...a) => execFileSync("git", a, { cwd: tmp, env: { ...process.env, GIT_AUTHOR_NAME: "Ann", GIT_AUTHOR_EMAIL: "a@x.io", GIT_COMMITTER_NAME: "Ann", GIT_COMMITTER_EMAIL: "a@x.io" } }).toString();
  g("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(tmp, "a.txt"), "one\n"); g("add", "."); g("commit", "-qm", "feat(ui): first commit", "-m", "Body line\nsecond line");
  fs.writeFileSync(path.join(tmp, "a.txt"), "one\ntwo\n"); fs.writeFileSync(path.join(tmp, "b.txt"), "x\n"); g("add", "."); g("commit", "-qm", "fix: second | tricky \"quotes\"");
  g("tag", "v1.0");
  g("branch", "side");
  fs.renameSync(path.join(tmp, "b.txt"), path.join(tmp, "c.txt")); g("add", "-A"); g("commit", "-qm", "chore: rename b to c");
  fs.writeFileSync(path.join(tmp, "dirty.txt"), "u\n");

  await gitrun.init(tmp, tmp);
  const src = core.createRunnerSource((a) => gitrun.run(a), { label: "t" });

  console.log("\n1) log");
  const log = await src.log({ limit: 10 });
  check("three commits, newest first", log.length === 3 && log[0].subject === "chore: rename b to c");
  check("fields parsed", log[2].author === "Ann" && log[2].short.length >= 7 && log[2].sha.length === 40 && /^\d{4}-/.test(log[2].date));
  check("body kept, subject with quotes/pipes intact", log[2].body.includes("second line") && log[1].subject.includes("tricky \"quotes\""));
  check("conventional type", log[2].type === "feat" && log[1].type === "fix" && log[0].type === "chore");
  check("parents", log[2].parents.length === 0 && log[0].parents.length === 1);
  check("refs: head, branch, tag", log[0].refs.some((r) => r.kind === "branch" && r.name === "main") && log[1].refs.some((r) => r.kind === "tag" && r.name === "v1.0"));
  check("paging with skip/limit", (await src.log({ limit: 1, skip: 1 }))[0].subject.startsWith("fix:"));
  check("search is a literal, case-insensitive match", (await src.log({ search: "TRICKY" })).length === 1 && (await src.log({ search: ".*" })).length === 0);
  check("filter by ref", (await src.log({ ref: "side" })).length === 2);
  check("filter by path", (await src.log({ path: "a.txt" })).length === 2);

  console.log("\n2) show / diff");
  const d = await src.show(log[1].sha);
  check("files with counts", d.files.length === 2 && d.additions === 2 && d.deletions === 0);
  const r = await src.show(log[0].sha);
  check("rename detected", r.files.length === 1 && r.files[0].oldPath === "b.txt" && r.files[0].path === "c.txt", JSON.stringify(r.files));
  const diff = await src.diff(log[1].sha, "a.txt");
  check("diff text for one file", diff.includes("+two") && !diff.includes("b.txt"));
  check("bad commit id refused", await src.show("--output=/tmp/x").then(() => false, () => true));
  check("bad ref refused", await src.log({ ref: "--output=/tmp/x" }).then(() => false, () => true));

  console.log("\n3) status / branches / head");
  const st = await src.status();
  check("branch and dirty file", st.available && st.branch === "main" && st.files.some((f) => f.path === "dirty.txt" && f.state === "untracked"), JSON.stringify(st));
  const br = await src.branches();
  check("branches and tags", br.current === "main" && br.local.includes("side") && br.tags.includes("v1.0"), JSON.stringify(br));
  check("head matches log", (await src.head()) === log[0].sha);

  console.log("\n4) read-only guard");
  const bad = [["commit", "-m", "x"], ["push"], ["checkout", "side"], ["reset", "--hard"], ["log", "--output=/tmp/pwn"], ["diff", "--ext-diff"], ["config", "user.name", "x"]];
  for (const a of bad) check("refuses git " + a.join(" "), await gitrun.run(a).then(() => false, () => true));
  check("worktree unchanged by all of that", g("status", "--porcelain").trim() === "?? dirty.txt" && g("log", "--oneline").trim().split("\n").length === 3);
  const nonRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cdcgit-none-"));
  check("non-repo folder rejected", (await gitrun.setRepo(nonRepo)).ok === false);
  fs.rmSync(nonRepo, { recursive: true, force: true });

  console.log("\n5) empty repo");
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "cdcgit-empty-"));
  execFileSync("git", ["init", "-q"], { cwd: empty });
  const es = core.createRunnerSource((a) => gitrun.run(a, empty));
  check("log of a repo with no commits is []", (await es.log()).length === 0);

  console.log("\n6) pure helpers");
  check("groupByDay", core.groupByDay([{ date: "2026-10-02T10:00:00Z" }, { date: "2026-10-02T09:00:00Z" }, { date: "2026-10-01T09:00:00Z" }]).map((x) => x.commits.length).join() === "2,1");
  check("markdown changelog", core.commitsToMarkdown(log, "T").includes("- `" + log[0].short + "` chore: rename b to c - Ann"));
  check("relativeTime", core.relativeTime(new Date(Date.now() - 3 * 3600e3).toISOString()) === "3h ago");
  check("status parse ahead/behind", (() => { const s = core.parseStatus("## main...origin/main [ahead 2, behind 1]\n M x.js\nA  y.js\n"); return s.ahead === 2 && s.behind === 1 && s.upstream === "origin/main" && s.files[1].staged; })());
  check("numstat binary + brace rename", (() => { const f = core.parseNumstat("-\t-\timg.png\n1\t0\tsrc/{old => new}/a.js\n"); return f[0].binary && f[1].path === "src/new/a.js" && f[1].oldPath === "src/old/a.js"; })());
  check("parseLog tolerates a torn record", core.parseLog("abc\x1fdef").length === 0);

  console.log("\n8) lane graph");
  const mrepo = fs.mkdtempSync(path.join(os.tmpdir(), "cdcgit-merge-"));
  const mg = (...a) => execFileSync("git", a, { cwd: mrepo, env: { ...process.env, GIT_AUTHOR_NAME: "Ann", GIT_AUTHOR_EMAIL: "a@x.io", GIT_COMMITTER_NAME: "Ann", GIT_COMMITTER_EMAIL: "a@x.io" } }).toString();
  const mf = (n, t) => { fs.writeFileSync(path.join(mrepo, n), t); mg("add", "."); mg("commit", "-qm", t); };
  mg("init", "-q", "-b", "main"); mf("a", "base");
  mg("checkout", "-q", "-b", "feature"); mf("b", "feat one"); mf("c", "feat two");
  mg("checkout", "-q", "main"); mf("d", "main work");
  mg("merge", "-q", "--no-ff", "feature", "-m", "merge feature");
  mg("checkout", "-q", "-b", "other", "main~1"); mf("e", "other work");
  await gitrun.setRepo(mrepo);
  const msrc = core.createRunnerSource((a) => gitrun.run(a));
  const mlog = await msrc.log({ limit: 50 });
  const lay = core.layoutGraph(mlog);
  check("one row per commit", lay.rows.length === mlog.length && mlog.length === 6);
  const mrow = lay.rows[mlog.findIndex((c) => c.subject === "merge feature")];
  check("merge commit: two parents, two outgoing lines, drawn as a ring", mrow.merge && mrow.outs.length === 2 && mrow.outs[0].lane !== mrow.outs[1].lane);
  check("branches use more than one lane", lay.lanes >= 2);
  check("topological: parents always below children", mlog.every((c, i) => c.parents.every((p) => { const j = mlog.findIndex((x) => x.sha === p); return j < 0 || j > i; })));
  check("lanes referenced stay inside the width", lay.rows.every((r) => [r.lane, ...r.ins, ...r.through, ...r.outs].every((x) => (x.lane ?? x) < lay.lanes)));
  const rootRow = lay.rows[mlog.findIndex((c) => c.subject === "base")];
  check("root commit has no outgoing line", rootRow.outs.length === 0 && rootRow.ins.length >= 1);
  check("every line that starts is later closed by a commit (no dangling lanes at the root)", (() => {
    const open = new Set(); for (const r of lay.rows) { for (const t of r.through) if (!open.has(t.lane)) return false; for (const i of r.ins) open.delete(i.lane); for (const o of r.outs) open.add(o.lane); } return open.size === 0;
  })());
  const svg = core.renderGraphRow(mrow, lay.lanes);
  check("row renders to svg with one node", svg.startsWith("<svg") && (svg.match(/<circle/g) || []).length === 1 && svg.includes("</svg>"));
  check("gutter renders vertical lines", core.renderGraphGutter(lay.rows[0], lay.lanes).includes("<line"));
  check("linear history is a single lane", core.layoutGraph(log).lanes === 1);
  const hz = core.renderGraphHorizontal(mlog);
  check("horizontal: svg with one clickable dot per commit", hz.svg.startsWith("<svg") && (hz.svg.match(/data-sha="[0-9a-f]+"/g) || []).length === mlog.length);
  check("horizontal: one dotted guide and name pill per lane", (hz.svg.match(/stroke-dasharray/g) || []).length === 3 && /<text[^>]*>main<\/text>/.test(hz.svg) && /<text[^>]*>feature<\/text>/.test(hz.svg) && /<text[^>]*>other<\/text>/.test(hz.svg));
  const bl = core.layoutBranchLanes(mlog);
  check("horizontal lanes: main is the top lane, owns its trunk; feature and other get their own", bl.lanes[0].name === "main" && bl.lanes.length === 3 && bl.rows[mlog.findIndex((c) => c.subject === "merge feature")].lane === 0 && bl.rows[mlog.findIndex((c) => c.subject === "feat two")].lane > 0 && bl.rows[mlog.findIndex((c) => c.subject === "other work")].lane > 0);
  check("horizontal: a curve for every branch-off / merge, a path per parent link", (hz.svg.match(/ Q/g) || []).length >= 2 && (hz.svg.match(/<path /g) || []).length === mlog.reduce((n, c) => n + c.parents.length, 0));
  check("horizontal: merge commit is a ring", /fill="#15110f" stroke="#/.test(hz.svg));
  check("horizontal: oldest commit is leftmost", (() => { const xs = [...hz.svg.matchAll(/<circle cx="([\d.]+)" cy="[\d.]+" r="7" fill="#/g)].map((m) => +m[1]); return xs.length > 0 && Math.min(...xs) > 0; })());
  const evil = core.renderGraphHorizontal([{ sha: "abc1234", short: "abc1234", parents: [], refs: [{ kind: "branch", name: "<b>x</b>" }], subject: '"><script>alert(1)</script>' }]);
  check("horizontal: commit text and branch names are escaped", !/<script|<b>/.test(evil.svg) && evil.svg.includes("&lt;script&gt;"));
  check("horizontal: a non-hex sha never reaches an attribute", !core.renderGraphHorizontal([{ sha: 'x" onload="1', parents: [], refs: [], subject: "s" }]).svg.includes("onload"));
  check("horizontal: single linear history is one lane", core.renderGraphHorizontal(log).svg.match(/stroke-dasharray/g).length === 1);
  fs.rmSync(mrepo, { recursive: true, force: true });

  console.log("\n7) GitHub + memory sources behind the same contract");
  const fakeFetch = async (url) => ({ ok: true, status: 200, json: async () => url.includes("/commits/abc")
    ? { sha: "abc1234567", commit: { message: "feat: x\n\nbody", author: { name: "Z", date: "2026-10-01T00:00:00Z" } }, parents: [], files: [{ filename: "f.js", additions: 3, deletions: 1, patch: "@@\n+a" }], stats: { additions: 3, deletions: 1 } }
    : [{ sha: "abc1234567", commit: { message: "feat: x\n\nbody", author: { name: "Z", date: "2026-10-01T00:00:00Z" } }, parents: [] }] });
  const gh = core.createGitHubSource("https://github.com/o/r", fakeFetch);
  const ghLog = await gh.log();
  check("github log mapped to Commit", ghLog[0].subject === "feat: x" && ghLog[0].type === "feat" && ghLog[0].short === "abc1234");
  check("github show mapped to CommitDetail", (await gh.show("abc1234567")).additions === 3);
  check("github has no working tree", (await gh.status()).available === false);
  check("bad github input rejected", (() => { try { core.createGitHubSource("nope"); return false; } catch { return true; } })());
  const mem = core.createMemorySource(ghLog);
  check("memory source satisfies the same contract", ["head", "status", "log", "show", "diff", "branches"].every((k) => typeof mem[k] === "function" && typeof gh[k] === "function" && typeof src[k] === "function"));

  console.log(`\n${fail === 0 ? "ALL GREEN" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(empty, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
