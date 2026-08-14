import React, { useEffect, useMemo, useState, useCallback } from "react";
import { GridLayout } from "react-grid-layout";
import { X, Plus, FolderOpen, Trash2, Lock, Unlock, RotateCcw, Puzzle, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import { Confirm } from "@/components/ui/confirm";
import { BUILTIN_PANELS } from "./panels/builtin.jsx";
import PanelFrame from "./PanelFrame.jsx";

const api = window.api;

/**
 * v2 of react-grid-layout no longer ships WidthProvider, so measure the
 * container ourselves and feed the grid an explicit width.
 */
function useContainerWidth() {
  const ref = React.useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
const COLS = 12;
const ROW_HEIGHT = 44;

/**
 * The board a fresh install — and the Reset button — starts from: one main
 * panel with two smaller ones stacked beside it, matching the default window
 * layout in SplitView.
 *
 * Both the open list and the geometry are pinned here. Previously reset
 * cleared `layout` entirely and let the auto-placer fall back to three equal
 * 4x6 tiles, so "reset" produced a board nobody had chosen and the large pane
 * that made the panel readable was lost every time.
 */
const DEFAULT_OPEN = ["builtin:logs", "builtin:perf", "builtin:usage"];
const DEFAULT_LAYOUT = [
  { i: "builtin:logs", x: 0, y: 0, w: 8, h: 12, minW: 2, minH: 3 },
  { i: "builtin:perf", x: 8, y: 0, w: 4, h: 6, minW: 2, minH: 3 },
  { i: "builtin:usage", x: 8, y: 6, w: 4, h: 6, minW: 2, minH: 3 },
];

/**
 * The dockable workspace: a persisted grid of built-in and custom panels that
 * can be dragged, resized and removed.
 */
export default function Workspace({ theme, onClose }) {
  const [gridRef, gridWidth] = useContainerWidth();
  const [custom, setCustom] = useState([]);
  const [layout, setLayout] = useState([]);
  const [open, setOpen] = useState([]);      // panel ids currently on the board
  const [locked, setLocked] = useState(false);
  const [adding, setAdding] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const loadPanels = useCallback(async () => setCustom(await api.panels.list()), []);

  useEffect(() => {
    (async () => {
      await loadPanels();
      const s = await api.settings.get();
      const saved = s.workspace || {};
      setOpen(saved.open || DEFAULT_OPEN);
      setLayout(saved.layout?.length ? saved.layout : DEFAULT_LAYOUT);
      setLocked(Boolean(saved.locked));
      setLoaded(true);
    })();
  }, [loadPanels]);

  // Persist after the first load so we never write the empty initial state.
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => api.settings.set({ workspace: { open, layout, locked } }), 400);
    return () => clearTimeout(t);
  }, [open, layout, locked, loaded]);

  const registry = useMemo(() => {
    const map = new Map();
    for (const p of BUILTIN_PANELS) map.set(p.id, { ...p, kind: "builtin" });
    for (const p of custom) {
      map.set(`panel:${p.id}`, {
        id: `panel:${p.id}`,
        name: p.name || p.id,
        kind: "custom",
        manifest: p,
        defaultSize: p.defaultSize || { w: 4, h: 6 },
      });
    }
    return map;
  }, [custom]);

  const gridLayout = useMemo(() => open.map((id, i) => {
    const found = layout.find((l) => l.i === id);
    if (found) return found;
    const def = registry.get(id)?.defaultSize || { w: 4, h: 6 };
    return { i: id, x: (i * 4) % COLS, y: Math.floor(i / 3) * 6, w: def.w, h: def.h, minW: 2, minH: 3 };
  }), [open, layout, registry]);

  const addPanel = (id) => {
    if (open.includes(id)) return toast.info("That panel is already open");
    setOpen((p) => [...p, id]);
    setAdding(false);
  };

  const closePanel = (id) => {
    setOpen((p) => p.filter((x) => x !== id));
    setLayout((p) => p.filter((l) => l.i !== id));
  };

  const install = async () => {
    const res = await api.panels.install();
    if (res.canceled) return;
    if (!res.ok) return toast.error(res.error);
    await loadPanels();
    toast.success(`Installed ${res.manifest.name}`);
    setOpen((p) => (p.includes(`panel:${res.manifest.id}`) ? p : [...p, `panel:${res.manifest.id}`]));
  };

  const uninstall = async (rawId) => {
    const res = await api.panels.remove(rawId);
    if (!res.ok) return toast.error(res.error);
    closePanel(`panel:${rawId}`);
    await loadPanels();
    toast.success("Panel removed");
  };

  const reset = () => {
    // Order matters: `open` drives which panels exist, `layout` where they
    // sit. Setting both from the same constant is what makes reset land on
    // one main panel plus two smaller ones rather than three equal tiles.
    setOpen(DEFAULT_OPEN);
    setLayout(DEFAULT_LAYOUT.map((l) => ({ ...l })));
    toast.success("Layout reset to one main panel and two smaller ones");
  };

  const available = [...registry.values()].filter((p) => !open.includes(p.id));

  return (
    <div className="flex h-full flex-col bg-background">
      <header data-region="Workspace toolbar" className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-3 py-2">
        <span className="text-[13px] font-semibold">Workspace</span>
        <Badge variant="secondary">{open.length} panels</Badge>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => setAdding((v) => !v)}>
          <Plus /> Add panel
        </Button>
        <Button variant="ghost" size="sm" onClick={install}>
          <Package /> Install
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => api.panels.openFolder()} title="Open panels folder">
          <FolderOpen />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => setLocked((v) => !v)} title={locked ? "Unlock layout" : "Lock layout"}>
          {locked ? <Lock /> : <Unlock />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={reset} title="Reset layout"><RotateCcw /></Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} title="Back to chat"><X /></Button>
      </header>

      {adding && (
        <div className="shrink-0 border-b border-border bg-card p-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-faint">Available panels</div>
          <div className="flex flex-wrap gap-2">
            {available.length === 0 && <span className="text-xs text-faint">Everything is already on the board.</span>}
            {available.map((p) => (
              <button key={p.id} onClick={() => addPanel(p.id)}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent">
                {p.kind === "custom" ? <Puzzle className="size-3.5 text-primary" /> : null}
                {p.name}
                {p.manifest?.broken && <Badge variant="destructive">broken</Badge>}
              </button>
            ))}
          </div>
          {custom.length > 0 && (
            <div className="mt-3 border-t border-border/60 pt-2">
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">Installed custom panels</div>
              <div className="space-y-1">
                {custom.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate font-mono">{p.id}</span>
                    {(p.permissions || []).map((perm) => <Badge key={perm} variant="outline">{perm}</Badge>)}
                    {p.broken && <Badge variant="destructive">broken</Badge>}
                    <Confirm title={`Remove panel "${p.name || p.id}"?`}
                      description="The panel folder is deleted from disk. Reinstall it later from its source folder."
                      confirmLabel="Remove"
                      onConfirm={() => uninstall(p.id)}>
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${p.id}`}>
                        <Trash2 />
                      </Button>
                    </Confirm>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div data-region="Panel grid" ref={gridRef} className="min-h-0 flex-1 overflow-auto p-2">
        {gridWidth > 0 && (
        <GridLayout
          className="layout"
          width={gridWidth - 4}
          layout={gridLayout}
          cols={COLS}
          rowHeight={ROW_HEIGHT}
          margin={[10, 10]}
          isDraggable={!locked}
          isResizable={!locked}
          draggableHandle=".panel-drag"
          onLayoutChange={(l) => setLayout(l)}
          compactType="vertical"
        >
          {open.map((id) => {
            const p = registry.get(id);
            if (!p) return <div key={id} />;
            const Component = p.component;
            return (
              <div key={id} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
                <div className="panel-drag flex shrink-0 cursor-move items-center gap-1.5 border-b border-border bg-sidebar px-2.5 py-1.5">
                  {p.kind === "custom" && <Puzzle className="size-3 text-primary" />}
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold">{p.name}</span>
                  <button onClick={() => closePanel(id)} aria-label={`Close ${p.name}`}
                    className="cursor-pointer rounded p-0.5 text-faint transition-colors hover:bg-accent hover:text-foreground">
                    <X className="size-3.5" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  {p.kind === "builtin" ? <Component /> : <PanelFrame panel={p.manifest} theme={theme} />}
                </div>
              </div>
            );
          })}
        </GridLayout>
        )}
      </div>
    </div>
  );
}
