import { cn } from "@/lib/utils";

/** Compact metric tile for the diagnostics panels. */
function Stat({ label, value, tone = "default", className }) {
  return (
    <div className={cn("rounded-lg border border-border px-3 py-2.5", className)}>
      <div className="mb-0.5 text-[11px] text-faint">{label}</div>
      <div
        className={cn(
          "text-[17px] font-bold tabular-nums",
          tone === "bad" && "text-destructive",
          tone === "good" && "text-success"
        )}
      >
        {value}
      </div>
    </div>
  );
}

export { Stat };
