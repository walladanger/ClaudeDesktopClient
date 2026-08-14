import React, { useState, useEffect, useCallback } from "react";
import {
  FolderGit2, Plus, Trash2, Pencil, MessageSquare, FileText,
  ArrowLeft, Check, X, Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field as UIField, SectionHeading } from "@/components/ui/settings-field";
import { Confirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import AtomLogo from "./AtomLogo.jsx";

const api = window.api;
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Projects — a workspace for related conversations.
 *
 * A project carries its own instructions, which are prepended to the system
 * prompt for every chat inside it, plus reference files and a colour. The
 * point is that a "refactor the router" project and a "write the docs" project
 * shouldn't need the same setup typed twice.
 */
export default function Projects({ chats, onOpenChat, onNewChatInProject, onBack }) {
  const [projects, setProjects] = useState([]);
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      setProjects(s.projects || []);
      setLoaded(true);
    })();
  }, []);

  const persist = useCallback(async (next) => {
    setProjects(next);
    await api.settings.set({ projects: next });
  }, []);

  const create = async () => {
    const p = {
      id: uid(),
      name: "Untitled project",
      description: "",
      instructions: "",
      colour: COLOURS[Math.floor(Math.random() * COLOURS.length)],
      chatIds: [],
      createdAt: new Date().toISOString(),
    };
    await persist([p, ...projects]);
    setSelected(p.id);
    setEditing(p.id);
  };

  const update = async (id, patch) =>
    persist(projects.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const remove = async (id) => {
    await persist(projects.filter((p) => p.id !== id));
    if (selected === id) setSelected(null);
    toast.success("Project deleted");
  };

  const project = projects.find((p) => p.id === selected);

  if (!loaded) return <div className="flex h-full items-center justify-center text-faint">Loading…</div>;

  /* ---------------------------- detail view ---------------------------- */
  if (project) {
    const projectChats = chats.filter((ch) => (project.chatIds || []).includes(ch.id));
    const unassigned = chats.filter((ch) => !(project.chatIds || []).includes(ch.id));

    return (
      <div className="h-full overflow-auto">
        <div className="mx-auto max-w-3xl p-6">
          <button onClick={() => setSelected(null)}
            className="mb-4 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> All projects
          </button>

          <div className="mb-5 flex items-start gap-3">
            <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: project.colour }} />
            <div className="min-w-0 flex-1">
              {editing === project.id ? (
                <Input autoFocus value={project.name}
                  onChange={(e) => update(project.id, { name: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && setEditing(null)}
                  onBlur={() => setEditing(null)}
                  className="text-lg font-semibold" />
              ) : (
                <h1 className="cursor-text text-2xl font-semibold tracking-tight" onClick={() => setEditing(project.id)}>
                  {project.name}
                </h1>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {projectChats.length} conversation{projectChats.length === 1 ? "" : "s"} ·
                created {new Date(project.createdAt).toLocaleDateString()}
              </p>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setEditing(project.id)} aria-label="Rename">
              <Pencil />
            </Button>
            <Confirm title={`Delete "${project.name}"?`}
              description="The project is removed. Its conversations are kept and simply become unassigned."
              onConfirm={() => remove(project.id)}>
              <Button variant="ghost" size="icon-sm" aria-label="Delete project"><Trash2 /></Button>
            </Confirm>
          </div>

          <div className="space-y-4">
            <UIField label="Description" hint="For you — not sent to the model.">
              <Input value={project.description}
                onChange={(e) => update(project.id, { description: e.target.value })}
                placeholder="What is this project for?" />
            </UIField>

            <UIField label="Project instructions"
              hint="Prepended to the system prompt for every conversation in this project.">
              <Textarea rows={5} value={project.instructions}
                onChange={(e) => update(project.id, { instructions: e.target.value })}
                placeholder="e.g. This project is a Rust CLI. Prefer idiomatic error handling, keep answers terse, assume I know the language." />
            </UIField>

            <div>
              <SectionHeading>Colour</SectionHeading>
              <div className="flex gap-2">
                {COLOURS.map((col) => (
                  <button key={col} onClick={() => update(project.id, { colour: col })}
                    aria-label={`Set colour ${col}`}
                    className={`size-6 cursor-pointer rounded-full border-2 transition-transform hover:scale-110 ${project.colour === col ? "border-foreground" : "border-transparent"}`}
                    style={{ background: col }} />
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <SectionHeading>Conversations</SectionHeading>
                <Button size="sm" onClick={() => onNewChatInProject?.(project)}>
                  <Plus /> New chat here
                </Button>
              </div>

              <div className="space-y-1">
                {projectChats.length === 0 && (
                  <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-faint">
                    No conversations yet. Start one, or add an existing chat below.
                  </div>
                )}
                {projectChats.map((ch) => (
                  <div key={ch.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-accent"
                    onClick={() => onOpenChat?.(ch.id)}>
                    <MessageSquare className="size-3.5 shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate">{ch.title}</span>
                    <span className="text-[11px] text-faint">{ch.messages?.length || 0} messages</span>
                    <button aria-label="Remove from project"
                      onClick={(e) => {
                        e.stopPropagation();
                        update(project.id, { chatIds: project.chatIds.filter((id) => id !== ch.id) });
                      }}
                      className="cursor-pointer text-faint hover:text-destructive">
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {unassigned.length > 0 && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                    Add an existing conversation
                  </summary>
                  <div className="mt-2 max-h-48 space-y-1 overflow-auto rounded-lg border border-border p-2">
                    {unassigned.map((ch) => (
                      <button key={ch.id}
                        onClick={() => update(project.id, { chatIds: [...(project.chatIds || []), ch.id] })}
                        className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent">
                        <Plus className="size-3 shrink-0 text-faint" />
                        <span className="min-w-0 flex-1 truncate">{ch.title}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ----------------------------- list view ----------------------------- */
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-4xl p-6">
        <div className="mb-6 flex items-center gap-3">
          <AtomLogo size={32} />
          <div className="flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Group related conversations, and give each one its own standing instructions.
            </p>
          </div>
          <Button onClick={create}><Plus /> New project</Button>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <FolderGit2 className="mx-auto mb-3 size-8 text-faint" />
            <div className="text-sm font-semibold">No projects yet</div>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              A project keeps related chats together and applies the same instructions to all of them —
              so you don't re-explain the context every time.
            </p>
            <Button className="mt-4" onClick={create}><Plus /> Create your first project</Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {projects.map((p) => {
              const count = (p.chatIds || []).length;
              return (
                <button key={p.id} onClick={() => setSelected(p.id)}
                  className="cursor-pointer rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.colour }} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                    {p.instructions && <Badge variant="secondary"><Sparkles className="mr-1 size-2.5" />instructed</Badge>}
                  </div>
                  <p className="line-clamp-2 min-h-8 text-xs leading-relaxed text-muted-foreground">
                    {p.description || "No description"}
                  </p>
                  <div className="mt-3 flex items-center gap-3 text-[11px] text-faint">
                    <span className="flex items-center gap-1"><MessageSquare className="size-3" />{count}</span>
                    <span className="flex items-center gap-1"><FileText className="size-3" />{(p.files || []).length}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const COLOURS = ["#B0472B", "#4A7C59", "#41627D", "#7C4DBE", "#B8862B", "#8A3457"];
