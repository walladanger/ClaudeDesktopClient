import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bug, Lightbulb, StickyNote, Crosshair, Crop, Plus, FileText, FileJson, FolderOpen,
  Trash2, RotateCcw, Check, Pencil, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

const api = window.api;

const KIND = {
  bug: { icon: Bug, label: "Bug" },
  idea: { icon: Lightbulb, label: "Idea" },
  note: { icon: StickyNote, label: "Note" },
};

/** The annotate layer (mounted per window in main.jsx) listens for this. */
const annotate = (mode) => window.dispatchEvent(new CustomEvent("cdc:annotate", { detail: { mode } }));

const shotCache = new Map();
function Thumb({ file, onOpen }) {
  const [url, setUrl] = useState(shotCache.get(file) || null);
  useEffect(() => {
    if (url || !file) return;
    let live = true;
    api.notes.shot(file).then((u) => { if (u) shotCache.set(file, u); if (live) setUrl(u); });
    return () => { live = false; };
  }, [file, url]);
  if (!file) return null;
  if (!url) return <div className="h-16 w-24 shrink-0 animate-pulse rounded-md bg-muted" />;
  return (
    <button type="button" onClick={() => onOpen(url)} title="Click to enlarge" className="shrink-0">
      <img src={url} alt="" className="h-16 w-24 rounded-md border border-border bg-code object-cover object-top" />
    </button>
  );
}

function Segment({ value, onChange, options }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-border text-xs">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={`px-2.5 py-1 ${value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Production / fine-tuning notes.
 *
 * Reads the append-only store through the main process. It does not own the
 * annotate gesture - Ctrl/Cmd+Shift+A (point at something) and
 * Ctrl/Cmd+Shift+X (grab a region) work from anywhere, panel visible or not -
 * these buttons just trigger the same thing.
 */
export function NotesPanel() {
  const [notes, setNotes] = useState(null);
  const [status, setStatus] = useState("open");
  const [kind, setKind] = useState("all");
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState(null); // { id, text }
  const [big, setBig] = useState(null);

  const load = useCallback(async () => setNotes(await api.notes.list({ includeDeleted: true })), []);
  useEffect(() => { load(); return api.notes.onChanged(load); }, [load]);

  const visible = useMemo(() => (notes || []).filter((n) =>
    (showHidden ? n.deleted : !n.deleted) &&
    (status === "all" || (status === "done") === (n.status === "done")) && // "Open" = everything not done (open + plan + doing)
    (kind === "all" || n.kind === kind)), [notes, status, kind, showHidden]);

  const counts = useMemo(() => {
    const live = (notes || []).filter((n) => !n.deleted);
    return { open: live.filter((n) => n.status !== "done").length, done: live.filter((n) => n.status === "done").length,
      hidden: (notes || []).filter((n) => n.deleted).length };
  }, [notes]);

  const exportAs = async (format) => {
    const r = await api.notes.export(format);
    if (r.ok) toast.success(`Exported ${r.count} note${r.count === 1 ? "" : "s"}`, { description: r.file });
    else toast.error("Export failed", { description: r.error });
  };

  return (
    <div data-region="Notes panel" className="flex h-full min-h-0 flex-col">
      <div data-region="Notes toolbar" className="flex flex-wrap items-center gap-1.5 border-b border-border p-2">
        <Button size="sm" onClick={() => annotate("pick")} title="Ctrl/Cmd+Shift+A, from anywhere"><Crosshair className="size-3.5" /> Pick area</Button>
        <Button size="sm" variant="outline" onClick={() => annotate("region")} title="Ctrl/Cmd+Shift+X, from anywhere"><Crop className="size-3.5" /> Region</Button>
        <Button size="sm" variant="outline" onClick={() => annotate("note")}><Plus className="size-3.5" /> Note</Button>
        <span className="flex-1" />
        <Button size="icon-sm" variant="ghost" onClick={() => exportAs("md")} title="Export production list (.md)"><FileText className="size-4" /></Button>
        <Button size="icon-sm" variant="ghost" onClick={() => exportAs("json")} title="Export everything incl. history (.json)"><FileJson className="size-4" /></Button>
        <Button size="icon-sm" variant="ghost" onClick={() => api.notes.openFolder()} title="Open notes folder"><FolderOpen className="size-4" /></Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
        <Segment value={status} onChange={setStatus} options={[["open", `Open ${counts.open}`], ["done", `Done ${counts.done}`], ["all", "All"]]} />
        <Segment value={kind} onChange={setKind} options={[["all", "Any"], ["bug", "Bugs"], ["idea", "Ideas"], ["note", "Notes"]]} />
        <span className="flex-1" />
        {counts.hidden > 0 && (
          <button type="button" onClick={() => setShowHidden((v) => !v)} className="text-xs text-muted-foreground hover:text-foreground">
            {showHidden ? "Back to notes" : `Hidden (${counts.hidden})`}
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {notes === null && <div className="p-3 text-xs text-muted-foreground">Loading…</div>}
        {notes !== null && visible.length === 0 && (
          <div className="p-4 text-center text-xs text-muted-foreground">
            {showHidden ? "Nothing hidden." : (
              <>
                Nothing here yet.<br />
                Press <kbd className="rounded border border-border px-1">Ctrl+Shift+A</kbd> anywhere in the app to point at
                something and log it.
              </>
            )}
          </div>
        )}
        {visible.map((n) => {
          const K = KIND[n.kind] || KIND.note;
          const isEditing = editing?.id === n.id;
          return (
            <div key={n.id} data-note={n.id} className={`flex gap-2.5 rounded-lg border border-border bg-card p-2.5 ${n.status === "done" ? "opacity-60" : ""}`}>
              <Thumb file={n.shot} onOpen={setBig} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Badge variant={n.kind === "bug" ? "destructive" : "secondary"} className="gap-1"><K.icon className="size-3" />{K.label}</Badge>
                  <span className="tabular-nums">{n.createdAt.slice(0, 16).replace("T", " ")}</span>
                  {n.status === "plan" && <span className="font-medium text-primary" title="A fix is being planned">planning</span>}
                  {n.status === "doing" && <span className="font-medium text-primary" title="Being worked on">doing{n.branch ? ` · ${n.branch}` : ""}</span>}
                  {n.revisions > 0 && <span title="Edited - earlier versions stay in the history">edited</span>}
                  {n.target?.window && n.target.window !== "main" && <span>{n.target.window} window</span>}
                </div>
                {isEditing ? (
                  <div className="mt-1.5 space-y-1.5">
                    <textarea autoFocus value={editing.text} onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      className="h-20 w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring/50" />
                    <div className="flex gap-1.5">
                      <Button size="sm" onClick={async () => { await api.notes.update(n.id, { text: editing.text }); setEditing(null); }}>Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 whitespace-pre-wrap break-words text-sm">{n.text || <span className="text-muted-foreground">(screenshot only)</span>}</div>
                )}
                {n.target?.regionPath && n.target.regionPath !== "(no target)" && (
                  <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground" title={n.target.selector}>
                    {n.target.regionPath}{n.target.tag ? ` · ${n.target.tag}` : ""}{n.target.label ? ` · “${n.target.label}”` : ""}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-0.5">
                {n.deleted ? (
                  <Button size="icon-sm" variant="ghost" title="Restore" onClick={() => api.notes.restore(n.id)}><RotateCcw className="size-4" /></Button>
                ) : (
                  <>
                    <Button size="icon-sm" variant="ghost" title={n.status === "done" ? "Reopen" : "Mark done"}
                      onClick={() => api.notes.update(n.id, { status: n.status === "done" ? "open" : "done" })}>
                      {n.status === "done" ? <Undo2 className="size-4" /> : <Check className="size-4" />}
                    </Button>
                    <Button size="icon-sm" variant="ghost" title="Edit text" onClick={() => setEditing({ id: n.id, text: n.text || "" })}><Pencil className="size-4" /></Button>
                    <Button size="icon-sm" variant="ghost" title="Hide (kept in history, restorable)" onClick={() => api.notes.remove(n.id)}><Trash2 className="size-4" /></Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {big && (
        <div data-annotate-ui="" onClick={() => setBig(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
          <img src={big} alt="" className="max-h-full max-w-full rounded-lg border border-border shadow-2xl" />
        </div>
      )}
    </div>
  );
}
