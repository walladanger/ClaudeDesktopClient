import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Cloud, HardDrive, RefreshCw, Wrench, Activity, Cpu, MemoryStick, Microchip,
  Gauge, Zap, Timer, Box, Play, Square, Flag, FolderOpen, TrendingUp, TrendingDown, Minus,
} from "lucide-react";
import { Stat } from "@/components/ui/stat";
import UsageCharts from "../../UsageCharts.jsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { NotesPanel } from "./NotesPanel.jsx";
import { GitPanel } from "./GitPanel.jsx";
import { BoardPanel } from "./BoardPanel.jsx";

const api = window.api;

/** Live usage metrics. */
export function UsagePanel() {
  const [u, setU] = useState(null);
  const load = useCallback(async () => setU(await api.usage.summary(30)), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  if (!u) return <Skeleton />;
  return (
    <div className="space-y-3 p-3">
      <UsageCharts compact />
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Requests" value={u.total} />
        <Stat label="Error rate" value={`${(u.errorRate * 100).toFixed(1)}%`} tone={u.errorRate > 0.05 ? "bad" : "default"} />
        <Stat label="Avg latency" value={`${u.avgMs} ms`} />
        <Stat label="Est. cost" value={`$${u.estimatedCostUsd.toFixed(2)}`} />
      </div>
      <div className="space-y-1">
        {u.byModel.slice(0, 6).map((m) => (
          <div key={`${m.provider}:${m.model}`} className="flex items-center gap-2 text-xs">
            {m.provider === "anthropic" ? <Cloud className="size-3.5 text-faint" /> : <HardDrive className="size-3.5 text-faint" />}
            <span className="min-w-0 flex-1 truncate">{m.model}</span>
            <span className="text-muted-foreground tabular-nums">{m.requests}</span>
            <span className="w-14 text-right text-muted-foreground tabular-nums">{m.avgMs} ms</span>
          </div>
        ))}
        {u.byModel.length === 0 && <Empty>No requests recorded yet.</Empty>}
      </div>
    </div>
  );
}

/** Live log tail. */
export function LogsPanel() {
  const [logs, setLogs] = useState([]);
  useEffect(() => {
    api.logs.tail({ limit: 80, level: "info" }).then(setLogs);
    return api.logs.onRecord((rec) => setLogs((p) => [rec, ...p].slice(0, 120)));
  }, []);
  return (
    <div className="h-full overflow-auto bg-code p-2 font-mono text-[11px] leading-relaxed">
      {logs.length === 0 && <Empty>No log entries yet.</Empty>}
      {logs.map((l, i) => (
        <div key={i} className="flex gap-2 border-b border-border/40 py-0.5">
          <span className="shrink-0 text-faint">{l.ts?.slice(11, 19)}</span>
          <span className={`w-9 shrink-0 font-bold ${l.level === "error" ? "text-destructive" : l.level === "warn" ? "text-warning" : "text-faint"}`}>{l.level}</span>
          <span className="shrink-0 text-muted-foreground">{l.scope}</span>
          <span className="min-w-0 flex-1 break-words">{l.event}</span>
        </div>
      ))}
    </div>
  );
}

/** Installed and reachable models. */
export function ModelsPanel() {
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    const r = await api.models.list();
    setModels(r.models || []);
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-2 p-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-faint">{models.filter((m) => m.available).length} available</span>
        <Button variant="ghost" size="icon-sm" onClick={load} aria-label="Rescan models">
          <RefreshCw className={busy ? "animate-spin" : ""} />
        </Button>
      </div>
      <div className="space-y-1">
        {models.map((m) => (
          <div key={`${m.provider}:${m.id}`} className={`flex items-center gap-2 text-xs ${m.available ? "" : "opacity-45"}`}>
            {m.provider === "anthropic" ? <Cloud className="size-3.5 text-faint" /> : <HardDrive className="size-3.5 text-faint" />}
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
            {m.available ? <Badge variant="secondary">ready</Badge> : <Badge variant="outline">off</Badge>}
          </div>
        ))}
        {models.length === 0 && <Empty>No models found.</Empty>}
      </div>
    </div>
  );
}

/** Connected MCP plugin tools. */
export function PluginsPanel() {
  const [tools, setTools] = useState([]);
  useEffect(() => { api.plugins.tools().then(setTools); }, []);
  return (
    <div className="space-y-1 p-3">
      {tools.length === 0 && <Empty>No plugins connected.</Empty>}
      {tools.map((t, i) => (
        <div key={i} className="flex items-start gap-2 text-xs">
          <Wrench className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="font-mono">{t.plugin}/{t.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{t.description}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Backend connectivity. */
export function HealthPanel() {
  const [health, setHealth] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => { setBusy(true); setHealth(await api.health.check()); setBusy(false); }, []);
  useEffect(() => { run(); }, [run]);
  return (
    <div className="space-y-2 p-3">
      <Button variant="outline" size="sm" onClick={run} className="w-full">
        <Activity className={busy ? "animate-spin" : ""} /> Test connections
      </Button>
      {(health || []).map((h) => (
        <div key={h.name} className="flex items-center gap-2 text-xs">
          <span className={`size-2 shrink-0 rounded-full ${h.ok ? "bg-success" : "bg-destructive"}`} />
          <span className="min-w-0 flex-1 truncate">{h.name}</span>
          <span className="text-[11px] text-faint">{h.detail || h.error || `${h.ms} ms`}</span>
        </div>
      ))}
    </div>
  );
}

const Empty = ({ children }) => <div className="p-2 text-xs text-faint">{children}</div>;
const Skeleton = () => <div className="animate-pulse p-3 text-xs text-faint">Loading…</div>;

export const BUILTIN_PANELS = [
  { id: "builtin:usage", name: "Usage", component: UsagePanel, defaultSize: { w: 4, h: 6 } },
  { id: "builtin:logs", name: "Logs", component: LogsPanel, defaultSize: { w: 8, h: 6 } },
  { id: "builtin:models", name: "Models", component: ModelsPanel, defaultSize: { w: 4, h: 5 } },
  { id: "builtin:plugins", name: "Plugin tools", component: PluginsPanel, defaultSize: { w: 4, h: 5 } },
  { id: "builtin:health", name: "Health", component: HealthPanel, defaultSize: { w: 4, h: 4 } },
  // Performance shipped in 1.3.6 as a split-view surface but was never added
  // here, so it could not be docked in the workspace grid. It can now.
  { id: "builtin:perf", name: "Performance", component: PerfPanel, defaultSize: { w: 4, h: 8 } },
  { id: "builtin:bench", name: "Benchmarks", component: BenchPanel, defaultSize: { w: 8, h: 9 } },
  { id: "builtin:notes", name: "Notes", component: NotesPanel, defaultSize: { w: 5, h: 8 } },
  { id: "builtin:git", name: "Git", component: GitPanel, defaultSize: { w: 5, h: 8 } },
  { id: "builtin:board", name: "Board", component: BoardPanel, defaultSize: { w: 9, h: 8 } },
];

/**
 * Live CPU / memory / GPU / VRAM.
 *
 * Polls at 2s: fast enough to watch a model load, slow enough that the
 * nvidia-smi subprocess behind the GPU numbers is not a burden. A null value
 * means "could not measure" and renders as a dash - never as zero, which
 * would read as a real measurement.
 */
export function PerfPanel() {
  const [m, setM] = useState(null);
  const [err, setErr] = useState(null);
  const [available, setAvailable] = useState([]);
  const [enabled, setEnabled] = useState([]);
  const [ready, setReady] = useState(false);

  // Which optional monitors to poll is a user choice that has to survive a
  // restart, and it has to be known BEFORE the first sample - polling with an
  // empty list and then re-polling would spawn the expensive probes twice.
  useEffect(() => {
    (async () => {
      const [list, s] = await Promise.all([api.metrics.monitors(), api.settings.get()]);
      setAvailable(list || []);
      setEnabled(s.perfMonitors || ["tokens"]);
      setReady(true);
    })();
  }, []);

  // `enabled` is read through a ref so changing a toggle does not tear down
  // and rebuild the interval - which would reset the 2s cadence every click.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    const tick = async () => {
      try {
        const s = await api.metrics.sample({ monitors: enabledRef.current });
        if (alive) { setM(s); setErr(null); }
      } catch (e) {
        if (alive) setErr(e?.message || "Could not read system metrics.");
      }
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
  }, [ready]);

  const toggle = (id) => {
    const next = enabled.includes(id) ? enabled.filter((x) => x !== id) : [...enabled, id];
    setEnabled(next);
    api.settings.set({ perfMonitors: next });
  };

  if (err) return <div className="p-3 text-xs text-destructive">{err}</div>;
  if (!m) return <div className="p-3 text-xs text-muted-foreground">Reading…</div>;

  const pct = (v) => (v === null || v === undefined ? "—" : `${v.toFixed(0)}%`);
  const gb = (v) => (v === null || v === undefined ? "—" : `${v.toFixed(1)} GB`);

  return (
    <div className="space-y-3 p-3">
      <Meter icon={Cpu} label="CPU" percent={m.cpu.percent}
        detail={`${m.cpu.cores} cores${m.cpu.model ? ` · ${m.cpu.model}` : ""}`} />

      <Meter icon={MemoryStick} label="Memory" percent={m.memory.percent}
        detail={`${gb(m.memory.usedGb)} of ${gb(m.memory.totalGb)} used`} />

      {/* Machine-wide numbers cannot tell you whether this app is the problem.
          Event-loop delay is the leading indicator: the main process stalls
          well before a frame is visibly dropped, so a rising p99 here is the
          warning that the UI is about to feel stuck. */}
      {m.process && (
        <div className="rounded-lg border border-border p-2.5">
          <div className="flex items-center gap-1.5">
            <Gauge className="size-3.5 text-primary" />
            <span className="flex-1 text-[12.5px] font-semibold">This app</span>
            <span className="font-mono text-[12.5px]">{m.process.rssMb} MB</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <Row label="Heap" value={`${m.process.heapUsedMb} / ${m.process.heapTotalMb} MB`} />
            <Row label="Uptime" value={fmtUptime(m.process.uptimeSec)} />
            <Row label="Loop delay" value={`${m.process.loop.meanMs ?? "—"} ms`} />
            <Row label="Loop p99"
              value={`${m.process.loop.p99Ms ?? "—"} ms`}
              tone={m.process.loop.p99Ms > 100 ? "bad" : m.process.loop.p99Ms > 40 ? "warn" : undefined} />
          </div>
        </div>
      )}

      {m.gpus.length === 0 ? (
        <div className="rounded-lg border border-border p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">
            <Microchip className="size-3.5" /> GPU
          </div>
          <div className="mt-1 text-[11.5px] text-muted-foreground">
            No NVIDIA GPU detected. CPU and memory are still live; AMD and Intel
            GPUs have no equivalent driver-supplied query.
          </div>
        </div>
      ) : (
        m.gpus.map((g) => (
          <div key={g.index} className="rounded-lg border border-border p-2.5">
            <div className="flex items-center gap-1.5">
              <Microchip className="size-3.5 text-primary" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{g.name}</span>
              {g.tempC !== null && <span className="text-[11px] text-faint">{g.tempC}°C</span>}
            </div>
            <div className="mt-2 space-y-2">
              <Bar label="Load" percent={g.utilPercent} right={pct(g.utilPercent)} />
              <Bar label="VRAM" percent={g.vramPercent}
                right={`${gb(g.vramUsedGb)} / ${gb(g.vramTotalGb)}`} />
              {/* Utilisation reads 100% just as happily on a throttled card as
                  on a healthy one. Power against the enforced limit, next to
                  the clocks, is what actually distinguishes the two. */}
              {g.powerW !== null && (
                <Bar label="Power" percent={g.powerPercent}
                  right={`${g.powerW} W${g.powerCapW ? ` / ${g.powerCapW} W` : ""}`} />
              )}
            </div>
            {(g.clockSmMhz !== null || g.clockMemMhz !== null) && (
              <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1"><Zap className="size-3" />
                  SM {g.clockSmMhz ?? "—"} MHz</span>
                <span>Mem {g.clockMemMhz ?? "—"} MHz</span>
              </div>
            )}
          </div>
        ))
      )}

      {m.gpus.length > 1 && (
        <div className="text-[11px] text-faint">
          Combined VRAM {gb(m.gpu.vramUsedGb)} of {gb(m.gpu.vramTotalGb)} across {m.gpu.count} cards
          {m.gpu.powerW ? `, drawing ${m.gpu.powerW} W` : ""}.
        </div>
      )}

      {m.monitors?.tokens && <TokensMonitor t={m.monitors.tokens} />}
      {m.monitors?.ollama && <OllamaMonitor o={m.monitors.ollama} />}
      {m.monitors?.llamacpp && <LlamaCppMonitor l={m.monitors.llamacpp} />}
      {m.monitors?.blender && <BlenderMonitor b={m.monitors.blender} />}

      {/* Off by default apart from tokens/sec. Each one costs an HTTP request
          or a process spawn per poll, so they are opt-in rather than always
          on - a monitor that slows the machine down is measuring itself. */}
      <div className="border-t border-border/60 pt-2">
        <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">Monitor</div>
        <div className="flex flex-wrap gap-1.5">
          {available.map((mon) => {
            const on = enabled.includes(mon.id);
            return (
              <button key={mon.id} onClick={() => toggle(mon.id)} title={mon.blurb}
                aria-pressed={on}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent"}`}>
                {mon.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------ optional monitor cards ------------------------ */

const fmtUptime = (sec) => {
  if (!sec && sec !== 0) return "—";
  const h = Math.floor(sec / 3600);
  const mn = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${mn}m` : `${mn}m`;
};

function Row({ label, value, tone }) {
  return (
    <>
      <span>{label}</span>
      <span className={`text-right font-mono ${tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-foreground"}`}>
        {value}
      </span>
    </>
  );
}

function MonitorCard({ icon: Icon, title, right, children }) {
  return (
    <div className="rounded-lg border border-border p-2.5">
      <div className="flex items-center gap-1.5">
        <Icon className="size-3.5 text-primary" />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{title}</span>
        {right && <span className="font-mono text-[12.5px]">{right}</span>}
      </div>
      <div className="mt-2 text-[11px] text-muted-foreground">{children}</div>
    </div>
  );
}

const Unavailable = ({ reason }) => <span>{reason || "Not available."}</span>;

/**
 * Throughput from requests the app really made, not from a synthetic probe.
 * Dividing by generating time rather than wall clock means an idle hour does
 * not drag the number to zero.
 */
function TokensMonitor({ t }) {
  if (!t.available) return <MonitorCard icon={Timer} title="Tokens/sec"><Unavailable reason={t.reason || t.error} /></MonitorCard>;
  return (
    <MonitorCard icon={Timer} title="Tokens/sec"
      right={t.tokensPerSecond === null ? "—" : `${t.tokensPerSecond} tok/s`}>
      {t.requests === 0
        ? `No requests in the last ${t.windowMin} minutes.`
        : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <Row label="Last request" value={t.lastTokensPerSecond ? `${t.lastTokensPerSecond} tok/s` : "—"} />
            <Row label="Requests" value={`${t.requests} / ${t.windowMin}m`} />
            <Row label="Output tokens" value={t.outputTokens?.toLocaleString() ?? "—"} />
            <Row label="Last model" value={t.lastModel || "—"} />
          </div>
        )}
    </MonitorCard>
  );
}

function OllamaMonitor({ o }) {
  if (!o.available) return <MonitorCard icon={Box} title="Ollama"><Unavailable reason={o.reason || o.error} /></MonitorCard>;
  return (
    <MonitorCard icon={Box} title="Ollama" right={`${o.loaded} loaded`}>
      {o.loaded === 0 ? "No model is resident. The next request will pay a load." : (
        <div className="space-y-1">
          {o.models.map((mm) => (
            <div key={mm.name} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono">{mm.name}</span>
              {/* A resident model with no VRAM is running on the CPU, which is
                  the first thing worth knowing when generation is slow. */}
              <Badge variant={mm.onGpu ? "secondary" : "outline"}>{mm.onGpu ? "GPU" : "CPU"}</Badge>
              <span className="w-14 text-right font-mono">{mm.vramGb ? `${mm.vramGb} GB` : "—"}</span>
            </div>
          ))}
        </div>
      )}
    </MonitorCard>
  );
}

function LlamaCppMonitor({ l }) {
  if (!l.available) return <MonitorCard icon={Box} title="llama.cpp"><Unavailable reason={l.reason || l.error} /></MonitorCard>;
  return (
    <MonitorCard icon={Box} title="llama.cpp" right={l.status}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        <Row label="Model" value={l.model || "—"} />
        <Row label="Context" value={l.contextSize ? l.contextSize.toLocaleString() : "—"} />
        <Row label="Slots busy" value={l.slotsTotal === null ? "—" : `${l.slotsBusy} / ${l.slotsTotal}`} />
      </div>
    </MonitorCard>
  );
}

function BlenderMonitor({ b }) {
  if (!b.available) return <MonitorCard icon={Box} title="Blender"><Unavailable reason={b.reason || b.error} /></MonitorCard>;
  return (
    <MonitorCard icon={Box} title="Blender" right={b.rendering ? "rendering" : "idle"}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        <Row label="Version" value={b.version || "—"} />
        <Row label="Processes" value={String(b.processes ?? 0)} />
        <Row label="Memory" value={b.rssMb ? `${b.rssMb} MB` : "—"} />
      </div>
    </MonitorCard>
  );
}

function Meter({ icon: Icon, label, percent, detail }) {
  return (
    <div className="rounded-lg border border-border p-2.5">
      <div className="flex items-center gap-1.5">
        <Icon className="size-3.5 text-primary" />
        <span className="flex-1 text-[12.5px] font-semibold">{label}</span>
        <span className="font-mono text-[12.5px]">
          {percent === null || percent === undefined ? "—" : `${percent.toFixed(0)}%`}
        </span>
      </div>
      <div className="mt-2"><Bar percent={percent} /></div>
      <div className="mt-1.5 truncate text-[11px] text-muted-foreground">{detail}</div>
    </div>
  );
}

function Bar({ label, percent, right }) {
  const v = percent === null || percent === undefined ? null : Math.max(0, Math.min(100, percent));
  return (
    <div>
      {(label || right) && (
        <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{label}</span><span className="font-mono">{right}</span>
        </div>
      )}
      <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
        {v !== null && (
          <div className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${v}%` }} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------ benchmarks ------------------------------ */

/**
 * Median and p95 for the two benchmarks that can only run here.
 *
 * Duplicated from electron/bench.js on purpose rather than shared through a
 * module: the renderer cannot require from electron/, and a preload channel
 * whose only job is arithmetic would be a channel to keep working forever.
 * Eleven lines is the cheaper of the two costs — but if the definition of
 * "p95" ever changes, it has to change in both places.
 */
function clientStats(values) {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return { median: null, p95: null, min: null, max: null };
  const at = (q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
  return {
    median: Number(at(0.5).toFixed(4)),
    p95: Number(at(0.95).toFixed(4)),
    min: Number(v[0].toFixed(4)),
    max: Number(v[v.length - 1].toFixed(4)),
  };
}

/** Round-trip through preload to main and back, in microseconds. */
async function benchIpcRoundtrip(iterations = 200) {
  const values = [];
  await api.bench.ping();                       // warmup, discarded
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await api.bench.ping();
    values.push((performance.now() - t0) * 1000);
  }
  return values;
}

/**
 * Frames actually painted per second.
 *
 * requestAnimationFrame is driven by the compositor, so counting its callbacks
 * over a known interval measures what the display really produced — including
 * frames lost to main-process stalls, which a JS-side timer would miss
 * entirely.
 */
function benchFrameRate(rounds = 3, windowMs = 1000) {
  return new Promise((resolve) => {
    const values = [];
    const round = () => {
      let frames = 0;
      const start = performance.now();
      const step = () => {
        frames++;
        if (performance.now() - start < windowMs) return requestAnimationFrame(step);
        values.push(frames / ((performance.now() - start) / 1000));
        if (values.length < rounds) return round();
        return resolve(values);
      };
      requestAnimationFrame(step);
    };
    round();
  });
}

const RENDERER_BENCHMARKS = {
  "ipc.roundtrip": benchIpcRoundtrip,
  "render.frameRate": benchFrameRate,
};

const fmtValue = (v, unit) => {
  if (v === null || v === undefined) return "—";
  const digits = unit === "µs" || unit === "MB/s" || unit === "fps" ? 0 : 2;
  return `${v.toFixed(digits)} ${unit}`;
};

/**
 * Benchmark runner and results.
 *
 * The main process runs everything it can and streams progress; the two
 * renderer-only benchmarks run here afterwards and are merged into the same
 * result object before it is saved, so a run is one record rather than two
 * halves that have to be joined later.
 */
export function BenchPanel() {
  const [defs, setDefs] = useState([]);
  const [avail, setAvail] = useState({});
  const [selected, setSelected] = useState(null);   // null = everything
  const [run, setRun] = useState(null);
  const [diff, setDiff] = useState({});
  const [base, setBase] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  // Off by default, and deliberately not remembered between sessions. The
  // unguarded version of this panel ran the whole-machine stress benchmarks
  // behind a plain "Run all" and took a machine down mid-run.
  const [heavy, setHeavy] = useState(false);

  const refresh = useCallback(async () => {
    const [list, availability, baseline, history] = await Promise.all([
      api.bench.list(), api.bench.availability(), api.bench.baseline(), api.bench.history(1),
    ]);
    setDefs(list || []);
    setAvail(availability || {});
    setBase(baseline);
    if (history?.[0]) {
      setRun(history[0]);
      setDiff(await api.bench.compare(history[0]));
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => api.bench.onProgress(setProgress), []);

  const start = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const ids = selected ? [selected] : undefined;
      const result = await api.bench.run({ ids, includeHeavy: heavy });

      // Renderer-side benchmarks, run after main has finished so the two are
      // never competing for the same event loop and skewing each other.
      for (const def of defs.filter((d) => d.side === "renderer")) {
        if (ids && !ids.includes(def.id)) continue;
        setProgress({ name: def.name, phase: "running", iteration: 1, iterations: 1 });
        try {
          const values = await RENDERER_BENCHMARKS[def.id](def.iterations);
          result.results.push({
            id: def.id, name: def.name, group: def.group, unit: def.unit,
            higherIsBetter: def.higherIsBetter, blurb: def.blurb,
            skipped: false, samples: values.length, values, ...clientStats(values),
          });
        } catch (e) {
          result.results.push({
            id: def.id, name: def.name, group: def.group, unit: def.unit,
            higherIsBetter: def.higherIsBetter, skipped: true, reason: e.message,
            values: [], median: null, p95: null,
          });
        }
      }

      await api.bench.save(result);
      setRun(result);
      setDiff(await api.bench.compare(result));
      toast.success(`Benchmark run finished in ${(result.durationMs / 1000).toFixed(1)}s`);
    } catch (e) {
      toast.error(e?.message || "Benchmark run failed");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const makeBaseline = async () => {
    if (!run) return;
    const res = await api.bench.setBaseline(run);
    if (!res.ok) return toast.error(res.error);
    setBase(run);
    setDiff(await api.bench.compare(run));
    toast.success("This run is now the baseline");
  };

  const groups = [...new Set(defs.map((d) => d.group))];
  const resultFor = (id) => run?.results.find((r) => r.id === id);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border p-2.5">
        <Button variant="outline" size="sm" onClick={start} disabled={busy}>
          {busy ? <Square className="animate-pulse" /> : <Play />}
          {busy ? "Running…" : selected ? "Run one" : heavy ? "Run all (stress)" : "Run light"}
        </Button>
        {/* Naming a single benchmark in the dropdown is explicit consent to
            run it; a bare "run everything" is not, so the stress benchmarks
            need this ticked as well. */}
        <label
          title="Disk, CPU, Blender and model loading. Sustained load on the whole machine — close other work first."
          className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
            heavy ? "border-warning text-warning" : "border-border text-muted-foreground hover:bg-accent"}`}
        >
          <input type="checkbox" checked={heavy} disabled={busy || Boolean(selected)}
            onChange={(e) => setHeavy(e.target.checked)} className="cursor-pointer" />
          Stress tests
        </label>
        <select
          value={selected || ""}
          onChange={(e) => setSelected(e.target.value || null)}
          disabled={busy}
          aria-label="Which benchmark to run"
          className="cursor-pointer rounded-md border border-border bg-card px-2 py-1 text-[11.5px]"
        >
          <option value="">Everything</option>
          {defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={makeBaseline} disabled={!run || busy} title="Compare future runs against this one">
          <Flag /> Set baseline
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => api.bench.openFolder()} title="Open results folder">
          <FolderOpen />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={refresh} disabled={busy} title="Reload">
          <RefreshCw />
        </Button>
      </div>

      {progress && (
        <div className="shrink-0 border-b border-border bg-sidebar px-3 py-1.5 text-[11px] text-muted-foreground">
          {progress.name}
          {progress.phase === "running" && progress.iterations
            ? ` — iteration ${progress.iteration} of ${progress.iterations}`
            : ` — ${progress.phase}`}
          {progress.reason ? `: ${progress.reason}` : ""}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {run && (
          <div className="mb-2 flex items-center gap-2 text-[11px] text-faint">
            <span>Last run {new Date(run.at).toLocaleString()}</span>
            <span>·</span>
            <span>{run.system?.cpu}, {run.system?.cores} cores</span>
            {base && <><span>·</span><span>baseline {new Date(base.at).toLocaleDateString()}</span></>}
          </div>
        )}

        {groups.map((group) => (
          <div key={group} className="mb-3">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-faint">{group}</div>
            <div className="space-y-1">
              {defs.filter((d) => d.group === group).map((d) => (
                <BenchRow key={d.id} def={d} result={resultFor(d.id)} avail={avail[d.id]} delta={diff[d.id]} />
              ))}
            </div>
          </div>
        ))}

        {!run && !busy && (
          <Empty>No results yet. Run the suite to record one, then set it as the baseline to catch regressions.</Empty>
        )}
      </div>
    </div>
  );
}

/**
 * One benchmark.
 *
 * A benchmark that cannot run says why, in place, rather than disappearing —
 * "Blender is not on PATH" is information, and an absent row is not.
 */
function BenchRow({ def, result, avail, delta }) {
  const unavailable = avail && !avail.ok;
  const skipped = result?.skipped;
  const reason = result?.reason || avail?.reason;

  return (
    <div className="rounded-md border border-border px-2.5 py-1.5">
      <div className="flex items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate" title={def.blurb}>{def.name}</span>
        {def.side === "renderer" && <Badge variant="outline">renderer</Badge>}
        {(unavailable || skipped) && !result?.median
          ? <Badge variant="outline">skipped</Badge>
          : (
            <>
              <span className="w-24 text-right font-mono tabular-nums">{fmtValue(result?.median, def.unit)}</span>
              <span className="w-24 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                p95 {fmtValue(result?.p95, def.unit)}
              </span>
              <Delta delta={delta} />
            </>
          )}
      </div>
      {(unavailable || skipped) && reason && (
        <div className="mt-0.5 text-[11px] text-faint">{reason}</div>
      )}
    </div>
  );
}

/**
 * Change against the baseline.
 *
 * Direction is resolved per benchmark by the main process — for latency
 * smaller is better, for throughput larger is — so this only has to render the
 * verdict it is handed. Anything inside the noise floor is drawn flat rather
 * than as a tiny win or loss, because run-to-run drift on an idle machine is
 * about that size and colouring it would train the eye to ignore the colour.
 */
function Delta({ delta }) {
  if (!delta) return <span className="w-20 text-right text-[11px] text-faint">—</span>;
  const sign = delta.deltaPct > 0 ? "+" : "";
  // The floor is in the tooltip rather than the row: it is the reason the
  // colour is what it is, and worth being able to check, but showing "±2.4%"
  // on every line would bury the number that actually changed.
  const why = `Noise floor ±${delta.noiseFloor}% (${
    delta.noiseFloorSource === "derived" ? "measured from this benchmark's own scatter"
      : delta.noiseFloorSource === "declared" ? "stated in the benchmark definition"
      : "default"}). Baseline ${delta.baseline}.`;

  if (delta.verdict === "same") {
    return (
      <span title={why} className="flex w-20 items-center justify-end gap-1 text-[11px] text-muted-foreground">
        <Minus className="size-3" />{sign}{delta.deltaPct}%
      </span>
    );
  }
  const better = delta.verdict === "better";
  const Icon = better ? TrendingUp : TrendingDown;
  return (
    <span title={why} className={`flex w-20 items-center justify-end gap-1 text-[11px] font-medium ${better ? "text-success" : "text-destructive"}`}>
      <Icon className="size-3" />{sign}{delta.deltaPct}%
    </span>
  );
}
