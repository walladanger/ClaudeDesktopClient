import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Bug, Lightbulb, StickyNote, Camera, GitBranch, Plus, RefreshCw, CheckCheck, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import { createRunnerSource } from "../../shared/gitCore.js";
import { buildBoard, moveTo, finishable } from "../../shared/boardCore.js";

const api = window.api;
const KIND = { bug: Bug, idea: Lightbulb, note: StickyNote };

/** The annotate layer (mounted per window in main.jsx) listens for this. */
const annotate = (mode) => window.dispatchEvent(new CustomEvent("cdc:annotate", { detail: { mode } }));

function Card({ note, columns, current, onMove, dragging, setDragging }) {
  const K = KIND[note.kind] || StickyNote;
  return (
    <div data-card={note.id} draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", note.id); e.dataTransfer.effectAllowed = "move"; setDragging(note.id); }}
      onDragEnd={() => setDragging(null)}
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
      <select aria-label="Move to" value={current} onChange={(e) => onMove(note, e.target.value)}
        className="mt-1.5 h-6 w-full rounded border border-input bg-background px-1 text-[11px] text-muted-foreground">
        {columns.map((c) => <option key={c.id} value={c.id}>{c.kind === "branch" ? `In progress · ${c.title}` : c.title}</option>)}
      </select>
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
    <div data-region="Board panel" className="flex h-full min-h-0 flex-col">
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
              {col.items.map((n) => <Card key={n.id} note={n} columns={board.columns} current={col.id} onMove={move} dragging={dragging} setDragging={setDragging} />)}
              {!col.items.length && <div className="rounded-lg border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">Drop a card here</div>}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
