import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bug, Lightbulb, StickyNote, Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

const api = window.api;

/**
 * Annotate layer.
 *
 * Mounted once per window (main and every pop-out) from main.jsx, OUTSIDE the
 * app tree, so it works whether or not the Notes panel is open or even
 * visible. Three entry points, all landing in the same append-only store:
 *
 *   Ctrl/Cmd+Shift+A   point at any element, scroll to grow/shrink the
 *                      selection, click. The area is logged with a screenshot
 *                      of the window with that area outlined.
 *   Ctrl/Cmd+Shift+X   drag a rectangle; only that region is captured.
 *   window event "cdc:annotate" {mode: "pick" | "region" | "note"} - what the
 *                      Notes panel buttons fire.
 *
 * Nothing here touches the app's own components or styles; everything it draws
 * carries data-annotate-ui so it can never select itself.
 */

const UI = "data-annotate-ui";
const WINDOW_NAME = new URLSearchParams(window.location.search).get("surface") || "main";
const Z = 2147483000;

/* --------------------------- describing an element --------------------------- */

function regionChain(el) {
  const names = [];
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.dataset && n.dataset.region) names.unshift(n.dataset.region);
  }
  return names;
}

function cssPart(el) {
  let s = el.tagName.toLowerCase();
  if (el.id) return s + "#" + el.id;
  const cls = [...el.classList].filter((c) => /^[a-zA-Z][\w-]{1,24}$/.test(c)).slice(0, 2);
  if (cls.length) s += "." + cls.join(".");
  const p = el.parentElement;
  if (p) {
    const same = [...p.children].filter((c) => c.tagName === el.tagName);
    if (same.length > 1) s += ":nth-of-type(" + (same.indexOf(el) + 1) + ")";
  }
  return s;
}

function selectorFor(el) {
  const parts = [];
  let i = 0;
  for (let n = el; n && n.nodeType === 1 && n !== document.body && i < 6; n = n.parentElement, i++) {
    parts.unshift(cssPart(n));
    if (n.id || (i > 0 && n.dataset && n.dataset.region)) break;
  }
  return parts.join(" > ").slice(0, 240);
}

function labelFor(el) {
  const raw = el.getAttribute("aria-label") || el.getAttribute("title") ||
    el.getAttribute("placeholder") || el.getAttribute("alt") || el.innerText || "";
  return String(raw).replace(/\s+/g, " ").trim().slice(0, 100);
}

function describe(el, rectOverride) {
  const r = rectOverride || el.getBoundingClientRect();
  const chain = regionChain(el);
  return {
    regionPath: chain.length ? chain.join(" > ") : "(unlabelled area)",
    regions: chain,
    selector: selectorFor(el),
    tag: el.tagName.toLowerCase(),
    label: labelFor(el),
    isPanelFrame: el.tagName === "IFRAME",
    frameSrc: el.tagName === "IFRAME" ? String(el.src || "").slice(0, 160) : undefined,
    rect: { x: Math.round(r.x ?? r.left), y: Math.round(r.y ?? r.top), width: Math.round(r.width), height: Math.round(r.height) },
    viewport: { w: window.innerWidth, h: window.innerHeight },
    window: WINDOW_NAME,
  };
}

const topElementAt = (x, y) =>
  document.elementsFromPoint(x, y).find((e) => !e.closest("[" + UI + "]")) || document.body;

function climb(el, depth) {
  let n = el;
  for (let i = 0; i < depth && n.parentElement && n.parentElement !== document.documentElement; i++) n = n.parentElement;
  return n;
}

// Two frames plus a beat, so the overlay is really gone from the pixels before capture.
const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 90))));

const KINDS = [
  { id: "bug", label: "Bug", icon: Bug },
  { id: "idea", label: "Idea", icon: Lightbulb },
  { id: "note", label: "Note", icon: StickyNote },
];

/* -------------------------------- component -------------------------------- */

export default function AnnotateLayer() {
  const [mode, setMode] = useState("idle"); // idle | pick | region | capturing | compose
  const [base, setBase] = useState(null);   // element under the pointer
  const [depth, setDepth] = useState(0);    // how far up from it we have grown the selection
  const [outline, setOutline] = useState(null); // rect kept visible while capturing in pick mode
  const [drag, setDrag] = useState(null);
  const [draft, setDraft] = useState(null); // { target, shot, kind, text }
  const [saving, setSaving] = useState(false);
  const mouse = useRef({ x: 0, y: 0 });
  // The drag lives in a ref as well as state: mouse-up can fire before React has
  // re-rendered the final mouse-move, and reading `drag` from the closure then
  // yields a rectangle that is a few pixels short.
  const dragRef = useRef(null);
  const textRef = useRef(null);

  const selected = base ? climb(base, depth) : null;

  const cancel = useCallback(() => {
    setMode("idle"); setBase(null); setDepth(0); dragRef.current = null; setDrag(null); setOutline(null); setDraft(null);
  }, []);

  const start = useCallback((m) => {
    setDraft(null); setOutline(null); setDrag(null); setBase(null); setDepth(0);
    if (m === "note") {
      setDraft({ target: { regionPath: "(no target)", regions: [], selector: "", tag: "", label: "", window: WINDOW_NAME }, shot: null, kind: "note", text: "" });
      setMode("compose");
    } else setMode(m === "region" ? "region" : "pick");
  }, []);

  // Hotkeys + the Notes panel's buttons.
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = (e.key || "").toLowerCase();
      if (mod && e.shiftKey && (k === "a" || k === "x")) {
        e.preventDefault(); e.stopPropagation();
        start(k === "a" ? "pick" : "region");
      } else if (e.key === "Escape" && mode !== "idle") {
        e.preventDefault(); e.stopPropagation();
        cancel();
      }
    };
    const onEvent = (e) => start(e.detail?.mode || "pick");
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("cdc:annotate", onEvent);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("cdc:annotate", onEvent);
    };
  }, [mode, start, cancel]);

  useEffect(() => { if (mode === "compose") setTimeout(() => textRef.current?.focus(), 30); }, [mode]);

  const grab = async (rect) => {
    await settle();
    const res = await api.notes.capture(rect);
    if (!res?.ok) { toast.error("Screenshot failed", { description: res?.error }); return null; }
    return res.dataUrl;
  };

  /* ---- pick ---- */
  const onPickMove = (e) => {
    mouse.current = { x: e.clientX, y: e.clientY };
    const el = topElementAt(e.clientX, e.clientY);
    if (el !== base) { setBase(el); setDepth(0); }
  };
  const onPickWheel = (e) => {
    const el = base || topElementAt(mouse.current.x, mouse.current.y);
    if (!base) setBase(el);
    setDepth((d) => Math.max(0, d + (e.deltaY < 0 ? 1 : -1)));
  };
  const onPickClick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    const el = selected || climb(topElementAt(e.clientX, e.clientY), depth);
    const target = describe(el);
    setOutline(target.rect);
    setMode("capturing");
    const shot = await grab();
    setOutline(null);
    setDraft({ target, shot, kind: "bug", text: "" });
    setMode("compose");
  };

  /* ---- region ---- */
  const onRegionDown = (e) => {
    dragRef.current = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
    setDrag(dragRef.current);
  };
  const onRegionMove = (e) => {
    if (!dragRef.current) return;
    dragRef.current = { ...dragRef.current, x1: e.clientX, y1: e.clientY };
    setDrag(dragRef.current);
  };
  const onRegionUp = async () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    const rect = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), width: Math.abs(d.x1 - d.x0), height: Math.abs(d.y1 - d.y0) };
    if (rect.width < 8 || rect.height < 8) return; // a stray click, keep waiting
    const under = topElementAt(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const target = { ...describe(under, rect), selected: "region" };
    setMode("capturing");
    const shot = await grab(rect);
    setDraft({ target, shot, kind: "bug", text: "" });
    setMode("compose");
  };

  /* ---- compose ---- */
  const addScreenshot = async () => {
    const keep = draft;
    setMode("capturing");
    const shot = await grab();
    setDraft({ ...keep, shot });
    setMode("compose");
  };

  const save = async () => {
    if (!draft || saving) return;
    if (!draft.text.trim() && !draft.shot) { toast.error("Add a note or a screenshot first"); return; }
    setSaving(true);
    const res = await api.notes.add({ kind: draft.kind, text: draft.text.trim(), target: draft.target, shot: draft.shot });
    setSaving(false);
    if (res?.ok) {
      toast.success("Saved to notes", { description: draft.target.regionPath });
      cancel();
    } else toast.error("Could not save note", { description: res?.error });
  };

  if (mode === "idle") return null;

  /* ------------------------------- rendering ------------------------------- */
  const hint = (text) => (
    <div {...{ [UI]: "" }} style={{
      position: "fixed", top: 14, left: "50%", transform: "translateX(-50%)", zIndex: Z + 2,
      background: "rgba(20,20,20,0.92)", color: "#fff", padding: "7px 14px", borderRadius: 999,
      font: "500 12.5px system-ui, sans-serif", pointerEvents: "none", boxShadow: "0 4px 18px rgba(0,0,0,.35)",
    }}>{text}</div>
  );

  const box = (r, solid) => (
    <div {...{ [UI]: "" }} style={{
      position: "fixed", left: r.x, top: r.y, width: r.width, height: r.height, pointerEvents: "none",
      boxSizing: "border-box", border: "2px solid #ff3b30", background: solid ? "transparent" : "rgba(255,59,48,0.12)",
      boxShadow: "0 0 0 1px rgba(255,255,255,.85)", zIndex: Z + 1,
    }} />
  );

  if (mode === "capturing") return outline ? box(outline, true) : null;

  if (mode === "pick") {
    const r = selected ? selected.getBoundingClientRect() : null;
    const d = selected ? describe(selected) : null;
    const chipTop = r ? (r.top > 34 ? r.top - 28 : r.bottom + 6) : 0;
    return (
      <div {...{ [UI]: "" }} onMouseMove={onPickMove} onClick={onPickClick} onWheel={onPickWheel}
        style={{ position: "fixed", inset: 0, zIndex: Z, cursor: "crosshair", background: "rgba(0,0,0,0.03)" }}>
        {hint("Click to log this area · scroll up/down to grow or shrink the selection · Esc to cancel")}
        {r && box(r, false)}
        {r && (
          <div {...{ [UI]: "" }} style={{
            position: "fixed", left: Math.max(6, Math.min(r.left, window.innerWidth - 330)), top: chipTop, zIndex: Z + 2,
            background: "#ff3b30", color: "#fff", padding: "3px 8px", borderRadius: 6, maxWidth: 320,
            font: "600 11.5px ui-monospace, Consolas, monospace", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", pointerEvents: "none",
          }}>
            {d.regionPath !== "(unlabelled area)" ? d.regionPath + " · " : ""}{d.tag} {d.rect.width}×{d.rect.height}
          </div>
        )}
      </div>
    );
  }

  if (mode === "region") {
    const rect = drag ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) } : null;
    return (
      <div {...{ [UI]: "" }} onMouseDown={onRegionDown} onMouseMove={onRegionMove} onMouseUp={onRegionUp}
        style={{ position: "fixed", inset: 0, zIndex: Z, cursor: "crosshair", background: "rgba(0,0,0,0.18)" }}>
        {hint("Drag to capture a region · Esc to cancel")}
        {rect && box(rect, true)}
      </div>
    );
  }

  /* compose */
  const t = draft.target;
  return (
    <div {...{ [UI]: "" }} style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: Z + 3, width: "min(580px, calc(100vw - 32px))" }}
      className="rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl">
      <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
        {KINDS.map((k) => (
          <Button key={k.id} size="sm" variant={draft.kind === k.id ? "default" : "outline"} onClick={() => setDraft({ ...draft, kind: k.id })}>
            <k.icon className="size-3.5" /> {k.label}
          </Button>
        ))}
        <span className="min-w-0 flex-1" />
        <span className="truncate text-[11px] text-muted-foreground" title={t.selector}>
          {t.regionPath}{t.tag ? ` · ${t.tag}` : ""}{t.window && t.window !== "main" ? ` · ${t.window} window` : ""}
        </span>
      </div>
      <div className="flex gap-3 p-3">
        {draft.shot ? (
          <img src={draft.shot} alt="captured" className="max-h-32 w-40 shrink-0 rounded-md border border-border object-contain bg-code" />
        ) : (
          <button type="button" onClick={addScreenshot}
            className="flex h-24 w-40 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:text-foreground">
            <Camera className="size-4" /> Add screenshot
          </button>
        )}
        <textarea ref={textRef} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); save(); } }}
          placeholder={draft.kind === "bug" ? "What's wrong here?" : draft.kind === "idea" ? "What would make this better?" : "Note…"}
          className="h-24 min-w-0 flex-1 resize-none rounded-md border border-input bg-background px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/50" />
      </div>
      <div className="flex items-center gap-2 border-t border-border px-3 py-2">
        <span className="flex-1 text-[11px] text-muted-foreground">Ctrl+Enter to save · Esc to cancel</span>
        <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save note"}</Button>
      </div>
    </div>
  );
}
