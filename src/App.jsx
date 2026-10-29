import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Plus, Send, Trash2, MessageSquare, Settings, Paperclip, X, Moon, Sun, Check, Cpu, Cloud, HardDrive, Puzzle, FileText, RefreshCw, Square, Wrench, AlertCircle, Search, FileDown, LayoutGrid, ChevronDown, FolderGit2, Sparkles, ListChecks, Bug, FileSearch, GitCompare, PictureInPicture2, LoaderCircle, Pencil,
} from "lucide-react";
import { LIGHT, DARK } from "./theme.js";
import SettingsPanel from "./Settings.jsx";
import { Toaster, toast } from "@/components/ui/sonner";
import { Badge } from "@/components/ui/badge";
import Workspace from "./workspace/Workspace.jsx";
import Setup from "./Setup.jsx";
import InspectOverlay from "./InspectOverlay.jsx";
import AtomLogo from "./AtomLogo.jsx";
import Projects from "./Projects.jsx";
import SplitView, { LayoutPicker, SURFACES, DEFAULT_LAYOUT } from "./SplitView.jsx";
import { applyPreset, paletteFor } from "./presets.js";
import { applyAppearance } from "./appearance.js";
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { Confirm } from "@/components/ui/confirm";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuLabel, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import Markdown from "./Markdown.jsx";

const api = window.api;
/**
 * A popout window carries ?surface=<id> and renders ONLY that surface - no
 * sidebar, no nav, no title-bar chrome beyond the drag strip. The old
 * behaviour drew a complete second copy of the app, so every popout
 * re-connected every MCP plugin independently.
 */
const POPOUT_SURFACE = new URLSearchParams(window.location.search).get("surface");

const uid = () => Math.random().toString(36).slice(2, 10);
const freshChat = () => ({ id: uid(), title: "New chat", messages: [] });

export default function App() {
  const [settings, setSettings] = useState(null);
  const [theme, setTheme] = useState("light");
  const [preset, setPreset] = useState("ember");
  const c = paletteFor(preset, theme);

  const [chats, setChats] = useState([freshChat()]);
  const [activeId, setActiveId] = useState(null);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [busy, setBusy] = useState(false);
  const [reqId, setReqId] = useState(null);
  const [error, setError] = useState(null);
  const [toolNote, setToolNote] = useState(null);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editText, setEditText] = useState("");

  const [models, setModels] = useState([]);
  const [target, setTarget] = useState(null);
  const [loadingModels, setLoadingModels] = useState(false);

  const [catalog, setCatalog] = useState([]);
  const [pluginStatus, setPluginStatus] = useState({});
  const [toolsOn, setToolsOn] = useState(true);
  const [toolCount, setToolCount] = useState(0);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState("chat");   // chat | projects | workspace
  const [layout, setLayout] = useState(DEFAULT_LAYOUT);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [platform, setPlatform] = useState("win32");
  const [appVersion, setAppVersion] = useState("");

  const scrollRef = useRef(null);
  const taRef = useRef(null);
  const searchRef = useRef(null);

  /* ---------- boot ---------- */
  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      setSettings(s);
      setTheme(s.theme || "light");
      setPreset(s.colorPreset || "ember");
      setLayout(s.windowLayout || DEFAULT_LAYOUT);
      if (s.chats?.length) {
        setChats(s.chats);
        // A window opened via "open in a new window" boots straight into
        // that one conversation instead of defaulting to the most recent.
        const popoutId = new URLSearchParams(window.location.search).get("popout");
        const match = popoutId && s.chats.find((ch) => ch.id === popoutId);
        setActiveId(match ? match.id : s.chats[0].id);
      }
      setCatalog(await api.plugins.catalog());
      api.chrome.platform().then(setPlatform).catch(() => {});
      api.info().then((i) => setAppVersion(i.version)).catch(() => {});
      const found = await refreshModels(s);
      // Show setup whenever there is nothing usable — not just once ever —
      // rather than dropping the user into a chat box that cannot answer.
      // Dismissing it sets onboardingComplete so it stops nagging.
      if (!found && !s.onboardingComplete) setNeedsSetup(true);

      // If the app died mid-request, say so and offer to send it again.
      const lost = await api.chat.recover();
      if (lost) {
        toast.error("A request was interrupted", {
          description: `"${lost.preview.slice(0, 80)}" on ${lost.model}`,
          duration: 15000,
          action: {
            label: "Send again",
            onClick: () => {
              setActiveId(lost.chatId || activeId);
              setInput(lost.preview);
              api.chat.clearRecovery();
            },
          },
          onDismiss: () => api.chat.clearRecovery(),
        });
      }
      // reconnect plugins that were enabled last session
      for (const p of (s.plugins || []).filter((p) => p.enabled)) {
        await api.plugins.connect(p);
      }
      syncPlugins();
    })();
  }, []);

  // Tailwind dark: variants key off this class; inline-styled surfaces use `c`.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    applyPreset(preset, theme);   // rewrites the CSS variables every component reads
    applyAppearance(settings || {});
    // Keep the native window buttons in step with the theme.
    api.chrome.setTheme(theme === "dark").catch(() => {});
  }, [theme, preset, settings]);

  useEffect(() => { if (activeId === null && chats[0]) setActiveId(chats[0].id); }, [chats, activeId]);
  const active = chats.find((x) => x.id === activeId) || chats[0];

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [active?.messages, busy]);

  // persist chats + theme
  useEffect(() => {
    if (!settings) return;
    const t = setTimeout(() => api.settings.set({ chats: chats.slice(0, 40), theme, colorPreset: preset }), 400);
    return () => clearTimeout(t);
  }, [chats, theme, preset, settings]);

  /* ---------- renderer error capture ---------- */
  useEffect(() => {
    const onErr = (e) => api.logs.record("error", "renderer.error", {
      message: e.message, source: e.filename, line: e.lineno, stack: e.error?.stack,
    });
    const onRej = (e) => api.logs.record("error", "renderer.unhandledRejection", {
      message: String(e.reason?.message || e.reason), stack: e.reason?.stack,
    });
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  /* ---------- application menu ---------- */
  useEffect(() => api.chrome.onMenuAction((action) => {
    if (action === "new-chat") newChat();
    else if (action === "export") exportChat("md");
    else if (action === "settings") setOpen(true);
    else if (action === "workspace") setView((v) => (v === "workspace" ? "chat" : "workspace"));
    else if (action === "inspect") setInspect((v) => !v);
    else if (action === "diagnostics") api.diagnostics.save();
  }));

  /* ---------- keyboard shortcuts ---------- */
  useEffect(() => {
    const onKeyDown = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "n") { e.preventDefault(); newChat(); }
      else if (mod && e.key === "k") { e.preventDefault(); searchRef.current?.focus(); }
      else if (mod && e.key === ",") { e.preventDefault(); setOpen(true); }
      else if (mod && e.key === "e") { e.preventDefault(); exportChat("md"); }
      else if (mod && e.shiftKey && (e.key === "W" || e.key === "w")) { e.preventDefault(); setView((v) => (v === "workspace" ? "chat" : "workspace")); }
      else if (mod && e.shiftKey && (e.key === "I" || e.key === "i")) { e.preventDefault(); setInspect((v) => !v); }
      else if (mod && e.shiftKey && (e.key === "S" || e.key === "s")) {
        e.preventDefault();
        api.debug.screenshot().then((r) => {
          if (r.ok) toast.success(`Screenshot saved — ${r.width}×${r.height}`, { description: r.file });
          else toast.error(r.error);
        });
      }
      else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  /* ---------- streaming listeners ---------- */
  useEffect(() => {
    const offDelta = api.chat.onDelta(({ requestId, piece }) => {
      setChats((prev) => prev.map((ch) => {
        if (!ch.messages.length) return ch;
        const last = ch.messages[ch.messages.length - 1];
        if (last.role !== "assistant" || last.reqId !== requestId) return ch;
        const msgs = [...ch.messages];
        msgs[msgs.length - 1] = { ...last, content: last.content + piece };
        return { ...ch, messages: msgs };
      }));
    });
    const offTool = api.chat.onTool(({ phase, name, args, ok, ms, output, requestId }) => {
      setToolNote(phase === "start" ? `Running ${name.split("__").pop()}…` : null);

      // Persist onto the message it belongs to, not just a transient line -
      // this is what makes it possible to expand a tool call after the fact
      // and see what it actually did, instead of the note vanishing the
      // moment the next tool starts.
      setChats((prev) => prev.map((ch) => {
        const idx = ch.messages.findIndex((m) => m.role === "assistant" && m.reqId === requestId);
        if (idx === -1) return ch;
        const msgs = [...ch.messages];
        const msg = msgs[idx];
        const calls = msg.toolCalls ? [...msg.toolCalls] : [];

        if (phase === "start") {
          calls.push({ name, args, phase: "running", startedAt: Date.now() });
        } else {
          // Match the most recent still-running call with this name - tool
          // calls within one turn aren't otherwise individually identified.
          for (let i = calls.length - 1; i >= 0; i--) {
            if (calls[i].name === name && calls[i].phase === "running") {
              calls[i] = { ...calls[i], phase: "done", ok, ms, output };
              break;
            }
          }
        }
        msgs[idx] = { ...msg, toolCalls: calls };
        return { ...ch, messages: msgs };
      }));
    });
    return () => { offDelta(); offTool(); };
  }, []);

  /* ---------- models ---------- */
  const refreshModels = useCallback(async (s) => {
    setLoadingModels(true);
    const started = Date.now();
    const res = await api.models.list();
    setModels(res.models || []);
    const saved = (s || settings)?.selectedModel;
    const found = res.models?.find((m) => m.provider === saved?.provider && m.id === saved?.id && m.available);
    const chosen = found || res.models?.find((m) => m.available) || null;
    setTarget(chosen);
    // A local scan often resolves in single-digit milliseconds, which is too
    // fast for the eye to register the icon actually rotating - the spin
    // state was correct, it just never got a frame to paint. Holding it
    // visible for a minimum stretch makes the same wiring perceptible.
    const elapsed = Date.now() - started;
    if (elapsed < 450) await new Promise((r) => setTimeout(r, 450 - elapsed));
    setLoadingModels(false);
    return chosen;
  }, [settings]);

  const chooseModel = (m) => {
    setTarget(m);
    api.settings.set({ selectedModel: { provider: m.provider, id: m.id, baseUrl: m.baseUrl } });
  };

  /* ---------- plugins ---------- */
  const syncPlugins = async () => {
    setPluginStatus(await api.plugins.status());
    setToolCount((await api.plugins.tools()).length);
  };

  const togglePlugin = async (p) => {
    if (pluginStatus[p.id]?.connected) {
      await api.plugins.disconnect(p.id);
    } else {
      const res = await api.plugins.connect(p);
      if (!res.ok) setError(`${p.name}: ${res.error}`);
    }
    syncPlugins();
  };

  /* ---------- chat ---------- */
  const newChat = () => {
    const x = freshChat();
    setChats((p) => [x, ...p]);
    setActiveId(x.id);
    setError(null); setAttachments([]);
    setTimeout(() => taRef.current?.focus(), 0);
  };

  const deleteChat = (id, e) => {
    e.stopPropagation();
    setChats((p) => {
      const next = p.filter((x) => x.id !== id);
      const list = next.length ? next : [freshChat()];
      if (id === activeId) setActiveId(list[0].id);
      return list;
    });
  };

  const attach = async () => {
    const picked = await api.files.pick();
    setAttachments((p) => [...p, ...picked.map((f) => ({ ...f, uid: uid() }))]);
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && !attachments.length) || busy || !target) return;
    setError(null);
    const rid = uid();
    const userMsg = { role: "user", content: text, attachments, at: Date.now() };
    const placeholder = { role: "assistant", content: "", reqId: rid, at: Date.now() };

    const history = [...(active?.messages || []), userMsg].map((m) => ({
      role: m.role, content: m.content, attachments: m.attachments,
    }));

    setChats((prev) => prev.map((x) => x.id === active.id
      ? { ...x, title: x.messages.length === 0 ? (text || attachments[0]?.name || "New chat").slice(0, 40) : x.title,
          messages: [...x.messages, userMsg, placeholder] }
      : x));
    setInput(""); setAttachments([]); setBusy(true); setReqId(rid);

    const res = await api.chat.send({
      requestId: rid,
      chatId: active.id,
      target: { provider: target.provider, id: target.id, baseUrl: target.baseUrl },
      messages: history,
      useTools: toolsOn && toolCount > 0,
    });

    setBusy(false); setReqId(null); setToolNote(null);

    if (!res.ok) {
      setError(res.error);
      setChats((prev) => prev.map((x) => x.id === active.id
        ? { ...x, messages: x.messages.filter((m) => m.reqId !== rid || m.content) }
        : x));
    } else {
      setChats((prev) => prev.map((x) => x.id === active.id
        ? { ...x, messages: x.messages.map((m) => m.reqId === rid ? { ...m, content: m.content || res.text } : m) }
        : x));
    }
  };

  /** Edit a previously sent message and resend from that point, discarding
   *  everything after it - the standard "edit and regenerate" pattern. Text
   *  only; editing attachments in place isn't handled by this pass. */
  const editAndResend = async (index, newText) => {
    const text = newText.trim();
    if (!text || busy || !target || !active) return;
    setError(null); setEditingIndex(null);

    const rid = uid();
    const userMsg = { role: "user", content: text, attachments: [], at: Date.now() };
    const placeholder = { role: "assistant", content: "", reqId: rid, at: Date.now() };
    const truncated = active.messages.slice(0, index);

    const history = [...truncated, userMsg].map((m) => ({
      role: m.role, content: m.content, attachments: m.attachments,
    }));

    setChats((prev) => prev.map((x) => x.id === active.id
      ? { ...x, messages: [...truncated, userMsg, placeholder] }
      : x));
    setBusy(true); setReqId(rid);

    const res = await api.chat.send({
      requestId: rid,
      chatId: active.id,
      target: { provider: target.provider, id: target.id, baseUrl: target.baseUrl },
      messages: history,
      useTools: toolsOn && toolCount > 0,
    });

    setBusy(false); setReqId(null); setToolNote(null);

    if (!res.ok) {
      setError(res.error);
      setChats((prev) => prev.map((x) => x.id === active.id
        ? { ...x, messages: x.messages.filter((m) => m.reqId !== rid || m.content) }
        : x));
    } else {
      setChats((prev) => prev.map((x) => x.id === active.id
        ? { ...x, messages: x.messages.map((m) => m.reqId === rid ? { ...m, content: m.content || res.text } : m) }
        : x));
    }
  };

  const changeLayout = (id) => {
    setLayout(id);
    api.settings.set({ windowLayout: id });
    if (id !== "single") setView("chat");   // the split grid owns the canvas
  };

  const exportChat = async (format) => {
    if (!active?.messages?.length) return;
    await api.chat.export({ title: active.title, messages: active.messages }, format);
  };

  const visibleChats = query.trim()
    ? chats.filter((x) => {
        const q = query.toLowerCase();
        return x.title.toLowerCase().includes(q)
          || x.messages.some((m) => (m.content || "").toLowerCase().includes(q));
      })
    : chats;

  const onKey = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } };
  const empty = !active || active.messages.length === 0;
  const Icon = target?.provider === "anthropic" ? Cloud : HardDrive;

  if (!settings) return <div style={{ height: "100%", background: LIGHT.paper }} />;

  if (needsSetup) {
    return (
      <div style={{ height: "100%" }}>
        <Setup
          onDone={async () => {
            const s = await api.settings.get();
            setSettings(s);
            await refreshModels(s);
            setNeedsSetup(false);
          }}
          onSkip={async () => {
            setSettings(await api.settings.set({ onboardingComplete: true }));
            setNeedsSetup(false);
          }}
        />
        <Toaster theme={theme} />
      <InspectOverlay active={inspect} onClose={() => setInspect(false)} />
      </div>
    );
  }

  /**
   * The conversation column.
   *
   * Defined as a closure rather than a child component so it can be rendered
   * in the single-pane layout and inside a split pane without prop-drilling
   * every piece of chat state - and without remounting (which would drop
   * scroll position and any in-flight stream) each time the layout changes.
   */
  const chatSurface = () => (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
      <div data-region="Message list" ref={scrollRef} style={{ flex: 1, overflowY: "auto" }}>
        <div style={{ maxWidth: "var(--chat-width)", margin: "0 auto", padding: "26px 28px 8px", fontFamily: "var(--chat-font)" }}>
          {empty ? (
            <div style={{ marginTop: "14vh", textAlign: "center" }}>
              <div style={{ marginBottom: 18, display: "inline-flex" }}><AtomLogo size={56} animated={settings.animatedLogo !== false} /></div>
              <div style={{ fontSize: 25, fontWeight: 600 }}>How can I help today?</div>
              <div style={{ color: c.muted, marginTop: 8, fontSize: 14.5 }}>
                {target ? `Running on ${target.name}` : "No model available yet"}
              </div>
              {!target && (
                <button onClick={() => setNeedsSetup(true)}
                  style={{ marginTop: 16, padding: "9px 16px", borderRadius: 10, border: "none", background: c.accent, color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                  Set up a local model
                </button>
              )}
            </div>
          ) : active.messages.map((m, i) => m.role === "user" ? (
            <div key={i} style={{ display: "flex", justifyContent: "flex-end", margin: "var(--message-gap) 0", gap: 6 }}
              className="group">{editingIndex === i ? (
                <div style={{ maxWidth: "82%", width: "100%", display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                  <textarea
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); editAndResend(i, editText); }
                      if (e.key === "Escape") setEditingIndex(null);
                    }}
                    style={{ width: "100%", boxSizing: "border-box", minHeight: 70, resize: "vertical", padding: "10px 13px", borderRadius: 12,
                      border: `1px solid ${c.accent}`, background: c.paper, color: c.ink, fontSize: "var(--chat-font-size)",
                      lineHeight: "var(--chat-line-height)", fontFamily: "inherit", outline: "none" }}
                  />
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => setEditingIndex(null)} className="halo-press"
                      style={{ padding: "5px 11px", borderRadius: 8, border: `1px solid ${c.border}`, background: "transparent", color: c.muted, fontSize: 12, cursor: "pointer" }}>
                      Cancel
                    </button>
                    <button onClick={() => editAndResend(i, editText)} className="halo-press"
                      style={{ padding: "5px 11px", borderRadius: 8, border: "none", background: c.accent, color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                      Save &amp; regenerate
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Edit affordance only appears on hover of this row, and
                      only while nothing else is generating - editing mid-stream
                      would race the in-flight request. */}
                  {!busy && (
                    <button onClick={() => { setEditingIndex(i); setEditText(m.content || ""); }}
                      aria-label="Edit message" className="halo-press group-hover:opacity-100 opacity-0 transition-opacity"
                      style={{ alignSelf: "center", background: "none", border: "none", cursor: "pointer", color: c.faint, padding: 4, borderRadius: 6 }}>
                      <Pencil size={13} />
                    </button>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div style={{ maxWidth: "82%", background: c.userBubble, color: c.userInk, padding: "11px 15px", borderRadius: "16px 16px 4px 16px", fontSize: "var(--chat-font-size)", lineHeight: "var(--chat-line-height)" }}>
                        {(m.attachments || []).length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: m.content ? 8 : 0 }}>
                            {m.attachments.map((a, j) => a.kind === "image"
                              ? <img key={j} src={`data:${a.mediaType};base64,${a.data}`} alt={a.name} style={{ maxWidth: 150, maxHeight: 150, borderRadius: 8, display: "block" }} />
                              : <span key={j} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.12)", padding: "4px 9px", borderRadius: 7, fontSize: 12.5 }}><FileText size={13} /> {a.name}</span>)}
                          </div>
                        )}
                        {m.content && <span style={{ whiteSpace: "pre-wrap" }}>{m.content}</span>}
                        {settings.showTimestamps && m.at && (
                          <div style={{ fontSize: 10.5, opacity: 0.55, marginTop: 4, textAlign: "right" }}>
                            {new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </div>
                        )}
                      </div>
                    </TooltipTrigger>
                    {m.at && (
                      <TooltipContent side="left">
                        {new Date(m.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                      </TooltipContent>
                    )}
                  </Tooltip>
                </>
              )}
            </div>
          ) : (
            <div key={i} style={{ display: "flex", gap: 12, margin: "var(--message-gap) 0" }}>
              <div style={{ width: 28, height: 28, flexShrink: 0, marginTop: 2 }}><AtomLogo size={28} animated={settings.animatedLogo !== false} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                {settings.showTimestamps && m.at && (
                  <div style={{ fontSize: 10.5, color: c.faint, marginBottom: 3 }}>
                    {new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                )}
                {m.toolCalls?.length > 0 && (
                  <div style={{ marginBottom: m.content ? 8 : 0, display: "flex", flexDirection: "column", gap: 4 }}>
                    {m.toolCalls.map((call, ti) => <ToolCallCard key={ti} call={call} c={c} />)}
                  </div>
                )}
                {m.content ? <Markdown text={m.content} c={c} />
                  : (!m.toolCalls?.length) && <div style={{ display: "flex", gap: 6, height: 28, alignItems: "center" }}><Dot c={c} d={0} /><Dot c={c} d={0.15} /><Dot c={c} d={0.3} /></div>}
              </div>
            </div>
          ))}

          {toolNote && (
            <div style={{ display: "flex", alignItems: "center", gap: 7, margin: "8px 0 0 40px", fontSize: 12.5, color: c.muted }}>
              <Wrench size={13} color={c.accent} /> {toolNote}
            </div>
          )}
          {error && (
            <div style={{ margin: "12px 0", padding: "11px 14px", background: c.errBg, border: `1px solid ${c.errBorder}`, borderRadius: 10, color: c.errInk, fontSize: 13.5, display: "flex", gap: 8 }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} /> {error}
            </div>
          )}
        </div>
      </div>

      {/* composer */}
      <div data-region="Composer" style={{ borderTop: `1px solid ${c.borderSoft}`, padding: "14px 28px 16px" }}>
        <div style={{ maxWidth: "var(--chat-width)", margin: "0 auto" }}>
          {attachments.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 9 }}>
              {attachments.map((a) => (
                <span key={a.uid} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: c.sidebar, border: `1px solid ${c.border}`, padding: "5px 9px", borderRadius: 8, fontSize: 12.5 }}>
                  <FileText size={13} color={c.accent} /> {a.name}
                  <button onClick={() => setAttachments((p) => p.filter((z) => z.uid !== a.uid))} style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 0 }}><X size={13} /></button>
                </span>
              ))}
            </div>
          )}
          <div data-region="Input row"
            style={{ border: `1px solid ${c.border}`, borderRadius: 14, background: c.card, overflow: "hidden" }}>

            <textarea ref={taRef} value={input} rows={2} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey}
              placeholder={target ? "Message Claude…" : "Select a model to begin"}
              spellCheck={settings.spellCheck !== false}
              style={{ width: "100%", boxSizing: "border-box", resize: "none", border: "none", outline: "none",
                background: "transparent", fontSize: "var(--chat-font-size)", lineHeight: "var(--chat-line-height)", color: c.ink,
                fontFamily: "inherit", maxHeight: 260, minHeight: 56, padding: "12px 14px 4px" }} />

            {/* Feature rail. Everything the conversation can reach, in one
                place, instead of two unlabelled icons. */}
            <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", borderTop: `1px solid ${c.borderSoft}` }}>
              <RailButton c={c} icon={Paperclip} label="Attach" onClick={attach} />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                    <Sparkles className="size-3.5" /> Skills
                    {toolsOn && toolCount > 0 && <Badge variant="secondary">{toolCount}</Badge>}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuLabel>Conversation</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => setToolsOn((v) => !v)}>
                    <Wrench /> {toolsOn ? "Disable" : "Enable"} plugin tools
                    {toolCount > 0 && <span className="ml-auto text-[11px] text-faint">{toolCount}</span>}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setOpen(true); }}>
                    <Puzzle /> Manage plugins…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Insert</DropdownMenuLabel>
                  {PROMPT_SNIPPETS.map((sn) => (
                    <DropdownMenuItem key={sn.label}
                      onClick={() => { setInput((t) => (t ? t + "\n\n" : "") + sn.text); taRef.current?.focus(); }}>
                      <sn.icon /> {sn.label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setView("workspace")}>
                    <LayoutGrid /> Open workspace
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <RailButton c={c} icon={Search} label="Search chats" onClick={() => searchRef.current?.focus()} />

              <RailButton c={c} icon={FileDown} label="Export"
                onClick={() => active?.messages?.length && exportChat("md")} />

              <div style={{ flex: 1 }} />

              <span style={{ fontSize: 11, color: c.faint, marginRight: 4 }}>
                {target ? target.name : "no model"}
              </span>

              {busy ? (
                <button onClick={() => api.chat.stop(reqId)} aria-label="Stop"
                  className="flex size-9 cursor-pointer items-center justify-center rounded-lg bg-secondary text-foreground">
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button onClick={send} disabled={(!input.trim() && !attachments.length) || !target}
                  aria-label="Send message"
                  style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, border: "none",
                    cursor: (input.trim() || attachments.length) && target ? "pointer" : "default",
                    background: (input.trim() || attachments.length) && target ? c.accent : c.border,
                    color: (input.trim() || attachments.length) && target ? "#fff" : c.faint,
                    display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Send size={16} strokeWidth={2.2} />
                </button>
              )}
            </div>
          </div>
          <div style={{ textAlign: "center", marginTop: 8, fontSize: 11.5, color: c.faint }}>
            Enter to send · Shift+Enter for a new line
            {toolsOn && toolCount > 0 ? ` · ${toolCount} plugin tools active` : ""}
          </div>
        </div>
      </div>
    </div>
  );

  /**
   * Popout windows render one surface and nothing else.
   *
   * Everything above this line still runs - the same state, the same IPC
   * subscriptions - so a popped-out conversation can send, attach and stream
   * exactly like the main window. What it does not draw is the sidebar, the
   * nav and the utility icons, which is the whole point: a second full copy
   * of the app was re-connecting every MCP plugin per window.
   */
  if (POPOUT_SURFACE) {
    const Panel = SURFACES[POPOUT_SURFACE]?.component;
    return (
      <TooltipProvider delayDuration={400}>
        <div data-region="Popout" style={{ height: "100%", display: "flex", flexDirection: "column", background: c.paper, color: c.ink, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", overflow: "hidden" }}>
          {/* Just enough chrome to drag the window by. */}
          <div style={{ height: 40, flexShrink: 0, background: c.chrome, borderBottom: `1px solid ${c.border}`, display: "flex", alignItems: "center", gap: 9, padding: platform === "darwin" ? "0 14px 0 84px" : "0 148px 0 14px", WebkitAppRegion: "drag", userSelect: "none" }}>
            <AtomLogo size={16} animated={settings.animatedLogo !== false} />
            <span style={{ fontSize: 12.5, fontWeight: 550, color: c.muted }}>
              {POPOUT_SURFACE === "chat" ? (active?.title || "Conversation") : (SURFACES[POPOUT_SURFACE]?.label || "Panel")}
            </span>
          </div>
          {POPOUT_SURFACE === "chat"
            ? chatSurface()
            : Panel
              ? <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}><Panel /></div>
              : <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: c.faint, fontSize: 13 }}>
                  Nothing to show here.
                </div>}
        </div>
        <Toaster theme={theme} />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={400}>
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: c.paper, color: c.ink, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", overflow: "hidden" }}>
      {/* title bar (draggable) */}
      <div data-region="Title bar" style={{ height: 40, flexShrink: 0, background: c.chrome, borderBottom: `1px solid ${c.border}`, display: "flex", alignItems: "center", padding: platform === "darwin" ? "0 14px 0 84px" : "0 148px 0 14px", gap: 10, WebkitAppRegion: "drag", userSelect: "none" }}>
        <AtomLogo size={18} animated={settings.animatedLogo !== false} />
        <div style={{ fontSize: 13, fontWeight: 550, color: c.muted }}>
          Carbon Desk Client{appVersion ? <span style={{ color: c.faint, fontWeight: 400 }}> v{appVersion}</span> : null}
        </div>
        {/* Primary navigation. These are top-level destinations, not
            utilities, so they get labels and real presence. */}
        <nav style={{ WebkitAppRegion: "no-drag" }} className="ml-2 flex items-center gap-0.5">
          {[
            ["chat", "Chat", MessageSquare],
            ["projects", "Projects", FolderGit2],
            ["workspace", "Workspace", LayoutGrid],
          ].map(([id, label, NavIcon]) => {
            const on = view === id;
            return (
              <button key={id} onClick={() => setView(id)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                  on ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                }`}>
                <NavIcon className="size-3.5" /> {label}
              </button>
            );
          })}
        </nav>

        <div style={{ flex: 1 }} />

        <SystemMeter c={c} />

        <LayoutPicker layout={layout} onChange={changeLayout} c={c} />

        <IconButton label="Settings (Ctrl+,)" onClick={() => setOpen(true)}
          style={{ WebkitAppRegion: "no-drag" }}>
          <Settings />
        </IconButton>

        {/* Switching model no longer requires opening Settings. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button style={{ WebkitAppRegion: "no-drag" }}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
              <Icon size={13} /> {target ? target.name : "No model"}
              <ChevronDown size={12} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 overflow-auto">
            <DropdownMenuLabel>Cloud</DropdownMenuLabel>
            {models.filter((m) => m.provider === "anthropic" && m.available).map((m) => (
              <DropdownMenuItem key={m.id} onClick={() => chooseModel(m)}>
                <Cloud /> {m.name}
                {target?.id === m.id && <Check className="ml-auto size-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
            {models.filter((m) => m.provider === "anthropic" && m.available).length === 0 && (
              <DropdownMenuItem disabled>No API key set</DropdownMenuItem>
            )}

            <DropdownMenuSeparator />
            <DropdownMenuLabel>Local</DropdownMenuLabel>
            {models.filter((m) => m.provider !== "anthropic" && m.available).map((m) => (
              <DropdownMenuItem key={`${m.provider}:${m.id}`} onClick={() => chooseModel(m)}>
                <HardDrive /> {m.name}
                {target?.id === m.id && <Check className="ml-auto size-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
            {models.filter((m) => m.provider !== "anthropic" && m.available).length === 0 && (
              <DropdownMenuItem disabled>No local models installed</DropdownMenuItem>
            )}

            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setNeedsSetup(true)}>
              <Plus /> Set up a model…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {view === "projects" ? (
        <div style={{ flex: 1, minHeight: 0 }}>
          <Projects
            chats={chats}
            onOpenChat={(id) => { setActiveId(id); setView("chat"); }}
            onNewChatInProject={(p) => { newChat(); setView("chat"); }}
            onBack={() => setView("chat")}
          />
        </div>
      ) : view === "workspace" ? (
        <div style={{ flex: 1, minHeight: 0 }}>
          <Workspace theme={theme} onClose={() => setView("chat")} />
        </div>
      ) : (
      layout !== "single" ? (
        <div style={{ flex: 1, minHeight: 0 }}>
          <SplitView
            layout={layout}
            c={c}
            onPopOut={async (surfaceId) => {
              const res = await api.window.openSurface(surfaceId, active?.id);
              if (!res?.ok) toast.error(res?.error || "Could not open that window.");
            }}
            renderChat={() => chatSurface()}
            renderProjects={() => (
              <Projects chats={chats} onOpenChat={(id) => setActiveId(id)} onNewChatInProject={() => newChat()} />
            )}
          />
        </div>
      ) : (
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* sidebar */}
        <div data-region="Sidebar" style={{ width: 250, flexShrink: 0, background: c.sidebar, borderRight: `1px solid ${c.border}`, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: 12 }}>
            <button onClick={newChat} style={btn(c)}><Plus size={16} strokeWidth={2.2} /> New chat</button>
          </div>
          <div style={{ padding: "0 12px 10px" }}>
            <div data-region="Chat search" style={{ display: "flex", alignItems: "center", gap: 7, background: c.paper, border: `1px solid ${c.border}`, borderRadius: 9, padding: "6px 9px" }}>
              <Search size={14} color={c.faint} />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats…"
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 13, color: c.ink, minWidth: 0 }} />
              {query && <button onClick={() => setQuery("")} style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 0 }}><X size={13} /></button>}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "0 8px 8px" }}>
            {query && visibleChats.length === 0 && (
              <div style={{ fontSize: 12.5, color: c.faint, padding: "8px 10px" }}>No matches.</div>
            )}
            {visibleChats.map((x) => {
              const on = x.id === active?.id;
              return (
                <div key={x.id} onClick={() => { setActiveId(x.id); setError(null); }}
                  className="halo-press"
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 10px", marginBottom: 2, borderRadius: 9, cursor: "pointer", background: on ? c.paper : "transparent" }}>
                  <MessageSquare size={15} color={on ? c.accent : c.faint} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13.5, color: on ? c.ink : c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.title}</span>
                  <Confirm
                    title={`Delete "${x.title}"?`}
                    description="This conversation will be permanently removed. This cannot be undone."
                    onConfirm={() => deleteChat(x.id, { stopPropagation() {} })}
                  >
                    <button onClick={(e) => e.stopPropagation()} aria-label={`Delete ${x.title}`}
                      style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, opacity: on ? 1 : 0, display: "flex", padding: 2 }}>
                      <Trash2 size={14} />
                    </button>
                  </Confirm>
                </div>
              );
            })}
          </div>
          <button onClick={() => setOpen(true)} style={{ display: "flex", alignItems: "center", gap: 9, padding: "12px 14px", borderTop: `1px solid ${c.border}`, background: "transparent", border: "none", cursor: "pointer", color: c.muted, fontSize: 13.5, fontWeight: 550 }}>
            <Settings size={16} /> Settings
            {toolCount > 0 && <span style={{ marginLeft: "auto", fontSize: 11, color: c.accent }}>{toolCount} tools</span>}
          </button>
        </div>

        {/* main */}
        {chatSurface()}
      </div>
      )

      )}

      {open && (
        <SettingsPanel c={c} theme={theme} setTheme={setTheme} preset={preset} setPreset={setPreset}
          settings={settings} setSettings={setSettings} close={() => setOpen(false)}
          models={models} target={target} chooseModel={chooseModel}
          refreshModels={refreshModels} loadingModels={loadingModels}
          catalog={catalog} pluginStatus={pluginStatus} togglePlugin={togglePlugin}
          reloadPlugins={syncPlugins} />
      )}

      <Toaster theme={theme} />
      <InspectOverlay active={inspect} onClose={() => setInspect(false)} />

      <style>{`
        @keyframes bob {0%,100%{opacity:.3;transform:translateY(0)}50%{opacity:1;transform:translateY(-3px)}}
        @keyframes spin { to { transform: rotate(360deg) } }
        .spin { animation: spin .9s linear infinite }
        *::-webkit-scrollbar { width: 9px }
        *::-webkit-scrollbar-thumb { background: ${c.border}; border-radius: 8px }
        textarea::placeholder { color: ${c.faint} }
        input { font-family: inherit }
      `}</style>
    </div>
    </TooltipProvider>
  );
}

/* ------------------------------ settings ------------------------------ */

/* ------------------------------ bits ------------------------------ */

const btn = (c) => ({ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "9px 12px", background: c.paper, border: `1px solid ${c.border}`, borderRadius: 10, color: c.ink, fontSize: 14, fontWeight: 550, cursor: "pointer" });
const iconBtn = (c) => ({ width: 36, height: 36, flexShrink: 0, borderRadius: 10, border: "none", background: "transparent", color: c.muted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" });

/**
 * Always-on CPU / RAM / VRAM readout for the title bar.
 *
 * Polls at 2s and only in the main window: a popout polling too would mean a
 * separate nvidia-smi subprocess per window. Anything unmeasurable shows a
 * dash rather than a zero, so a missing GPU never looks like an idle one.
 */
function SystemMeter({ c }) {
  const [m, setM] = useState(null);

  useEffect(() => {
    if (POPOUT_SURFACE) return undefined;   // main window only
    let alive = true;
    const tick = async () => {
      try {
        const s = await api.metrics.sample();
        if (alive) setM(s);
      } catch { /* a title-bar ornament must never surface an error */ }
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!m) return null;

  const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(v)}%`);
  const parts = [
    ["CPU", pct(m.cpu.percent)],
    ["RAM", pct(m.memory.percent)],
  ];
  if (m.gpu.available) {
    parts.push(["GPU", pct(m.gpu.utilPercent)]);
    parts.push(["VRAM", pct(m.gpu.vramPercent)]);
  }

  const title = [
    `CPU ${pct(m.cpu.percent)} across ${m.cpu.cores} cores`,
    `Memory ${m.memory.usedGb} of ${m.memory.totalGb} GB`,
    ...m.gpus.map((g) => `${g.name}: load ${pct(g.utilPercent)}, VRAM ${g.vramUsedGb} of ${g.vramTotalGb} GB`),
  ].join("\n");

  return (
    <div title={title} style={{ WebkitAppRegion: "no-drag", display: "flex", alignItems: "center", gap: 9, marginRight: 2 }}>
      {parts.map(([label, value]) => (
        <span key={label} style={{ display: "flex", alignItems: "baseline", gap: 3 }}>
          <span style={{ fontSize: 9.5, letterSpacing: 0.4, color: c.faint }}>{label}</span>
          <span style={{ fontSize: 11, fontFamily: "ui-monospace, Menlo, monospace", color: c.muted, minWidth: 26, textAlign: "right" }}>
            {value}
          </span>
        </span>
      ))}
    </div>
  );
}

function Row({ c, title, sub, children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "12px 0", borderBottom: `1px solid ${c.borderSoft}` }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 12.5, color: c.muted, marginTop: 2 }}>{sub}</div>
      </div>
      {children}
    </div>
  );
}

function Field({ c, label, value, onChange, placeholder, password }) {
  return (
    <div style={{ flex: 1, marginBottom: 12 }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>{label}</div>
      <input type={password ? "password" : "text"} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13.5, outline: "none" }} />
    </div>
  );
}

/** Small labelled control for the composer rail. */
function RailButton({ c, icon: Icon, label, onClick, active }) {
  return (
    <button onClick={onClick}
      className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-medium transition-colors ${
        active ? "text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"
      }`}>
      <Icon className="size-3.5" /> {label}
    </button>
  );
}

/** Starting points that save retyping the same framing. */
const PROMPT_SNIPPETS = [
  { label: "Explain this code", icon: FileSearch, text: "Explain what this code does, step by step:\n\n" },
  { label: "Find the bug", icon: Bug, text: "There's a bug in this. Find it and explain the fix:\n\n" },
  { label: "Review and improve", icon: GitCompare, text: "Review this and suggest concrete improvements. Be specific and terse:\n\n" },
  { label: "Summarise", icon: ListChecks, text: "Summarise the key points as a short bulleted list:\n\n" },
];

/**
 * Collapsible tool-call detail, matching the "Ran a command" disclosure
 * pattern - collapsed to one line by default, expandable to see the actual
 * arguments and output rather than just a transient "Running X…" note that
 * vanished the moment the next thing happened.
 */
function ToolCallCard({ call, c }) {
  const [open, setOpen] = useState(false);
  const running = call.phase === "running";
  const failed = call.phase === "done" && call.ok === false;
  const label = call.name?.split("__").pop() || call.name;

  return (
    <div style={{ border: `1px solid ${failed ? c.errBorder : c.border}`, borderRadius: 8, background: c.code, overflow: "hidden", fontSize: 12.5 }}>
      <button onClick={() => setOpen((v) => !v)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 7, padding: "6px 9px", background: "none", border: "none", cursor: "pointer", textAlign: "left", color: c.ink }}>
        {running
          ? <LoaderCircle size={13} color={c.accent} className="spin" style={{ flexShrink: 0 }} />
          : failed
            ? <AlertCircle size={13} color={c.errInk} style={{ flexShrink: 0 }} />
            : <Check size={13} color={c.okInk} style={{ flexShrink: 0 }} />}
        <span style={{ fontFamily: "ui-monospace, Menlo, monospace", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {running ? `Running ${label}…` : failed ? `${label} failed` : `Ran ${label}`}
        </span>
        {!running && call.ms != null && <span style={{ color: c.faint, fontSize: 11, flexShrink: 0 }}>{call.ms}ms</span>}
        <ChevronDown size={13} color={c.faint} style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
      </button>

      {open && (
        <div style={{ padding: "0 9px 9px", borderTop: `1px solid ${c.borderSoft}` }}>
          {call.args && Object.keys(call.args).length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 10.5, fontWeight: 650, color: c.faint, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Arguments</div>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, color: c.muted }}>
                {JSON.stringify(call.args, null, 2)}
              </pre>
            </div>
          )}
          {call.output != null && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 10.5, fontWeight: 650, color: c.faint, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 3 }}>Output</div>
              <pre style={{ margin: 0, maxHeight: 260, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, color: failed ? c.errInk : c.ink }}>
                {call.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Dot({ c, d }) {
  return <span style={{ width: 7, height: 7, borderRadius: "50%", background: c.faint, display: "inline-block", animation: `bob 1s ${d}s infinite ease-in-out` }} />;
}
