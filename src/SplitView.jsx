import React, { useState, useEffect, useCallback } from "react";
import {
  Columns2, Columns3, LayoutGrid, Rows2, PanelLeft, Grid2x2,
  ChevronDown, X, Maximize2, PictureInPicture2, Check,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useDefaultLayout } from "react-resizable-panels";
import { UsagePanel, LogsPanel, ModelsPanel, PluginsPanel, HealthPanel, PerfPanel, BenchPanel } from "./workspace/panels/builtin.jsx";
import { NotesPanel } from "./workspace/panels/NotesPanel.jsx";
import { GitPanel } from "./workspace/panels/GitPanel.jsx";
import { BoardPanel } from "./workspace/panels/BoardPanel.jsx";

const api = window.api;

/**
 * Window layouts.
 *
 * Each preset is a CSS grid: named areas plus column and row sizing. Adding a
 * layout is one entry here — the renderer derives everything else from it, so
 * pane count and arrangement can never disagree.
 */
export const LAYOUTS = {
  // Listed first because it is the default (see DEFAULT_LAYOUT below), and the
  // picker renders LAYOUTS in declaration order — a default buried third in
  // the list reads as an afterthought.
  priority: {
    id: "priority", name: "Priority", icon: PanelLeft, panes: 3,
    blurb: "One large, two small. The default.",
    areas: '"a b" "a c"', cols: "2fr 1fr", rows: "1fr 1fr",
    ascii: ["+---------+-----+", "|         |  2  |", "|    1    +-----+", "|         |  3  |", "+---------+-----+"],
  },
  single: {
    id: "single", name: "Single", icon: Maximize2, panes: 1,
    blurb: "One full-width view.",
    areas: '"a"', cols: "1fr", rows: "1fr",
    ascii: ["+---------------+", "|               |", "|       1       |", "|               |", "+---------------+"],
  },
  split: {
    id: "split", name: "50 / 50", icon: Columns2, panes: 2,
    blurb: "Two equal windows.",
    areas: '"a b"', cols: "1fr 1fr", rows: "1fr",
    ascii: ["+-------+-------+", "|       |       |", "|   1   |   2   |", "|       |       |", "+-------+-------+"],
  },
  columns: {
    id: "columns", name: "Three columns", icon: Columns3, panes: 3,
    blurb: "Even thirds. Good on ultrawide screens.",
    areas: '"a b c"', cols: "1fr 1fr 1fr", rows: "1fr",
    ascii: ["+-----+-----+-----+", "|     |     |     |", "|  1  |  2  |  3  |", "|     |     |     |", "+-----+-----+-----+"],
  },
  quadrants: {
    id: "quadrants", name: "Quadrants", icon: Grid2x2, panes: 5,
    blurb: "Four corner windows beside one tall pane.",
    areas: '"a b c" "d e c"', cols: "1fr 1fr 2fr", rows: "1fr 1fr",
    ascii: ["+---+---+-------+", "| 1 | 2 |       |", "+---+---+   3   |", "| 4 | 5 |       |", "+---+---+-------+"],
  },
  thirds: {
    id: "thirds", name: "Thirds", icon: LayoutGrid, panes: 2,
    blurb: "One narrow, one wide.",
    areas: '"a b"', cols: "1fr 2fr", rows: "1fr",
    ascii: ["+-----+---------+", "|     |         |", "|  1  |    2    |", "|     |         |", "+-----+---------+"],
  },
  stack: {
    id: "stack", name: "Vertical stack", icon: Rows2, panes: 2,
    blurb: "Top and bottom half. Good on portrait screens.",
    areas: '"a" "b"', cols: "1fr", rows: "1fr 1fr",
    ascii: ["+---------------+", "|       1       |", "+---------------+", "|       2       |", "+---------------+"],
  },
};

/**
 * What a window opens as, and what "reset" goes back to.
 *
 * Exported rather than written as a string literal in App.jsx and again in
 * Workspace.jsx: a default that lives in three places is a default that will
 * eventually disagree with itself. Everything that needs to know reads this.
 */
export const DEFAULT_LAYOUT = "priority";

const AREA_KEYS = ["a", "b", "c", "d", "e"];

/**
 * Resizable shape for each layout, as a tree of nested horizontal/vertical
 * splits — the format react-resizable-panels actually understands. LAYOUTS
 * above stays purely descriptive (icons, ascii art for the picker); this is
 * the one place layout shape becomes real dragable structure. A leaf is
 * `{ area }`; a split is `{ dir: "h"|"v", sizes: [...], children: [...] }`.
 *
 * Sizes are just the *starting* split — dragging a handle overrides them, and
 * react-resizable-panels persists the dragged result itself via `autoSaveId`.
 */
const TREES = {
  single: { area: "a" },
  split: { dir: "h", sizes: [50, 50], children: [{ area: "a" }, { area: "b" }] },
  priority: {
    dir: "h", sizes: [66, 34],
    children: [
      { area: "a" },
      { dir: "v", sizes: [50, 50], children: [{ area: "b" }, { area: "c" }] },
    ],
  },
  columns: { dir: "h", sizes: [34, 33, 33], children: [{ area: "a" }, { area: "b" }, { area: "c" }] },
  quadrants: {
    dir: "h", sizes: [50, 50],
    children: [
      {
        dir: "v", sizes: [50, 50],
        children: [
          { dir: "h", sizes: [50, 50], children: [{ area: "a" }, { area: "b" }] },
          { dir: "h", sizes: [50, 50], children: [{ area: "d" }, { area: "e" }] },
        ],
      },
      { area: "c" },
    ],
  },
  thirds: { dir: "h", sizes: [34, 66], children: [{ area: "a" }, { area: "b" }] },
  stack: { dir: "v", sizes: [50, 50], children: [{ area: "a" }, { area: "b" }] },
};

/** What a pane can display. Chat is supplied by the parent since it owns state. */
export const SURFACES = {
  chat: { id: "chat", label: "Conversation", group: "Main" },
  projects: { id: "projects", label: "Projects", group: "Main" },
  usage: { id: "usage", label: "Usage", group: "Panels", component: UsagePanel },
  logs: { id: "logs", label: "Logs", group: "Panels", component: LogsPanel },
  models: { id: "models", label: "Models", group: "Panels", component: ModelsPanel },
  plugins: { id: "plugins", label: "Plugin tools", group: "Panels", component: PluginsPanel },
  health: { id: "health", label: "Health", group: "Panels", component: HealthPanel },
  perf: { id: "perf", label: "Performance", group: "Panels", component: PerfPanel },
  bench: { id: "bench", label: "Benchmarks", group: "Panels", component: BenchPanel },
  notes: { id: "notes", label: "Notes", group: "Panels", component: NotesPanel },
  git: { id: "git", label: "Git", group: "Panels", component: GitPanel },
  board: { id: "board", label: "Board", group: "Panels", component: BoardPanel },
  empty: { id: "empty", label: "Empty", group: "Other" },
};

/**
 * One resizable group, with its dragged sizes persisted.
 *
 * v4 replaced `autoSaveId` with the `useDefaultLayout` hook, so persistence
 * now needs a component per group rather than a prop. Each group keeps its
 * own entry in localStorage keyed by `id`, so dragging a divider survives a
 * restart exactly as it did before.
 */
function PersistentGroup({ id, orientation, children }) {
  const layout = useDefaultLayout({ id, storage: typeof localStorage === "undefined" ? undefined : localStorage });
  return (
    <ResizablePanelGroup
      id={id}
      orientation={orientation}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      {children}
    </ResizablePanelGroup>
  );
}

/**
 * One pane: its header (surface picker, index, clear) and its body.
 *
 * MUST stay at module scope. When this lived inside SplitView's render body
 * it was a new function identity on every render, so React saw a different
 * component type in the same position and unmounted/remounted the entire
 * subtree - including the chat composer's <textarea>. Typing one character
 * re-rendered App, which re-rendered SplitView, which destroyed and recreated
 * the textarea DOM node, so focus was lost after every keystroke. That is the
 * "can only type one letter at a time" bug. Never define a component inside
 * another component's render.
 */
function Pane({ area, index, surfaceId, panes, setSurface, onPopOut, renderChat, renderProjects, c }) {
  const surface = SURFACES[surfaceId] || SURFACES.empty;
  const Component = surface.component;

  return (
    <div
      style={{
        display: "flex", flexDirection: "column",
        minWidth: 0, minHeight: 0, height: "100%",
        border: `1px solid ${c.border}`, borderRadius: 10,
        background: c.card, overflow: "hidden",
      }}
    >
      <header
        style={{
          display: "flex", alignItems: "center", gap: 2,
          padding: "4px 6px", borderBottom: `1px solid ${c.borderSoft}`,
          background: c.sidebar, flexShrink: 0,
        }}
      >
        {/* The surface name used to sit here as a text label. It was the
            widest thing in the header and told you what you were already
            looking at, so every control is now grouped at the trailing edge
            and the name lives in the picker's tooltip instead. */}
        <div style={{ flex: 1, minWidth: 0 }} />

        <span style={{ fontSize: 10, color: c.faint, fontFamily: "ui-monospace, Menlo, monospace", marginRight: 2 }}>
          {index + 1}
        </span>

        <button
          onClick={() => onPopOut?.(surfaceId)}
          title={`Open ${surface.label} in its own window`}
          aria-label={`Open ${surface.label} in its own window`}
          disabled={surfaceId === "empty"}
          className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-30"
        >
          <PictureInPicture2 className="size-3.5" />
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              title={`Showing ${surface.label} — click to change`}
              aria-label={`Change this pane's contents (currently ${surface.label})`}
              className="flex cursor-pointer items-center rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {["Main", "Panels", "Other"].map((group) => (
              <React.Fragment key={group}>
                <DropdownMenuLabel>{group}</DropdownMenuLabel>
                {Object.values(SURFACES)
                  .filter((s) => s.group === group)
                  .map((s) => (
                    <DropdownMenuItem key={s.id} onClick={() => setSurface(area, s.id)}>
                      {s.label}
                      {s.id === surfaceId && <Check className="ml-auto size-3.5" />}
                    </DropdownMenuItem>
                  ))}
                {group !== "Other" && <DropdownMenuSeparator />}
              </React.Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {panes > 1 && (
          <button
            onClick={() => setSurface(area, "empty")}
            aria-label="Clear pane"
            title="Clear this pane"
            className="cursor-pointer rounded p-1 text-faint transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </header>

      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        {surfaceId === "chat" ? renderChat?.()
          : surfaceId === "projects" ? renderProjects?.()
          : Component ? <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}><Component /></div>
          : <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: c.faint }}>
              Pick something to show
            </div>}
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.layout        key of LAYOUTS
 * @param {function} props.renderChat  parent-owned chat surface
 * @param {function} props.renderProjects
 */
export default function SplitView({ layout, onLayoutChange, renderChat, renderProjects, onPopOut, c }) {
  const preset = LAYOUTS[layout] || LAYOUTS[DEFAULT_LAYOUT];
  const [assign, setAssign] = useState({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      setAssign(s.paneAssignments || {});
      setLoaded(true);
    })();
  }, []);

  const persist = useCallback((next) => {
    setAssign(next);
    api.settings.set({ paneAssignments: next });
  }, []);

  // Defaults chosen so a fresh layout is immediately useful rather than blank.
  const surfaceFor = (area, index) => {
    const key = `${preset.id}:${area}`;
    if (assign[key]) return assign[key];
    if (index === 0) return "chat";
    return ["usage", "logs", "models", "health"][index - 1] || "empty";
  };

  const setSurface = (area, surfaceId) =>
    persist({ ...assign, [`${preset.id}:${area}`]: surfaceId });

  if (!loaded) return null;

  const areas = AREA_KEYS.slice(0, preset.panes);
  const tree = TREES[layout] || TREES[DEFAULT_LAYOUT];

  /**
   * Walk a TREES node into nested ResizablePanelGroups. Each group persists
   * its own dragged sizes via autoSaveId — react-resizable-panels owns that
   * storage, so dragging a divider survives a restart without us plumbing
   * pane sizes through settings ourselves.
   */
  const renderNode = (node, path, size) => {
    if (node.area) {
      return (
        <ResizablePanel key={node.area} defaultSize={size ?? 100} minSize={12} id={`${preset.id}-${node.area}`}>
          <div style={{ height: "100%", padding: 4 }}>
            <Pane
              area={node.area}
              index={areas.indexOf(node.area)}
              surfaceId={surfaceFor(node.area, areas.indexOf(node.area))}
              panes={preset.panes}
              setSurface={setSurface}
              onPopOut={onPopOut}
              renderChat={renderChat}
              renderProjects={renderProjects}
              c={c}
            />
          </div>
        </ResizablePanel>
      );
    }
    const group = (
      <PersistentGroup
        key={path}
        orientation={node.dir === "h" ? "horizontal" : "vertical"}
        id={`splitview-${preset.id}-${path}`}
      >
        {node.children.map((child, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ResizableHandle className="mx-0.5 rounded bg-transparent after:w-2 data-[panel-group-direction=vertical]:my-0.5 data-[panel-group-direction=vertical]:after:h-2 data-[panel-group-direction=vertical]:after:w-full" />}
            {renderNode(child, `${path}-${i}`, node.sizes[i])}
          </React.Fragment>
        ))}
      </PersistentGroup>
    );

    // react-resizable-panels only accepts Panels as the children of a Group.
    // Returning a bare nested Group (as this did) makes the library drop the
    // nesting and flatten every child into the parent's axis - which is why
    // `quadrants` rendered as four equal columns with one pane missing
    // entirely, and `priority` lost its vertical split. A nested group is
    // only valid inside a Panel, so wrap it in one. `size` is undefined only
    // for the root call, which is the one place a bare Group is correct.
    if (size == null) return group;
    return (
      <ResizablePanel key={path} defaultSize={size} minSize={12} id={`${preset.id}${path}`}>
        {group}
      </ResizablePanel>
    );
  };

  return (
    <div style={{ height: "100%", minHeight: 0, padding: 8, background: c.paper }}>
      {renderNode(tree, "root")}
    </div>
  );
}

/** Layout picker with the little diagrams, for the title bar. */
export function LayoutPicker({ layout, onChange, c }) {
  const current = LAYOUTS[layout] || LAYOUTS[DEFAULT_LAYOUT];
  const Icon = current.icon;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          style={{ WebkitAppRegion: "no-drag" }}
          title="Window layout"
          className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Icon className="size-3.5" />
          <ChevronDown className="size-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Window layout</DropdownMenuLabel>
        {Object.values(LAYOUTS).map((l) => {
          const on = l.id === layout;
          return (
            <DropdownMenuItem key={l.id} onClick={() => onChange(l.id)} className="items-start gap-3 py-2">
              <pre
                className="mt-0.5 shrink-0 font-mono text-[7px] leading-[8px]"
                style={{ color: on ? c.accent : c.faint }}
              >
                {l.ascii.join("\n")}
              </pre>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-semibold">{l.name}</div>
                <div className="text-[10.5px] leading-snug text-muted-foreground">{l.blurb}</div>
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
