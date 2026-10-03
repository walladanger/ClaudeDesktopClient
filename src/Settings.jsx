import React, { useState, useEffect, useCallback } from "react";
import {
  X, Sun, Moon, Cpu, Cloud, HardDrive, Puzzle, Check, RefreshCw, RotateCcw, Plug, SlidersHorizontal, Activity, FolderOpen, Download, Copy, Trash2, HeartPulse, Plus, Waypoints, ShieldCheck, Split, Eye, EyeOff, Power, Search, DownloadCloud, FileBox, HardDriveDownload, FolderSearch, Server, ExternalLink, Wifi, ChevronDown, SquareTerminal,
} from "lucide-react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsContent } from "@/components/ui/tabs";
import { TabsTriggerRail } from "@/components/ui/tabs-rail";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider as SliderPrimitive } from "@/components/ui/slider";
import { Field as UIField, SettingRow, SectionHeading } from "@/components/ui/settings-field";
import { toast } from "@/components/ui/sonner";
import { Confirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";

import { Select } from "@/components/ui/select";
import { PRESETS } from "./presets.js";
import UsageCharts from "./UsageCharts.jsx";

const api = window.api;

export default function Settings({
  c, theme, setTheme, preset, setPreset, settings, setSettings, close,
  models, target, chooseModel, refreshModels, loadingModels,
  catalog, pluginStatus, togglePlugin, reloadPlugins,
}) {
  const [tab, setTab] = useState("appearance");

  const TABS = [
    ["appearance", "Visual", Sun],
    ["models", "Models", Cpu],
    ["plugins", "Plugins", Puzzle],
    ["advanced", "Advanced", SlidersHorizontal],
    ["integrations", "Integrations", Waypoints],
    ["diagnostics", "Diagnostics", Activity],
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="grid-rows-[minmax(0,1fr)] h-[min(880px,88vh)] min-h-[520px] w-[min(880px,94vw)] max-w-[94vw] overflow-hidden p-0 gap-0 sm:max-w-none" showCloseButton={false}>
        <Tabs value={tab} onValueChange={setTab} orientation="vertical" className="flex h-full min-h-0 w-full" data-region="Settings dialog">
          <aside data-region="Settings nav" className="flex w-[186px] shrink-0 flex-col overflow-y-auto border-r border-border bg-sidebar p-3">
            <DialogTitle className="px-2 pb-2.5 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-faint">
              Settings
            </DialogTitle>
            <TabsList className="flex w-full flex-col items-stretch gap-0.5">
              {TABS.map(([id, label, Icon]) => (
                <TabsTriggerRail key={id} value={id}>
                  <Icon /> {label}
                </TabsTriggerRail>
              ))}
            </TabsList>
          </aside>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center justify-between border-b border-border/60 px-5 py-4">
              <h2 className="text-base font-semibold">{TABS.find((t) => t[0] === tab)[1]}</h2>
              <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close settings">
                <X />
              </Button>
            </header>

            {/* Native overflow, not Radix ScrollArea. The ScrollArea Root
                derives its scrollable height from a viewport it owns, which
                is fragile three levels deep inside a flex column inside a
                display:grid DialogContent - the viewport collapsed and long
                tabs (Models, Diagnostics) were simply clipped with no way to
                reach the rest. A plain overflow-y-auto box with min-h-0
                cannot fail that way, and index.css already styles native
                scrollbars app-wide. */}
            <div data-region="Settings panel" className="surface-sunken min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
              <div className="p-5">
                <TabsContent value="appearance"><Appearance theme={theme} setTheme={setTheme} preset={preset} setPreset={setPreset} settings={settings} setSettings={setSettings} /></TabsContent>
                <TabsContent value="models"><Models {...{ c, settings, setSettings, models, target, chooseModel, refreshModels, loadingModels }} /></TabsContent>
                <TabsContent value="plugins"><Plugins {...{ c, catalog, pluginStatus, togglePlugin, reloadPlugins }} /></TabsContent>
                <TabsContent value="advanced"><Advanced settings={settings} setSettings={setSettings} /></TabsContent>
                <TabsContent value="integrations"><Integrations c={c} settings={settings} setSettings={setSettings} models={models} /></TabsContent>
                <TabsContent value="diagnostics"><Diagnostics c={c} settings={settings} setSettings={setSettings} /></TabsContent>
              </div>
            </div>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ appearance ------------------------------ */

function Appearance({ theme, setTheme, preset, setPreset, settings, setSettings }) {
  const set = async (patch) => setSettings(await api.settings.set(patch));

  const fonts = [
    ["system", "System", "-apple-system, Segoe UI, Roboto, sans-serif"],
    ["serif", "Serif", "Georgia, 'Times New Roman', serif"],
    ["mono", "Monospace", "ui-monospace, Menlo, Consolas, monospace"],
    ["inter", "Inter-like", "'Segoe UI', system-ui, sans-serif"],
  ];

  return (
    <div className="space-y-5">
      <SettingRow title="Dark mode" description="Switch between the light and dark variant of your scheme.">
        <Switch checked={theme === "dark"} onCheckedChange={(on) => setTheme(on ? "dark" : "light")} aria-label="Toggle dark mode" />
      </SettingRow>

      <div>
        <SectionHeading>Colour scheme</SectionHeading>
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(PRESETS).map(([id, p]) => {
            const on = preset === id;
            return (
              <button key={id} onClick={() => { setPreset(id); set({ colorPreset: id }); }}
                className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${on ? "border-primary bg-primary/5" : "border-border hover:bg-accent"}`}>
                <div className="mb-2 flex items-center gap-2">
                  <div className="flex gap-1">
                    {p.swatch.map((col, i) => (
                      <span key={i} className="size-4 rounded-full border border-border/50" style={{ background: col }} />
                    ))}
                  </div>
                  <span className="text-[13px] font-semibold">{p.name}</span>
                  {on && <Check className="ml-auto size-3.5 text-primary" />}
                </div>
                <div className="text-[11px] leading-snug text-muted-foreground">{p.blurb}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionHeading>Typography</SectionHeading>
        <div className="flex gap-3">
          <UIField label="Message font">
            <Select value={settings.chatFont || "system"} onChange={(e) => set({ chatFont: e.target.value })}>
              {fonts.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
          </UIField>
          <UIField label="Code font size">
            <Select value={String(settings.codeFontSize || 13)} onChange={(e) => set({ codeFontSize: Number(e.target.value) })}>
              {[11, 12, 13, 14, 15, 16].map((n) => <option key={n} value={n}>{n} px</option>)}
            </Select>
          </UIField>
        </div>

        <div className="mt-1 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Message text size</span>
            <span className="text-xs font-semibold tabular-nums">{settings.chatFontSize || 15} px</span>
          </div>
          <SliderPrimitive value={[settings.chatFontSize || 15]} min={12} max={22} step={1}
            onValueChange={([v]) => set({ chatFontSize: v })} aria-label="Message text size" />
        </div>

        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">Line height</span>
            <span className="text-xs font-semibold tabular-nums">{(settings.chatLineHeight || 1.62).toFixed(2)}</span>
          </div>
          <SliderPrimitive value={[settings.chatLineHeight || 1.62]} min={1.2} max={2.2} step={0.02}
            onValueChange={([v]) => set({ chatLineHeight: v })} aria-label="Line height" />
        </div>
      </div>

      <div>
        <SectionHeading>Layout</SectionHeading>
        <div className="flex gap-3">
          <UIField label="Conversation width" hint="How wide messages are allowed to run.">
            <Select value={settings.chatWidth || "comfortable"} onChange={(e) => set({ chatWidth: e.target.value })}>
              <option value="narrow">Narrow — 620px</option>
              <option value="comfortable">Comfortable — 720px</option>
              <option value="wide">Wide — 900px</option>
              <option value="full">Full width</option>
            </Select>
          </UIField>
          <UIField label="Density" hint="Spacing between messages and controls.">
            <Select value={settings.density || "normal"} onChange={(e) => set({ density: e.target.value })}>
              <option value="compact">Compact</option>
              <option value="normal">Normal</option>
              <option value="relaxed">Relaxed</option>
            </Select>
          </UIField>
        </div>
      </div>

      <div>
        <SectionHeading>Effects</SectionHeading>
        <SettingRow title="Glass panels" description="Translucent blurred backgrounds on dialogs and rails. Costs a little GPU.">
          <Switch checked={settings.glass !== false} onCheckedChange={(on) => set({ glass: on })} />
        </SettingRow>
        <SettingRow title="Animated mark" description="The atom spins and glows. Turn off to hold it still.">
          <Switch checked={settings.animatedLogo !== false} onCheckedChange={(on) => set({ animatedLogo: on })} />
        </SettingRow>
        <SettingRow title="Reduce motion" description="Minimise transitions and animation throughout.">
          <Switch checked={Boolean(settings.reduceMotion)} onCheckedChange={(on) => set({ reduceMotion: on })} />
        </SettingRow>
        <SettingRow title="Show timestamps" description="Display the time beside each message.">
          <Switch checked={Boolean(settings.showTimestamps)} onCheckedChange={(on) => set({ showTimestamps: on })} />
        </SettingRow>
      </div>

      <div>
        <SectionHeading>Writing</SectionHeading>
        <SettingRow title="Spell check" description="Underlines misspellings as you type. Right-click a word for corrections.">
          <Switch checked={settings.spellCheck !== false}
            onCheckedChange={async (on) => { const next = await api.settings.set({ spellCheck: on }); setSettings(next); api.spell.apply(next); }} />
        </SettingRow>
        <UIField label="Dictionary language" hint="Applies immediately.">
          <Select value={settings.spellLanguage || "en-GB"}
            onChange={async (e) => { const next = await api.settings.set({ spellLanguage: e.target.value }); setSettings(next); api.spell.apply(next); }}>
            <option value="en-GB">English (UK)</option>
            <option value="en-US">English (US)</option>
            <option value="en-AU">English (Australia)</option>
            <option value="fr">French</option>
            <option value="de">German</option>
            <option value="es">Spanish</option>
          </Select>
        </UIField>
        <CustomDictionary />
      </div>
    </div>
  );
}

/** Words the user has taught the spellchecker, with a way to take them back. */
function CustomDictionary() {
  const [words, setWords] = useState([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => setWords(await api.spell.words()), []);
  useEffect(() => { if (open) load(); }, [open, load]);

  return (
    <div className="mt-2">
      <button onClick={() => setOpen((v) => !v)}
        className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
        {open ? "Hide" : "Show"} personal dictionary{words.length ? ` (${words.length})` : ""}
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-border p-2">
          {words.length === 0 && <div className="p-1 text-xs text-faint">No words added yet. Right-click a misspelled word and choose “Add to dictionary”.</div>}
          <div className="flex flex-wrap gap-1.5">
            {words.map((w) => (
              <span key={w} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs">
                {w}
                <button onClick={async () => { await api.spell.removeWord(w); load(); }}
                  aria-label={`Remove ${w}`} className="cursor-pointer text-faint hover:text-destructive">
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------- models -------------------------------- */

/**
 * The Models tab's view pills.
 *
 * MUST stay at module scope - see the note on Pane in SplitView.jsx. Defined
 * inside Models' render body it was a fresh function identity every render,
 * so React remounted the whole pill row (and lost any focus or transient
 * state in it) on every keystroke in the fields below.
 */
function ModelViewSwitcher({ c, view, setView }) {
  return (
    <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
      <button onClick={() => setView("active")} className="halo-press" style={pill(c, view === "active")}>Configured</button>
      <button onClick={() => setView("library")} className="halo-press" style={pill(c, view === "library")}>Browse &amp; install</button>
      <button onClick={() => setView("import")} className="halo-press" style={pill(c, view === "import")}>Import .gguf</button>
      <button onClick={() => setView("engines")} className="halo-press" style={pill(c, view === "engines")}>Servers</button>
      <button onClick={() => setView("providers")} className="halo-press" style={pill(c, view === "providers")}>Providers</button>
    </div>
  );
}

function Models({ c, settings, setSettings, models, target, chooseModel, refreshModels, loadingModels }) {
  const [view, setView] = useState("active");
  const [key, setKey] = useState(settings.anthropicApiKey || "");
  const [ollama, setOllama] = useState(settings.endpoints?.ollama || "");
  const [lm, setLm] = useState(settings.endpoints?.lmstudio || "");
  const [health, setHealth] = useState(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const s = await api.settings.set({ anthropicApiKey: key, endpoints: { ollama, lmstudio: lm } });
    setSettings(s);
    await refreshModels(s); // awaited now, not fire-and-forget - and it already
    setSaving(false);       // guarantees a minimum visible spin duration on its own
  };

  const runHealth = async () => {
    setChecking(true);
    setHealth(await api.health.check());
    setChecking(false);
  };

  if (view === "library") {
    return <div><ModelViewSwitcher c={c} view={view} setView={setView} /><ModelLibrary c={c} onChanged={() => refreshModels()} /></div>;
  }
  if (view === "import") {
    return <div><ModelViewSwitcher c={c} view={view} setView={setView} /><GgufImport c={c} onChanged={() => refreshModels()} /></div>;
  }
  if (view === "engines") {
    return <div><ModelViewSwitcher c={c} view={view} setView={setView} /><Engines c={c} onChanged={() => refreshModels()} /></div>;
  }
  if (view === "providers") {
    return <div><ModelViewSwitcher c={c} view={view} setView={setView} /><Providers c={c} onChanged={() => refreshModels()} /></div>;
  }

  return (
    <div>
      <ModelViewSwitcher c={c} view={view} setView={setView} />
      <Field c={c} label="Anthropic API key" value={key} onChange={setKey} placeholder="sk-ant-…" password />
      <div style={{ display: "flex", gap: 10 }}>
        <Field c={c} label="Ollama endpoint" value={ollama} onChange={setOllama} placeholder="http://localhost:11434" />
        <Field c={c} label="OpenAI-compatible endpoint" value={lm} onChange={setLm} placeholder="http://localhost:1234" />
      </div>
      <div style={{ display: "flex", gap: 8, margin: "6px 0 16px", flexWrap: "wrap" }}>
        <button onClick={save} disabled={saving} className="halo-press" style={primary(c)}>
          <RefreshCw size={14} className={saving ? "spin" : ""} /> Save &amp; scan
        </button>
        <button onClick={() => refreshModels()} className="halo-press" style={ghost(c)}><RefreshCw size={14} className={loadingModels ? "spin" : ""} /> Rescan</button>
        <button onClick={runHealth} className="halo-press" style={ghost(c)}><HeartPulse size={14} className={checking ? "spin" : ""} /> Test connections</button>
      </div>

      {health && (
        <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, padding: 12, marginBottom: 16 }}>
          {health.map((h) => (
            <div key={h.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 13 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: h.ok ? "#5BA85B" : "#C0553A", flexShrink: 0 }} />
              <span style={{ flex: 1 }}>{h.name}</span>
              <span style={{ color: c.faint, fontSize: 12 }}>{h.detail || h.error || `${h.ms} ms`}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, color: c.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Local servers are detected automatically. Start Ollama (<code>ollama serve</code>) or LM Studio’s local server and hit Rescan.
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {models.length === 0 && <div style={{ fontSize: 13, color: c.faint }}>No models found yet.</div>}
        {models.map((m) => {
          const sel = target?.provider === m.provider && target?.id === m.id;
          const I = m.provider === "anthropic" ? Cloud : HardDrive;
          return (
            <button key={`${m.provider}:${m.id}`} disabled={!m.available} onClick={() => chooseModel(m)}
              style={{ display: "flex", alignItems: "center", gap: 11, textAlign: "left", padding: "11px 13px", borderRadius: 11, border: `1px solid ${sel ? c.accent : c.border}`, background: c.card, cursor: m.available ? "pointer" : "default", opacity: m.available ? 1 : 0.5 }}>
              <I size={17} color={c.muted} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</div>
                <div style={{ fontSize: 11.5, color: c.faint, marginTop: 1 }}>{m.note || m.group}</div>
              </div>
              {sel && <Check size={16} color={c.accent} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------- model library ---------------------------- */

const TAGS = ["", "general", "code", "tools", "reasoning", "vision", "fast", "triage", "embedding"];

function ModelLibrary({ c, onChanged }) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [results, setResults] = useState([]);
  const [installed, setInstalled] = useState([]);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState({});
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState(null);
  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 2600); };

  const load = useCallback(async () => {
    const r = await api.library.search(query, tag);
    setResults(r.results || []);
    setInstalled(r.installed || []);
    setError(r.ok ? null : r.error);
  }, [query, tag]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => api.library.onProgress((p) => {
    setProgress((prev) => {
      if (p.done) {
        const next = { ...prev };
        delete next[p.name];
        return next;
      }
      return { ...prev, [p.name]: p };
    });
    if (p.done) {
      if (p.status === "error") flash(`${p.name}: ${p.error}`);
      else if (p.status === "complete") flash(`${p.name} installed`);
      load();
      onChanged?.();
    }
  }), [load, onChanged]);

  const pull = async (name) => {
    setProgress((p) => ({ ...p, [name]: { name, status: "starting", percent: null } }));
    await api.library.pull(name);
  };

  const remove = async (name) => {
    const res = await api.library.remove(name);
    if (!res.ok) flash(res.error); else flash(`${name} removed`);
    load();
    onChanged?.();
  };

  const totalGb = installed.reduce((n, m) => n + (m.sizeGb || 0), 0);

  return (
    <div>
      {error && (
        <div style={{ fontSize: 12.5, color: c.errInk, background: c.errBg, border: `1px solid ${c.errBorder}`, borderRadius: 9, padding: "9px 11px", marginBottom: 12 }}>
          {error} — start it with <code>ollama serve</code>, then reopen this tab.
        </div>
      )}
      {note && <div style={{ fontSize: 12.5, color: c.okInk, background: c.okBg, borderRadius: 8, padding: "7px 10px", marginBottom: 12 }}>{note}</div>}

      <div style={{ display: "flex", alignItems: "center", gap: 7, background: c.paper, border: `1px solid ${c.border}`, borderRadius: 9, padding: "7px 10px", marginBottom: 10 }}>
        <Search size={14} color={c.faint} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search models…"
          style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 13.5, color: c.ink }} />
      </div>

      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 14 }}>
        {TAGS.map((t) => (
          <button key={t || "all"} onClick={() => setTag(t)} style={{ ...pill(c, tag === t), padding: "4px 10px", fontSize: 11.5 }}>
            {t || "all"}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {results.length === 0 && <div style={{ fontSize: 13, color: c.faint }}>Nothing matches that search.</div>}
        {results.map((m) => {
          const p = progress[m.name];
          return (
            <div key={m.name} style={{ border: `1px solid ${m.installed ? c.accent : c.border}`, borderRadius: 11, padding: 12, background: c.card }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 5 }}>
                <FileBox size={15} color={c.accent} />
                <span style={{ fontSize: 14, fontWeight: 600, fontFamily: "ui-monospace, Menlo, monospace" }}>{m.name}</span>
                <span style={{ fontSize: 11, color: c.faint }}>{m.params} · ~{m.size} GB</span>
                <div style={{ flex: 1 }} />
                {m.installed ? (
                  <Confirm title={`Remove ${m.name}?`}
                    description={`This deletes the model from Ollama, freeing about ${m.size} GB. You can download it again later.`}
                    confirmLabel="Remove"
                    onConfirm={() => remove(m.name)}>
                    <button className="halo-press" style={{ ...ghost(c), padding: "5px 10px", fontSize: 12, color: c.errInk, borderColor: c.errBorder }}>
                      <Trash2 size={13} /> Remove
                    </button>
                  </Confirm>
                ) : p ? (
                  <button onClick={() => api.library.cancel(m.name)} className="halo-press" style={{ ...ghost(c), padding: "5px 10px", fontSize: 12 }}>Cancel</button>
                ) : (
                  <button onClick={() => pull(m.name)} className="halo-press" style={{ ...primary(c), padding: "5px 11px", fontSize: 12 }}>
                    <DownloadCloud size={13} /> Install
                  </button>
                )}
              </div>
              <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.45 }}>{m.blurb}</div>
              <div style={{ display: "flex", gap: 5, marginTop: 6 }}>
                {m.tags.map((t) => (
                  <span key={t} style={{ fontSize: 10.5, color: c.faint, border: `1px solid ${c.border}`, borderRadius: 999, padding: "1px 7px" }}>{t}</span>
                ))}
              </div>
              {p && (
                <div style={{ marginTop: 9 }}>
                  <div style={{ height: 5, background: c.sidebar, borderRadius: 999, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${p.percent ?? 5}%`, background: c.accent, transition: "width .25s", opacity: p.percent === null ? 0.5 : 1 }} />
                  </div>
                  <div style={{ fontSize: 11, color: c.muted, marginTop: 4 }}>
                    {p.status}{p.percent !== null && p.percent !== undefined ? ` — ${p.percent}%` : "…"}
                    {p.totalBytes ? ` (${(p.completedBytes / 1e9).toFixed(2)} / ${(p.totalBytes / 1e9).toFixed(2)} GB)` : ""}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 18, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 14 }}>
        <SubHead c={c}>Install any other model by name</SubHead>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. codellama:13b"
            onKeyDown={(e) => { if (e.key === "Enter" && custom.trim()) { pull(custom.trim()); setCustom(""); } }}
            style={{ flex: 1, padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />
          <button onClick={() => { if (custom.trim()) { pull(custom.trim()); setCustom(""); } }} disabled={!custom.trim()} className="halo-press" style={primary(c)}>
            <DownloadCloud size={14} /> Install
          </button>
        </div>
        <div style={{ fontSize: 11.5, color: c.faint, marginTop: 5 }}>
          Anything in Ollama’s library works, whether or not it’s listed above.
        </div>
      </div>

      {installed.length > 0 && (
        <div style={{ marginTop: 18, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 14 }}>
          <SubHead c={c}>Installed — {installed.length} models, {totalGb.toFixed(1)} GB on disk</SubHead>
          <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, overflow: "hidden" }}>
            {installed.map((m) => (
              <div key={m.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: `1px solid ${c.borderSoft}`, fontSize: 12.5 }}>
                <span style={{ flex: 1, fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</span>
                {m.quant && <span style={{ color: c.faint, fontSize: 11 }}>{m.quant}</span>}
                <span style={{ color: c.muted, width: 62, textAlign: "right" }}>{m.sizeGb} GB</span>
                <button onClick={() => remove(m.name)} style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 2 }}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ providers -------------------------------- */

function Providers({ c, onChanged }) {
  const [list, setList] = useState([]);
  const [tests, setTests] = useState({});
  const [busy, setBusy] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState(null);
  const [showKey, setShowKey] = useState({});
  const [saving, setSaving] = useState(false);
  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 2600); };

  useEffect(() => { api.providers.list().then(setList); }, []);

  const update = (id, patch) => {
    setList((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    setDirty(true);
  };

  /**
   * The enable/disable switch persists the instant it's toggled, unlike text
   * fields (base URL, API key) which batch behind the explicit Save button.
   * Previously ALL changes were batched - meaning a toggle that wasn't
   * followed by a Save click was silently discarded the moment this
   * component unmounted (switching settings tabs, closing the dialog), which
   * looked exactly like the switch "reverting itself" with no warning at all.
   * Every other toggle in this app already applies immediately; this brings
   * the provider switch in line with that convention instead of being the
   * one exception.
   */
  const toggleEnabled = async (p) => {
    const next = list.map((x) => (x.id === p.id ? { ...x, enabled: !x.enabled } : x));
    setList(next);
    await api.providers.save(next.map(({ id, name, kind, baseUrl, apiKey, enabled }) => ({ id, name, kind, baseUrl, apiKey, enabled })));
    onChanged?.();
  };

  const save = async () => {
    setSaving(true);
    const started = Date.now();
    const res = await api.providers.save(list.map(({ id, name, kind, baseUrl, apiKey, enabled }) => ({ id, name, kind, baseUrl, apiKey, enabled })));
    setDirty(false);
    flash(`Saved — ${res.models} models available`);
    onChanged?.();
    const elapsed = Date.now() - started;
    if (elapsed < 450) await new Promise((r) => setTimeout(r, 450 - elapsed));
    setSaving(false);
  };

  const test = async (p) => {
    setBusy(p.id);
    const r = await api.providers.test(p);
    setTests((t) => ({ ...t, [p.id]: r }));
    setBusy(null);
  };

  const local = list.filter((p) => p.local);
  const cloud = list.filter((p) => !p.local);

  const Card = (p) => {
    const t = tests[p.id];
    return (
      <div key={p.id} style={{ border: `1px solid ${p.enabled ? c.accent : c.border}`, borderRadius: 11, padding: 12, background: c.card, marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <Server size={15} color={p.enabled ? c.accent : c.faint} />
          <span style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</span>
          {p.custom && <span style={{ fontSize: 10.5, color: c.faint, border: `1px solid ${c.border}`, borderRadius: 999, padding: "1px 7px" }}>custom</span>}
          <div style={{ flex: 1 }} />
          {p.site && (
            <button onClick={() => api.providers.openSite(p.site)} title="Open provider site"
              style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 2 }}>
              <ExternalLink size={13} />
            </button>
          )}
          <button onClick={() => toggleEnabled(p)}
            style={{ width: 40, height: 22, borderRadius: 999, border: `1px solid ${c.border}`, background: p.enabled ? c.accent : c.sidebar, position: "relative", cursor: "pointer", flexShrink: 0 }}>
            <span style={{ position: "absolute", top: 2, left: p.enabled ? 20 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
          </button>
        </div>

        <div style={{ fontSize: 12, color: c.muted, marginTop: 5, lineHeight: 1.45 }}>{p.blurb}</div>
        {p.hint && <div style={{ fontSize: 11, color: c.faint, marginTop: 3 }}>{p.hint}</div>}

        {p.enabled && (
          <div style={{ marginTop: 9 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div style={{ flex: 2, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>Endpoint</div>
                <input value={p.baseUrl || ""} onChange={(e) => update(p.id, { baseUrl: e.target.value })}
                  style={{ width: "100%", boxSizing: "border-box", padding: "6px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />
              </div>
              {p.needsKey && (
                <div style={{ flex: 2, minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>API key</div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <input type={showKey[p.id] ? "text" : "password"} value={p.apiKey || ""} placeholder="not set"
                      onChange={(e) => update(p.id, { apiKey: e.target.value })}
                      style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "6px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12, outline: "none" }} />
                    <button onClick={() => setShowKey((k) => ({ ...k, [p.id]: !k[p.id] }))}
                      style={{ background: "none", border: `1px solid ${c.border}`, borderRadius: 8, cursor: "pointer", color: c.faint, padding: "0 7px" }}>
                      {showKey[p.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                </div>
              )}
              <button onClick={() => test(p)} disabled={busy === p.id} className="halo-press" style={{ ...ghost(c), padding: "6px 11px", fontSize: 12 }}>
                <Wifi size={13} className={busy === p.id ? "spin" : ""} /> Test
              </button>
            </div>

            {t && (
              <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 7, fontSize: 12 }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: t.ok ? "#5BA85B" : "#C0553A", flexShrink: 0 }} />
                <span style={{ color: t.ok ? c.muted : c.errInk }}>
                  {t.ok ? `Reachable${t.models ? ` — ${t.models} models` : ""} · ${t.ms} ms` : t.error}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 6px", lineHeight: 1.55 }}>
        Enable any server you want to draw models from. Almost all of these speak the OpenAI protocol,
        so the endpoint is usually all that's needed — models are discovered automatically.
      </p>
      <p style={{ fontSize: 11.5, color: c.faint, margin: "0 0 14px" }}>
        Several can run at once; every enabled provider appears together in the model list.
      </p>

      {note && <div style={{ fontSize: 12.5, color: c.okInk, background: c.okBg, borderRadius: 8, padding: "8px 10px", marginBottom: 12 }}>{note}</div>}

      {dirty && (
        <div style={{ position: "sticky", top: 0, zIndex: 2, marginBottom: 12 }}>
          <button onClick={save} disabled={saving} className="halo-press" style={{ ...primary(c), width: "100%" }}>
            <RefreshCw size={14} className={saving ? "spin" : ""} /> Save providers &amp; rescan
          </button>
        </div>
      )}

      <SubHead c={c}>On this machine</SubHead>
      {local.map(Card)}

      <div style={{ marginTop: 16 }}>
        <SubHead c={c}>Cloud</SubHead>
        {cloud.map(Card)}
      </div>

      <div style={{ marginTop: 14, fontSize: 11.5, color: c.faint, lineHeight: 1.6 }}>
        Keys are stored locally in settings.json and are stripped from logs. Endpoints are guesses at each
        project's default — if yours listens elsewhere, edit the URL and press Test.
      </div>
    </div>
  );
}

/* -------------------------------- engines -------------------------------- */

/**
 * Inference servers. We fetch and run the ones we can on the user's behalf;
 * the rest get a foldaway setup guide instead of a button that does nothing.
 */
function Engines({ c, onChanged }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(null);
  const [prog, setProg] = useState({});
  const [opts, setOpts] = useState({});
  const [ggufs, setGgufs] = useState([]);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setList(await api.engines.status());
    const s = await api.settings.get();
    setOpts(s.engines || {});
  }, []);

  const recheck = async () => {
    setChecking(true);
    const started = Date.now();
    await load();
    const elapsed = Date.now() - started;
    if (elapsed < 450) await new Promise((r) => setTimeout(r, 450 - elapsed));
    setChecking(false);
  };

  useEffect(() => { load(); }, [load]);
  useEffect(() => api.engines.onProgress((p) => setProg((x) => ({ ...x, [p.id]: p }))), []);
  useEffect(() => { api.gguf.scan().then((r) => setGgufs(r.models || [])).catch(() => {}); }, []);

  const setOpt = (id, patch) => {
    const next = { ...(opts[id] || {}), ...patch };
    setOpts((o) => ({ ...o, [id]: next }));
    api.engines.saveOptions(id, next);
  };

  const install = async (id) => {
    setBusy(id);
    const res = await api.engines.install(id);
    setBusy(null);
    setProg((p) => ({ ...p, [id]: null }));
    if (!res.ok) toast.error(res.error);
    else toast.success(`${id} installed (${res.version})`);
    load(); onChanged?.();
  };

  const toggle = async (e) => {
    setBusy(e.id);
    const res = e.running && e.startedByUs
      ? await api.engines.stop(e.id)
      : await api.engines.start(e.id, opts[e.id] || {});
    setBusy(null);
    if (res.ok === false) toast.error(res.error);
    load(); onChanged?.();
  };

  return (
    <div>
      <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 12px", lineHeight: 1.55 }}>
        These are third-party servers. Where an unattended install exists we download the official
        release and run it for you; where it doesn't, you get the setup steps instead.
      </p>
      <button onClick={() => api.engines.openFolder()} className="halo-press" style={{ ...ghost(c), marginBottom: 12 }}>
        <FolderOpen size={14} /> Open engines folder
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {list.map((e) => {
          const isOpen = open === e.id;
          const p = prog[e.id];
          return (
            <div key={e.id} style={{ border: `1px solid ${e.running ? c.accent : c.border}`, borderRadius: 11, background: c.card, overflow: "hidden" }}>
              <button onClick={() => setOpen(isOpen ? null : e.id)}
                style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "11px 13px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: e.running ? "#5BA85B" : c.faint }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: c.ink }}>{e.label}</div>
                  <div style={{ fontSize: 11, color: c.faint, marginTop: 1 }}>
                    {e.running ? `running on :${e.port}` : e.installed === false ? "not installed" : `port ${e.port}`}
                    {" · "}{e.protocol === "ollama" ? "Ollama API" : "OpenAI API"}
                  </div>
                </div>
                {!e.managed && <Badge variant="outline">manual</Badge>}
                <ChevronDown size={14} color={c.faint} style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
              </button>

              {isOpen && (
                <div style={{ padding: "0 13px 13px", borderTop: `1px solid ${c.borderSoft}` }}>
                  <p style={{ fontSize: 12, color: c.muted, margin: "10px 0", lineHeight: 1.5 }}>{e.blurb}</p>

                  {e.managed && e.installed === false && (
                    <>
                      <button onClick={() => install(e.id)} disabled={busy === e.id} className="halo-press" style={{ ...primary(c), padding: "7px 12px", fontSize: 12.5 }}>
                        <DownloadCloud size={14} /> {busy === e.id ? "Installing…" : "Download & install"}
                      </button>
                      {p && (
                        <div style={{ marginTop: 8 }}>
                          <div style={{ height: 4, background: c.sidebar, borderRadius: 999, overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${p.percent ?? 8}%`, background: c.accent, transition: "width .25s" }} />
                          </div>
                          <div style={{ fontSize: 11, color: c.muted, marginTop: 4 }}>
                            {p.message || p.phase}{p.percent != null ? ` — ${p.percent}%` : ""}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {e.needsModelFile && e.installed && (
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>Model file</div>
                      <select value={opts[e.id]?.modelPath || ""} onChange={(ev) => setOpt(e.id, { modelPath: ev.target.value })} style={sel(c)}>
                        <option value="">Choose a .gguf…</option>
                        {ggufs.filter((g) => g.importable).map((g) => (
                          <option key={g.path} value={g.path}>{g.file} — {g.sizeLabel}</option>
                        ))}
                      </select>
                      {ggufs.length === 0 && (
                        <div style={{ fontSize: 11, color: c.faint, marginTop: 4 }}>
                          No .gguf files found. Set your model folder under “Import .gguf”.
                        </div>
                      )}
                    </div>
                  )}

                  {e.managed && e.installed && e.id === "llamacpp" && (
                    <EngineOptions c={c} engineId={e.id} values={opts[e.id] || {}} onChange={(patch) => setOpt(e.id, patch)} />
                  )}

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {(e.installed || !e.managed) && (
                      <button onClick={() => toggle(e)} disabled={busy === e.id} className="halo-press"
                        style={e.running && e.startedByUs ? { ...ghost(c), padding: "7px 12px", fontSize: 12.5 } : { ...primary(c), padding: "7px 12px", fontSize: 12.5 }}>
                        <Power size={14} /> {busy === e.id ? "…" : e.running && e.startedByUs ? "Stop" : e.running ? "Running" : "Start"}
                      </button>
                    )}
                    <button onClick={recheck} disabled={checking} className="halo-press" style={{ ...ghost(c), padding: "7px 12px", fontSize: 12.5 }}>
                      <RefreshCw size={14} className={checking ? "spin" : ""} /> Re-check
                    </button>
                  </div>

                  {e.manualSteps && (
                    <details style={{ marginTop: 12 }}>
                      <summary style={{ cursor: "pointer", fontSize: 12, color: c.muted }}>
                        {e.managed ? "Manual setup, if the automatic install fails" : "How to set this up"}
                      </summary>
                      <ol style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 12, color: c.muted, lineHeight: 1.7 }}>
                        {e.manualSteps.map((step, i) => <li key={i}>{step}</li>)}
                      </ol>
                      <a href={e.docs} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 8, fontSize: 11.5, color: c.accent }}>
                        <ExternalLink size={12} /> Official documentation
                      </a>
                    </details>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * llama-server options, rendered from the same spec the command line is built
 * from — so every control here maps to a real flag, and nothing is hidden.
 * Grouped and collapsed because 41 options at once is unusable.
 */
function EngineOptions({ c, engineId, values, onChange }) {
  const [spec, setSpec] = useState({ options: [], groups: [] });
  const [openGroup, setOpenGroup] = useState("Model");
  const [preview, setPreview] = useState(null);

  useEffect(() => { api.engines.optionSpec().then(setSpec); }, []);

  const showCommand = async () => setPreview(await api.engines.preview(engineId, values));

  const field = (o) => {
    const v = values[o.id] ?? "";
    const base = { width: "100%", boxSizing: "border-box", padding: "6px 9px", borderRadius: 8,
      border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, outline: "none" };

    if (o.kind === "bool") {
      return (
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", padding: "4px 0" }}>
          <input type="checkbox" checked={v === true} onChange={(e) => onChange({ [o.id]: e.target.checked })}
            style={{ accentColor: c.accent, width: 15, height: 15 }} />
          <span style={{ fontSize: 12.5, color: c.ink }}>{o.label}</span>
        </label>
      );
    }
    if (o.kind === "select") {
      return (
        <select value={v} onChange={(e) => onChange({ [o.id]: e.target.value })} style={sel(c)}>
          {o.options.map((opt) => <option key={opt} value={opt}>{opt || "default"}</option>)}
        </select>
      );
    }
    return (
      <input type={o.kind === "password" ? "password" : o.kind === "number" ? "number" : "text"}
        step={o.step} value={v} placeholder={o.placeholder || (o.kind === "path" ? "full path" : "default")}
        onChange={(e) => onChange({ [o.id]: e.target.value })} style={base} />
    );
  };

  return (
    <div style={{ marginBottom: 10 }}>
      {spec.groups.map((group) => {
        const items = spec.options.filter((o) => o.group === group && o.id !== "modelPath");
        if (!items.length) return null;
        const isOpen = openGroup === group;
        const setCount = items.filter((o) => values[o.id] !== undefined && values[o.id] !== "" && values[o.id] !== false).length;

        return (
          <div key={group} style={{ borderTop: `1px solid ${c.borderSoft}` }}>
            <button onClick={() => setOpenGroup(isOpen ? null : group)}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "8px 2px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
              <span style={{ flex: 1, fontSize: 12, fontWeight: 650, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{group}</span>
              {setCount > 0 && <span style={{ fontSize: 10.5, color: c.accent }}>{setCount} set</span>}
              <ChevronDown size={13} color={c.faint} style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
            </button>

            {isOpen && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "2px 0 12px" }}>
                {items.map((o) => (
                  <div key={o.id} style={{ gridColumn: o.kind === "bool" ? "span 1" : "span 1" }}>
                    {o.kind !== "bool" && (
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>
                        {o.label} <code style={{ color: c.faint, fontWeight: 400 }}>{o.flag}</code>
                      </div>
                    )}
                    {field(o)}
                    {o.hint && <div style={{ fontSize: 10.5, color: c.faint, marginTop: 3, lineHeight: 1.4 }}>{o.hint}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div style={{ borderTop: `1px solid ${c.borderSoft}`, paddingTop: 10 }}>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>
          Extra arguments <code style={{ color: c.faint, fontWeight: 400 }}>raw</code>
        </div>
        <input value={values.extraArgs ?? ""} placeholder="anything else llama-server accepts"
          onChange={(e) => onChange({ extraArgs: e.target.value })}
          style={{ width: "100%", boxSizing: "border-box", padding: "6px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />

        <button onClick={showCommand} className="halo-press" style={{ ...ghost(c), marginTop: 10, padding: "6px 11px", fontSize: 12 }}>
          <SquareTerminal size={13} /> Show the command
        </button>
        {preview && (
          <pre style={{ marginTop: 8, background: c.code, border: `1px solid ${c.border}`, borderRadius: 8, padding: 10, fontSize: 11, overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-all", fontFamily: "ui-monospace, Menlo, monospace", color: c.ink }}>
            {preview.binary} {preview.args.join(" ")}
          </pre>
        )}
      </div>
    </div>
  );
}

/* ----------------------------- api providers ----------------------------- */

/**
 * Frontier model providers. Each is collapsed to a single row until opened,
 * so eight providers don't become a wall — expand the one you're configuring.
 */
/* --------------------------- local gguf import --------------------------- */

function GgufImport({ c, onChanged }) {
  const [folder, setFolder] = useState(null);
  const [models, setModels] = useState([]);
  const [error, setError] = useState(null);
  const [names, setNames] = useState({});
  const [ctx, setCtx] = useState({});
  const [busy, setBusy] = useState(null);
  const [output, setOutput] = useState("");
  const [note, setNote] = useState(null);
  const [checking, setChecking] = useState(false);
  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 3000); };

  const apply = (res) => {
    if (res.canceled) return;
    setError(res.ok ? null : res.error);
    setModels(res.models || []);
    if (res.dir) setFolder(res.dir);
    const seeded = {};
    for (const m of res.models || []) seeded[m.path] = m.name;
    setNames((p) => ({ ...seeded, ...p }));
  };

  useEffect(() => {
    (async () => {
      const dir = await api.gguf.folder();
      if (dir) apply(await api.gguf.scan(dir));
    })();
  }, []);

  useEffect(() => api.gguf.onProgress(({ chunk, done }) => {
    if (done) return;
    if (chunk) setOutput((p) => (p + chunk).slice(-1200));
  }), []);

  const pick = async () => apply(await api.gguf.pickFolder());
  const rescan = async () => {
    setChecking(true);
    const started = Date.now();
    await apply(await api.gguf.scan(folder));
    const elapsed = Date.now() - started;
    if (elapsed < 450) await new Promise((r) => setTimeout(r, 450 - elapsed));
    setChecking(false);
  };

  const doImport = async (m) => {
    setBusy(m.path); setOutput(""); setError(null);
    const res = await api.gguf.import({
      ggufPath: m.path,
      name: names[m.path] || m.name,
      contextLength: ctx[m.path] ? Number(ctx[m.path]) : undefined,
    });
    setBusy(null);
    if (!res.ok) { setError(res.error); return; }
    flash(`${names[m.path] || m.name} imported — it's now in your model list`);
    onChanged?.();
  };

  return (
    <div>
      <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 12px", lineHeight: 1.55 }}>
        Point this at a folder of <code>.gguf</code> files you downloaded yourself — from HuggingFace or
        anywhere else — and they get registered with Ollama so they appear everywhere in the app.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <button onClick={pick} className="halo-press" style={primary(c)}><FolderSearch size={14} /> Choose folder</button>
        {folder && <button onClick={rescan} disabled={checking} className="halo-press" style={ghost(c)}><RefreshCw size={14} className={checking ? "spin" : ""} /> Rescan</button>}
      </div>

      {folder && (
        <div style={{ fontSize: 11.5, color: c.faint, marginBottom: 12, fontFamily: "ui-monospace, Menlo, monospace", wordBreak: "break-all" }}>
          {folder}
        </div>
      )}

      {note && <div style={{ fontSize: 12.5, color: c.okInk, background: c.okBg, borderRadius: 8, padding: "8px 10px", marginBottom: 12 }}>{note}</div>}
      {error && <div style={{ fontSize: 12.5, color: c.errInk, background: c.errBg, border: `1px solid ${c.errBorder}`, borderRadius: 8, padding: "9px 11px", marginBottom: 12 }}>{error}</div>}

      {!folder && <div style={{ fontSize: 13, color: c.faint }}>No folder chosen yet.</div>}
      {folder && models.length === 0 && !error && (
        <div style={{ fontSize: 13, color: c.faint }}>No .gguf files found in that folder (searched two levels deep).</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {models.map((m) => (
          <div key={m.path} style={{ border: `1px solid ${c.border}`, borderRadius: 11, padding: 12, background: c.card, opacity: m.importable ? 1 : 0.55 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <FileBox size={15} color={c.accent} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.file}</span>
              <span style={{ fontSize: 11, color: c.faint }}>{m.sizeLabel}</span>
              {m.quant && <span style={{ fontSize: 10.5, color: c.faint, border: `1px solid ${c.border}`, borderRadius: 999, padding: "1px 7px" }}>{m.quant}</span>}
            </div>

            {!m.importable ? (
              <div style={{ fontSize: 11.5, color: c.muted }}>{m.reason}</div>
            ) : (
              <>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                  <div style={{ flex: 2, minWidth: 0 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>Name in Ollama</div>
                    <input value={names[m.path] ?? m.name} onChange={(e) => setNames((p) => ({ ...p, [m.path]: e.target.value }))}
                      style={{ width: "100%", boxSizing: "border-box", padding: "6px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />
                  </div>
                  <div style={{ width: 110 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: c.muted, marginBottom: 4 }}>Context</div>
                    <input value={ctx[m.path] ?? ""} placeholder="default" onChange={(e) => setCtx((p) => ({ ...p, [m.path]: e.target.value }))}
                      style={{ width: "100%", boxSizing: "border-box", padding: "6px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, outline: "none" }} />
                  </div>
                  <button onClick={() => doImport(m)} disabled={busy === m.path}
                    className="halo-press" style={{ ...primary(c), padding: "7px 12px", fontSize: 12.5, opacity: busy === m.path ? 0.6 : 1 }}>
                    <HardDriveDownload size={14} /> {busy === m.path ? "Importing…" : "Import"}
                  </button>
                </div>
                {busy === m.path && output && (
                  <pre style={{ marginTop: 8, marginBottom: 0, background: c.code, border: `1px solid ${c.border}`, borderRadius: 8, padding: 8, fontSize: 11, maxHeight: 90, overflow: "auto", whiteSpace: "pre-wrap", fontFamily: "ui-monospace, Menlo, monospace" }}>{output}</pre>
                )}
              </>
            )}
          </div>
        ))}
      </div>

      <div style={{ marginTop: 16, fontSize: 11.5, color: c.faint, lineHeight: 1.6 }}>
        Importing copies the weights into Ollama's store, so make sure there's disk space for a second copy.
        Ollama must be running. If a model won't import, its architecture may not be supported yet — LM Studio
        is a good fallback, and this app talks to that too.
      </div>
    </div>
  );
}

/* -------------------------------- plugins ------------------------------- */

function Plugins({ c, catalog, pluginStatus, togglePlugin, reloadPlugins }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ id: "", name: "", transport: "stdio", command: "npx", args: "", url: "" });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr(null); setBusy(true);
    const plugin = {
      id: form.id.trim() || form.name.trim().toLowerCase().replace(/\s+/g, "-"),
      name: form.name.trim() || form.id.trim(),
      transport: form.transport,
      command: form.command.trim(),
      args: form.args.trim() ? form.args.trim().split(/\s+/) : [],
      url: form.url.trim(),
    };
    const res = await api.plugins.addCustom(plugin);
    setBusy(false);
    if (!res.ok) return setErr(res.error);
    setAdding(false);
    setForm({ id: "", name: "", transport: "stdio", command: "npx", args: "", url: "" });
    reloadPlugins();
  };

  return (
    <div>
      <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 14px", lineHeight: 1.5 }}>
        Each of these is a real MCP server. Connecting spawns it locally and hands its tools to whichever model you’ve selected — cloud or local.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {catalog.map((p) => {
          const on = pluginStatus[p.id]?.connected;
          return (
            <div key={p.id} style={{ display: "flex", flexDirection: "column", gap: 4, border: `1px solid ${on ? c.accent : c.border}`, borderRadius: 12, padding: 13, background: c.card }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 6 }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: c.sidebar, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", color: c.accent }}><Plug size={14} /></div>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</span>
                {on && <span style={{ marginLeft: "auto", fontSize: 11, color: c.accent }}>{pluginStatus[p.id].toolCount} tools</span>}
              </div>
              <div style={{ fontSize: 12, color: c.muted, minHeight: 32, lineHeight: 1.4 }}>{p.blurb}</div>
              {p.needs && <div style={{ fontSize: 11, color: c.faint, marginTop: 4 }}>{p.needs}</div>}
              {/* mt-auto pins every card's button to the same bottom edge
                  regardless of how much text sits above it - the grid already
                  stretches cards in a row to equal height, this just uses it. */}
              <button onClick={() => togglePlugin(p)} className="halo-press" style={{ marginTop: "auto", width: "100%", padding: "6px 0", borderRadius: 8, border: `1px solid ${on ? c.accent : c.border}`, background: on ? c.accent : "transparent", color: on ? "#fff" : c.ink, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                {on ? "Connected" : "Connect"}
              </button>
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 18, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 16 }}>
        {!adding ? (
          <button onClick={() => setAdding(true)} className="halo-press" style={ghost(c)}><Plus size={14} /> Add a custom MCP server</button>
        ) : (
          <div style={{ border: `1px solid ${c.border}`, borderRadius: 12, padding: 14 }}>
            <div style={{ fontSize: 13.5, fontWeight: 650, marginBottom: 10 }}>Custom MCP server</div>
            <div style={{ display: "flex", gap: 10 }}>
              <Field c={c} label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} placeholder="My server" />
              <div style={{ flex: 1, marginBottom: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>Transport</div>
                <select value={form.transport} onChange={(e) => setForm({ ...form, transport: e.target.value })}
                  style={{ width: "100%", padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13.5 }}>
                  <option value="stdio">stdio (local process)</option>
                  <option value="http">HTTP (remote)</option>
                </select>
              </div>
            </div>
            {form.transport === "stdio" ? (
              <div style={{ display: "flex", gap: 10 }}>
                <Field c={c} label="Command" value={form.command} onChange={(v) => setForm({ ...form, command: v })} placeholder="npx" />
                <Field c={c} label="Arguments (space separated)" value={form.args} onChange={(v) => setForm({ ...form, args: v })} placeholder="-y @scope/server-name" />
              </div>
            ) : (
              <Field c={c} label="Server URL" value={form.url} onChange={(v) => setForm({ ...form, url: v })} placeholder="https://example.com/mcp" />
            )}
            {err && <div style={{ fontSize: 12.5, color: c.errInk, background: c.errBg, border: `1px solid ${c.errBorder}`, borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>{err}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={submit} disabled={busy} className="halo-press" style={primary(c)}>{busy ? "Connecting…" : "Connect & save"}</button>
              <button onClick={() => { setAdding(false); setErr(null); }} className="halo-press" style={ghost(c)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------- advanced ------------------------------- */

function Advanced({ settings, setSettings }) {
  const [sys, setSys] = useState(settings.systemPrompt || "");
  const [temp, setTemp] = useState(settings.temperature ?? 1);
  const [max, setMax] = useState(settings.maxTokens ?? 4096);
  const [retries, setRetries] = useState(settings.retries ?? 2);

  const save = async () => {
    setSettings(await api.settings.set({
      systemPrompt: sys,
      temperature: Number(temp),
      maxTokens: Number(max),
      retries: Number(retries),
    }));
    toast.success("Settings saved");
  };

  return (
    <div className="space-y-4">
      <UIField label="System prompt" hint="Applied to every conversation, on every provider.">
        <Textarea rows={5} value={sys} onChange={(e) => setSys(e.target.value)}
          placeholder="Leave blank for none." />
      </UIField>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">Temperature</span>
          <span className="text-xs font-semibold tabular-nums">{Number(temp).toFixed(1)}</span>
        </div>
        <SliderPrimitive value={[Number(temp)]} min={0} max={2} step={0.1}
          onValueChange={([v]) => setTemp(v)} aria-label="Temperature" />
        <p className="text-[11.5px] text-faint">0 is deterministic, 1 is balanced, 2 is loose.</p>
      </div>

      <div className="flex gap-3">
        <UIField label="Max response tokens">
          <Input value={max} onChange={(e) => setMax(e.target.value)} placeholder="4096" inputMode="numeric" />
        </UIField>
        <UIField label="Retries on transient errors"
          hint="Exponential backoff on 429s, 5xx and dropped connections.">
          <Input value={retries} onChange={(e) => setRetries(e.target.value)} placeholder="2" inputMode="numeric" />
        </UIField>
      </div>

      <Button onClick={save}>Save</Button>
    </div>
  );
}

/* ----------------------------- integrations ----------------------------- */

function Integrations({ c, settings, setSettings, models }) {
  const [view, setView] = useState("api");
  const [gw, setGw] = useState({ running: false, port: null, token: "" });
  const [showToken, setShowToken] = useState(false);
  const [snippet, setSnippet] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 2200); };

  const refresh = useCallback(async () => setGw(await api.gateway.status()), []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { api.gateway.snippet(view === "mcp" ? "mcp" : "curl").then(setSnippet); }, [view, gw.running, gw.token]);

  const toggle = async () => {
    setBusy(true);
    const res = gw.running ? await api.gateway.stop() : await api.gateway.start();
    setBusy(false);
    if (res.ok === false && res.error) flash(res.error);
    refresh();
  };

  const routing = settings.routing || {};
  const privacyCfg = settings.privacy || {};
  const saveRouting = async (patch) => setSettings(await api.settings.set({ routing: { ...routing, ...patch } }));
  const savePrivacy = async (patch) => setSettings(await api.settings.set({ privacy: { ...privacyCfg, ...patch } }));

  const modelOptions = [{ id: "", label: "auto-pick" }, ...models.filter((m) => m.available).map((m) => ({ id: `${m.provider}:${m.id}`, label: m.name }))];

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {[["api", "Local API"], ["mcp", "MCP server"], ["routing", "Sidechain"], ["privacy", "Privacy gate"]].map(([id, label]) => (
          <button key={id} onClick={() => setView(id)} className="halo-press" style={pill(c, view === id)}>{label}</button>
        ))}
      </div>

      {note && <div style={{ fontSize: 12.5, color: c.errInk, background: c.errBg, borderRadius: 8, padding: "7px 10px", marginBottom: 12 }}>{note}</div>}

      {(view === "api" || view === "mcp") && (
        <div>
          <Row c={c} title="Local API server"
            sub={gw.running ? `Listening on 127.0.0.1:${gw.port}` : "Off — nothing is listening"}>
            <button onClick={toggle} disabled={busy}
              className="halo-press" style={{ ...ghost(c), background: gw.running ? c.accent : "transparent", color: gw.running ? "#fff" : c.ink, border: gw.running ? "none" : `1px solid ${c.border}` }}>
              <Power size={14} /> {busy ? "…" : gw.running ? "Stop" : "Start"}
            </button>
          </Row>

          <div style={{ margin: "14px 0" }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>Access token</div>
            <div style={{ display: "flex", gap: 6 }}>
              <input readOnly value={showToken ? gw.token : "•".repeat(Math.min(36, (gw.token || "").length))}
                style={{ flex: 1, padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, fontFamily: "ui-monospace, Menlo, monospace" }} />
              <button onClick={() => setShowToken((v) => !v)} className="halo-press" style={ghost(c)}>{showToken ? <EyeOff size={14} /> : <Eye size={14} />}</button>
              <button onClick={() => { navigator.clipboard.writeText(gw.token); flash("Token copied"); }} className="halo-press" style={ghost(c)}><Copy size={14} /></button>
              <button onClick={async () => { const r = await api.gateway.regenerateToken(); setGw({ ...gw, token: r.token }); flash("Token rotated — update anything using it"); }} className="halo-press" style={ghost(c)}><RefreshCw size={14} /></button>
            </div>
          </div>

          <SubHead c={c}>{view === "mcp" ? "Register in another MCP client" : "Point any OpenAI-compatible tool here"}</SubHead>
          <pre style={{ background: c.code, border: `1px solid ${c.border}`, borderRadius: 10, padding: 12, fontSize: 11.5, overflowX: "auto", fontFamily: "ui-monospace, Menlo, monospace", lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{snippet}</pre>
          <button onClick={() => { navigator.clipboard.writeText(snippet); flash("Copied"); }} className="halo-press" style={ghost(c)}><Copy size={14} /> Copy</button>

          <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.55, marginTop: 14 }}>
            {view === "mcp"
              ? "Other MCP clients — Claude Code, Cursor, Zed — can delegate work to this app: run prompts on your local models, or search your chat history. The API server must be running."
              : "Bound to 127.0.0.1 only, so nothing outside this machine can reach it. Use model \"auto\" to let the sidechain router choose."}
          </div>
        </div>
      )}

      {view === "routing" && (
        <div>
          <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 14px", lineHeight: 1.5 }}>
            A cheap local model acts as the control signal; the cloud model is ducked in only when the request warrants it.
          </p>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>Mode</div>
            <select value={routing.mode || "off"} onChange={(e) => saveRouting({ mode: e.target.value })} style={sel(c)}>
              <option value="off">Off — always use the selected model</option>
              <option value="auto">Auto — escalate only when needed</option>
              <option value="local-only">Local only — never call the cloud</option>
              <option value="cloud-only">Cloud only</option>
            </select>
          </div>

          {routing.mode === "auto" && (
            <>
              <div style={{ display: "flex", gap: 10 }}>
                <Pick c={c} label="Local model" value={routing.localModel} onChange={(v) => saveRouting({ localModel: v })} options={modelOptions} />
                <Pick c={c} label="Cloud model" value={routing.cloudModel} onChange={(v) => saveRouting({ cloudModel: v })} options={modelOptions} />
              </div>
              <Pick c={c} label="Triage model (small + fast)" value={routing.triageModel} onChange={(v) => saveRouting({ triageModel: v })} options={modelOptions} />
              <Slider c={c} label="Escalate above score" value={routing.escalateAt ?? 3} min={0} max={8} step={1}
                onChange={(v) => saveRouting({ escalateAt: Number(v) })}
                hint="Higher keeps more work local. Attachments, code and complex phrasing push the score up." />
              <Toggle c={c} on={routing.useModelTriage !== false} onClick={() => saveRouting({ useModelTriage: routing.useModelTriage === false })}
                title="Ask the local model when unsure" sub="Only fires for genuinely ambiguous requests. Costs one short local call." />
              <RouterTester c={c} />
            </>
          )}
        </div>
      )}

      {view === "privacy" && (
        <div>
          <p style={{ fontSize: 12.5, color: c.muted, margin: "0 0 14px", lineHeight: 1.5 }}>
            Strips identifying data before anything is sent to a cloud model. Local models are never filtered — the data never leaves the machine.
          </p>
          <Toggle c={c} on={privacyCfg.enabled} onClick={() => savePrivacy({ enabled: !privacyCfg.enabled })}
            title="Enable privacy gate" sub="Emails, phone numbers, cards, SSNs, API keys, IPs and postcodes." />
          <Toggle c={c} on={privacyCfg.restoreInResponse !== false} onClick={() => savePrivacy({ restoreInResponse: privacyCfg.restoreInResponse === false })}
            title="Restore real values in the reply" sub="You see the originals; the cloud model only ever saw placeholders." />

          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>Custom terms (one per line)</div>
            <textarea rows={3} defaultValue={(privacyCfg.customTerms || []).join("\n")}
              onBlur={(e) => savePrivacy({ customTerms: e.target.value.split("\n").map((t) => t.trim()).filter(Boolean) })}
              placeholder={"Project Bluebird\nacme-internal.example.com"}
              style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13, fontFamily: "inherit", resize: "vertical" }} />
            <div style={{ fontSize: 11.5, color: c.faint, marginTop: 4 }}>Codenames, client names, internal hostnames.</div>
          </div>

          <PrivacyTester c={c} />
        </div>
      )}
    </div>
  );
}

function RouterTester({ c }) {
  const [text, setText] = useState("");
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); setOut(await api.router.explain(text)); setBusy(false); };
  return (
    <div style={{ marginTop: 16, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 14 }}>
      <SubHead c={c}>Dry-run the policy</SubHead>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a prompt to see where it would be routed…"
        style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13, fontFamily: "inherit", resize: "vertical", marginBottom: 8 }} />
      <button onClick={run} disabled={!text.trim() || busy} className="halo-press" style={ghost(c)}><Split size={14} /> {busy ? "Deciding…" : "Test routing"}</button>
      {out && (
        <div style={{ marginTop: 10, border: `1px solid ${c.border}`, borderRadius: 10, padding: 11, fontSize: 12.5 }}>
          <div style={{ fontWeight: 650, marginBottom: 4, color: out.escalated ? c.accent : c.ink }}>
            → {out.target || "no model"} {out.escalated ? "(escalated to cloud)" : "(kept local)"}
          </div>
          <div style={{ color: c.muted }}>score {out.heuristic?.score} · {out.reason}</div>
        </div>
      )}
    </div>
  );
}

function PrivacyTester({ c }) {
  const [text, setText] = useState("");
  const [out, setOut] = useState(null);
  const run = async () => setOut(await api.privacy.preview(text));
  return (
    <div style={{ marginTop: 16, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 14 }}>
      <SubHead c={c}>See what would be stripped</SubHead>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text containing details you would not want sent…"
        style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13, fontFamily: "inherit", resize: "vertical", marginBottom: 8 }} />
      <button onClick={run} disabled={!text.trim()} className="halo-press" style={ghost(c)}><ShieldCheck size={14} /> Preview redaction</button>
      {out && (
        <div style={{ marginTop: 10 }}>
          <pre style={{ background: c.code, border: `1px solid ${c.border}`, borderRadius: 10, padding: 11, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, Menlo, monospace" }}>{out.redacted}</pre>
          <div style={{ fontSize: 12, color: out.count ? c.accent : c.faint, marginTop: 6 }}>
            {out.count ? `${out.count} value${out.count === 1 ? "" : "s"} would be replaced — ${Object.entries(out.counts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}` : "Nothing detected."}
          </div>
        </div>
      )}
    </div>
  );
}

function Toggle({ c, on, onClick, title, sub }) {
  return (
    <Row c={c} title={title} sub={sub}>
      <button onClick={onClick} style={{ width: 46, height: 26, borderRadius: 999, border: `1px solid ${c.border}`, background: on ? c.accent : c.sidebar, position: "relative", cursor: "pointer", flexShrink: 0 }}>
        <span style={{ position: "absolute", top: 2, left: on ? 22 : 2, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
      </button>
    </Row>
  );
}

function Pick({ c, label, value, onChange, options }) {
  return (
    <div style={{ flex: 1, marginBottom: 12 }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>{label}</div>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)} style={sel(c)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </div>
  );
}

const sel = (c) => ({ width: "100%", padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13.5 });

/* ------------------------------ diagnostics ----------------------------- */

function DataLocation({ c }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [pendingRestart, setPendingRestart] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.dataDir.get();
      setInfo(res);
      // A pending migration (data not yet copied) or a failed relocation both
      // need a restart to take effect - surface the "Restart now" button.
      setPendingRestart(Boolean(res.pendingMigration || res.relocationError));
    } catch { /* main process not ready yet */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 4500); };

  const change = async () => {
    const picked = await api.dataDir.pick();
    if (!picked.ok || picked.canceled) return;
    setBusy(true);
    const res = await api.dataDir.set(picked.dir);
    setBusy(false);
    if (!res.ok) { flash(`Couldn't set the new location: ${res.error}`); return; }
    if (res.changed) { setPendingRestart(true); flash("Restart to move your data to the new location."); load(); }
    else flash("That's already the current location.");
  };

  const reset = async () => {
    setBusy(true);
    const res = await api.dataDir.reset();
    setBusy(false);
    if (!res.ok) { flash(`Couldn't reset: ${res.error}`); return; }
    setPendingRestart(true);
    flash("Reset. Restart to use the default location.");
    load();
  };

  return (
    <div style={{ marginBottom: 18 }}>
      <SubHead c={c}>Data location</SubHead>
      <div style={{ fontSize: 12.5, color: c.muted, lineHeight: 1.55, marginBottom: 10 }}>
        Settings, chats, downloaded engines and imported models all live in one folder.
        Point it at another drive - or beside the app - for a portable install.
      </div>
      {info && (
        <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, padding: "10px 12px", marginBottom: 10, background: c.paper }}>
          <div style={{ fontSize: 11, color: c.faint, marginBottom: 3 }}>Current location</div>
          <div style={{ fontSize: 12.5, fontFamily: "ui-monospace, Menlo, monospace", wordBreak: "break-all" }}>{info.current}</div>
          <div style={{ fontSize: 11, color: info.custom ? c.okInk : c.faint, marginTop: 4 }}>
            {info.custom ? "Custom location (dataDir.json)" : "Default location"}
          </div>
        </div>
      )}
      {note && <div style={{ fontSize: 12.5, color: c.okInk, background: c.okBg, borderRadius: 8, padding: "7px 10px", marginBottom: 10 }}>{note}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={change} disabled={busy} className="halo-press" style={ghost(c)}>
          <FolderOpen size={14} /> {busy ? "Choosing…" : "Change location"}
        </button>
        {info?.custom && (
          <Confirm title="Reset data location?"
            description="On next start the app falls back to its default location. Your data stays where it is now."
            confirmLabel="Reset"
            destructive={false}
            onConfirm={reset}>
            <button disabled={busy} className="halo-press" style={ghost(c)}>
              <RotateCcw size={14} /> Reset to default
            </button>
          </Confirm>
        )}
        {pendingRestart && (
          <button onClick={() => api.relaunch()} className="halo-press" style={primary(c)}>
            <RefreshCw size={14} /> Restart now
          </button>
        )}
      </div>
    </div>
  );
}

function Diagnostics({ c, settings, setSettings }) {
  const [view, setView] = useState("usage");
  const [usage, setUsage] = useState(null);
  const [logs, setLogs] = useState([]);
  const [level, setLevel] = useState("info");
  const [search, setSearch] = useState("");
  const [logStats, setLogStats] = useState({ files: 0, bytes: 0 });
  const [note, setNote] = useState(null);

  const loadUsage = useCallback(async () => setUsage(await api.usage.summary(30)), []);
  const loadLogs = useCallback(async () => {
    setLogs(await api.logs.tail({ limit: 250, level, search }));
    setLogStats(await api.logs.stats());
  }, [level, search]);

  useEffect(() => { loadUsage(); }, [loadUsage]);
  useEffect(() => { if (view === "logs") loadLogs(); }, [view, loadLogs]);

  // live tail
  useEffect(() => {
    if (view !== "logs") return;
    return api.logs.onRecord((rec) => setLogs((p) => [rec, ...p].slice(0, 250)));
  }, [view]);

  const flash = (m) => { setNote(m); setTimeout(() => setNote(null), 2200); };

  const [appInfo, setAppInfo] = useState(null);
  useEffect(() => { api.info().then(setAppInfo).catch(() => {}); }, []);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 14 }}>
        {[["usage", "Usage"], ["logs", "Logs"], ["settings", "Data & retention"]].map(([id, label]) => (
          <button key={id} onClick={() => setView(id)} className="halo-press" style={pill(c, view === id)}>{label}</button>
        ))}
        <div style={{ flex: 1 }} />
        {appInfo && (
          <span style={{ fontSize: 11, color: c.faint, fontFamily: "ui-monospace, Menlo, monospace" }}>
            v{appInfo.version} · Electron {appInfo.electron}
          </span>
        )}
      </div>

      {note && <div style={{ fontSize: 12.5, color: c.okInk, background: c.okBg, borderRadius: 8, padding: "7px 10px", marginBottom: 12 }}>{note}</div>}

      {view === "usage" && usage && (
        <div>
          <div style={{ marginBottom: 18 }}>
            <UsageCharts />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 16 }}>
            <Stat c={c} label="Requests" value={usage.total} />
            <Stat c={c} label="Error rate" value={`${(usage.errorRate * 100).toFixed(1)}%`} bad={usage.errorRate > 0.05} />
            <Stat c={c} label="Avg latency" value={`${usage.avgMs} ms`} />
            <Stat c={c} label="Est. cost" value={`$${usage.estimatedCostUsd.toFixed(2)}`} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 16 }}>
            <Stat c={c} label="Input tokens" value={usage.inputTokens.toLocaleString()} />
            <Stat c={c} label="Output tokens" value={usage.outputTokens.toLocaleString()} />
            <Stat c={c} label="Tool calls" value={usage.toolCalls} />
          </div>

          <SubHead c={c}>By model — last 30 days</SubHead>
          <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
            {usage.byModel.length === 0 && <div style={{ padding: 12, fontSize: 13, color: c.faint }}>No requests recorded yet.</div>}
            {usage.byModel.map((m) => (
              <div key={`${m.provider}:${m.model}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderBottom: `1px solid ${c.borderSoft}`, fontSize: 13 }}>
                {m.provider === "anthropic" ? <Cloud size={14} color={c.faint} /> : <HardDrive size={14} color={c.faint} />}
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.model}</span>
                <span style={{ color: c.muted, fontSize: 12 }}>{m.requests} reqs</span>
                <span style={{ color: c.muted, fontSize: 12, width: 66, textAlign: "right" }}>{m.avgMs} ms avg</span>
                <span style={{ color: m.failed ? c.errInk : c.faint, fontSize: 12, width: 60, textAlign: "right" }}>{m.failed} failed</span>
                <span style={{ color: c.muted, fontSize: 12, width: 56, textAlign: "right" }}>{m.cost ? `$${m.cost.toFixed(2)}` : "free"}</span>
              </div>
            ))}
          </div>

          {usage.topErrors.length > 0 && (
            <>
              <SubHead c={c}>Most common errors</SubHead>
              <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
                {usage.topErrors.map((e, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, padding: "8px 12px", borderBottom: `1px solid ${c.borderSoft}`, fontSize: 12.5 }}>
                    <span style={{ flex: 1, color: c.errInk, wordBreak: "break-word" }}>{e.message}</span>
                    <span style={{ color: c.faint }}>×{e.count}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={loadUsage} className="halo-press" style={ghost(c)}><RefreshCw size={14} /> Refresh</button>
            <button onClick={async () => { const r = await api.usage.exportCsv(90); if (r.ok) flash(`Exported to ${r.path}`); }} className="halo-press" style={ghost(c)}>
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>
      )}

      {view === "logs" && (
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center" }}>
            <select value={level} onChange={(e) => setLevel(e.target.value)}
              style={{ padding: "7px 9px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5 }}>
              {["debug", "info", "warn", "error"].map((l) => <option key={l} value={l}>{l}+</option>)}
            </select>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter…"
              style={{ flex: 1, padding: "7px 10px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12.5, outline: "none" }} />
            <button onClick={loadLogs} className="halo-press" style={ghost(c)}><RefreshCw size={13} /></button>
          </div>

          <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, height: 250, overflowY: "auto", background: c.code, fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5 }}>
            {logs.length === 0 && <div style={{ padding: 12, color: c.faint }}>No matching entries.</div>}
            {logs.map((l, i) => (
              <div key={i} style={{ padding: "5px 10px", borderBottom: `1px solid ${c.borderSoft}`, display: "flex", gap: 8 }}>
                <span style={{ color: c.faint, flexShrink: 0 }}>{l.ts?.slice(11, 19)}</span>
                <span style={{ flexShrink: 0, width: 42, fontWeight: 700, color: l.level === "error" ? c.errInk : l.level === "warn" ? "#B8862B" : c.faint }}>{l.level}</span>
                <span style={{ flexShrink: 0, color: c.muted }}>{l.scope}</span>
                <span style={{ flex: 1, wordBreak: "break-word" }}>
                  {l.event}
                  {Object.keys(l).filter((k) => !["ts", "level", "scope", "event"].includes(k)).length > 0 && (
                    <span style={{ color: c.faint }}> {JSON.stringify(Object.fromEntries(Object.entries(l).filter(([k]) => !["ts", "level", "scope", "event"].includes(k))))}</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 11.5, color: c.faint, margin: "8px 0 12px" }}>
            {logStats.files} log file{logStats.files === 1 ? "" : "s"} · {(logStats.bytes / 1024).toFixed(0)} KB on disk · live tail active
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={() => api.logs.openSession()} className="halo-press" style={ghost(c)}><FolderOpen size={14} /> Open this session's log</button>
            <button onClick={async () => { const r = await api.logs.copySession(); flash(r.ok ? "Session log copied — paste it anywhere" : r.error); }} className="halo-press" style={ghost(c)}><Copy size={14} /> Copy session log</button>
            <button onClick={() => api.logs.open()} className="halo-press" style={ghost(c)}><FolderOpen size={14} /> Open logs folder</button>
            <button onClick={async () => { await api.diagnostics.save(); flash("Diagnostics bundle saved"); }} className="halo-press" style={ghost(c)}><Download size={14} /> Save diagnostics</button>
            <button onClick={async () => { await api.diagnostics.copy(); flash("Diagnostics copied to clipboard"); }} className="halo-press" style={ghost(c)}><Copy size={14} /> Copy diagnostics</button>
          </div>
        </div>
      )}

      {view === "settings" && (
        <div>
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1, marginBottom: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: c.muted, marginBottom: 5 }}>Log level</div>
              <select value={settings.logLevel || "info"}
                onChange={async (e) => setSettings(await api.settings.set({ logLevel: e.target.value }))}
                style={{ width: "100%", padding: "8px 11px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 13.5 }}>
                {["debug", "info", "warn", "error"].map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <Field c={c} label="Log retention (days)" value={settings.logRetentionDays ?? 14}
              onChange={async (v) => setSettings(await api.settings.set({ logRetentionDays: Number(v) || 14 }))} />
          </div>
          <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.55, marginBottom: 16 }}>
            Logs and usage data are written to disk on this machine only — nothing is transmitted anywhere. API keys are stripped before writing.
            Use <strong>debug</strong> while reproducing a problem, then set it back to <strong>info</strong>.
          </div>

          <DataLocation c={c} />

          <SubHead c={c}>Danger zone</SubHead>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Confirm title="Clear all logs?"
              description="Every log file is deleted, including the diagnostics history used to debug problems. This cannot be undone."
              confirmLabel="Clear logs"
              onConfirm={async () => { await api.logs.clear(); flash("Logs cleared"); }}>
              <button className="halo-press" style={danger(c)}><Trash2 size={14} /> Clear logs</button>
            </Confirm>
            <Confirm title="Clear usage data?"
              description="All request history and cost tracking is deleted. This cannot be undone."
              confirmLabel="Clear usage"
              onConfirm={async () => { await api.usage.clear(); flash("Usage data cleared"); }}>
              <button className="halo-press" style={danger(c)}><Trash2 size={14} /> Clear usage data</button>
            </Confirm>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------- bits --------------------------------- */

const ov = (c) => ({ position: "fixed", inset: 0, background: c.overlay, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 });
const panel = (c) => ({ width: 780, maxWidth: "94vw", height: 580, maxHeight: "90vh", background: c.card, border: `1px solid ${c.border}`, borderRadius: 16, display: "flex", overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.3)" });
const navBtn = (c, on) => ({ width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "9px 10px", marginBottom: 2, borderRadius: 8, border: "none", cursor: "pointer", background: on ? c.card : "transparent", color: on ? c.ink : c.muted, fontSize: 13.5, fontWeight: 550 });
const bare = (c) => ({ background: "none", border: "none", cursor: "pointer", color: c.muted, display: "flex" });
const ghost = (c) => ({ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 13px", background: "transparent", border: `1px solid ${c.border}`, borderRadius: 9, color: c.ink, fontSize: 13, fontWeight: 550, cursor: "pointer" });
const primary = (c) => ({ ...ghost(c), background: c.accent, color: "#fff", border: "none" });
const danger = (c) => ({ ...ghost(c), color: c.errInk, borderColor: c.errBorder });
const pill = (c, on) => ({ padding: "6px 13px", borderRadius: 999, border: `1px solid ${on ? c.accent : c.border}`, background: on ? c.accent : "transparent", color: on ? "#fff" : c.muted, fontSize: 12.5, fontWeight: 600, cursor: "pointer" });

function SubHead({ c, children }) {
  return <div style={{ fontSize: 12, fontWeight: 650, color: c.faint, textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 8px" }}>{children}</div>;
}

function Stat({ c, label, value, bad }) {
  return (
    <div style={{ border: `1px solid ${c.border}`, borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontSize: 11, color: c.faint, marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 650, color: bad ? c.errInk : c.ink }}>{value}</div>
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

function Slider({ c, label, value, min, max, step, onChange, hint }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: c.muted }}>{label}</span>
        <span style={{ fontSize: 12.5, color: c.ink, fontWeight: 600 }}>{value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", accentColor: c.accent }} />
      {hint && <div style={{ fontSize: 11.5, color: c.faint, marginTop: 3 }}>{hint}</div>}
    </div>
  );
}
