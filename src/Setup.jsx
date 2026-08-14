import React, { useEffect, useState, useCallback } from "react";
import { Check, LoaderCircle, AlertCircle, HardDrive, Cloud, Download, ExternalLink, RefreshCw, MemoryStick } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

const api = window.api;

const STEPS = [
  ["install", "Install Ollama"],
  ["serve", "Start the local server"],
  ["model", "Download a model"],
];

/**
 * Shown on first launch, or any time no model is reachable.
 *
 * The goal is that someone who has never heard of Ollama can press one button
 * and end up with a working local model, without a terminal.
 */
export default function Setup({ onDone, onSkip }) {
  const [status, setStatus] = useState(null);
  const [rec, setRec] = useState(null);
  const [auto, setAuto] = useState(null);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState({});
  const [pull, setPull] = useState(null);
  const [error, setError] = useState(null);
  const [apiKey, setApiKey] = useState("");
  const [checking, setChecking] = useState(false);

  const refresh = useCallback(async () => {
    setChecking(true);
    const [st, r, a] = await Promise.all([
      api.ollama.status(),
      api.ollama.recommend(),
      api.ollama.canAutoInstall(),
    ]);
    setStatus(st);
    setRec(r);
    setAuto(a);
    setChecking(false);
    return st;
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => api.ollama.onSetupProgress(({ step, state, detail }) => {
    setSteps((p) => ({ ...p, [step]: { state, detail } }));
  }), []);

  useEffect(() => api.library.onProgress((p) => {
    setPull(p.done ? null : p);
  }), []);

  const runSetup = async (model) => {
    setRunning(true);
    setError(null);
    setSteps({});
    const res = await api.ollama.setup(model);
    setRunning(false);
    if (!res.ok) {
      setError(res.error || `Setup stopped at the ${res.step} step.`);
      await refresh();
      return;
    }
    await refresh();
    onDone?.();
  };

  const saveKey = async () => {
    if (!apiKey.trim()) return;
    await api.settings.set({ anthropicApiKey: apiKey.trim(), onboardingComplete: true });
    onDone?.();
  };

  if (!status || !rec) {
    return (
      <div className="flex h-full items-center justify-center bg-background">
        <LoaderCircle className="size-5 animate-spin text-faint" />
      </div>
    );
  }

  const hw = rec.hardware;
  const pick = rec.recommendation;
  const ready = status.state === "ready";

  return (
    <div className="h-full overflow-auto bg-background">
      <div className="mx-auto max-w-xl px-6 py-10">
        <div className="mb-1 flex size-11 items-center justify-center rounded-xl bg-primary text-lg font-semibold text-primary-foreground">C</div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Let's get a model running</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          This app can run models entirely on your own machine — private, free, and offline.
          It needs Ollama, which it can install for you.
        </p>

        {/* hardware summary */}
        <div className="mt-6 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-xs">
          <MemoryStick className="size-4 text-faint" />
          <span className="text-muted-foreground">{hw.ramGb} GB RAM</span>
          {hw.vramGb && <><span className="text-faint">·</span><span className="text-muted-foreground">{hw.vramGb} GB VRAM</span></>}
          {hw.appleSilicon && <><span className="text-faint">·</span><span className="text-muted-foreground">Apple Silicon</span></>}
          <span className="text-faint">·</span>
          <span className="text-muted-foreground">{hw.cpus} cores</span>
        </div>

        {/* current state */}
        <div className="mt-4 space-y-2">
          <StatusLine ok={status.installed} label="Ollama installed"
            detail={status.installed ? status.binary : "not found"} />
          <StatusLine ok={status.running} label="Local server running"
            detail={status.running ? status.baseUrl : "not running"} />
          <StatusLine ok={status.modelCount > 0} label="Model available"
            detail={status.modelCount > 0 ? status.models.slice(0, 2).join(", ") : "none installed"} />
        </div>

        {ready ? (
          <div className="mt-6 rounded-lg border border-primary bg-primary/5 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Check className="size-4" /> Local models are ready
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {status.modelCount} model{status.modelCount === 1 ? "" : "s"} installed and reachable.
            </p>
            <Button className="mt-3" onClick={onDone}>Start chatting</Button>
          </div>
        ) : (
          <>
            {/* the one-button path */}
            <div className="mt-6 rounded-lg border border-border bg-card p-4">
              <div className="flex items-start gap-3">
                <HardDrive className="mt-0.5 size-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">Recommended for this machine</div>
                  <div className="mt-0.5 font-mono text-xs">{pick.model}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{pick.why}</p>
                  <p className="mt-1 text-[11px] text-faint">
                    ~{pick.sizeGb} GB download · sized against {pick.basis}
                  </p>
                </div>
              </div>

              {!status.installed && auto && !auto.available && (
                <div className="mt-3 rounded-md border border-border bg-background p-2.5 text-xs text-muted-foreground">
                  {auto.plan.tool} isn't available here, so Ollama has to be installed manually.
                  <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => api.ollama.openDownload()}>
                    <ExternalLink /> Open the download page
                  </Button>
                </div>
              )}

              <Button className="mt-3 w-full" disabled={running} onClick={() => runSetup(pick.model)}>
                {running ? <LoaderCircle className="animate-spin" /> : <Download />}
                {running ? "Setting up…" : "Set up local models"}
              </Button>

              {auto?.available && !status.installed && (
                <p className="mt-2 text-center text-[11px] text-faint">{auto.plan.note}</p>
              )}
            </div>

            {/* live progress */}
            {(running || Object.keys(steps).length > 0) && (
              <div className="mt-4 space-y-2 rounded-lg border border-border p-3">
                {STEPS.map(([id, label]) => {
                  const st = steps[id];
                  return (
                    <div key={id} className="flex items-center gap-2.5 text-xs">
                      <StepIcon state={st?.state} />
                      <span className={st?.state === "skipped" ? "text-faint" : ""}>{label}</span>
                      {st?.state === "skipped" && <Badge variant="outline">already done</Badge>}
                      {st?.state === "error" && <span className="text-destructive">failed</span>}
                    </div>
                  );
                })}
                {pull && (
                  <div className="pt-1">
                    <Progress value={pull.percent} />
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {pull.status}
                      {pull.percent != null ? ` — ${pull.percent}%` : "…"}
                      {pull.totalBytes ? ` (${(pull.completedBytes / 1e9).toFixed(1)} / ${(pull.totalBytes / 1e9).toFixed(1)} GB)` : ""}
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="mt-4 flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0">
                  <div>{error}</div>
                  <Button variant="outline" size="sm" className="mt-2" onClick={() => api.ollama.openDownload()}>
                    <ExternalLink /> Install manually instead
                  </Button>
                </div>
              </div>
            )}

            <button onClick={refresh} disabled={checking}
              className="mt-3 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} /> Re-check
            </button>
          </>
        )}

        {/* cloud alternative */}
        <div className="mt-8 border-t border-border pt-6">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Cloud className="size-4 text-faint" /> Or use Claude in the cloud
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Paste an Anthropic API key. You can use both — the router will pick between them.
          </p>
          <div className="mt-2 flex gap-2">
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-ant-…" />
            <Button variant="outline" onClick={saveKey} disabled={!apiKey.trim()}>Save</Button>
          </div>
        </div>

        <button onClick={onSkip} className="mt-6 cursor-pointer text-xs text-faint hover:text-muted-foreground">
          Skip for now
        </button>
      </div>
    </div>
  );
}

function StatusLine({ ok, label, detail }) {
  return (
    <div className="flex items-center gap-2.5 text-xs">
      <span className={`size-2 shrink-0 rounded-full ${ok ? "bg-success" : "bg-faint"}`} />
      <span className={ok ? "" : "text-muted-foreground"}>{label}</span>
      <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-faint">{detail}</span>
    </div>
  );
}

function StepIcon({ state }) {
  if (state === "running") return <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" />;
  if (state === "done") return <Check className="size-3.5 shrink-0 text-success" />;
  if (state === "skipped") return <Check className="size-3.5 shrink-0 text-faint" />;
  if (state === "error") return <AlertCircle className="size-3.5 shrink-0 text-destructive" />;
  return <span className="size-3.5 shrink-0 rounded-full border border-border" />;
}
