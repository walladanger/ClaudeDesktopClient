import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  GitCommitHorizontal, GitBranch, RefreshCw, FolderOpen, Search, ChevronRight, ChevronDown, Globe, HardDrive,
  FileDiff, Copy, ArrowUp, ArrowDown, Waypoints, RotateCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import {
  createRunnerSource, createGitHubSource, groupByDay, relativeTime, commitsToMarkdown, layoutGraph, renderGraphRow, renderGraphGutter, renderGraphHorizontal,
} from "../../shared/gitCore.js";

const api = window.api;
const PAGE = 50;
const baseName = (p) => (p || "").split(/[\\/]/).filter(Boolean).pop() || "";

const REF_STYLE = {
  head: "bg-primary text-primary-foreground",
  branch: "bg-secondary text-secondary-foreground",
  remote: "border border-border text-muted-foreground",
  tag: "bg-accent text-accent-foreground",
};

function Refs({ refs }) {
  const shown = refs.filter((r) => r.kind !== "head" || refs.length === 1);
  if (!shown.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {shown.slice(0, 4).map((r, i) => (
        <span key={i} className={`rounded px-1.5 text-[10px] leading-4 ${REF_STYLE[r.kind]}`}>{r.name}</span>
      ))}
    </span>
  );
}

function DiffView({ text }) {
  const lines = text.split("\n");
  const cut = lines.length > 600;
  return (
    <pre data-region="Diff" className="max-h-72 overflow-auto rounded-md border border-border bg-code p-2 font-mono text-[11px] leading-[1.45]">
      {(cut ? lines.slice(0, 600) : lines).map((l, i) => (
        <div key={i} className={l.startsWith("+") && !l.startsWith("+++") ? "text-emerald-500" : l.startsWith("-") && !l.startsWith("---") ? "text-red-500" : l.startsWith("@@") ? "text-sky-500" : "text-muted-foreground"}>{l || " "}</div>
      ))}
      {cut && <div className="text-muted-foreground">… {lines.length - 600} more lines</div>}
    </pre>
  );
}

/** The branch graph on its side: a lane per branch, oldest at the left, newest at the right. Click a dot to open that commit. */
function HorizontalGraph({ commits, selected, onSelect }) {
  const box = useRef(null);
  const prev = useRef({ w: 0, first: null });
  const drawn = useMemo(() => renderGraphHorizontal(commits, { selected }), [commits, selected]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const last = prev.current;
    const first = commits[commits.length - 1]?.sha;
    // First draw: show the newest commits (right edge). Older commits loaded later appear on the left: keep the view where it was.
    el.scrollLeft = last.w && last.first !== first ? el.scrollLeft + (el.scrollWidth - last.w) : last.w ? el.scrollLeft : el.scrollWidth;
    prev.current = { w: el.scrollWidth, first };
  }, [drawn, commits]);
  return (
    <div className="flex border-b border-border bg-card/40" data-region="Horizontal branch graph">
      <div className="shrink-0" dangerouslySetInnerHTML={{ __html: drawn.pillsSvg }} />
      <div ref={box} className="min-w-0 flex-1 overflow-x-auto"
        onClick={(e) => { const g = e.target.closest?.("[data-sha]"); if (g?.dataset.sha) onSelect(g.dataset.sha); }}
        dangerouslySetInnerHTML={{ __html: drawn.graphSvg }} />
    </div>
  );
}

function CommitDetail({ source, commit }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null); // file path whose diff is shown
  const [diff, setDiff] = useState("");
  useEffect(() => {
    let live = true;
    setD(null); setErr(null); setOpen(null);
    source.show(commit.sha).then((r) => live && setD(r)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [source, commit.sha]);
  const showDiff = async (path) => {
    if (open === path) return setOpen(null);
    setOpen(path); setDiff("Loading…");
    try { setDiff((await source.diff(commit.sha, path)) || "(no textual diff)"); } catch (e) { setDiff(e.message); }
  };
  if (err) return <div className="p-2 text-xs text-red-500">{err}</div>;
  if (!d) return <div className="p-2 text-xs text-muted-foreground">Loading…</div>;
  return (
    <div data-region="Commit detail" className="space-y-1.5 border-t border-border bg-muted/30 p-2">
      {commit.body && <div className="whitespace-pre-wrap break-words text-xs">{commit.body}</div>}
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-mono">{commit.sha}</span>
        <button type="button" title="Copy full hash" onClick={() => navigator.clipboard?.writeText(commit.sha).then(() => toast.success("Hash copied"))}><Copy className="size-3" /></button>
        <span className="flex-1" />
        <span>{d.files.length} file{d.files.length === 1 ? "" : "s"}</span>
        <span className="text-emerald-500">+{d.additions}</span>
        <span className="text-red-500">−{d.deletions}</span>
      </div>
      {d.files.map((f) => (
        <div key={f.path}>
          <button type="button" onClick={() => showDiff(f.path)} className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs hover:bg-accent">
            <FileDiff className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-mono" title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}>{f.path}</span>
            {f.binary ? <span className="text-muted-foreground">binary</span> : <><span className="text-emerald-500">+{f.additions}</span><span className="text-red-500">−{f.deletions}</span></>}
          </button>
          {open === f.path && <DiffView text={diff} />}
        </div>
      ))}
    </div>
  );
}

/**
 * Git commit tracking.
 *
 * All git logic is in src/shared/gitCore.js (shared verbatim with the layers
 * editor). This component only supplies the host piece - `api.git.run`, which
 * runs a read-only git command in the main process - or a GitHub source.
 * Read-only: it never changes a repository.
 */
export function GitPanel() {
  const [mode, setMode] = useState("local"); // local | github
  const [repo, setRepoPath] = useState(null);
  const [ghInput, setGhInput] = useState(() => { try { return localStorage.getItem("cdc.git.gh") || ""; } catch { return ""; } });
  const [ghActive, setGhActive] = useState(null);
  const [commits, setCommits] = useState(null);
  const [status, setStatus] = useState(null);
  const [branches, setBranches] = useState(null);
  const [ref, setRef] = useState("");
  const [search, setSearch] = useState("");
  const [err, setErr] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [more, setMore] = useState(true);
  const [graphOn, setGraphOn] = useState(() => { try { return localStorage.getItem("cdc.git.graph") !== "0"; } catch { return true; } });
  const [orient, setOrient] = useState(() => { try { return localStorage.getItem("cdc.git.orient") === "h" ? "h" : "v"; } catch { return "v"; } });
  const headRef = useRef("");

  useEffect(() => { api.git.getRepo().then(setRepoPath); }, []);

  const source = useMemo(() => {
    try {
      if (mode === "github") return ghActive ? createGitHubSource(ghActive) : null;
      return repo ? createRunnerSource((a) => api.git.run(a), { label: baseName(repo) }) : null;
    } catch (e) { setErr(e.message); return null; }
  }, [mode, repo, ghActive]);

  const load = useCallback(async ({ append = false } = {}) => {
    if (!source) { setCommits(null); return; }
    setErr(null);
    try {
      const skip = append ? (commits || []).length : 0;
      const list = await source.log({ limit: PAGE, skip, ref: ref || undefined, search: search || undefined });
      setCommits(append ? [...(commits || []), ...list] : list);
      setMore(list.length === PAGE);
      if (!append) {
        headRef.current = await source.head().catch(() => "");
        setStatus(await source.status());
        setBranches(await source.branches().catch(() => null));
      }
    } catch (e) { setErr(e.message); setCommits([]); }
  }, [source, ref, search, commits]);

  // Reload when the source / filters change (search is debounced).
  useEffect(() => {
    setExpanded(null);
    const t = setTimeout(() => load(), search ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, ref, search]);

  // Cheap auto-refresh: only reload the list when HEAD moved.
  useEffect(() => {
    if (!source || mode !== "local") return;
    const t = setInterval(async () => {
      const h = await source.head().catch(() => "");
      if (h && h !== headRef.current) load();
      else if (source) source.status().then(setStatus).catch(() => {});
    }, 8000);
    return () => clearInterval(t);
  }, [source, mode, load]);

  const pick = async () => {
    const r = await api.git.pickRepo();
    if (r.ok) { setRepoPath(r.repo); setMode("local"); setRef(""); }
    else if (!r.canceled) toast.error(r.error);
  };
  const connectGh = (e) => {
    e.preventDefault();
    try { localStorage.setItem("cdc.git.gh", ghInput); } catch { /* ignore */ }
    setGhActive(ghInput.trim() || null); setRef("");
  };
  const copyChangelog = () => {
    if (!commits?.length) return;
    navigator.clipboard?.writeText(commitsToMarkdown(commits, `${source.label} commits`)).then(() => toast.success("Commit list copied as markdown"));
  };

  const groups = useMemo(() => groupByDay(commits || []), [commits]);
  // The branch graph needs an unbroken history, so it is off while a message search narrows the list.
  const graph = useMemo(() => (graphOn && !search && commits?.length ? layoutGraph(commits) : null), [graphOn, search, commits]);
  const rowOf = useMemo(() => new Map((graph?.rows || []).map((r) => [r.sha, r])), [graph]);
  const toggleGraph = () => setGraphOn((v) => { const n = !v; try { localStorage.setItem("cdc.git.graph", n ? "1" : "0"); } catch { /* ignore */ } return n; });
  const rotateGraph = () => setOrient((v) => { const n = v === "h" ? "v" : "h"; try { localStorage.setItem("cdc.git.orient", n); } catch { /* ignore */ } return n; });
  const horizontal = !!graph && orient === "h";
  const picked = horizontal ? (commits || []).find((c) => c.sha === expanded) : null;
  const dirty = status?.files?.length || 0;

  const renderCommit = (c) => {
    const isOpen = expanded === c.sha;
    const row = rowOf.get(c.sha);
    return (
      <div key={c.sha} data-commit={c.short} className="border-b border-border/60">
        <button type="button" onClick={() => setExpanded(isOpen ? null : c.sha)}
          style={row ? { height: 48 } : undefined}
          className={`flex w-full gap-1.5 text-left hover:bg-accent/50 ${row ? "items-center overflow-hidden pl-2 pr-2" : "items-start px-2 py-1.5"}`}>
          {row && <span className="shrink-0" dangerouslySetInnerHTML={{ __html: renderGraphRow(row, graph.lanes) }} />}
          {!row && (isOpen ? <ChevronDown className="mt-0.5 size-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 size-3.5 shrink-0" />)}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {!row && <GitCommitHorizontal className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate text-sm">{c.subject}</span>
              <Refs refs={c.refs} />
            </div>
            <div className={`mt-0.5 flex gap-2 text-[11px] text-muted-foreground ${row ? "" : "pl-5"}`}>
              <span className="font-mono">{c.short}</span><span>{c.author}</span>
              <span title={c.date}>{row ? c.date.slice(0, 10) : relativeTime(c.date)}</span>
              {c.parents.length > 1 && <span>merge</span>}
            </div>
          </div>
        </button>
        {isOpen && (row
          ? <div className="flex pl-2"><span className="shrink-0 self-stretch" dangerouslySetInnerHTML={{ __html: renderGraphGutter(row, graph.lanes) }} /><div className="min-w-0 flex-1"><CommitDetail source={source} commit={c} /></div></div>
          : <CommitDetail source={source} commit={c} />)}
      </div>
    );
  };

  return (
    <div data-region="Git panel" className="flex h-full min-h-0 flex-col">
      <div data-region="Git toolbar" className="flex flex-wrap items-center gap-1.5 border-b border-border p-2">
        <div className="inline-flex overflow-hidden rounded-md border border-border text-xs">
          <button type="button" onClick={() => setMode("local")} title="Local repository"
            className={`flex items-center gap-1 px-2 py-1 ${mode === "local" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><HardDrive className="size-3.5" />Local</button>
          <button type="button" onClick={() => setMode("github")} title="Public GitHub repository"
            className={`flex items-center gap-1 px-2 py-1 ${mode === "github" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}><Globe className="size-3.5" />GitHub</button>
        </div>
        {mode === "local" ? (
          <>
            <Button size="sm" variant="outline" onClick={pick} title={repo || "Choose a repository"}><FolderOpen className="size-3.5" />{repo ? baseName(repo) : "Choose repo"}</Button>
          </>
        ) : (
          <form onSubmit={connectGh} className="flex items-center gap-1">
            <input value={ghInput} onChange={(e) => setGhInput(e.target.value)} placeholder="owner/repo"
              className="h-7 w-40 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/50" />
            <Button size="sm" type="submit">Load</Button>
          </form>
        )}
        <span className="flex-1" />
        <Button size="icon-sm" variant={graphOn ? "secondary" : "ghost"} onClick={toggleGraph} title="Branch graph" aria-pressed={graphOn}><Waypoints className="size-4" /></Button>
        {graphOn && <Button size="icon-sm" variant={orient === "h" ? "secondary" : "ghost"} onClick={rotateGraph} title={orient === "h" ? "Rotate graph to vertical" : "Rotate graph to horizontal"} aria-pressed={orient === "h"}><RotateCw className="size-4" /></Button>}
        <Button size="icon-sm" variant="ghost" onClick={copyChangelog} title="Copy shown commits as markdown"><Copy className="size-4" /></Button>
        <Button size="icon-sm" variant="ghost" onClick={() => load()} title="Refresh"><RefreshCw className="size-4" /></Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5 text-xs">
        {status?.available && (
          <>
            <Badge variant="secondary" className="gap-1"><GitBranch className="size-3" />{status.branch || "detached"}</Badge>
            {status.ahead > 0 && <span className="flex items-center text-muted-foreground" title="Commits not pushed"><ArrowUp className="size-3" />{status.ahead}</span>}
            {status.behind > 0 && <span className="flex items-center text-muted-foreground" title="Commits to pull"><ArrowDown className="size-3" />{status.behind}</span>}
            <span className={dirty ? "text-amber-500" : "text-muted-foreground"} title={status.files.map((f) => `${f.code.trim() || "?"} ${f.path}`).join("\n")}>
              {dirty ? `${dirty} uncommitted change${dirty === 1 ? "" : "s"}` : "clean"}
            </span>
          </>
        )}
        <span className="flex-1" />
        {branches && (branches.local.length > 0) && (
          <select value={ref} onChange={(e) => setRef(e.target.value)} className="h-7 max-w-40 rounded-md border border-input bg-background px-1.5 text-xs">
            <option value="">All branches</option>
            {branches.local.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute left-1.5 top-1.5 size-3.5 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search messages"
            className="h-7 w-36 rounded-md border border-input bg-background pl-6 pr-2 text-xs outline-none focus:ring-2 focus:ring-ring/50" />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {!source && (
          <div className="p-4 text-center text-xs text-muted-foreground">
            {mode === "local" ? "Choose a git repository to track its commits." : "Enter a public repository, e.g. walladanger/ClaudeDesktopClient."}
          </div>
        )}
        {err && <div className="p-3 text-xs text-red-500">{err}</div>}
        {source && commits === null && !err && <div className="p-3 text-xs text-muted-foreground">Loading…</div>}
        {commits && !commits.length && !err && <div className="p-4 text-center text-xs text-muted-foreground">No commits{search ? " match" : " yet"}.</div>}
        {horizontal && (
          <>
            <HorizontalGraph commits={commits} selected={expanded} onSelect={(sha) => setExpanded((v) => (v === sha ? null : sha))} />
            {picked
              ? <div data-region="Selected commit"><div className="border-b border-border px-3 py-1.5 text-xs font-medium">{picked.subject} <span className="font-mono text-muted-foreground">{picked.short}</span></div><CommitDetail source={source} commit={picked} /></div>
              : <div className="p-3 text-center text-xs text-muted-foreground">Click a dot to see that commit.</div>}
          </>
        )}
        {horizontal ? null : graph ? commits.map((c) => renderCommit(c)) : groups.map((g) => (
          <div key={g.day}>
            <div className="sticky top-0 z-10 border-b border-border bg-background/95 px-2 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur">{g.day}</div>
            {g.commits.map((c) => renderCommit(c))}
          </div>
        ))}
        {commits && more && commits.length > 0 && (
          <div className="p-2 text-center"><Button size="sm" variant="outline" onClick={() => load({ append: true })}>Load more</Button></div>
        )}
      </div>
    </div>
  );
}
