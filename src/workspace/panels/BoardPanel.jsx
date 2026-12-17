import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Bug, Lightbulb, StickyNote, Camera, GitBranch, Plus, RefreshCw, CheckCheck, ArrowUp, FileText, ArrowLeft, Play, Pencil, History, GitCommitHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import { createRunnerSource } from "../../shared/gitCore.js";
import { buildBoard, moveTo, finishable } from "../../shared/boardCore.js";

const api = window.api;
/** Press Start on a card on a branch: tells the agent harness to begin, handing it the plan document as its brief. */
export const START_EVENT = "cdc:start-coding";
function startCoding(note) {
  if (!note.branch) return;
  const detail = { id: note.id, text: note.text, branch: note.branch, plan: note.plan || "", handled: false };
  window.dispatchEvent(new CustomEvent(START_EVENT, { detail }));
  if (!detail.handled) toast.info(`Start pressed for ${note.branch}. The agent harness is not connected yet, so nothing was started.`);
}
const KIND = { bug: Bug, idea: Lightbulb, note: StickyNote };

/** The annotate layer (mounted per window in main.jsx) listens for this. */
const annotate = (mode) => window.dispatchEvent(new CustomEvent("cdc:annotate", { detail: { mode } }));


const PLAN_TEMPLATE = "# Plan\n\n## Goal\n\n## Steps\n- [ ] \n\n## Done when\n- [ ] \n";

/** Small markdown view for plans: headings, bullets, checklists, code blocks, **bold** and `code`. */
function inlineMd(text) {
  return String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((t, i) =>
    t.startsWith("`") && t.endsWith("`") && t.length > 2 ? <code key={i} className="rounded bg-code px-1 font-mono text-[0.9em]">{t.slice(1, -1)}</code>
      : t.startsWith("**") && t.endsWith("**") && t.length > 4 ? <strong key={i}>{t.slice(2, -2)}</strong> : t);
}
function PlanView({ text }) {
  const lines = String(text).split("\n");
  const out = []; let code = null;
  lines.forEach((raw, i) => {
    if (raw.trim().startsWith("```")) {
      if (code === null) code = []; else { out.push(<pre key={i} className="overflow-auto rounded-md border border-border bg-code p-2 font-mono text-[11px]">{code.join("\n")}</pre>); code = null; }
      return;
    }
    if (code !== null) { code.push(raw); return; }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(raw))) out.push(<div key={i} className={m[1].length === 1 ? "mt-1 text-base font-semibold" : "mt-3 text-sm font-semibold"}>{inlineMd(m[2])}</div>);
    else if ((m = /^\s*[-*]\s+\[( |x|X)\]\s?(.*)$/.exec(raw))) out.push(<div key={i} className="flex gap-2 pl-1 text-sm"><input type="checkbox" checked={m[1] !== " "} readOnly className="mt-1" /><span className={m[1] !== " " ? "text-muted-foreground line-through" : ""}>{inlineMd(m[2])}</span></div>);
    else if ((m = /^\s*[-*]\s+(.*)$/.exec(raw))) out.push(<div key={i} className="flex gap-2 pl-1 text-sm"><span>•</span><span>{inlineMd(m[1])}</span></div>);
    else if (!raw.trim()) out.push(<div key={i} className="h-1.5" />);
    else out.push(<div key={i} className="text-sm">{inlineMd(raw)}</div>);
  });
  return <div className="space-y-0.5 break-words">{out}</div>;
}

/** Full view of one card: the note, its plan document (with every revision), and the commits on its branch. */
function CardDetail({ note, source, work, onClose }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [revs, setRevs] = useState([]);
  const [viewRev, setViewRev] = useState(null);
  const [shot, setShot] = useState(null);
  const [commits, setCommits] = useState(null);

  const loadRevs = useCallback(async () => {
    const h = await api.notes.history(note.id);
    setRevs(h.filter((e) => e.patch && typeof e.patch.plan === "string").map((e, i) => ({ n: i + 1, ts: e.ts, text: e.patch.plan })));
  }, [note.id]);
  useEffect(() => { loadRevs(); }, [loadRevs, note.planRevisions]);
  useEffect(() => { if (note.shot) api.notes.shot(note.shot).then(setShot); }, [note.shot]);
  useEffect(() => {
    if (!note.branch || !source || !work?.base) { setCommits(null); return; }
    source.log({ ref: `${work.base}..${note.branch}`, limit: 15 }).then(setCommits).catch(() => setCommits([]));
  }, [note.branch, source, work?.base, note.updatedAt]);

  const save = async () => {
    if (draft === note.plan) { setEditing(false); return; }
    await api.notes.update(note.id, { plan: draft });
    setEditing(false); setViewRev(null);
  };
  const shown = viewRev ? revs.find((r) => r.n === viewRev) : null;

  return (
    <div data-region="Card detail" className="absolute inset-0 z-20 flex flex-col bg-background">
      <div className="flex items-center gap-2 border-b border-border p-2 text-xs">
        <Button size="sm" variant="ghost" onClick={onClose}><ArrowLeft className="size-3.5" /> Board</Button>
        <Badge variant={note.kind === "bug" ? "destructive" : "secondary"}>{note.kind}</Badge>
        <Badge variant="outline">{note.status === "doing" ? `doing${note.branch ? ` · ${note.branch}` : ""}` : note.status}</Badge>
        <span className="ml-auto tabular-nums text-muted-foreground">{note.createdAt.slice(0, 16).replace("T", " ")}</span>
        {note.status === "doing" && note.branch && <Button size="sm" onClick={() => startCoding(note)}><Play className="size-3.5" /> Start coding</Button>}
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-3">
        <div>
          <div className="whitespace-pre-wrap break-words text-sm">{note.text || <span className="text-muted-foreground">(screenshot only)</span>}</div>
          {note.target?.regionPath && <div className="mt-1 font-mono text-[11px] text-muted-foreground">{note.target.regionPath}</div>}
          {shot && <img src={shot} alt="" className="mt-2 max-h-48 rounded-md border border-border object-contain object-top" />}
        </div>

        <section data-region="Plan">
          <div className="mb-1.5 flex items-center gap-2">
            <FileText className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Plan</h3>
            {note.planRevisions > 0 && <span className="text-[11px] text-muted-foreground">revision {note.planRevisions}</span>}
            <span className="flex-1" />
            {!editing && <Button size="sm" variant="outline" onClick={() => { setDraft(note.plan || PLAN_TEMPLATE); setEditing(true); setViewRev(null); }}><Pencil className="size-3.5" />{note.plan ? "Edit plan" : "Write plan"}</Button>}
          </div>
          {editing ? (
            <div className="space-y-1.5">
              <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }}
                className="h-72 w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-xs outline-none focus:ring-2 focus:ring-ring/50" />
              <div className="flex items-center gap-1.5">
                <Button size="sm" onClick={save}>Save revision</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
                <span className="text-[11px] text-muted-foreground">Ctrl+Enter saves. Earlier revisions are kept.</span>
              </div>
            </div>
          ) : shown ? (
            <div className="space-y-1.5 rounded-md border border-dashed border-border p-2">
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span>Revision {shown.n} · {shown.ts.slice(0, 16).replace("T", " ")}</span><span className="flex-1" />
                <Button size="sm" variant="outline" onClick={async () => { await api.notes.update(note.id, { plan: shown.text }); setViewRev(null); }}>Restore as new revision</Button>
                <Button size="sm" variant="ghost" onClick={() => setViewRev(null)}>Back to current</Button>
              </div>
              <PlanView text={shown.text} />
            </div>
          ) : note.plan ? <PlanView text={note.plan} />
            : <div className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">No plan yet. Write one here before moving this card onto a branch.</div>}
          {revs.length > 0 && !editing && (
            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              <History className="size-3" /> Revisions:
              {revs.map((r) => (
                <button key={r.n} type="button" onClick={() => setViewRev(viewRev === r.n ? null : r.n)} title={r.ts}
                  className={`rounded border px-1.5 ${viewRev === r.n ? "border-primary text-foreground" : "border-border hover:text-foreground"}`}>{r.n}</button>
              ))}
            </div>
          )}
        </section>

        {note.branch && (
          <section data-region="Branch commits">
            <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold"><GitBranch className="size-4 text-primary" />{note.branch}{work?.base && <span className="text-[11px] font-normal text-muted-foreground">commits ahead of {work.base}</span>}</h3>
            {commits === null ? <div className="text-xs text-muted-foreground">No git history available.</div>
              : !commits.length ? <div className="text-xs text-muted-foreground">Nothing ahead of {work?.base} yet.</div>
              : commits.map((c) => (
                <div key={c.sha} className="flex items-center gap-2 border-b border-border/60 py-1 text-xs">
                  <GitCommitHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{c.subject}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{c.short}</span>
                </div>
              ))}
          </section>
        )}
      </div>
    </div>
  );
}

function Card({ note, columns, current, onMove, dragging, setDragging, onOpen }) {
  const K = KIND[note.kind] || StickyNote;
  return (
    <div data-card={note.id} draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", note.id); e.dataTransfer.effectAllowed = "move"; setDragging(note.id); }}
      onDragEnd={() => setDragging(null)} onClick={() => onOpen(note.id)}
      className={`cursor-grab rounded-lg border border-border bg-card p-2 text-xs shadow-sm active:cursor-grabbing ${dragging === note.id ? "opacity-40" : ""}`}>
      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Badge variant={note.kind === "bug" ? "destructive" : "secondary"} className="gap-1 px-1.5"><K className="size-3" />{note.kind}</Badge>
        {note.shot && <Camera className="size-3" title="Has a screenshot" />}
        <span className="ml-auto tabular-nums">{note.createdAt.slice(5, 10)}</span>
      </div>
      <div className="line-clamp-3 whitespace-pre-wrap break-words text-sm">{note.text || <span className="text-muted-foreground">(screenshot only)</span>}</div>
      {note.target?.regionPath && note.target.regionPath !== "(no target)" && (
        <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground" title={note.target.regionPath}>{note.target.regionPath}</div>
      )}
      <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground" title={note.plan ? note.plan.slice(0, 300) : "Click the card to write a plan"}>
        <FileText className={`size-3 ${note.plan ? "text-primary" : ""}`} />
        {note.plan ? <span className="truncate">{(note.plan.split("\n").find((l) => l.trim() && !l.startsWith("#")) || "Plan").replace(/^\s*[-*]\s+(\[[ xX]\]\s*)?/, "")}</span> : <span>no plan</span>}
      </div>
      <div className="mt-1.5 flex gap-1" onClick={(e) => e.stopPropagation()}>
        <select aria-label="Move to" value={current} onChange={(e) => onMove(note, e.target.value)}
          className="h-6 min-w-0 flex-1 rounded border border-input bg-background px-1 text-[11px] text-muted-foreground">
          {columns.map((c) => <option key={c.id} value={c.id}>{c.kind === "branch" ? `In progress · ${c.title}` : c.title}</option>)}
        </select>
        {note.status === "doing" && note.branch && (
          <Button size="sm" variant="outline" className="h-6 px-1.5 text-[11px]" onClick={() => startCoding(note)}><Play className="size-3" /> Start</Button>
        )}
      </div>
    </div>
  );
}

/**
 * Production board: Open | Doing | one in-progress column per working git branch | Done.
 *
 * Cards are the Notes (bugs, ideas, notes). Dropping a card on a branch column marks it "doing" on that
 * branch; the move is appended to the notes history like every other change. Column logic is the shared
 * src/shared/boardCore.js; the branch list comes from the shared git core (read-only).
 */
export function BoardPanel() {
  const [notes, setNotes] = useState(null);
  const [work, setWork] = useState(null);
  const [base, setBase] = useState("");
  const [repo, setRepo] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [openId, setOpenId] = useState(null);

  useEffect(() => { api.git.getRepo().then(setRepo); }, []);
  const source = useMemo(() => (repo ? createRunnerSource((a) => api.git.run(a), { label: repo }) : null), [repo]);

  const loadNotes = useCallback(async () => setNotes((await api.notes.list({})) || []), []);
  useEffect(() => { loadNotes(); return api.notes.onChanged(loadNotes); }, [loadNotes]);

  const loadWork = useCallback(async () => {
    if (!source) { setWork(null); return; }
    try { setWork(await source.workBranches({ base: base || undefined })); } catch { setWork(null); }
  }, [source, base]);
  useEffect(() => { loadWork(); const t = setInterval(loadWork, 8000); return () => clearInterval(t); }, [loadWork]);

  const board = useMemo(() => buildBoard({ items: notes || [], work }), [notes, work]);
  const finish = finishable(board);

  const move = async (note, columnId) => {
    const col = board.columns.find((c) => c.id === columnId);
    if (!col) return;
    await api.notes.update(note.id, moveTo(col));
  };
  const drop = async (col, e) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/plain") || dragging;
    const note = (notes || []).find((n) => n.id === id);
    setDragging(null);
    if (note) await move(note, col.id);
  };
  const finishMerged = async () => {
    for (const id of finish) await api.notes.update(id, { status: "done" });
    toast.success(`${finish.length} card${finish.length === 1 ? "" : "s"} moved to Done`);
  };

  return (
    <div data-region="Board panel" className="relative flex h-full min-h-0 flex-col">
      <div data-region="Board toolbar" className="flex flex-wrap items-center gap-1.5 border-b border-border p-2 text-xs">
        <Button size="sm" onClick={() => annotate("note")}><Plus className="size-3.5" /> Card</Button>
        {work?.base && (
          <label className="flex items-center gap-1 text-muted-foreground">
            <GitBranch className="size-3.5" /> base
            <select aria-label="Base branch" value={base || work.base} onChange={(e) => setBase(e.target.value)} className="h-7 rounded-md border border-input bg-background px-1.5 text-xs">
              {[work.base, ...work.branches.map((b) => b.name)].filter((v, i, a) => a.indexOf(v) === i).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        )}
        <span className="flex-1" />
        {finish.length > 0 && (
          <Button size="sm" variant="outline" onClick={finishMerged} title="Cards on branches with nothing ahead of the base: probably merged"><CheckCheck className="size-3.5" /> Finish merged ({finish.length})</Button>
        )}
        <Button size="icon-sm" variant="ghost" onClick={() => { loadNotes(); loadWork(); }} title="Refresh"><RefreshCw className="size-4" /></Button>
      </div>

      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
        {notes === null && <div className="p-3 text-xs text-muted-foreground">Loading…</div>}
        {notes !== null && board.columns.map((col) => (
          <section key={col.id} data-col={col.id} aria-label={col.title}
            onDragOver={(e) => { e.preventDefault(); setOver(col.id); }} onDragLeave={() => setOver((o) => (o === col.id ? null : o))} onDrop={(e) => drop(col, e)}
            className={`flex w-60 shrink-0 flex-col rounded-xl border bg-muted/30 ${over === col.id ? "border-primary" : "border-border"}`}>
            <header className="flex items-center gap-1.5 border-b border-border px-2.5 py-2 text-xs font-medium">
              {col.kind === "branch" && <GitBranch className="size-3.5 text-primary" />}
              <span className="truncate" title={col.title}>{col.kind === "branch" ? col.title : col.title}</span>
              <Badge variant="secondary" className="px-1.5">{col.items.length}</Badge>
              {col.kind === "branch" && (
                <span className="ml-auto flex items-center text-[10px] font-normal text-muted-foreground" title={col.missing ? "This branch no longer exists" : col.idle ? "Nothing ahead of the base branch: merged, or not started" : `${col.ahead} commits not yet in ${board.base}`}>
                  {col.missing ? "gone" : col.idle ? "even" : <><ArrowUp className="size-3" />{col.ahead}</>}
                </span>
              )}
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
              {col.items.map((n) => <Card key={n.id} note={n} columns={board.columns} current={col.id} onMove={move} dragging={dragging} setDragging={setDragging} onOpen={setOpenId} />)}
              {!col.items.length && <div className="rounded-lg border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">Drop a card here</div>}
            </div>
          </section>
        ))}
      </div>
      {openId && (notes || []).find((n) => n.id === openId) && (
        <CardDetail note={(notes || []).find((n) => n.id === openId)} source={source} work={work} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}
