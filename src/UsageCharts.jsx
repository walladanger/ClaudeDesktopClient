import React, { useEffect, useState, useCallback } from "react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip,
} from "recharts";
import { Cloud, HardDrive, TrendingUp } from "lucide-react";

const api = window.api;

const RANGES = [
  { id: 1, label: "24h" },
  { id: 7, label: "7d" },
  { id: 30, label: "30d" },
  { id: 90, label: "90d" },
];

/**
 * Usage over time.
 *
 * Three views because they answer different questions: how busy, how much of
 * it stayed local, and what the cloud portion cost. The local/cloud split is
 * the one that matters most here — it's the whole point of running models
 * yourself, made visible.
 */
export default function UsageCharts({ compact = false }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState([]);
  const [metric, setMetric] = useState("requests");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setData(await api.usage.series(days));
    setLoading(false);
  }, [days]);

  useEffect(() => { load(); }, [load]);

  const totals = data.reduce(
    (a, b) => ({
      requests: a.requests + b.requests,
      cloud: a.cloud + b.cloud,
      local: a.local + b.local,
      cost: a.cost + b.cost,
      tokens: a.tokens + b.inputTokens + b.outputTokens,
    }),
    { requests: 0, cloud: 0, local: 0, cost: 0, tokens: 0 }
  );

  const localShare = totals.requests ? Math.round((totals.local / totals.requests) * 100) : 0;
  // What the local share would have cost at the average price of the cloud
  // requests actually made. Rough, but grounded in this machine's real mix.
  const avgCloudCost = totals.cloud ? totals.cost / totals.cloud : 0;
  const saved = avgCloudCost * totals.local;

  const axis = { stroke: "var(--faint)", fontSize: 10, tickLine: false, axisLine: false };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {RANGES.map((r) => (
          <button key={r.id} onClick={() => setDays(r.id)}
            className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              days === r.id ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-accent"
            }`}>
            {r.label}
          </button>
        ))}
        <div className="flex-1" />
        {[["requests", "Volume"], ["split", "Local vs cloud"], ["cost", "Cost"]].map(([id, label]) => (
          <button key={id} onClick={() => setMetric(id)}
            className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              metric === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}>
            {label}
          </button>
        ))}
      </div>

      {!compact && (
        <div className="grid grid-cols-4 gap-2">
          <Tile label="Requests" value={totals.requests} />
          <Tile label="Ran locally" value={`${localShare}%`} tone={localShare > 50 ? "good" : "default"} />
          <Tile label="Cloud spend" value={`$${totals.cost.toFixed(2)}`} />
          <Tile label="Roughly saved" value={`$${saved.toFixed(2)}`} tone="good" />
        </div>
      )}

      <div className="rounded-lg border border-border p-2" style={{ height: compact ? 140 : 200 }}>
        {loading ? (
          <div className="flex h-full items-center justify-center text-xs text-faint">Loading…</div>
        ) : totals.requests === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-faint">
            <TrendingUp className="size-5" />
            No requests in this period yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {metric === "split" ? (
              <BarChart data={data} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" {...axis} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip content={<Box />} cursor={{ fill: "var(--accent)", opacity: 0.4 }} />
                <Bar dataKey="local" stackId="s" fill="var(--success)" radius={[0, 0, 0, 0]} name="Local" />
                <Bar dataKey="cloud" stackId="s" fill="var(--primary)" radius={[3, 3, 0, 0]} name="Cloud" />
              </BarChart>
            ) : metric === "cost" ? (
              <AreaChart data={data} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="costFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" {...axis} />
                <YAxis {...axis} width={44} tickFormatter={(v) => `$${v}`} />
                <Tooltip content={<Box money />} cursor={{ stroke: "var(--primary)" }} />
                <Area type="monotone" dataKey="cost" stroke="var(--primary)" strokeWidth={2} fill="url(#costFill)" name="Cost" />
              </AreaChart>
            ) : (
              <AreaChart data={data} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="reqFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="2 4" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" {...axis} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip content={<Box />} cursor={{ stroke: "var(--primary)" }} />
                <Area type="monotone" dataKey="requests" stroke="var(--primary)" strokeWidth={2} fill="url(#reqFill)" name="Requests" />
                <Area type="monotone" dataKey="failed" stroke="var(--destructive)" strokeWidth={1.5} fill="none" name="Failed" />
              </AreaChart>
            )}
          </ResponsiveContainer>
        )}
      </div>

      {metric === "split" && totals.requests > 0 && (
        <div className="flex items-center gap-4 px-1 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm" style={{ background: "var(--success)" }} />
            <HardDrive className="size-3" /> Local {totals.local}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm" style={{ background: "var(--primary)" }} />
            <Cloud className="size-3" /> Cloud {totals.cloud}
          </span>
        </div>
      )}
    </div>
  );
}

/** Themed tooltip — Recharts' default ignores our CSS variables. */
function Box({ active, payload, label, money }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] shadow-lg">
      <div className="mb-1 font-semibold">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-sm" style={{ background: p.color || p.stroke }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto font-semibold tabular-nums">
            {money ? `$${Number(p.value).toFixed(4)}` : p.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function Tile({ label, value, tone = "default" }) {
  return (
    <div className="rounded-lg border border-border px-2.5 py-2">
      <div className="text-[10px] text-faint">{label}</div>
      <div className={`text-[15px] font-bold tabular-nums ${tone === "good" ? "text-success" : ""}`}>{value}</div>
    </div>
  );
}
